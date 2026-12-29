#!/usr/bin/env node
// The whole JavaScript suite in one run, slowest files first, within a memory budget (Roger, 30 Nov 2026). It runs
// every file `node --test` would choose, by Node's own pattern, each in a process of its own, as `node --test` does.
// Only the order and how many run at once change, never which files run or what they check.
// Each file runs in a `node --test` of its own, with the timeout package.json gives `npm test`. So a file runs as it
// would alone, and its exit code is its result. One difference a test could see: NODE_TEST_WORKER_ID is 1 in every
// file, where one `node --test` of the whole suite numbers them. No test reads it (30 Nov 2026).
//
// Why: the pre-push hook ran the suite in six parts, one after another, three files at a time. Each part waited on its
// own slowest file, and one part sat for about 40 minutes on a busy Mac. Run whole, Node starts a file per core less
// one. Then the memory-heavy files met, and the run went over its 8 GB ceiling (30 Nov 2026). `--test-shard` splits by
// count, so one part can draw six browser files at once. CI's part 2 of 7 reached 8288 MB that way (29 Nov 2026).
//
// So each file is started by itself as soon as a slot is free. It must also fit in
// the memory budget: its measured peak, added to those of the files running, stays within BUDGET_MB. The slowest start
// first, so the run does not end waiting on one long file started last. The times and peaks are measured ones, kept in
// scripts/suite-weights.json. A file not in it is taken to need GUESS_MB, and starts after the measured ones. A file
// bigger than the whole budget runs alone.
//
// node:test's own `run()`, several at once in this process, never ended on CI's Node 24 (30 Nov 2026). The run then
// stopped with code 13, the event loop empty, and no test failed. A process per file always ends: its exit is seen.
// A file whose process ends without its report, killed or crashed, fails the run and is named.
//
// CI splits the suite over several machines (ci.yml). `--shard N/M` gives machine N its part. The parts are made
// from the same measured times, so each part takes about as long as the others. `--test-shard` split by count
// instead. Every machine works the parts out from the same files and weights, so each file is in exactly one part.
//
// Usage:
//   node scripts/run-ceiling.mjs node scripts/suite-run.mjs            the whole suite, quietly.
//   node scripts/suite-run.mjs --list                                  only print the order, with each file's weights.
//   node scripts/suite-run.mjs --slots 4 --budget 4096                 fewer files at once, or less memory.
//   node scripts/run-ceiling.mjs node scripts/suite-run.mjs --record   run it, and write each file's time down.
//   node scripts/suite-run.mjs --root <dir>                            the suite of another folder, for its tests.
//   node scripts/suite-run.mjs --shard 2/7 --report test-report.txt    part 2 of 7, with Node's full report kept too.
//   node scripts/suite-run.mjs test/a.test.js test/b.test.js           only these files, as `node --test` takes them.
//
// Writes: nothing, but with --record scripts/suite-weights.json.
import { spawn } from 'node:child_process';
import { appendFileSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** Where the measured times and peaks are kept, under the folder whose suite runs. */
const weightsOf = (root) => join(root, 'scripts/suite-weights.json');
/** The quiet reporter each file's run prints through, by URL, so it is found from any folder. */
const QUIET = pathToFileURL(join(ROOT, 'scripts/quiet-reporter.mjs')).href;

/**
 * The files `node --test` runs when it is given none: Node's own default pattern (kDefaultPattern in its test runner,
 * with type stripping on), every folder but node_modules, sorted. test/suite-run.test.js holds it to Node's.
 */
export const NODE_PATTERN = '**/{test,test/**/*,test-*,*[._-]test}.{js,mjs,cjs,ts,mts,cts}';

/** Every file `node --test` would run from `cwd`, as Node finds and sorts them. */
export const suiteFiles = (cwd = ROOT) =>
  globSync(NODE_PATTERN, { cwd, exclude: (name) => name === 'node_modules' }).sort();

/** How many test files run at once, at most. CI's machines run six (ci.yml). */
export const SLOTS = 6;
/**
 * The memory the files running at once may need between them, by their measured peaks, in MB. It is three quarters of
 * the run's 8192 MB ceiling (scripts/run-ceiling.mjs), as a peak measured once can be passed on another day.
 */
export const BUDGET_MB = 6144;
/** What a file with no measured peak is taken to need, in MB: about the most a file that draws nothing takes. */
export const GUESS_MB = 400;
/** Files measured faster than this many seconds, and lighter than KEEP_MB, are left out of the weights. */
const KEEP_SECONDS = 1;
const KEEP_MB = 600;

/** What a file with no measured time is taken to take, in seconds: it is quicker than KEEP_SECONDS. */
const GUESS_SECONDS = 0.5;

/** A file's measured peak, in MB, or GUESS_MB. */
export const peakOf = (weights, file) => weights[file]?.mb ?? GUESS_MB;

/**
 * The order the files start in: slowest first by `weights` ({ file: { s, mb } }); a file not weighed goes after every
 * weighed one, in sorted order. No file is left out or twice.
 */
export function order(files, weights = {}) {
  const time = (f) => weights[f]?.s ?? -1;
  return [...files].sort((a, b) => time(b) - time(a) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Part `n` of `parts` of `files`, split by measured time. Each file, slowest first, goes to the part with the least
 * time so far; on a tie, the first such part. Every file is in exactly one part, whatever the weights.
 */
export function shardOf(files, weights, n, parts) {
  const sums = new Array(parts).fill(0);
  const mine = [];
  for (const file of order([...new Set(files)], weights)) {
    const at = sums.indexOf(Math.min(...sums));
    sums[at] += weights[file]?.s ?? GUESS_SECONDS;
    if (at === n - 1) mine.push(file);
  }
  return mine;
}

/** `N/M` read as { n, parts }, or null when it is not a part of a whole: 1 <= N <= M. */
export function shardArg(text) {
  const m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(text ?? '');
  if (!m || Number(m[1]) > Number(m[2])) return null;
  return { n: Number(m[1]), parts: Number(m[2]) };
}

/**
 * The next file to start, from `waiting` in order, while files needing `using` MB run in `running` slots. It is the
 * first that fits in the budget, or the first of all when nothing runs: a file bigger than the budget runs alone. -1
 * when none can start now.
 */
export function pick(waiting, weights, { using, running, slots = SLOTS, budget = BUDGET_MB }) {
  if (!waiting.length || running >= slots) return -1;
  if (!running) return 0;
  return waiting.findIndex((f) => using + peakOf(weights, f) <= budget);
}

/**
 * Runs `files`, each by itself through `start(file)`, as `pick` allows. `start` gives a stream of node:test events.
 * Every event of every file is given as one stream, in the order they arrive. `limits.onRunning`, when given, is told
 * the files running, each time one starts or ends. So a run stopped at its ceiling can name the file that hung.
 */
export async function* pooled(files, weights, start, limits = {}) {
  const waiting = order(files, weights);
  const events = [];
  let wake = () => {};
  let using = 0;
  let running = 0;
  const names = new Set();
  const { onRunning = () => {} } = limits;
  const launch = () => {
    for (let i; (i = pick(waiting, weights, { ...limits, using, running })) !== -1;) {
      const [file] = waiting.splice(i, 1);
      const mb = peakOf(weights, file);
      using += mb;
      running++;
      names.add(file);
      onRunning([...names]);
      (async () => {
        try {
          for await (const event of start(file)) {
            events.push(event);
            wake();
          }
        } finally {
          using -= mb;
          running--;
          names.delete(file);
          onRunning([...names]);
          launch();
          wake();
        }
      })();
    }
  };
  launch();
  while (running || events.length) {
    if (!events.length) await new Promise((resolve) => (wake = resolve));
    while (events.length) yield events.shift();
  }
}

/** The last line of a quiet report: `ok N tests`, perhaps with skipped and todo, or `FAIL F of N tests`. */
const LAST_LINE = /^(?:ok (\d+) tests(?:, (\d+) skipped)?(?:, (\d+) todo)?|FAIL (\d+) of (\d+) tests)$/;

/**
 * What one file's run said: its tests, failed, skipped and todo, from the quiet report's last line, and the text before
 * it. `ended` is false when that line is missing: the run stopped before it could report.
 */
export function heard(stdout) {
  const lines = stdout.replace(/\n$/, '').split('\n');
  const m = LAST_LINE.exec(lines.at(-1) ?? '');
  if (!m) return { ended: false, tests: 0, failed: 0, skipped: 0, todo: 0, text: stdout };
  const n = (x) => Number(x ?? 0);
  const text = lines.slice(0, -1).join('\n');
  if (m[4]) return { ended: true, tests: n(m[5]), failed: n(m[4]), skipped: 0, todo: 0, text };
  return { ended: true, tests: n(m[1]), failed: 0, skipped: n(m[2]), todo: n(m[3]), text };
}

/**
 * Adds one file's result, `{ file, code, signal, stdout, seconds }`, to `outcome`, and gives the text to print for it.
 * A file passes only when its run exits 0 and reports its end. Anything else fails the run, and is named.
 */
export function tally(outcome, { file, code, signal, stdout, seconds }) {
  const said = heard(stdout);
  outcome.files++;
  outcome.tests += said.tests;
  outcome.failed += said.failed;
  outcome.skipped += said.skipped;
  outcome.todo += said.todo;
  outcome.seconds[file] = seconds;
  const how = signal ? `was stopped by ${signal}` : `exited with code ${code}`;
  let out = said.failed ? `${said.text}\n` : '';
  if (!said.ended || (code !== 0 && !said.failed)) {
    // a run that died without its report, or failed with no failing test, is one failure of its own
    outcome.failed++;
    out += `${file}  the file's run ${how} without reporting a failing test${said.ended ? '' : ', or its end'}\n`;
    if (!said.ended && stdout.trim()) out += `${stdout.trim().split('\n').slice(-20).join('\n')}\n`;
  }
  if (code !== 0 || !said.ended) outcome.ok = false;
  return out;
}

/** The last line of the whole run, as the quiet reporter writes it for one run. */
export function lastLine({ tests, failed, skipped, todo }) {
  const extras = `${skipped ? `, ${skipped} skipped` : ''}${todo ? `, ${todo} todo` : ''}`;
  return failed ? `FAIL ${failed} of ${tests} tests\n` : `ok ${tests} tests${extras}\n`;
}

/**
 * Default per-file browser concurrency for research scenarios when `suite-run` runs `slots` files at once, so
 * parallel scenario files do not oversubscribe CPU cores and cause Playwright timeouts.
 */
export const researchSlotsFor = (slots, cores = availableParallelism()) =>
  String(Math.max(1, Math.floor(cores / Math.max(1, slots))));

/**
 * Runs `file` from `root` in a `node --test` of its own, printing through the quiet reporter. Node's spec report is
 * kept in `report` when one is given. Gives one result when the process has ended, however it ends.
 */
export async function* runFile(file, root, report, slots = SLOTS) {
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  if (!env.THOUGHTKNOT_RESEARCH_SLOTS && slots > 1) env.THOUGHTKNOT_RESEARCH_SLOTS = researchSlotsFor(slots);
  const args = ['--test', '--test-timeout=300000', `--test-reporter=${QUIET}`, '--test-reporter-destination=stdout'];
  if (report) args.push('--test-reporter=spec', `--test-reporter-destination=${report}`);
  const began = Date.now();
  const child = spawn(process.execPath, [...args, file], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  let stdout = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (text) => (stdout += text));
  const { code, signal } = await new Promise((resolve) => {
    child.once('error', (error) => {
      stdout += `\n${error.message}`;
      resolve({ code: 1, signal: null });
    });
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  yield { file, code, signal, stdout, report, seconds: (Date.now() - began) / 1000 };
}

/** The weights with the times of this run, `seconds`, rounded; peaks kept. Small, quick files are left out. */
export function recorded(weights, seconds) {
  const out = {};
  for (const f of Object.keys({ ...weights, ...seconds }).sort()) {
    const s = Math.round((seconds[f] ?? weights[f].s) * 10) / 10;
    const mb = weights[f]?.mb ?? 0;
    if (s >= KEEP_SECONDS || mb >= KEEP_MB) out[f] = { s, mb };
  }
  return out;
}

const readWeights = (root) => {
  try {
    return JSON.parse(readFileSync(weightsOf(root), 'utf8'));
  } catch {
    return {};
  }
};

/** The whole number after `flag` in `argv`, `fallback` when it is not there, or NaN when it is not one. */
const option = (argv, flag, fallback) => {
  const at = argv.indexOf(flag);
  if (at === -1) return fallback;
  const value = Number(argv[at + 1]);
  return Number.isInteger(value) && value > 0 ? value : NaN;
};

/** The options that take a value; any other word in `argv` that is not an option is a test file. */
const TAKES_VALUE = new Set(['--slots', '--budget', '--root', '--shard', '--report']);
const fileArgs = (argv) => argv.filter((a, i) => !a.startsWith('--') && !TAKES_VALUE.has(argv[i - 1]));

async function main(argv) {
  const slots = option(argv, '--slots', SLOTS);
  const budget = option(argv, '--budget', BUDGET_MB);
  if (Number.isNaN(slots) || Number.isNaN(budget)) {
    process.stderr.write('suite-run: --slots and --budget take a whole number, 1 or more\n');
    return 2;
  }
  const given = argv.indexOf('--root');
  const root = given === -1 ? ROOT : resolve(argv[given + 1]);
  const weights = readWeights(root);
  const shardAt = argv.indexOf('--shard');
  const shard = shardAt === -1 ? { n: 1, parts: 1 } : shardArg(argv[shardAt + 1]);
  if (!shard) {
    process.stderr.write('suite-run: --shard takes N/M, a part N of M parts, 1 <= N <= M\n');
    return 2;
  }
  const named = fileArgs(argv);
  const all = named.length ? named : suiteFiles(root);
  const files = shardOf(all, weights, shard.n, shard.parts);
  if (shard.parts > 1)
    process.stderr.write(`suite-run: part ${shard.n} of ${shard.parts}, ${files.length} of ${all.length} files\n`);
  if (argv.includes('--list')) {
    for (const f of order(files, weights))
      process.stdout.write(`${f} ${weights[f]?.s ?? '?'} s ${peakOf(weights, f)} MB\n`);
    return 0;
  }
  const at = argv.indexOf('--report');
  const report = at === -1 ? null : resolve(argv[at + 1]);
  // each file's spec report is written apart, then added to the whole one when that file ends
  const parts = report ? mkdtempSync(join(tmpdir(), 'suite-run-')) : null;
  if (report) writeFileSync(report, '');
  let made = 0;
  const start = (file) => runFile(file, root, parts && join(parts, `${made++}.txt`), slots);
  const outcome = { files: 0, tests: 0, failed: 0, skipped: 0, todo: 0, ok: true, seconds: {} };
  // a run that ends with files never started or never ended fails, and says which, instead of stopping unexplained
  const left = new Set(files);
  // run-ceiling.mjs names a file for this list, and prints what it holds if it has to stop the run
  const listed = process.env.THOUGHTKNOT_RUNNING_FILE;
  const onRunning = (running) => {
    if (listed) writeFileSync(listed, `${running.join('\n')}\n`);
  };
  const stopped = () => {
    process.stdout.write(`suite-run: the run stopped with ${left.size} files not ended: ${[...left].join(', ')}\n`);
    process.exit(1);
  };
  process.once('beforeExit', stopped);
  try {
    for await (const result of pooled(files, weights, start, { slots, budget, onRunning })) {
      left.delete(result.file);
      process.stdout.write(tally(outcome, result));
      if (result.report) moveSpec(result.report, report);
    }
  } finally {
    process.removeListener('beforeExit', stopped);
    if (parts) rmSync(parts, { recursive: true, force: true });
  }
  process.stdout.write(lastLine(outcome));
  if (argv.includes('--record'))
    writeFileSync(weightsOf(root), `${JSON.stringify(recorded(weights, outcome.seconds), null, 1)}\n`);
  // every file ran and ended, and none failed
  return outcome.ok && !outcome.failed && outcome.files === files.length ? 0 : 1;
}

/** Adds one finished file's spec report, `from`, to the end of the whole one, `to`: none when its run died first. */
function moveSpec(from, to) {
  try {
    appendFileSync(to, readFileSync(from));
    rmSync(from);
  } catch {
    appendFileSync(to, `(no report from ${from})\n`);
  }
}

// an exit code already set to fail, by an error this process caught, is never cleared
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const status = await main(process.argv.slice(2));
  process.exitCode = Math.max(Number(process.exitCode ?? 0), status);
}
