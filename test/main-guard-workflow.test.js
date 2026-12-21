// The workflow that checks main after each merge and holds auto-merge while main is red. A merge the bot makes with
// the workflow token starts no workflow, so nothing tested main after it. This starts CI on any untested main commit.
// While CI on main fails, it turns auto-merge off on each waiting pull request, except one labelled fixes-main.
// It keeps ci_runs_what_changed true after a bot merge: main must run everything, and now it does.
// Once main passes again, it turns auto-merge back on. Read as text, by indentation, as policy.test.js reads the others.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { block, exists, jobs, permissionValues, read, runCommands, usesRefs } from './repository/repo.js';

const GUARD = '.github/workflows/main-guard.yml';

describe('the workflow that checks main after each merge and holds auto-merge while main is red', () => {
  const text = exists(GUARD) ? read(GUARD) : '';
  const lines = text.split('\n');

  test('runs every ten minutes and by hand, never on a pull request’s own event', () => {
    const on = block(lines, 'on', 0)?.join('\n') ?? '';
    assert.match(on, /cron: '\*\/10 \* \* \* \*'/);
    assert.match(on, /workflow_dispatch:/);
    assert.doesNotMatch(on, /pull_request/);
  });

  test('runs one at a time, and never cancels a run', () => {
    const group = block(lines, 'concurrency', 0)?.join('\n') ?? '';
    assert.match(group, /group: main-guard/);
    assert.match(group, /cancel-in-progress: false/);
  });

  test('may start workflows and turn auto-merge off and on, and checks out no code', () => {
    assert.deepEqual(permissionValues(block(lines, 'permissions', 0) ?? []), ['read']);
    assert.deepEqual(Object.keys(jobs(text)), ['guard']);
    const given = (block(jobs(text).guard, 'permissions', 4) ?? []).slice(1).map((l) => l.trim());
    assert.deepEqual([...given].sort(), ['actions: write', 'contents: write', 'pull-requests: write']);
    assert.deepEqual(usesRefs(text), []);
  });

  test('starts CI on main when main’s commit has no CI run of its own', () => {
    const run = runCommands(text).join('\n');
    assert.match(run, /actions\/workflows\/ci\.yml\/runs\?head_sha=\$sha/);
    assert.match(run, /gh workflow run ci\.yml --repo "\$REPO" --ref main/);
    assert.doesNotMatch(run, /\$\{\{/);
  });

  test('measures the new run from the commit CI last ran on, so a merge between two runs is still checked', () => {
    const run = runCommands(text).join('\n');
    assert.match(run, /tested=\$\(gh api "repos\/\$REPO\/actions\/workflows\/ci\.yml\/runs\?branch=main&per_page=30"/);
    assert.match(run, /\.event == "push" or \.event == "workflow_dispatch"\)\]\[0\]\.head_sha/);
    assert.match(run, /gh workflow run ci\.yml --repo "\$REPO" --ref main -f base="\$tested"/);
  });

  test('reads main’s state from its newest finished CI run that passed or failed', () => {
    const run = runCommands(text).join('\n');
    assert.match(run, /ci\.yml\/runs\?branch=main&status=completed/);
    assert.match(run, /\.event == "push" or \.event == "workflow_dispatch"/);
    assert.match(run, /\.conclusion == "success" or \.conclusion == "failure"/);
  });

  test('while main is red, holds each auto-merge pull request but one that fixes main, and says so by a label', () => {
    const run = runCommands(text).join('\n');
    assert.match(run, /"\$state" = failure/);
    assert.match(run, /select\(\.auto_merge != null\)/);
    assert.match(run, /fixes-main/);
    assert.match(run, /gh pr merge "\$n" --repo "\$REPO" --disable-auto/);
    assert.match(run, /labels\[\]=held-main-red/);
    // a pull request's conversation is locked, so a comment would fail on every one
    assert.doesNotMatch(run, /issues\/\$n\/comments/);
  });

  test('once main passes, turns auto-merge back on for each held pull request, as a merge commit', () => {
    const run = runCommands(text).join('\n');
    assert.match(run, /"\$state" = success/);
    assert.match(run, /labels=held-main-red/);
    assert.match(run, /gh pr merge "\$n" --repo "\$REPO" --auto --merge/);
    assert.match(run, /-X DELETE "repos\/\$REPO\/issues\/\$n\/labels\/held-main-red"/);
    assert.doesNotMatch(run, /--squash|--rebase|--admin/);
    assert.doesNotMatch(run, /update-branch/, 'a push with the workflow token starts no check');
  });

  test('a held pull request that went green while held is merged at once, as auto-merge refuses a clean one', () => {
    const run = runCommands(text).join('\n');
    const release = run.split('\n').find((l) => /--auto --merge/.test(l)) ?? '';
    assert.match(release, /--auto --merge \|\| gh pr merge "\$n" --repo "\$REPO" --merge \|\|/);
    assert.doesNotMatch(release, /--admin/);
  });

  test('one pull request that fails to hold or release does not stop the others', () => {
    const run = runCommands(text).join('\n');
    const perPr = run.split('\n').filter((l) => /\$n\b/.test(l) && /\bgh (pr|api)\b/.test(l) && !/^\s*for /.test(l));
    assert.ok(perPr.length >= 6, 'the hold and release loops call gh for each pull request');
    for (const line of perPr) assert.match(line, /\|\| (\{ )?echo "could not/, line.trim());
    assert.match(
      run,
      /--auto --merge \|\| gh pr merge "\$n" --repo "\$REPO" --merge \|\| \{ echo "could not release #\$n"; continue; \}/,
      'the label stays for a retry',
    );
  });
});

describe('CI started by hand', () => {
  const text = read('.github/workflows/ci.yml');

  test('can be started by hand, so the guard can test main after a bot merge', () => {
    const on = text.slice(text.indexOf('\non:\n'), text.search(/\n(permissions|concurrency|jobs):/));
    assert.match(on, /\n {2}workflow_dispatch:\n/);
  });

  test('runs as a push to main does: only what the merge reached, unless asked to run everything', () => {
    const asPush =
      /EVENT: \$\{\{ github\.event_name == 'workflow_dispatch' && !inputs\.whole && 'push' \|\| github\.event_name \}\}/;
    assert.match(text, asPush, 'the plan reads a run by hand as a push, and one with whole as a run of everything');
    assert.match(text, /\n {6}whole:\n {8}description: [^\n]+\n {8}type: boolean\n {8}default: false\n/);
    assert.match(text, /if: \$\{\{ !cancelled\(\) && needs\.plan\.outputs\.coverage != 'true' \}\}/);
    assert.doesNotMatch(text, /"\$EVENT" = push/, 'the test check reads a merge as it reads a pull request');
  });

  test('a run of everything is in its own group, so a later run of the same commit never cancels it', () => {
    assert.match(
      text,
      /group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.sha \}\}\$\{\{ inputs\.whole && '-whole' \|\| '' \}\}/,
    );
  });

  test('a merge measures coverage and the Swift library only where it changed them; a run of everything always does', () => {
    const merge =
      "BASE: ${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event_name == 'push' && github.event.before || github.event_name == 'workflow_dispatch' && !inputs.whole && (inputs.base || 'HEAD~1') || '' }}";
    assert.equal(text.split(merge).length - 1, 4, 'the plan, the coverage shards, the coverage gate and Swift');
  });

  test('a run the guard starts measures the plan and the history scan from the commit CI last ran on', () => {
    assert.match(text, /\n {6}base:\n {8}description: [^\n]+\n {8}type: string\n {8}default: ''\n/);
    assert.match(
      text,
      /github\.event\.before \|\| inputs\.base \|\| 'HEAD~1' \}\}\n {8}run: node scripts\/ci-plan\.mjs/,
    );
    assert.match(text, /BEFORE: \$\{\{ github\.event\.before \|\| inputs\.base \|\| 'HEAD~1' \}\}/);
  });

  test('a run by hand has no push before it, so each step that compares with it uses the commit before main', () => {
    const before = text.match(/github\.event\.before[^}]*\}\}/g) ?? [];
    assert.ok(before.length >= 3, 'the lint baseline, the tests-first replay and the fresh clone');
    for (const use of before) assert.match(use, /'HEAD~1'/, use);
  });
});
