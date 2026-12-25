// The requirements graph is the one source of the requirements, edited here in pull requests (Roger, 16 Oct 2026: no
// vault holds them any more). A pull request may add, change and remove records, links and comments. It may never move
// a test back, flip one forward without its file, or remove one that is partial or written. Each case is a small edit
// of the real graph, compared with the real graph as the base.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { REMOVED_LIST, refusedChanges } from '../scripts/check-requirements-flips.mjs';
import { FORMER_REQUIREMENTS, REQUIREMENTS, requirementsGraph } from '../scripts/check-requirements.mjs';
import { FORMER_NOTE } from '../scripts/requirements-files.mjs';
import { splitFiles } from '../scripts/requirements-split.mjs';

/** Writes a whole note into a repository as the files per section, as the split script would. */
const writeParts = (dir, text) => {
  rmSync(join(dir, REQUIREMENTS), { recursive: true, force: true });
  mkdirSync(join(dir, REQUIREMENTS), { recursive: true });
  for (const [name, body] of Object.entries(splitFiles(text))) writeFileSync(join(dir, REQUIREMENTS, name), body);
};
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { path, readJSON } from './repository/repo.js';
import { readRequirements } from '../scripts/requirements-files.mjs';

const replaced = (text, from, to) => {
  assert.ok(text.includes(from), `the copy holds ${from}`);
  return text.replace(from, to);
};
// two planned tests of our own, added to the real copy, so these cases hold whatever the real copy says is planned
const FIXTURES = [
  "(test_fixture_a:Test {proves: 'the first fixture holds', file: 'packages/obsidian/test/fixture-a.test.js', where: 'repo', status: 'planned'}),",
  "(test_fixture_b:Test {proves: 'the second fixture holds', file: 'packages/core/test/fixture-b.test.js', where: 'repo', status: 'planned'}),",
].join('\n');
const base = () => replaced(readRequirements(), '// ── Links ──\n', `${FIXTURES}\n// ── Links ──\n`);
const there = () => true;
const refused = (head, exists = there) => refusedChanges(base(), head, { exists });
const kinds = (problems) => problems.map((p) => p.kind);

const PLANNED = "file: 'packages/obsidian/test/fixture-a.test.js', where: 'repo', status: 'planned'";
const WRITTEN = "file: 'packages/obsidian/test/fixture-a.test.js', where: 'repo', status: 'written'";
const MOVED = "file: 'packages/obsidian/test/fixture-a2.test.js', where: 'repo', status: 'written'";

describe('a hand change to the requirements copy', () => {
  test('the same copy has nothing refused', () => {
    assert.deepEqual(refused(base()), []);
  });

  test('a single test flipped from planned to written is accepted', () => {
    assert.deepEqual(refused(replaced(base(), PLANNED, WRITTEN)), []);
  });

  test('several tests flipped at once are accepted', () => {
    const two = replaced(
      replaced(base(), PLANNED, WRITTEN),
      "file: 'packages/core/test/fixture-b.test.js', where: 'repo', status: 'planned'",
      "file: 'packages/core/test/fixture-b.test.js', where: 'repo', status: 'written'",
    );
    assert.deepEqual(refused(two), []);
  });

  test('a flip with the file path of the same test corrected is accepted', () => {
    assert.deepEqual(refused(replaced(base(), PLANNED, MOVED)), []);
  });

  test('a flip to written is refused when the file it names is not there', () => {
    const problems = refused(
      replaced(base(), PLANNED, MOVED),
      (rel) => rel !== 'packages/obsidian/test/fixture-a2.test.js',
    );
    assert.deepEqual(kinds(problems), ['missing-file']);
    assert.match(problems[0].message, /test_fixture_a.*packages\/obsidian\/test\/fixture-a2\.test\.js/);
  });

  test('a path corrected on a test that is not flipped is accepted', () => {
    const problems = refused(
      replaced(
        base(),
        "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'written'",
        "file: 'packages/core/test/abuse2.test.js', where: 'repo', status: 'written'",
      ),
    );
    assert.deepEqual(problems, []);
  });

  test('a flip back from written to planned is refused', () => {
    const problems = refused(
      replaced(
        base(),
        "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'written'",
        "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'planned'",
      ),
    );
    assert.deepEqual(kinds(problems), ['flip-back']);
    assert.match(problems[0].message, /test_abuse.*written.*planned/);
  });

  test('a status flip on a record that is not a test is refused', () => {
    const asked = (status) =>
      replaced(
        base(),
        '// ── Links ──\n',
        `// ── Links ──\n(q_flip:Question {num: 'Q-09', slice: 1, text: 'Asked.', status: '${status}'}),\n`,
      );
    const problems = refusedChanges(asked('planned'), asked('written'), { exists: there });
    assert.deepEqual(kinds(problems), ['not-a-test']);
    assert.match(problems[0].message, /q_flip/);
  });

  test('any other field changed is accepted: a test moved to another place, or what it proves reworded', () => {
    assert.deepEqual(refused(replaced(base(), PLANNED, `${WRITTEN.replace("'repo'", "'both'")}`)), []);
    const head = replaced(
      base(),
      "(test_fixture_a:Test {proves: 'the first fixture holds",
      "(test_fixture_a:Test {proves: 'a first fixture holds",
    );
    assert.deepEqual(refused(replaced(head, PLANNED, WRITTEN)), []);
  });

  test('a written test removed is refused, naming it', () => {
    // the record goes with its links, so the graph still reads
    const head = base()
      .split('\n')
      .filter((l) => !l.startsWith('(test_abuse:Test {') && !l.endsWith('->(test_abuse),'))
      .join('\n');
    const problems = refused(head);
    assert.deepEqual(kinds(problems), ['removed']);
    assert.match(problems[0].message, /test_abuse.*written/);
  });

  // Roger, 25 Dec 2026: the old editors' tests may go, by name. Every other removal is still refused.
  test('a written test on the removed list may go, and one that is not on it is still refused', () => {
    const without = (id) =>
      base()
        .split('\n')
        .filter((l) => !l.startsWith(`(${id}:Test {`) && !l.endsWith(`->(${id}),`))
        .join('\n');
    const options = { exists: there, retired: ['test_abuse'] };
    assert.deepEqual(refusedChanges(base(), without('test_abuse'), options), []);
    assert.deepEqual(kinds(refusedChanges(base(), without('test_autocomplete'), options)), ['removed']);
  });

  test('the removed list is closed: adding to it needs its own yes from Roger', () => {
    const { approved_by, requirements, tests } = readJSON(REMOVED_LIST);
    assert.equal(approved_by, 'Roger');
    const digest = createHash('sha256')
      .update([...requirements, ...tests].join('\n'))
      .digest('hex');
    assert.deepEqual(
      [requirements.length, tests.length, digest],
      [299, 239, '22cccaa02957b04950283cccbc355e2fe26495d8c819feff5efc7d248fc5be46'],
    );
  });

  test('a planned test or a question removed is accepted', () => {
    const head = base()
      .split('\n')
      .filter((l) => !l.startsWith('(test_fixture_b:Test {'))
      .join('\n');
    assert.deepEqual(refused(head), []);
    const noQuestion = base()
      .split('\n')
      .filter((l) => !l.startsWith('(q_14_roles_auto_apply'))
      .join('\n');
    assert.deepEqual(refused(noQuestion), []);
  });

  test('a record added is accepted', () => {
    const orphan = "(test_new:Test {proves: 'new', file: 'test/x.test.js', where: 'repo', status: 'planned'}),\n";
    assert.deepEqual(refused(replaced(base(), '// ── Tests ──\n', `// ── Tests ──\n${orphan}`)), []);
  });

  test('a link added, removed, repeated or given a property is accepted', () => {
    const link = '(autocomplete)-[:PROVED_BY]->(test_autocomplete),';
    assert.deepEqual(refused(replaced(base(), `${link}\n`, '')), []);
    const extra = replaced(base(), '// ── Links ──\n', `// ── Links ──\n(autocomplete)-[:PROVED_BY]->(test_abuse),\n`);
    assert.deepEqual(refused(extra), []);
    assert.deepEqual(
      refused(replaced(base(), link, "(autocomplete)-[:PROVED_BY {note: 'x'}]->(test_autocomplete),")),
      [],
    );
    assert.deepEqual(refused(replaced(base(), `${link}\n`, `${link}\n${link}\n`)), []);
  });

  test('a comment line or heading added or edited is accepted: the banner is the audit’s to check', () => {
    assert.deepEqual(refused(replaced(base(), '// ── Tests ──\n', '// ── Tests ──\n   // slipped in\n')), []);
    assert.deepEqual(refused(replaced(base(), '// ── Tests ──', '// ── Tests, edited ──')), []);
  });

  test('run on its own with --base-ref: the committed copy against HEAD passes; a bad ref, no value or no repo is exit 2', () => {
    const run = (...args) =>
      spawnSync(process.execPath, [path('scripts/check-requirements-flips.mjs'), ...args], {
        encoding: 'utf8',
        timeout: 30_000,
      });
    const same = run('--base-ref', 'HEAD');
    assert.equal(same.status, 0, same.stdout + same.stderr);
    const bad = run('--base-ref', 'no-such-ref-for-flips');
    assert.equal(bad.status, 2, bad.stdout + bad.stderr);
    assert.match(bad.stderr, /cannot read/);
    const none = run('--base-ref');
    assert.equal(none.status, 2, none.stdout + none.stderr);
    const flag = run('--base-ref', '--base');
    assert.equal(flag.status, 2, flag.stdout + flag.stderr);
    // The empty tree holds no copy. Only then is there nothing to compare. (Writing it makes sure the repository holds
    // that object. It is the same object every time.)
    const tree = spawnSync('git', ['hash-object', '-w', '-t', 'tree', '--stdin'], {
      cwd: path('.'),
      input: '',
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(tree.status, 0, tree.stderr);
    const empty = run('--base-ref', tree.stdout.trim());
    assert.equal(empty.status, 0, empty.stdout + empty.stderr);
    assert.match(empty.stdout, /nothing to compare/);
  });

  test('--merge-base-of judges only the branch: a change main gained after the branch point is not a revert; a real hand edit still fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flips-merge-base-'));
    try {
      const git = (...args) => {
        const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30_000 });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      const run = (...args) =>
        spawnSync(process.execPath, [path('scripts/check-requirements-flips.mjs'), '--repo', dir, ...args], {
          encoding: 'utf8',
          timeout: 30_000,
        });
      const commit = (text, message) => {
        writeParts(dir, text);
        git('add', '-A');
        git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', message);
      };
      git('init', '-q', '-b', 'main');
      // a partial test whose file the repository holds, so main can flip it forward
      const PARTIAL = "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'partial'";
      const start = replaced(base(), PLANNED, PARTIAL);
      commit(start, 'start');
      git('checkout', '-q', '-b', 'branch');
      git('checkout', '-q', 'main');
      // main flips the test forward, which the branch has not merged
      commit(replaced(start, PARTIAL, PARTIAL.replace("'partial'", "'written'")), 'main moves on');
      const mainTip = git('rev-parse', 'main');
      git('checkout', '-q', 'branch');
      // the branch changes nothing in the copy, so give it a commit about something else
      writeFileSync(join(dir, 'other.txt'), 'x');
      git('add', '-A');
      git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'unrelated');

      // against the tip of main the branch looks like a revert of main's change
      const tip = run('--base-ref', mainTip);
      assert.equal(tip.status, 1, tip.stdout + tip.stderr);
      // against the merge base only the branch's own changes are judged: none
      const fine = run('--merge-base-of', mainTip);
      assert.equal(fine.status, 0, fine.stdout + fine.stderr);

      // a flip back on the branch is still refused
      commit(
        replaced(
          start,
          "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'written'",
          "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'planned'",
        ),
        'flip back',
      );
      const edited = run('--merge-base-of', mainTip);
      assert.equal(edited.status, 1, edited.stdout + edited.stderr);
      assert.match(edited.stdout, /test_abuse/);

      // the option needs a ref that resolves
      const bad = run('--merge-base-of', 'no-such-ref-for-flips');
      assert.equal(bad.status, 2, bad.stdout + bad.stderr);
      const none = run('--merge-base-of');
      assert.equal(none.status, 2, none.stdout + none.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a copy the reader cannot read is refused as unreadable', () => {
    const head = replaced(base(), '(test_abuse:Test {proves:', '(test_abuse:Test {proves');
    assert.deepEqual(kinds(refused(head)), ['unreadable']);
  });

  test('run on its own against a base file: exit 0 for a flip, 1 and each difference named for another change', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-requirements-flips-'));
    try {
      const file = join(dir, 'base.gql');
      const extra = "(test_extra:Test {proves: 'extra', file: 'test/x.test.js', where: 'repo', status: 'written'}),\n";
      // the real copy is the head the script reads, so the base is the real copy, never the one with the fixtures
      writeFileSync(file, replaced(readRequirements(), '// ── Tests ──\n', `// ── Tests ──\n${extra}`));
      const run = () =>
        spawnSync(process.execPath, [path('scripts/check-requirements-flips.mjs'), '--base', file], {
          encoding: 'utf8',
          timeout: 30_000,
        });
      // the committed copy is the head, so against this base a record has gone
      const bad = run();
      assert.ok(!bad.error, String(bad.error));
      assert.equal(bad.status, 1);
      assert.match(bad.stdout, /^removed: test_extra/m);
      writeFileSync(file, readRequirements());
      const ok = run();
      assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('each difference is named: a flip with a second, bad change lists the bad one only', () => {
    const head = replaced(
      replaced(base(), PLANNED, WRITTEN),
      "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'written'",
      "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'planned'",
    );
    const problems = refused(head);
    assert.deepEqual(
      problems.map((p) => [p.kind, p.id]),
      [['flip-back', 'test_abuse']],
    );
  });
});

describe('a test shown with no evidence (ES§12, requirements_checked_in_ci)', () => {
  const PARTIAL = PLANNED.replace("'planned'", "'partial'");
  const partialBase = () => replaced(base(), PLANNED, PARTIAL);
  const run = (head, changed, from = partialBase()) => refusedChanges(from, head, { exists: there, changed });
  const FILE = 'packages/obsidian/test/fixture-a.test.js';

  test('a partial test flipped to written is refused unless its file is part of the change', () => {
    const head = replaced(partialBase(), PARTIAL, WRITTEN);
    const problems = run(head, new Set(['README.md']));
    assert.deepEqual(kinds(problems), ['no-evidence']);
    assert.match(problems[0].message, /test_fixture_a.*partial to written/);
    assert.deepEqual(run(head, new Set([FILE])), []);
    assert.deepEqual(run(head, null), [], 'with no list of changed files nothing is asked');
  });

  test('a folder named for a test counts when a file under it changed', () => {
    const folder = "file: 'packages/obsidian/test/', where: 'repo', status";
    const from = replaced(partialBase(), `file: '${FILE}', where: 'repo', status`, folder);
    const head = replaced(from, `${folder}: 'partial'`, `${folder}: 'written'`);
    assert.deepEqual(kinds(run(head, new Set(['x.md']), from)), ['no-evidence']);
    assert.deepEqual(run(head, new Set(['packages/obsidian/test/new.test.js']), from), []);
  });

  test('a new PROVED_BY link to an already written test is refused unless its file is part of the change', () => {
    const link = '// ── Links ──\n(autocomplete)-[:PROVED_BY]->(test_abuse),\n';
    const head = replaced(base(), '// ── Links ──\n', link);
    const problems = refusedChanges(base(), head, { exists: there, changed: new Set(['README.md']) });
    assert.deepEqual(kinds(problems), ['no-evidence']);
    assert.match(problems[0].message, /test_abuse.*now proves autocomplete/);
    const touched = new Set(['packages/core/test/abuse.test.js']);
    assert.deepEqual(refusedChanges(base(), head, { exists: there, changed: touched }), []);
  });

  test('a flip and a new link to the same test are named once', () => {
    const flipped = replaced(partialBase(), PARTIAL, WRITTEN);
    const link = '// ── Links ──\n(autocomplete)-[:PROVED_BY]->(test_fixture_a),\n';
    assert.deepEqual(kinds(run(replaced(flipped, '// ── Links ──\n', link), new Set())), ['no-evidence']);
  });
});

describe('a written test left with no file (ES§12, requirements_checked_in_ci)', () => {
  const ABUSE = "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'written'";

  test('a file changed to one the repository lacks is refused, though the status is the same', () => {
    const head = replaced(base(), ABUSE, ABUSE.replace('abuse.test.js', 'gone.test.js'));
    const problems = refused(head, (rel) => !rel.endsWith('gone.test.js'));
    assert.deepEqual(kinds(problems), ['missing-file']);
    assert.match(problems[0].message, /test_abuse.*gone\.test\.js/);
  });

  test('a test moved out of the repository is refused, as it would have no file; one that stays in is accepted', () => {
    const problems = refused(replaced(base(), ABUSE, ABUSE.replace("'repo'", "'outside the repo'")));
    assert.deepEqual(kinds(problems), ['missing-file']);
    assert.match(problems[0].message, /test_abuse.*moved from repo to outside the repo/);
    assert.deepEqual(refused(replaced(base(), ABUSE, ABUSE.replace("'repo'", "'both'"))), []);
  });

  test('a file field emptied is refused', () => {
    const head = replaced(base(), ABUSE, ABUSE.replace("file: 'packages/core/test/abuse.test.js'", "file: ''"));
    assert.deepEqual(kinds(refused(head)), ['missing-file']);
  });
});

describe('a reworded rule that reopens a finished wave (ES§41, waves_on_time)', () => {
  const plan = (workstreams) => ({
    waves: [
      { title: 'Wave 1 · Done', workstreams: ['A'] },
      { title: 'Wave 2 · Now', workstreams: ['B'] },
    ],
    workstreams,
  });
  const RULE = [
    "(wave_rule:Requirement {section: '1', slice: 1, level: 'must', rule: 'The wave rule must hold.'}),",
    "(test_wave_rule:Test {proves: 'it holds', file: 'packages/core/test/wave.test.js', where: 'repo', status: 'written'}),",
  ].join('\n');
  const LINK = '(wave_rule)-[:PROVED_BY]->(test_wave_rule),\n';
  const from = () =>
    replaced(
      replaced(base(), '// ── Links ──\n', `// ── Links ──\n${LINK}`),
      '// ── Tests ──\n',
      `// ── Tests ──\n${RULE}\n`,
    );
  const partial = (text) =>
    replaced(
      text,
      "wave.test.js', where: 'repo', status: 'written'",
      "wave.test.js', where: 'repo', status: 'partial'",
    );
  const head = () => partial(replaced(from(), 'The wave rule must hold.', 'The wave rule may hold.'));
  const go = (workstreams, text = head()) =>
    refusedChanges(from(), text, { exists: there, named: 'wave_rule', plan: plan(workstreams) });
  // wave_open is in no graph, so it is not proved and keeps its wave unfinished
  const finished = { A: { requirements: ['wave_rule'] }, B: { requirements: [] } };

  test('is refused, asking for the rule to move to a current workstream', () => {
    const problems = go(finished);
    assert.deepEqual(kinds(problems), ['reopens-wave']);
    assert.match(problems[0].message, /Wave 1 · Done.*Move wave_rule to a current workstream/);
  });

  test('is accepted once the rule sits in a current workstream, or when the wave was not finished', () => {
    assert.deepEqual(kinds(go(finished)), ['reopens-wave'], 'in the finished wave it is refused');
    assert.deepEqual(go({ A: { requirements: [] }, B: { requirements: ['wave_rule', 'wave_open'] } }), []);
    const open = go({ A: { requirements: ['wave_rule', 'wave_open'] }, B: { requirements: [] } });
    assert.ok(!open.some((p) => p.kind === 'reopens-wave'));
  });

  test('a level softened from must to should is a reword too', () => {
    const soft = partial(
      replaced(from(), "level: 'must', rule: 'The wave rule", "level: 'should', rule: 'The wave rule"),
    );
    const problems = refusedChanges(from(), soft, { exists: there, named: '', plan: plan(finished) });
    assert.deepEqual(
      problems.map((p) => p.kind),
      ['reworded', 'reopens-wave'],
    );
  });
});

describe('across the moves from the graph file to the note, and to a file per section', () => {
  test('a base from before either move is read in its own form, so a flip back is still refused', () => {
    const dir = mkdtempSync(join(tmpdir(), 'flips-moved-'));
    try {
      const git = (...args) => {
        const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 30_000 });
        assert.equal(r.status, 0, r.stderr);
        return r.stdout.trim();
      };
      const run = (...args) =>
        spawnSync(process.execPath, [path('scripts/check-requirements-flips.mjs'), '--repo', dir, ...args], {
          encoding: 'utf8',
          timeout: 30_000,
        });
      const write = (rel, text) => {
        mkdirSync(join(dir, 'requirements'), { recursive: true });
        writeFileSync(join(dir, rel), text);
      };
      const commit = (message) => {
        git('add', '-A');
        git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', message);
      };
      const graph = requirementsGraph(base());
      const PARTIAL = "file: 'packages/core/test/abuse.test.js', where: 'repo', status: 'partial'";
      const start = replaced(graph, PLANNED, PARTIAL);
      git('init', '-q', '-b', 'main');
      write(FORMER_REQUIREMENTS, start);
      commit('the graph file');
      const before = git('rev-parse', 'HEAD');
      rmSync(join(dir, FORMER_REQUIREMENTS));
      const note = (text) =>
        `# Editor requirements\n\nThe one source.\n\n\`\`\`gql\n${text.replace(/\n$/, '')}\n\`\`\`\n`;
      write(FORMER_NOTE, note(start));
      commit('the note');
      const noted = git('rev-parse', 'HEAD');
      rmSync(join(dir, FORMER_NOTE));
      writeParts(dir, note(start));
      commit('the files per section');
      for (const ref of [before, noted]) {
        const same = run('--base-ref', ref);
        assert.equal(same.status, 0, same.stdout + same.stderr);
      }
      writeParts(dir, note(replaced(start, PARTIAL, PARTIAL.replace("'partial'", "'planned'"))));
      commit('flip back');
      const back = run('--base-ref', before);
      assert.equal(back.status, 1, back.stdout + back.stderr);
      assert.match(back.stdout, /test_fixture_a/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
