// The whole suite in one run, slowest files first (ES§13, capped_test_run; Roger, 30 Nov 2026). Checked here:
// - It runs exactly the files `node --test` runs: Node's own pattern, and the same files found in a folder.
// - Every file starts once, never twice, slowest first, when a slot is free and its peak fits in the memory budget.
// - The files running at once never pass the budget or the slots; one bigger than the budget runs alone.
// - A failing test fails the run and is reported; a run that passes says so in one line.
// - The weights it records keep each file's peak and leave out the small, quick files.
// - CI's parts are split by measured time, and every file is in exactly one part, on the real suite too.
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
  heard,
  lastLine,
  recorded,
  researchSlotsFor,
  shardArg,
  shardOf,
  suiteFiles,
  tally,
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

  test('reads each file’s quiet report, and fails a file that ended without one, or exited badly with none', () => {
    assert.deepEqual(heard('ok 3 tests, 1 skipped\n'), {
      ended: true,
      tests: 3,
      failed: 0,
      skipped: 1,
      todo: 0,
      text: '',
    });
    assert.deepEqual(heard('a.js:4  broken\n  expected: 1\nFAIL 1 of 5 tests\n'), {
      ended: true,
      tests: 5,
      failed: 1,
      skipped: 0,
      todo: 0,
      text: 'a.js:4  broken\n  expected: 1',
    });
    assert.equal(heard('half a report').ended, false);
    const outcome = () => ({ files: 0, tests: 0, failed: 0, skipped: 0, todo: 0, ok: true, seconds: {} });
    const passed = outcome();
    assert.equal(tally(passed, { file: 'a.js', code: 0, signal: null, stdout: 'ok 2 tests\n', seconds: 1.5 }), '');
    assert.deepEqual([passed.ok, passed.tests, passed.failed, passed.seconds['a.js']], [true, 2, 0, 1.5]);
    assert.equal(lastLine(passed), 'ok 2 tests\n');
    // stopped by a signal before it could report: a failure, named, with what it had said
    const stopped = outcome();
    const said = tally(stopped, { file: 'b.js', code: null, signal: 'SIGKILL', stdout: 'starting\n', seconds: 3 });
    assert.match(
      said,
      /^b\.js {2}the file's run was stopped by SIGKILL without reporting a failing test, or its end\n/,
    );
    assert.match(said, /starting/);
    assert.deepEqual([stopped.ok, stopped.failed], [false, 1]);
    assert.equal(lastLine(stopped), 'FAIL 1 of 0 tests\n');
    // a run that exits badly with every test passed fails too
    const exited = outcome();
    assert.match(
      tally(exited, { file: 'c.js', code: 7, signal: null, stdout: 'ok 1 tests\n', seconds: 1 }),
      /exited with code 7/,
    );
    assert.deepEqual([exited.ok, exited.failed], [false, 1]);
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

describe('the suite split over CI’s machines', () => {
  /** Every part of `files` in `parts` parts, by `weights`. */
  const split = (files, weights, parts) =>
    Array.from({ length: parts }, (_, i) => shardOf(files, weights, i + 1, parts));
  /** True when each file is in exactly one of `all`, and nothing else is. */
  const once = (all, files) => assert.deepEqual(all.flat().sort(), [...new Set(files)].sort());

  test('puts every file of the real suite in exactly one part, for any number of parts', () => {
    const weights = JSON.parse(readFileSync(path('scripts/suite-weights.json'), 'utf8'));
    const files = suiteFiles();
    for (const parts of [1, 2, 3, 6, 7, 8]) once(split(files, weights, parts), files);
  });

  test('balances the parts by measured time, slowest first, a file not weighed included', () => {
    const files = ['a', 'b', 'c', 'd', 'e', 'f'];
    const weights = { a: { s: 10 }, b: { s: 6 }, c: { s: 5 }, d: { s: 4 }, gone: { s: 99 } };
    const all = split(files, weights, 2);
    assert.deepEqual(all, [
      ['a', 'd'],
      ['b', 'c', 'e', 'f'],
    ]);
    once(all, files);
    // more parts than files: the last parts are empty, and no file is in two
    once(split(['a', 'b'], weights, 5), ['a', 'b']);
    once(split(['a', 'a', 'b'], weights, 2), ['a', 'b']);
    assert.deepEqual(split(['x', 'y', 'z'], {}, 1), [['x', 'y', 'z']]);
  });

  test('reads a part as N/M, and nothing else', () => {
    assert.deepEqual(shardArg('2/7'), { n: 2, parts: 7 });
    for (const bad of ['0/7', '8/7', '2', '2/0', '/7', 'a/b', '2/7/1', undefined])
      assert.equal(shardArg(bad), null, bad);
  });

  test('runs its part of the files it is given, and keeps the full report', () => {
    const pass = "import { test } from 'node:test';\ntest('fine', () => {});\n";
    const names = ['test/a.test.js', 'test/b.test.js', 'test/c.test.js', 'test/d.test.js'];
    const folder = scratch({
      'package.json': '{"type":"module"}',
      ...Object.fromEntries(names.map((n) => [n, `${noting(n)}${pass}`])),
    });
    const given = names.slice(0, 3);
    for (const part of ['1/2', '2/2']) {
      const r = spawnSync(
        process.execPath,
        [
          path('scripts/suite-run.mjs'),
          '--root',
          folder,
          '--shard',
          part,
          '--report',
          join(folder, `${part[0]}.txt`),
          ...given,
        ],
        { cwd: folder, encoding: 'utf8', env: CLEAN_ENV, timeout: 60000 },
      );
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^ok \d tests?\n$/);
      assert.match(readFileSync(join(folder, `${part[0]}.txt`), 'utf8'), /✔ fine/);
    }
    const ran = readFileSync(join(folder, 'ran.log'), 'utf8').split('\n').filter(Boolean).sort();
    assert.deepEqual(ran, given, 'each file given ran once, in one part, and no other file');
    const bad = spawnSync(process.execPath, [path('scripts/suite-run.mjs'), '--root', folder, '--shard', '3/2'], {
      encoding: 'utf8',
      env: CLEAN_ENV,
    });
    assert.equal(bad.status, 2);
  });

  test('ends with a clear failure when a file’s process dies, and runs a file bigger than the budget alone', () => {
    const pass = "import { test } from 'node:test';\ntest('fine', () => {});\n";
    const dies = "import { test } from 'node:test';\ntest('dies', () => { process.kill(process.pid, 'SIGKILL'); });\n";
    const folder = scratch({
      'package.json': '{"type":"module"}',
      'scripts/suite-weights.json': JSON.stringify({ 'test/big.test.js': { s: 9, mb: 99999 } }),
      'test/big.test.js': pass,
      'test/dies.test.js': dies,
      'test/small.test.js': pass,
    });
    const run = (...files) =>
      spawnSync(process.execPath, [path('scripts/suite-run.mjs'), '--root', folder, '--budget', '1000', ...files], {
        encoding: 'utf8',
        env: CLEAN_ENV,
        timeout: 60000,
      });
    const big = run('test/big.test.js', 'test/small.test.js');
    assert.equal(big.status, 0, big.stdout + big.stderr);
    assert.match(big.stdout, /^ok 2 tests\n$/);
    const died = run('test/dies.test.js', 'test/small.test.js');
    assert.equal(died.status, 1, died.stdout + died.stderr);
    assert.match(died.stdout, /test\/dies\.test\.js/);
    assert.match(died.stdout, /FAIL \d+ of \d+ tests\n$/);
  });

  test('caps per-file research browser slots across parallel suite slots so multi-core Macs do not starve Playwright', () => {
    assert.equal(researchSlotsFor(6, 10), '1');
    assert.equal(researchSlotsFor(6, 12), '2');
    assert.equal(researchSlotsFor(6, 4), '1');
    const folder = scratch({
      'package.json': '{"type":"module"}',
      'test/env.test.js':
        "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('has cap', () => { assert.match(process.env.THOUGHTKNOT_RESEARCH_SLOTS ?? '', /^[1-9]\\d*$/); });\n",
    });
    const env = { ...CLEAN_ENV };
    delete env.THOUGHTKNOT_RESEARCH_SLOTS;
    const r = spawnSync(
      process.execPath,
      [path('scripts/suite-run.mjs'), '--root', folder, '--slots', '6', 'test/env.test.js'],
      { encoding: 'utf8', env, timeout: 60000 },
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
  });
});
