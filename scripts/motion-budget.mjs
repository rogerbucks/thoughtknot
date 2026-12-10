#!/usr/bin/env node
// The motion budget bench (ES§77, motion_budget; docs/design/semantic-layers-motion.md, "Performance"). For each painter
// it plays one representative move at growing sizes in a headless Chrome and times every frame. It reports the median
// and the 95th percentile of each, and the first size at which the painter misses the frame budget the design names:
// 16 ms for a frame, and 10 ms to make it (web.dev's RAIL).
//
// The painters, and the move each is timed on:
// - svg: the layout glide of a drawing's boxes, with its links fading in.
// - focus: the focus marking a different third of the drawing each frame.
// - untangle: the new rendering's marks faded to a changing set, then painted on a canvas.
// - gl, gpu: boxes and links panned across the screen, by the WebGL 2 and the WebGPU painter.
// - canvas: the same pan by the 2D canvas painter, the fallback.
// - 3d-gl, 3d-gpu, 3d-canvas: the 3D view's painters, the camera turning round a city of blocks.
//
// Each frame has three times. Make is the script, and for the SVG moves the style and layout, made in the frame. Work is
// make plus the wait for the graphics chip to finish, for the painters that draw on it. Gap is the time from the
// frame's start to the next frame's. A frame is dropped when its gap passes 1.5 refresh intervals.
// The interval is measured on an idle page, so a display at 60 or 120 Hz is told apart. A painter misses at a size when
// any of these holds. Its 95th percentile of make is over 10 ms. Its 95th percentile of work is over 16 ms. Or more
// than 5% of its frames are dropped.
//
// A time is wall-clock, so it moves with the machine and its load. The report names the Chrome, the graphics renderer
// and the load. Run it with no other builds or test suites running: a busy machine slows every frame.
//
// Usage: npm run bench:motion -- [options]
// - `--only svg,gpu`: run only these painters.
// - `--sizes 100,1000`: run these sizes in place of each painter's own.
// - `--gpu real|software`: paint with the device's graphics chip (the default), or in software (SwiftShader).
// - `--chrome PATH`: the Chrome to run; else the one on the PATH or installed in the usual place.
// - `--json`: print the records as JSON in place of a table.
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { loadavg, cpus, platform, arch, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startChrome } from './chrome.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = join(ROOT, 'scripts/benchmarks/motion-budget-page.mjs');

/** The design's budgets: milliseconds for a frame and to make one, and the share of frames that may be dropped. */
export const BUDGET = { frameMs: 16, makeMs: 10, dropped: 0.05 };

/** A frame whose gap passes this many refresh intervals was dropped. */
export const DROPPED_AT = 1.5;

/** Chrome's switches to paint with WebGL 2 and WebGPU in software. */
export const SOFTWARE = [
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  '--enable-unsafe-webgpu',
  '--enable-features=Vulkan,WebGPU',
  '--use-webgpu-adapter=swiftshader',
];
/** Chrome's switches to paint on the device's own graphics chip, headless. */
export const REAL = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];

/** Each painter: the page function that plays its move, its arguments, and the sizes it is timed at. */
export const PAINTERS = {
  svg: { call: 'svgGlide', args: [], sizes: [100, 250, 500, 1000, 1500, 3000, 5000], unit: 'things' },
  focus: { call: 'focusMarks', args: [], sizes: [100, 250, 500, 1000, 2000, 5000], unit: 'things' },
  untangle: { call: 'untangle', args: [], sizes: [500, 2000, 5000, 20000, 50000], unit: 'items' },
  gl: { call: 'markPainter', args: ['webgl2'], sizes: [1000, 10000, 50000, 100000, 200000], unit: 'boxes' },
  gpu: { call: 'markPainter', args: ['webgpu'], sizes: [1000, 10000, 50000, 100000, 200000], unit: 'boxes' },
  canvas: { call: 'markPainter', args: ['canvas'], sizes: [500, 1000, 5000, 10000, 50000], unit: 'boxes' },
  '3d-gl': { call: 'spacePainter', args: ['webgl2'], sizes: [10, 50, 200, 1000, 5000, 10000], unit: 'groups' },
  '3d-gpu': { call: 'spacePainter', args: ['webgpu'], sizes: [10, 50, 200, 1000, 5000, 10000], unit: 'groups' },
  '3d-canvas': { call: 'spacePainter', args: ['canvas'], sizes: [10, 50, 200, 1000, 5000, 10000], unit: 'groups' },
};

/** The `p`th percentile of `values` (0 to 100) by the nearest-rank rule: the smallest value with p% at or below it. */
export function percentile(values, p) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1];
}

/** The middle of `values`: the 50th percentile. */
export const median = (values) => percentile(values, 50);

/** `n` rounded to one decimal, for a table. */
export const round1 = (n) => Math.round(n * 10) / 10;

/**
 * What one run of frames comes to: the median and 95th percentile of make, work and gap, and the share of frames
 * dropped. `frames` holds each time as an array of milliseconds; `refresh` is the interval of an idle page.
 */
export function summarise(frames, refresh) {
  const of = (xs) => ({ median: round1(median(xs)), p95: round1(percentile(xs, 95)), max: round1(Math.max(...xs)) });
  const gaps = frames.gap;
  return {
    frames: gaps.length,
    make: of(frames.make),
    work: of(frames.work),
    gap: of(gaps),
    dropped: gaps.length ? gaps.filter((g) => g > DROPPED_AT * refresh).length / gaps.length : 0,
  };
}

/** Why a summary misses the budget, one phrase each; none when it holds. */
export function misses(summary, budget = BUDGET) {
  const why = [];
  if (summary.make.p95 > budget.makeMs) why.push(`make p95 ${summary.make.p95} ms over ${budget.makeMs}`);
  if (summary.work.p95 > budget.frameMs) why.push(`work p95 ${summary.work.p95} ms over ${budget.frameMs}`);
  if (summary.dropped > budget.dropped) why.push(`${Math.round(summary.dropped * 100)}% of frames dropped`);
  return why;
}

/** The smallest size in `rows` ({ size, summary }) that misses the budget, or null when none does. */
export function firstMiss(rows, budget = BUDGET) {
  const sorted = [...rows].filter((r) => r.summary).sort((a, b) => a.size - b.size);
  return sorted.find((r) => misses(r.summary, budget).length)?.size ?? null;
}

/** The records as a table of Markdown, a row to each painter and size. */
export function table(records) {
  const rows = [
    '| Painter | Size | Make med | Make p95 | Work med | Work p95 | Gap p95 | Dropped | Budget |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of records)
    for (const row of r.rows) {
      const s = row.summary;
      if (!s) {
        rows.push(
          `| ${r.painter} | ${row.size.toLocaleString('en-GB')} ${r.unit} | not run: ${row.unavailable} | | | | | | |`,
        );
        continue;
      }
      const why = misses(s);
      rows.push(
        `| ${r.painter} | ${row.size.toLocaleString('en-GB')} ${r.unit} | ${s.make.median} | ${s.make.p95} | ${s.work.median} | ${s.work.p95} | ${s.gap.p95} | ${Math.round(s.dropped * 100)}% | ${why.length ? 'misses' : 'holds'} |`,
      );
    }
  return rows.join('\n');
}

/** For each painter, the first size that misses the budget, as lines of text. */
export function limits(records) {
  return records.map((r) => {
    const at = firstMiss(r.rows);
    const ran = r.rows.filter((row) => row.summary);
    if (!ran.length) return `${r.painter}: not run on this machine`;
    return at === null
      ? `${r.painter}: holds the budget up to ${Math.max(...ran.map((x) => x.size)).toLocaleString('en-GB')} ${r.unit}, the most tried`
      : `${r.painter}: first misses at ${at.toLocaleString('en-GB')} ${r.unit}`;
  });
}

/** The page's script, bundled for the browser. */
async function bundled() {
  const out = await build({
    entryPoints: [PAGE],
    bundle: true,
    format: 'iife',
    write: false,
    logLevel: 'silent',
    loader: { '.ts': 'ts' },
  });
  return out.outputFiles[0].text;
}

/** The numbers each run is reported with: the machine's own, never its name. */
function machine() {
  return {
    platform: platform(),
    arch: arch(),
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    loadAverage: loadavg().map(round1),
  };
}

/** Parses the command line. */
export function options(args) {
  const get = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  return {
    only: get('--only')?.split(','),
    sizes: get('--sizes')?.split(',').map(Number),
    gpu: get('--gpu') ?? 'real',
    chrome: get('--chrome'),
    json: args.includes('--json'),
  };
}

async function main(args) {
  const o = options(args);
  if (!['real', 'software'].includes(o.gpu)) throw new Error('--gpu is real or software');
  const names = o.only ?? Object.keys(PAINTERS);
  for (const n of names)
    if (!PAINTERS[n]) throw new Error(`no painter named ${n}; they are ${Object.keys(PAINTERS).join(', ')}`);
  const code = await bundled();
  const folder = mkdtempSync(join(tmpdir(), 'motion-budget-'));
  // a page of its own, as WebGPU is only given to a secure page; the plugin's own style sheet is what the SVG moves meet
  writeFileSync(join(folder, 'page.js'), code);
  writeFileSync(join(folder, 'styles.css'), readFileSync(join(ROOT, 'styles.css')));
  writeFileSync(
    join(folder, 'page.html'),
    '<!doctype html><meta charset="utf-8"><title>motion budget</title><link rel="stylesheet" href="styles.css"><body style="margin:0"><script src="page.js"></script>',
  );
  const browser = await startChrome({
    chrome: o.chrome,
    width: 1200,
    height: 800,
    scale: 1,
    flags: o.gpu === 'real' ? REAL : SOFTWARE,
    // a measurement run by hand is slow: longer limits than a check's
    callMs: 15 * 60_000,
    lifeMs: 60 * 60_000,
  });
  try {
    await browser.send('Page.navigate', { url: pathToFileURL(join(folder, 'page.html')).href });
    for (
      let i = 0;
      i < 100 && (await browser.run('document.readyState === "complete" && !!window.deviceInfo')) !== true;
      i++
    )
      await new Promise((r) => setTimeout(r, 100));
    const device = await browser.run('deviceInfo()');
    const version = (await browser.send('Browser.getVersion')).product;
    const refresh = median(await browser.run('idleGap()'));
    const records = [];
    for (const name of names) {
      const p = PAINTERS[name];
      const rows = [];
      for (const size of o.sizes ?? p.sizes) {
        const result = await browser.run(`${p.call}(${[...p.args.map((a) => JSON.stringify(a)), size].join(', ')})`);
        rows.push(
          result.unavailable
            ? { size, unavailable: result.unavailable }
            : { size, summary: summarise(result, refresh) },
        );
        if (result.unavailable) break;
      }
      records.push({ painter: name, unit: p.unit, rows });
    }
    const report = {
      chrome: version,
      gpu: o.gpu,
      device,
      refreshMs: round1(refresh),
      machine: machine(),
      budget: BUDGET,
      records,
    };
    if (o.json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(
        `${version}; graphics: ${device.webgl2 ?? 'none'}; WebGPU: ${device.webgpu ?? 'none'}; refresh ${report.refreshMs} ms`,
      );
      console.log(
        `${report.machine.cpu}, ${report.machine.cores} cores; load average ${report.machine.loadAverage.join(' ')} before the run\n`,
      );
      console.log(table(records));
      console.log(`\n${limits(records).join('\n')}`);
    }
    return 0;
  } finally {
    await browser.stop();
    rmSync(folder, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
