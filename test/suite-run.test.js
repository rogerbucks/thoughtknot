// The whole suite in one run, slowest files first (ES§13, capped_test_run; Roger, 30 Nov 2026). Checked here:
// - It runs exactly the files `node --test` runs: Node's own pattern, and the same files found in a folder.
// - Every file starts once, never twice, slowest first, when a slot is free and its peak fits in the memory budget.
// - The files running at once never pass the budget or the slots; one bigger than the budget runs alone.
// - A failing test fails the run and is reported; a run that passes says so in one line.
// - The weights it records keep each file's peak and leave out the small, quick files.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  BUDGET_MB,
  GUESS_MB,
  NODE_PATTERN,
  order,
  pick,
  pooled,
  recorded,
  suiteFiles,
  watched,
} from '../scripts/suite-run.mjs';
import { path } from './repository/repo.js';

// a run inside this test run would report to it, not print its own report
const { NODE_TEST_CONTEXT: _context, ...CLEAN_ENV } = process.env;

const made = [];
/** A temporary folder holding these files, by path; removed when the file's tests are done. */
const scratch = (files) => {
  const folder = mkdtempSync(join(tmpdir(), 'suite-run-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  }
  made.push(folder);
  return folder;
};
after(() => made.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** A test file that notes its own name in `ran.log` when it runs, and passes; CommonJS for a .cjs file. */
const noting = (name) =>
  `${name.endsWith('.cjs') ? "const { appendFileSync } = require('node:fs');" : "import { appendFileSync } from 'node:fs';"}\n` +
  `appendFileSync('ran.log', ${JSON.stringify(name)} + '\\n');\n`;

describe('the whole suite in one run', () => {
  test('finds files by Node’s own default pattern', () => {
    const r = spawnSync(
      process.execPath,
      ['--expose-internals', '-e', "process.stdout.write(require('internal/test_runner/utils').kDefaultPattern)"],
      { encoding: 'utf8', env: CLEAN_ENV },
    );
    assert.equal(r.status, 0, r.stderr);
    assert.equal(NODE_PATTERN, r.stdout);
  });

  test('finds the very files `node --test` runs in a folder, and no others', () => {
    const names = [
      'test/a.js',
      'test/deep/b.mjs',
      'x.test.js',
      'pkg/test/c.ts',
      'pkg/src/d-test.mjs',
      'pkg/src/test-e.cjs',
      'f_test.js',
      'test.js',
      'not-a-test.js',
      'pkg/src/plain.js',
      'node_modules/m/test/g.js',
      'pkg/node_modules/test/h.test.js',
      'lib/helper.js',
    ];
    const folder = scratch(Object.fromEntries(names.map((n) => [n, noting(n)])));
    writeFileSync(join(folder, 'package.json'), '{"type":"module"}\n');
    const r = spawnSync(process.execPath, ['--test', '--test-reporter=dot'], {
      cwd: folder,
      encoding: 'utf8',
      env: CLEAN_ENV,
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const ran = readFileSync(join(folder, 'ran.log'), 'utf8').split('\n').filter(Boolean).sort();
    assert.deepEqual(suiteFiles(folder), ran);
    assert.ok(ran.includes('pkg/test/c.ts') && !ran.includes('pkg/src/plain.js'), 'the fixture tries both sides');
  });

  test('starts the slowest files first, then those not weighed in sorted order, each once', () => {
    const files = ['a.test.js', 'b.test.js', 'c.test.js', 'd.test.js', 'e.test.js'];
    const weights = { 'a.test.js': { s: 2 }, 'b.test.js': { s: 30 }, 'd.test.js': { s: 9 }, 'gone.test.js': { s: 99 } };
    assert.deepEqual(order(files, weights), ['b.test.js', 'd.test.js', 'a.test.js', 'c.test.js', 'e.test.js']);
    assert.deepEqual(order(files), files, 'with no weights, every file, in order');
  });

  test('starts a file only in a free slot and within the memory budget, and a file bigger than it alone', () => {
    const weights = { big: { mb: BUDGET_MB + 1 }, mid: { mb: 3000 }, small: { mb: 100 } };
    const limits = { slots: 3, budget: BUDGET_MB };
    assert.equal(pick(['big', 'small'], weights, { ...limits, using: 0, running: 0 }), 0, 'alone, when nothing runs');
    assert.equal(pick(['big', 'small'], weights, { ...limits, using: 100, running: 1 }), 1, 'the next that fits');
    assert.equal(pick(['mid'], weights, { ...limits, using: BUDGET_MB - 2999, running: 1 }), -1, 'none fits');
    assert.equal(pick(['small'], weights, { ...limits, using: 0, running: 3 }), -1, 'no slot free');
    assert.equal(pick([], weights, { ...limits, using: 0, running: 0 }), -1);
    assert.equal(
      pick(['unknown'], {}, { ...limits, using: BUDGET_MB - GUESS_MB, running: 1 }),
      0,
      'a guess for the rest',
    );
  });

  test('runs every file once, never past the slots or the budget, and passes on all their events', async () => {
    const weights = {};
    const files = Array.from({ length: 12 }, (_, i) => `f${i}.test.js`);
    files.forEach((f, i) => (weights[f] = { s: i, mb: [3000, 2500, 900, 100][i % 4] }));
    let running = 0;
    let using = 0;
    let most = 0;
    const started = [];
    const start = async function* (file) {
      started.push(file);
      running++;
      using += weights[file].mb;
      most = Math.max(most, running);
      assert.ok(using <= 4000, `${using} MB at once`);
      await new Promise((r) => setImmediate(r));
      yield { type: 'test:pass', data: { file } };
      running--;
      using -= weights[file].mb;
    };
    const events = [];
    for await (const e of pooled(files, weights, start, { slots: 3, budget: 4000 })) events.push(e);
    assert.deepEqual([...started].sort(), [...files].sort(), 'each file once');
    assert.equal(started[0], 'f11.test.js', 'the slowest first');
    assert.equal(events.length, files.length);
    assert.ok(most <= 3 && most > 1, `at most three at once, and more than one: ${most}`);
  });

  test('tells which files are running each time one starts or ends, and ends with none', async () => {
    const seen = [];
    const start = async function* (file) {
      await new Promise((r) => setImmediate(r));
      yield { type: 'test:pass', data: { file } };
    };
    for await (const e of pooled(['a.test.js', 'b.test.js'], {}, start, { slots: 2, onRunning: (n) => seen.push(n) }));
    assert.deepEqual(seen[0], ['a.test.js']);
    assert.deepEqual([...seen[1]].sort(), ['a.test.js', 'b.test.js'], 'both started');
    assert.deepEqual(seen.at(-1), [], 'none at the end');
  });

  test('fails when one file does not succeed', async () => {
    async function* lane(events) {
      for (const e of events) yield e;
    }
    const end = (success) => ({ type: 'test:summary', data: { success } });
    const file = {
      type: 'test:complete',
      data: { nesting: 0, file: '/r/a.test.js', name: 'a.test.js', details: { duration_ms: 1500 } },
    };
    const outcome = { ended: 0, ok: true, seconds: {} };
    const seen = [];
    for await (const e of watched(lane([file, end(true), end(true)]), outcome, '/r')) seen.push(e);
    assert.equal(seen.length, 3);
    assert.deepEqual(outcome, { ended: 2, ok: true, seconds: { 'a.test.js': 1.5 } });
    const failing = { ended: 0, ok: true, seconds: {} };
    for await (const _ of watched(lane([end(true), end(false)]), failing, '/r'));
    assert.deepEqual([failing.ended, failing.ok], [2, false]);
  });

  test('fails the run on a failing test, and reports it; passes with one line when all pass', () => {
    const run = (files) =>
      spawnSync(process.execPath, [path('scripts/suite-run.mjs'), '--root', scratch(files)], {
        encoding: 'utf8',
        env: CLEAN_ENV,
        timeout: 60000,
      });
    const pass = "import { test } from 'node:test';\ntest('fine', () => {});\n";
    const fail = "import { test } from 'node:test';\ntest('broken', () => { throw new Error('no'); });\n";
    const good = run({ 'package.json': '{"type":"module"}', 'test/a.test.js': pass, 'test/b.test.js': pass });
    assert.equal(good.status, 0, good.stdout + good.stderr);
    assert.match(good.stdout, /^ok 2 tests\n$/);
    const bad = run({ 'package.json': '{"type":"module"}', 'test/a.test.js': pass, 'test/b.test.js': fail });
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /broken/);
    assert.match(bad.stdout, /FAIL 1 of 2 tests/);
    const broken = run({ 'package.json': '{"type":"module"}', 'test/a.test.js': 'import "./missing.js";\n' });
    assert.equal(broken.status, 1, 'a file that cannot run fails the run');
  });

  test('records each file’s time, keeps its peak, and leaves out the small, quick files', () => {
    const before = { 'a.test.js': { s: 5, mb: 900 }, 'b.test.js': { s: 3, mb: 100 }, 'c.test.js': { s: 0.2, mb: 700 } };
    assert.deepEqual(recorded(before, { 'a.test.js': 7.04, 'b.test.js': 0.3, 'd.test.js': 2 }), {
      'a.test.js': { s: 7, mb: 900 },
      'c.test.js': { s: 0.2, mb: 700 },
      'd.test.js': { s: 2, mb: 0 },
    });
  });

  test('has weights for the suite’s files, and only for files that are there', () => {
    const weights = JSON.parse(readFileSync(path('scripts/suite-weights.json'), 'utf8'));
    const files = new Set(suiteFiles());
    const stale = Object.keys(weights).filter((f) => !files.has(f));
    // a file renamed or removed only loses its place in the order; more than a few means the weights want --record
    assert.ok(stale.length <= 20, `weights for files no longer there: ${stale.slice(0, 5).join(', ')}`);
    assert.ok(
      Object.values(weights).some((w) => w.mb >= 1000),
      'the heavy files are known',
    );
  });
});
