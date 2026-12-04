// A whole test file may not be replayed in one commit (spec §12, tests_first). Its source was cut short, say, so no
// test in it could run. `--excuse --whole-file <test file> <commit> <reason>` keeps one reason for all of it, in
// test/seen-failing/. It covers only a file the commit's record holds as not replayed, and only that commit.
// --tally counts it as `notReplayedExcused`, and --check does not warn of it. Tried on small repositories.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXCUSALS, excusalName } from '../scripts/tests-first-records.mjs';
import { faultReasonsWithoutFault } from '../scripts/tests-first-faults.mjs';
import { repository } from './repository/scratch-repository.js';
import { path } from './repository/repo.js';

const cli = (dir, ...args) =>
  spawnSync(process.execPath, [path('scripts/tests-first.mjs'), '--repo', dir, ...args], { encoding: 'utf8' });

const TWICE = (body) =>
  `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { twice } from '../src/twice.js';\n${body}\n`;
const FILE = 'test/twice.test.js';
const REASON = 'its source was cut short, so no test in it could run';
// a file cut off in the middle of a test, as 05756a7's source was
const CUT = "import { test } from 'node:test';\ntest('one', () => {\n";
const NONE = '"excused": {}';

/** A repository whose second commit adds a test file that cannot run, and whose third adds a good one; recorded. */
const unreplayed = () => {
  const r = repository([
    { 'README.md': 'the first commit\n' },
    { 'src/twice.js': 'export const twice = (x) => x * 2;\n', [FILE]: CUT },
    { 'test/other.test.js': TWICE("test('fine', () => assert.equal(twice(1), 2));") },
  ]);
  assert.equal(cli(r.dir, '--update').status, 0);
  return r;
};

const entry = (r) => JSON.parse(cli(r.dir, '--tally').stdout).files[FILE];
const reasonFile = (r, commit) => join(r.dir, EXCUSALS, excusalName(FILE, `whole file at ${commit}`));

test('before a reason is kept, the cut file counts as not replayed', () => {
  const r = unreplayed();
  try {
    assert.equal(entry(r).notReplayed, 1);
    assert.equal(entry(r).notReplayedExcused, 0);
  } finally {
    r.done();
  }
});

test('--excuse --whole-file keeps one reason for the file at that commit, and --tally counts it excused', () => {
  const r = unreplayed();
  try {
    const kept = cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON);
    assert.equal(kept.status, 0, kept.stderr);
    assert.equal(kept.stdout.trim(), `${EXCUSALS}/${excusalName(FILE, `whole file at ${r.ids[1]}`)}`);
    assert.deepEqual(JSON.parse(readFileSync(join(r.dir, kept.stdout.trim()), 'utf8')), {
      file: FILE,
      test: `whole file at ${r.ids[1]}`,
      seen_failing_first: false,
      fault: true,
      whole_file: true,
      commits: [r.ids[1]],
      evidence: REASON,
    });
    const e = entry(r);
    assert.equal(e.notReplayed, 0);
    assert.deepEqual(e.notReplayedCommits, []);
    assert.equal(e.notReplayedExcused, 1);
    assert.equal(e.replayed, 0, 'a file that did not run was not replayed, whatever its reason');
    assert.equal(e.excused, 0);
    assert.equal(e.faultsExcused, 0);
    assert.deepEqual(faultReasonsWithoutFault(r.dir), []);
  } finally {
    r.done();
  }
});

test('a short, unique start of the commit names it, and --check and --complete accept the excused file', () => {
  const r = unreplayed();
  try {
    assert.equal(cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1].slice(0, 8), REASON).status, 0);
    assert.equal(JSON.parse(readFileSync(reasonFile(r, r.ids[1]), 'utf8')).commits[0], r.ids[1]);
    const checked = cli(r.dir, '--check', r.ids[1]);
    assert.equal(checked.status, 0);
    assert.doesNotMatch(checked.stderr, /warning: /);
    assert.equal(cli(r.dir, '--complete').status, 0);
  } finally {
    r.done();
  }
});

test('--check warns of a file with a test that failed at its own commit, until a reason for the file is kept', () => {
  const r = repository([
    { 'src/twice.js': 'export const twice = (x) => x * 2;\n' },
    { [FILE]: TWICE("test('wrong', () => assert.equal(twice(1), 3));") },
  ]);
  try {
    assert.equal(cli(r.dir, '--update').status, 0);
    assert.match(cli(r.dir, '--check', r.ids[1]).stderr, /warning: /);
    const kept = cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON);
    assert.equal(kept.status, 0, kept.stderr);
    assert.doesNotMatch(cli(r.dir, '--check', r.ids[1]).stderr, /warning: /);
  } finally {
    r.done();
  }
});

test('a file that was replayed at that commit is refused: a reason for all of it would hide a test', () => {
  const r = repository([
    { 'src/twice.js': 'export const twice = (x) => x * 2;\n', [FILE]: TWICE("test('one', () => {});") },
    { [FILE]: TWICE("test('one', () => {});\ntest('new', () => assert.equal(twice(1), 3));") },
  ]);
  try {
    assert.equal(cli(r.dir, '--update').status, 0);
    const refused = cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /was replayed at .*, so a reason for the whole file would hide a test/);
    assert.equal(cli(r.dir, '--tally').stdout.includes(NONE), true, 'nothing was kept');
  } finally {
    r.done();
  }
});

test('a commit that holds no record of the file, or is no commit, is refused', () => {
  const r = unreplayed();
  try {
    const none = cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[2], REASON);
    assert.equal(none.status, 1);
    assert.match(none.stderr, /holds no record of test\/twice\.test\.js/);
    const unknown = cli(r.dir, '--excuse', '--whole-file', FILE, 'deadbeef', REASON);
    assert.equal(unknown.status, 1);
    assert.match(unknown.stderr, /no recorded commit starts with deadbeef/);
    const other = cli(r.dir, '--excuse', '--whole-file', 'test/missing.test.js', r.ids[1], REASON);
    assert.equal(other.status, 1);
    assert.equal(cli(r.dir, '--tally').stdout.includes(NONE), true, 'nothing was kept');
  } finally {
    r.done();
  }
});

test('a reason covers its one commit: the file not replayed at a later commit stays counted', () => {
  const r = unreplayed();
  try {
    const later = r.commit({ [FILE]: `${CUT}// again\n` }, 'cut again');
    assert.equal(cli(r.dir, '--update').status, 0);
    assert.equal(cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON).status, 0);
    const e = entry(r);
    assert.equal(e.notReplayedExcused, 1);
    assert.equal(e.notReplayed, 1);
    assert.deepEqual(
      e.notReplayedCommits.map((c) => c.commit),
      [later],
    );
    assert.match(cli(r.dir, '--check', later).stderr, /warning: /);
  } finally {
    r.done();
  }
});

test('a reason kept already is replaced only with --force', () => {
  const r = unreplayed();
  try {
    assert.equal(cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON).status, 0);
    const again = cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], 'another reason for it');
    assert.equal(again.status, 1);
    assert.match(again.stderr, /kept already; --force replaces it/);
    assert.equal(cli(r.dir, '--excuse', '--force', '--whole-file', FILE, r.ids[1], 'another reason for it').status, 0);
    assert.equal(JSON.parse(readFileSync(reasonFile(r, r.ids[1]), 'utf8')).evidence, 'another reason for it');
  } finally {
    r.done();
  }
});

test('--whole-file with --fault, or after an argument, prints usage and keeps nothing', () => {
  const r = unreplayed();
  try {
    for (const args of [
      ['--whole-file', '--fault', FILE, r.ids[1], REASON],
      [FILE, '--whole-file', r.ids[1], REASON],
      ['--whole-file', FILE, r.ids[1]],
    ]) {
      const out = cli(r.dir, '--excuse', ...args);
      assert.equal(out.status, 2, args.join(' '));
      assert.match(out.stderr, /usage: .*--whole-file/);
    }
    assert.equal(cli(r.dir, '--tally').stdout.includes(NONE), true, 'nothing was written');
  } finally {
    r.done();
  }
});

test('a whole-file reason edited to name another commit, or to be a plain one, is refused when read', () => {
  const r = unreplayed();
  try {
    assert.equal(cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON).status, 0);
    const file = reasonFile(r, r.ids[1]);
    const reason = JSON.parse(readFileSync(file, 'utf8'));
    for (const bad of [
      { commits: [r.ids[2]] },
      { commits: [r.ids[1], r.ids[2]] },
      { fault: undefined },
      { whole_file: 1 },
    ]) {
      writeFileSync(file, JSON.stringify({ ...reason, ...bad }));
      const out = cli(r.dir, '--tally');
      assert.equal(out.status, 1, JSON.stringify(bad));
      assert.match(out.stderr, /whole file|whole_file|fault/);
    }
  } finally {
    r.done();
  }
});

test('a whole-file reason for a commit whose record does not hold the file as not replayed is caught', () => {
  const r = unreplayed();
  try {
    assert.equal(cli(r.dir, '--excuse', '--whole-file', FILE, r.ids[1], REASON).status, 0);
    assert.deepEqual(faultReasonsWithoutFault(r.dir), []);
    // the record is rewritten as if the file had run there: it holds a test seen failing, not a file not replayed
    const file = join(r.dir, 'test/tests-first', `${r.ids[1]}.json`);
    const record = JSON.parse(readFileSync(file, 'utf8'));
    record.files = record.files.map((f) => ({ file: f.file, failedFirst: ['one'], passedFirst: [] }));
    writeFileSync(file, JSON.stringify(record));
    assert.deepEqual(faultReasonsWithoutFault(r.dir), [`${FILE} :: whole file at ${r.ids[1]} @ ${r.ids[1]}`]);
    assert.equal(entry(r).notReplayedExcused, 0, 'a reason for a file that ran excuses nothing');
  } finally {
    r.done();
  }
});
