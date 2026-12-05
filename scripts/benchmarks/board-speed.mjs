#!/usr/bin/env node
// The board speed benchmark (editor spec §45, board_speed; docs/design/board-speed-bench.md). A board of 5,000 items
// must open within a second and pan and zoom at 60 frames a second. This times the core's share of that, in Node:
// - open: reading the board's text and drawing its first view.
// - a frame: the core's Zoom moves the view by a pan or a zoom, and the board is drawn again for the box it shows.
// A frame is made on time when its 95th percentile is within a 60th of a second. The run also times drawing the whole
// board once, which is what the board view does today as it opens (board-view.ts, `draw`).
//
// What it does not time: the browser's own parse, style, layout and paint of the picture, and a phone. A phone is
// measured by running the board in its own browser, which this script does not do. The test is partial until then.
// A time is wall-clock, so it moves with the machine and its load. Run it with no test suite or build going.
//
// Usage: npm run bench:board -- [--items 5000] [--frames 180] [--json]
import { cpus, loadavg, arch, platform } from 'node:os';
import { fileURLToPath } from 'node:url';
import { readBoard } from '../../packages/core/src/board.ts';
import { boardFrame, boardSvg } from '../../packages/core/src/board-svg.ts';
import { PALETTES } from '../../packages/core/src/palette.ts';
import { Zoom } from '../../packages/core/src/zoom.ts';

/** The requirement's budget: the items on the board, the milliseconds to open, and the milliseconds of a frame. */
export const BUDGET = { items: 5000, openMs: 1000, frameMs: 1000 / 60 };

/** A recent phone's screen, in pixels: the viewport a board is shown in. */
const VIEWPORT = { width: 390, height: 640 };
/** The kinds of item the board is made of, and the room each is given on the grid. */
const KINDS = ['Sticky', 'Card', 'Text', 'Shape'];
const CELL = [220, 160];

/** The nearest rank: the smallest value with `p` percent of the values at or below it. NaN for no values. */
export function percentile(values, p) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

/**
 * The text of a board of `items` items on a grid, the same each time. The kinds take turns, and a connector joins
 * each item to the one after it and, for every other, to one further on.
 */
export function boardText(items) {
  const columns = Math.ceil(Math.sqrt(items * 1.4));
  const lines = [];
  for (let i = 0; i < items; i++) {
    const kind = KINDS[i % KINDS.length];
    const at = `x: ${(i % columns) * CELL[0]}, y: ${Math.floor(i / columns) * CELL[1]}`;
    lines.push(`(i${i}:${kind} {${at}, text: 'Item ${i}, a few words long'})`);
  }
  for (let i = 0; i + 1 < items; i += 2) lines.push(`(i${i})-[:CONNECTS]->(i${i + 1})`);
  for (let i = 0; i + 7 < items; i += 4) lines.push(`(i${i})-[:CONNECTS {label: 'then'}]->(i${i + 7})`);
  return `// graph: speed · BOARD\n${lines.join(',\n')}`;
}

/** The box of the board a view shows, in board units, from the view `{scale, x, y}`, the viewport and the board's frame. */
export function viewAt(view, viewport, frame) {
  return {
    x: -view.x / view.scale + frame.x,
    y: -view.y / view.scale + frame.y,
    w: viewport.width / view.scale,
    h: viewport.height / view.scale,
  };
}

/** How many items a picture holds. */
const itemsIn = (svg) => svg.split('data-item=').length - 1;

/**
 * Opens a board of `items` items and plays `frames` frames of pan and zoom over it, after `warm` that are not counted.
 * Gives the open time, the whole-board draw time, and the frames' median and 95th percentile, in milliseconds.
 */
export function measure({ items = BUDGET.items, frames = 180, warm = 20 } = {}) {
  if (!(items > 0)) throw new Error('a run needs items');
  if (!(frames > 0)) throw new Error('a run needs frames');
  const text = boardText(items);
  const palette = PALETTES.light;

  const wholeStart = performance.now();
  const whole = readBoard(text).board;
  boardSvg(whole, palette);
  const openWholeMs = performance.now() - wholeStart;

  const openStart = performance.now();
  const { board } = readBoard(text);
  const frame = boardFrame(board);
  const zoom = new Zoom({ width: frame.w, height: frame.h }, VIEWPORT, 'note');
  zoom.restore(1, 0, 0);
  boardSvg(board, palette, viewAt(zoom.view(), VIEWPORT, frame));
  const openMs = performance.now() - openStart;

  // pan down and across while zooming in, then pan back while zooming out
  const times = [],
    drawn = [];
  for (let i = 0; i < frames + warm; i++) {
    const zoomingIn = i % 60 < 30;
    const start = performance.now();
    zoom.zoomAt(zoomingIn ? 1.03 : 1 / 1.03, VIEWPORT.width / 2, VIEWPORT.height / 2);
    zoom.panBy(zoomingIn ? -9 : 9, zoomingIn ? -6 : 6);
    const svg = boardSvg(board, palette, viewAt(zoom.view(), VIEWPORT, frame));
    const took = performance.now() - start;
    if (i >= warm) {
      times.push(took);
      drawn.push(itemsIn(svg));
    }
  }
  return {
    items,
    openMs,
    openWholeMs,
    frames: {
      count: times.length,
      median: percentile(times, 50),
      p95: percentile(times, 95),
      max: Math.max(...times),
    },
    drawn: { least: Math.min(...drawn), most: Math.max(...drawn) },
  };
}

/** Whether a run is within the budget: the open, the frames, and both. */
export function verdict(run) {
  const open = run.openMs <= BUDGET.openMs,
    frames = run.frames.p95 <= BUDGET.frameMs;
  return { open, frames, holds: open && frames };
}

/** The command line's options. */
export function options(argv) {
  const o = { items: BUDGET.items, frames: 180, json: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--items') o.items = Number(argv[++i]);
    else if (argv[i] === '--frames') o.frames = Number(argv[++i]);
    else if (argv[i] === '--json') o.json = true;
  }
  return o;
}

/** What machine ran it: the chip, the cores and the load, so a figure is read with them. */
const machine = () => ({
  cpu: cpus()[0]?.model ?? 'unknown',
  cores: cpus().length,
  platform: `${platform()} ${arch()}`,
  node: process.version,
  loadAverage: loadavg().map((x) => Math.round(x * 100) / 100),
});

const ms = (x) => Math.round(x * 10) / 10;

function main(argv) {
  const o = options(argv);
  const run = measure(o);
  const v = verdict(run);
  const report = { machine: machine(), budget: BUDGET, run, verdict: v };
  if (o.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${report.machine.cpu}, ${report.machine.cores} cores; ${report.machine.node}`);
    console.log(`load average ${report.machine.loadAverage.join(' ')} before the run\n`);
    console.log(`${run.items} items`);
    console.log(`open (read, first view): ${ms(run.openMs)} ms of ${BUDGET.openMs} ${v.open ? 'holds' : 'misses'}`);
    console.log(`open, whole board drawn: ${ms(run.openWholeMs)} ms (what the board view draws today)`);
    console.log(
      `frame: median ${ms(run.frames.median)} ms, 95th percentile ${ms(run.frames.p95)} ms, most ${ms(run.frames.max)} ms ` +
        `of ${ms(BUDGET.frameMs)} ${v.frames ? 'holds' : 'misses'}`,
    );
    console.log(`items drawn in a frame: ${run.drawn.least} to ${run.drawn.most}`);
  }
  return v.holds ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
