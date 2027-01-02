import assert from 'node:assert/strict';
import test from 'node:test';
import { isDocsOnlyDiff, parsePushReadyArgs, parseReviewVerdict, runPushReady } from '../../../scripts/push-ready.mjs';

const res = (status = 0, stdout = '', stderr = '', error = undefined) => ({ status, stdout, stderr, error });

test('docs-only and verdict helpers fail closed on non-markdown or BLOCK verdicts', () => {
  assert.equal(isDocsOnlyDiff(['README.md', 'docs/agents/ROLES.md']), true);
  assert.equal(isDocsOnlyDiff([]), false);
  assert.equal(isDocsOnlyDiff(['README.md', 'ships.json']), false);

  assert.equal(parseReviewVerdict('`Verdict: PASS`\nClean diff.'), 'PASS');
  assert.equal(parseReviewVerdict('**Verdict: BLOCK**\n- bug'), 'BLOCK');
  assert.equal(parseReviewVerdict('Verdict: PASS\nVerdict: BLOCK'), 'BLOCK');
  assert.equal(parseReviewVerdict('Looks okay to me'), 'MISSING');
});

test('push-ready refuses main, inspects renamed source paths, and blocks push on BLOCK', () => {
  const opts = parsePushReadyArgs([]);
  const onMain = runPushReady(opts, {
    runner: () => res(0, 'main\n'),
  });
  assert.equal(onMain.code, 1);
  assert.equal(onMain.report.step, 'branch');

  const calls = [];
  const blocked = runPushReady(opts, {
    runner: (cmd, args) => {
      calls.push([cmd, ...args]);
      if (cmd === 'git' && args[0] === 'rev-parse') return res(0, 'sara/review-gate\n');
      if (cmd === process.execPath) return res(0);
      if (cmd === 'git' && args[0] === 'diff' && args[1] === '--name-status')
        return res(0, 'R100\tscripts/review-gate.mjs\tdocs/notes.md\n');
      if (cmd === 'git' && args[0] === 'diff') return res(0, 'diff --git a/scripts/review-gate.mjs b/docs/notes.md\n');
      if (cmd === 'agy') return res(0, 'Verdict: BLOCK\n- serious issue');
      throw new Error(`unexpected call: ${cmd} ${args.join(' ')}`);
    },
  });
  assert.equal(blocked.code, 1);
  assert.equal(blocked.report.step, 'review');
  assert.equal(blocked.report.verdict, 'BLOCK');
  assert.equal(
    calls.some((c) => c[0] === 'git' && c[1] === 'push'),
    false,
  );
});

test('push-ready pushes and marks a draft PR ready once checks and local AI review pass', () => {
  const opts = parsePushReadyArgs([]);
  const calls = [];
  const ok = runPushReady(opts, {
    runner: (cmd, args) => {
      calls.push([cmd, ...args]);
      if (cmd === 'git' && args[0] === 'rev-parse') return res(0, 'sara/review-gate\n');
      if (cmd === process.execPath) return res(0);
      if (cmd === 'git' && args[0] === 'diff' && args[1] === '--name-status')
        return res(0, 'M\tscripts/review-gate.mjs\n');
      if (cmd === 'git' && args[0] === 'diff')
        return res(0, 'diff --git a/scripts/review-gate.mjs b/scripts/review-gate.mjs\n');
      if (cmd === 'agy') return res(0, '`Verdict: PASS`\nNo blocking findings.');
      if (cmd === 'git' && args[0] === 'push') return res(0);
      if (cmd === 'gh' && args[1] === 'view') return res(0, JSON.stringify({ number: 4012, isDraft: true }));
      if (cmd === 'gh' && args[1] === 'ready') return res(0);
      throw new Error(`unexpected call: ${cmd} ${args.join(' ')}`);
    },
  });
  assert.equal(ok.code, 0);
  assert.equal(ok.report.review, 'passed');
  assert.equal(ok.report.pr, 'marked-ready (#4012)');
  assert.equal(
    calls.some((c) => c[0] === 'gh' && c[2] === 'ready'),
    true,
  );
});

test('push-ready handles no-open-pr vs real gh pr view errors', () => {
  const opts = parsePushReadyArgs([]);
  const baseRunner = (viewResult) => (cmd, args) => {
    if (cmd === 'git' && args[0] === 'rev-parse') return res(0, 'sara/review-gate\n');
    if (cmd === process.execPath) return res(0);
    if (cmd === 'git' && args[0] === 'diff' && args[1] === '--name-status')
      return res(0, 'M\tdocs/agents/HANDBOOK.md\n');
    if (cmd === 'git' && args[0] === 'push') return res(0);
    if (cmd === 'gh' && args[1] === 'view') return viewResult;
    throw new Error(`unexpected call: ${cmd} ${args.join(' ')}`);
  };

  const noPr = runPushReady(opts, {
    runner: baseRunner(res(1, '', 'no pull requests found for branch "sara/review-gate"')),
  });
  assert.equal(noPr.code, 0);
  assert.equal(noPr.report.pr, 'no-open-pr');

  const noOpenPr = runPushReady(opts, {
    runner: baseRunner(res(1, '', 'no open pull requests found for branch "sara/review-gate"')),
  });
  assert.equal(noOpenPr.code, 0);
  assert.equal(noOpenPr.report.pr, 'no-open-pr');

  const authErr = runPushReady(opts, {
    runner: baseRunner(res(1, '', 'gh: To use GitHub CLI, please run gh auth login')),
  });
  assert.equal(authErr.code, 1);
  assert.equal(authErr.report.step, 'ready');
  assert.match(authErr.report.summary, /gh pr view failed/);

  const enoent = runPushReady(opts, {
    runner: baseRunner(res(null, '', '', Object.assign(new Error('spawnSync gh ENOENT'), { code: 'ENOENT' }))),
  });
  assert.equal(enoent.code, 1);
  assert.equal(enoent.report.step, 'ready');
  assert.match(enoent.report.summary, /ENOENT/);

  const badJson = runPushReady(opts, {
    runner: baseRunner(res(0, 'not-json{')),
  });
  assert.equal(badJson.code, 1);
  assert.equal(badJson.report.status, 'FAIL');
  assert.equal(badJson.report.step, 'ready');
  assert.match(badJson.report.summary, /invalid JSON/);
});
