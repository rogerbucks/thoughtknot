// The workflow that puts an issue labelled idea on the requirements board, in Backlog (ES§41, ideas_on_board).
// It is read as text, by indentation, as policy.test.js reads the others. Its one step's script is then run with bash
// against a stand-in gh that records each call in a temp file, so no network is touched.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { block, exists, jobs, permissionValues, read, runCommands, usesRefs } from './repository/repo.js';

const IDEA = '.github/workflows/idea-to-board.yml';
const text = exists(IDEA) ? read(IDEA) : '';
const lines = text.split('\n');
const script = runCommands(text)[0] ?? '';

// A stand-in gh: it logs each call on one line, then answers by what the call is, or fails when told to.
const FAKE_GH = `#!/bin/bash
printf '%s\\n' "$*" | tr '\\n' ' ' >> "$FAKE_LOG"
printf '\\n' >> "$FAKE_LOG"
[ "$FAKE_MODE" = fail ] && exit 1
case "$*" in
  *projectsV2*) printf '%s' "$FAKE_PROJECT" ;;
  *addProjectV2ItemById*) printf 'ITEM1' ;;
esac
exit 0
`;

const project = (names) =>
  JSON.stringify({
    id: 'PROJ1',
    title: 'ThoughtKnot requirements',
    field: { id: 'FIELD1', options: names.map((name) => ({ id: `opt-${name}`, name })) },
  });

let dir;
let runs = 0;
before(() => {
  dir = mkdtempSync(join(tmpdir(), 'idea-board-'));
  writeFileSync(join(dir, 'gh'), FAKE_GH);
  chmodSync(join(dir, 'gh'), 0o755);
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Runs the step's script with bash, and gives its exit code, its output and each gh call it made. */
function runStep({ token = 'tok', mode = 'ok', options = ['Backlog', 'Todo'] } = {}) {
  const log = join(dir, `calls-${++runs}.log`);
  writeFileSync(log, '');
  const env = {
    PATH: `${dir}:${process.env.PATH}`,
    GH_TOKEN: token,
    ISSUE_NODE_ID: 'ISSUE_NODE',
    OWNER: 'rogerbucks',
    TITLE: 'ThoughtKnot requirements',
    FAKE_LOG: log,
    FAKE_MODE: mode,
    FAKE_PROJECT: project(options),
  };
  return new Promise((resolve, reject) => {
    const child = spawn('bash', ['-c', script], { env });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('error', reject);
    // Let the pipes drain on their own turn, then read what gh was asked.
    child.on('close', (code) =>
      setImmediate(() => resolve({ code, out, calls: readFileSync(log, 'utf8').split('\n').filter(Boolean) })),
    );
  });
}

const setCall = (calls) => calls.find((c) => c.includes('updateProjectV2ItemFieldValue'));

describe('the workflow that puts an idea on the board', () => {
  test('runs only when an issue is opened or labelled, and its job only for the idea label', () => {
    // proves: ideas_on_board
    const on = block(lines, 'on', 0)?.join('\n') ?? '';
    assert.match(on, /issues:\s*\n\s*types: \[opened, labeled\]/);
    assert.doesNotMatch(on, /pull_request|push:|schedule|workflow_dispatch/);
    assert.deepEqual(Object.keys(jobs(text)), ['add']);
    assert.match(jobs(text).add.join('\n'), /if: contains\(github\.event\.issue\.labels\.\*\.name, 'idea'\)/);
  });

  test('has no permissions, checks out nothing and uses the project token alone', () => {
    // proves: ideas_on_board
    assert.match(text, /^permissions: \{\}\s*$/m);
    assert.deepEqual(permissionValues(block(lines, 'permissions', 0) ?? ['permissions:']).filter(Boolean), ['{}']);
    assert.doesNotMatch(text, /actions\/checkout/);
    assert.deepEqual(usesRefs(text), [], 'no step uses an action, so none checks out code');
    const secrets = [...text.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
    assert.ok(secrets.length > 0);
    assert.deepEqual([...new Set(secrets)], ['PROJECT_TOKEN']);
    assert.doesNotMatch(text, /GITHUB_TOKEN/);
  });

  test('gives the issue’s values to the script only through env, never inside the script text', () => {
    // proves: ideas_on_board
    assert.equal(runCommands(text).length, 1, 'one step runs a script');
    assert.doesNotMatch(script, /\$\{\{/);
    assert.match(text, /ISSUE_NODE_ID: \$\{\{ github\.event\.issue\.node_id \}\}/);
    assert.match(script, /"\$ISSUE_NODE_ID"/);
  });
});

describe('the step that adds the idea (run with bash)', () => {
  test('with no token warns and exits 0, and asks gh for nothing', async () => {
    // proves: ideas_on_board
    const r = await runStep({ token: '' });
    assert.equal(r.code, 0);
    assert.match(r.out, /::warning::PROJECT_TOKEN is not set/);
    assert.deepEqual(r.calls, []);
  });

  test('with a gh that fails warns and exits 0, and goes no further than reading the board', async () => {
    // proves: ideas_on_board
    const r = await runStep({ mode: 'fail' });
    assert.equal(r.code, 0);
    assert.match(r.out, /::warning::The board could not be read/);
    assert.equal(r.calls.length, 1);
    assert.equal(setCall(r.calls), undefined);
  });

  test('with a board that has neither Backlog nor Todo warns and exits 0, with the idea added and no status set', async () => {
    // proves: ideas_on_board
    const r = await runStep({ options: ['In progress', 'Done'] });
    assert.equal(r.code, 0);
    assert.match(r.out, /::warning::The board has no Status option named Backlog or Todo/);
    assert.ok(r.calls.some((c) => c.includes('addProjectV2ItemById') && c.includes('c=ISSUE_NODE')));
    assert.equal(setCall(r.calls), undefined);
  });

  test('picks Backlog when the board has it beside Todo', async () => {
    // proves: ideas_on_board
    const r = await runStep({ options: ['Todo', 'Backlog', 'Done'] });
    assert.equal(r.code, 0);
    assert.doesNotMatch(r.out, /::warning::/);
    assert.match(r.out, /Added to the board in Backlog\./);
    const set = setCall(r.calls) ?? '';
    assert.match(set, /o=opt-Backlog/);
    assert.match(set, /i=ITEM1/);
    assert.match(set, /f=FIELD1/);
    assert.match(set, /p=PROJ1/);
  });

  test('picks Todo when the board has no Backlog', async () => {
    // proves: ideas_on_board
    const r = await runStep({ options: ['Todo', 'Done'] });
    assert.equal(r.code, 0);
    assert.doesNotMatch(r.out, /::warning::/);
    assert.match(setCall(r.calls) ?? '', /o=opt-Todo/);
  });
});
