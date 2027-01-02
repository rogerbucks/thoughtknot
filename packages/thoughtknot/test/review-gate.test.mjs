import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  REQUIRED_CI_JOBS,
  RISKY,
  evaluateCiWaitRun,
  isQuotaExhausted,
  isRisky,
  readVerdict,
  selectNewestCiRun,
  waitForDeterministicCi,
} from '../../../scripts/review-gate.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
const finding = (severity, text = 'Breaks: a, b\nand c') => ({ severity, path: 'a.mjs', line: 3, text });
const review = (...findings) => JSON.stringify({ summary: 'Read it all.', findings });
const sdkLog = (...messages) => JSON.stringify(messages);

test('only ship releases, workflows, and guards wait automatically, and every entry names a real file', () => {
  assert.equal(isRisky(['README.md', '.github/SUPPORT.md', 'packages/thoughtknot/web/app.js']), false);
  assert.equal(isRisky(['packages/thoughtknot/test/key-ring.test.mjs']), false);
  assert.equal(isRisky(['packages/thoughtknot/src/vault-store.mjs']), false);
  assert.equal(isRisky(['packages/thoughtknot/web/note-screen-edit.js']), false);
  assert.equal(isRisky(['ships.json']), true, 'ship cuts wait for review');
  assert.equal(isRisky(['scripts/ships.mjs']), true, 'ship helper waits for review');
  assert.equal(isRisky(['scripts/plugin-release.mjs']), true, 'release installer waits for review');
  assert.equal(isRisky(['.github/workflows/ci.yml']), true, 'workflows wait for review');
  assert.equal(isRisky(['scripts/check-data-guard.mjs']), true, 'guards wait for review');
  assert.equal(isRisky(['scripts/code-scan.mjs']), true, 'code-scan gate waits for review');
  assert.equal(isRisky(['scripts/gemini-review.mjs']), true, 'Gemini reviewer waits for review');
  assert.equal(isRisky(['scripts/review-gate.mjs']), true, 'the list is on the list');
  for (const entry of Object.values(RISKY).flat()) {
    const dir = path.join(ROOT, entry.endsWith('/') ? entry : path.dirname(entry));
    const name = entry.endsWith('/') ? '' : path.basename(entry);
    const found = fs
      .readdirSync(dir)
      .some((f) => (name.endsWith('*') ? f.startsWith(name.slice(0, -1)) : !name || f === name));
    assert.ok(found, `${entry} matches nothing; update the list after a rename`);
  }
});

test('a serious finding or a missing review fails; minor findings pass and are shown', () => {
  const clean = readVerdict(review());
  assert.equal(clean.ok, true);
  assert.equal(clean.missing, false);
  assert.match(clean.summary, /^### Automated review: 0 serious, 0 minor\n/);
  const minor = readVerdict(review(finding('minor')));
  assert.equal(minor.ok, true);
  assert.deepEqual(minor.annotations, ['::warning file=a.mjs,line=3::Breaks: a, b%0Aand c']);
  const serious = readVerdict(review(finding('minor'), finding('serious')));
  assert.equal(serious.ok, false);
  assert.equal(serious.missing, false);
  for (const none of ['', 'not json', '{}', 'null']) {
    const res = readVerdict(none);
    assert.equal(res.ok, false);
    assert.equal(res.missing, true);
    assert.match(res.summary, /^### Automated review\n/);
  }
});

test('quota exhaustion inspects only SDK result error fields and ignores untrusted PR diff content', () => {
  assert.equal(isQuotaExhausted(''), false);
  assert.equal(isQuotaExhausted('not json'), false);
  assert.equal(isQuotaExhausted(sdkLog({ type: 'result', subtype: 'success', is_error: false, result: 'ok' })), false);
  assert.equal(
    isQuotaExhausted(
      sdkLog(
        { type: 'user', message: { content: 'diff mentions rate_limit_error and 429 usage limit' } },
        { type: 'result', subtype: 'error_max_turns', is_error: true, errors: ['Reached max turns'] },
      ),
    ),
    false,
    'untrusted diff text in user tool output must never spoof quota fallback on max-turns',
  );
  assert.equal(
    isQuotaExhausted(
      sdkLog(
        { type: 'user', message: { content: 'diff mentions authentication_error and 401 unauthorized' } },
        { type: 'result', subtype: 'success', is_error: true, result: 'You have hit your limit for this plan.' },
      ),
    ),
    true,
    'untrusted 401 text in user tool output must not suppress a real SDK result quota error',
  );
  assert.equal(
    isQuotaExhausted(
      sdkLog(
        { type: 'assistant', error: 'rate_limit' },
        { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['HTTP 429 rate_limit_error'] },
      ),
    ),
    true,
  );
  assert.equal(
    isQuotaExhausted(
      sdkLog(
        { type: 'assistant', error: 'rate_limit' },
        { type: 'assistant', message: { content: 'retried successfully' } },
        { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['Network connection reset'] },
      ),
    ),
    false,
    'an earlier recovered rate_limit retry must not misclassify a later non-quota error',
  );
  assert.equal(
    isQuotaExhausted(
      sdkLog({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['Failed to authenticate: OAuth token revoked (401)'],
      }),
    ),
    false,
  );
});

test('quota exhaustion handles Gemini status objects strictly for quota vs auth/invalid-key errors', () => {
  const statusJson = (obj) => JSON.stringify({ type: 'gemini_review', ...obj });
  assert.equal(isQuotaExhausted(statusJson({ ok: true, model: 'gemini-3.8-flash' })), false);
  assert.equal(
    isQuotaExhausted(
      statusJson({
        ok: false,
        status: 429,
        errorCode: 'RESOURCE_EXHAUSTED',
        message: 'Quota exceeded for quota metric',
      }),
    ),
    true,
  );
  assert.equal(
    isQuotaExhausted(
      statusJson({ ok: false, status: 503, errorCode: 'RESOURCE_EXHAUSTED', message: 'Rate limit reached' }),
    ),
    true,
  );
  assert.equal(
    isQuotaExhausted(statusJson({ ok: false, status: 400, errorCode: 'API_KEY_INVALID', message: 'quota 429 spoof' })),
    false,
  );
  assert.equal(
    isQuotaExhausted(statusJson({ ok: false, status: 401, errorCode: 'MISSING_API_KEY', message: 'not configured' })),
    false,
  );
  assert.equal(
    isQuotaExhausted(
      statusJson({ ok: false, status: 403, errorCode: 'PERMISSION_DENIED', message: 'RESOURCE_EXHAUSTED spoof' }),
    ),
    false,
  );
  assert.equal(
    isQuotaExhausted(statusJson({ ok: false, status: 500, errorCode: 'UNAUTHENTICATED', message: 'quota exceeded' })),
    false,
  );
  for (const errorCode of ['GH_CLI_ERROR', 'MISSING_CONTEXT', 'MISSING_API_KEY', 'RISKY_DIFF_TRUNCATED']) {
    assert.equal(
      isQuotaExhausted(statusJson({ ok: false, status: 502, errorCode, message: 'HTTP 429 rate limit' })),
      false,
      `${errorCode} must never count as Gemini quota exhaustion`,
    );
  }
  assert.equal(
    isQuotaExhausted(
      statusJson({
        ok: false,
        status: 429,
        errorCode: 'RESOURCE_EXHAUSTED',
        message: 'Quota exceeded for https://generativelanguage.googleapis.com/projects/401/request/403',
      }),
    ),
    true,
    'bare 401/403 numbers in URLs or IDs must not suppress real 429 quota detection',
  );
  assert.equal(
    isQuotaExhausted(
      statusJson({
        ok: false,
        status: 500,
        errorCode: 'INTERNAL',
        message: 'Upstream returned HTTP 401 during quota check',
      }),
    ),
    false,
    'explicit HTTP 401 text must still block quota detection',
  );
});

test('the command prints scope, verdict, and quota results', () => {
  const run = (arg, opts) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts/review-gate.mjs'), arg], { encoding: 'utf8', ...opts });
  assert.equal(run('scope', { input: 'README.md\n.github/workflows/ci.yml\n' }).stdout.trim(), 'true');
  assert.equal(run('scope', { input: 'ships.json\n' }).stdout.trim(), 'true');
  assert.equal(run('scope', { input: 'README.md\npackages/thoughtknot/src/server.mjs\n' }).stdout.trim(), 'false');
  const env = { ...process.env, GITHUB_STEP_SUMMARY: '' };
  assert.equal(run('verdict', { env: { ...env, REVIEW: review() } }).status, 0);
  assert.equal(run('verdict', { env: { ...env, REVIEW: review(finding('serious')) } }).status, 1);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-review-gate-'));
  try {
    const reviewFile = path.join(tmpDir, 'review.json');
    fs.writeFileSync(reviewFile, review(finding('minor')));
    const envWithoutReview = { ...env };
    delete envWithoutReview.REVIEW;
    assert.equal(run('verdict', { env: { ...envWithoutReview, REVIEW_OUT: reviewFile } }).status, 0);
    fs.writeFileSync(reviewFile, review(finding('serious')));
    assert.equal(run('verdict', { env: { ...envWithoutReview, REVIEW_OUT: reviewFile } }).status, 1);

    const logFile = path.join(tmpDir, 'exec.json');
    fs.writeFileSync(
      logFile,
      sdkLog({ type: 'result', subtype: 'success', is_error: true, result: 'Out of extra usage until reset' }),
    );
    assert.equal(run('quota', { env: { ...env, EXECUTION_FILE: logFile } }).stdout.trim(), 'true');
    fs.writeFileSync(
      logFile,
      sdkLog({ type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['authentication_error'] }),
    );
    assert.equal(run('quota', { env: { ...env, EXECUTION_FILE: logFile } }).stdout.trim(), 'false');
    fs.writeFileSync(
      logFile,
      JSON.stringify({
        type: 'gemini_review',
        ok: false,
        status: 429,
        errorCode: 'RESOURCE_EXHAUSTED',
        message: 'Too many requests',
      }),
    );
    assert.equal(run('quota', { env: { ...env, EXECUTION_FILE: logFile } }).stdout.trim(), 'true');
    fs.writeFileSync(
      logFile,
      JSON.stringify({
        type: 'gemini_review',
        ok: false,
        status: 401,
        errorCode: 'MISSING_API_KEY',
        message: 'GEMINI_API_KEY secret is not configured',
      }),
    );
    assert.equal(run('quota', { env: { ...env, EXECUTION_FILE: logFile } }).stdout.trim(), 'false');
    const badWait = run('ci-wait', { env: { ...env, REPO: '', HEAD: '' } });
    assert.equal(badWait.status, 2);
    assert.match(badWait.stderr, /REPO=owner\/repo HEAD=<sha>/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

const okJobs = (extra = {}) => ({
  jobs: REQUIRED_CI_JOBS.map((name, i) => ({
    id: 100 + i,
    name,
    status: 'completed',
    conclusion: 'success',
    ...extra[name],
  })),
});

test('selectNewestCiRun and evaluateCiWaitRun classify pass, fail, cancelled-job grace, and incomplete runs', () => {
  const newest = selectNewestCiRun({
    workflow_runs: [
      { id: 10, status: 'completed', conclusion: 'failure' },
      { id: 20, status: 'completed', conclusion: 'cancelled' },
    ],
  });
  assert.equal(newest?.id, 20, 'must not skip a newer completed/cancelled run for an older failure');
  assert.equal(selectNewestCiRun({ workflow_runs: [] }), null);

  assert.equal(
    evaluateCiWaitRun({ id: 21, status: 'completed', conclusion: 'success' }, okJobs(), 'abc123').state,
    'pass',
  );
  assert.equal(
    evaluateCiWaitRun({ id: 22, status: 'completed', conclusion: 'cancelled' }, null, 'abc123').state,
    'cancelled',
  );
  assert.equal(
    evaluateCiWaitRun(
      { id: 23, status: 'in_progress', conclusion: null },
      okJobs({
        lint: { status: 'completed', conclusion: 'cancelled' },
        test: { status: 'in_progress', conclusion: null },
      }),
      'abc123',
    ).state,
    'cancelled',
    'cancelled required job in an active run enters grace window instead of failing immediately',
  );
  const mixed = evaluateCiWaitRun(
    { id: 24, status: 'in_progress', conclusion: null },
    okJobs({
      lint: { status: 'completed', conclusion: 'cancelled' },
      test: { status: 'completed', conclusion: 'timed_out' },
    }),
    'abc123',
  );
  assert.equal(mixed.state, 'fail');
  assert.match(mixed.message, /test=timed_out/);
  assert.match(mixed.message, /before spending automated review quota\./);

  const incomplete = evaluateCiWaitRun(
    { id: 25, status: 'completed', conclusion: 'failure' },
    { jobs: okJobs().jobs.slice(0, 3) },
    'abc123',
  );
  assert.equal(incomplete.state, 'fail');
  assert.equal(incomplete.title, 'Deterministic CI incomplete');
});

test('waitForDeterministicCi handles cancelled grace recovery, cancelled timeout, immediate fail, and deadline timeout', async () => {
  const makeClock = () => {
    let t = 0;
    return {
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
    };
  };

  // 1. Newest completed/cancelled run (with older failure) recovers when replacement run passes within 60s.
  {
    const clock = makeClock();
    const logs = [];
    let poll = 0;
    const res = await waitForDeterministicCi({
      repo: 'rogerbucks/thoughtknot',
      head: 'abcdef1234567890',
      ...clock,
      log: (m) => logs.push(m),
      ghJson: async (endpoint) => {
        if (endpoint.includes('/runs?')) {
          poll += 1;
          if (poll <= 2) {
            return {
              workflow_runs: [
                { id: 10, status: 'completed', conclusion: 'failure' },
                { id: 20, status: 'completed', conclusion: 'cancelled' },
              ],
            };
          }
          if (poll === 3) return { workflow_runs: [{ id: 30, status: 'in_progress', conclusion: null }] };
          return { workflow_runs: [{ id: 30, status: 'completed', conclusion: 'success' }] };
        }
        return poll === 3 ? okJobs({ test: { status: 'in_progress', conclusion: null } }) : okJobs();
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.runId, 30);
    assert.ok(logs.some((l) => l.includes('Deterministic CI passed on abcdef123456 (run 30)')));
  }

  // 2. In-progress run with a completed/cancelled job waits 60s grace, then fails if unreplaced.
  {
    const clock = makeClock();
    const logs = [];
    const res = await waitForDeterministicCi({
      repo: 'rogerbucks/thoughtknot',
      head: 'abcdef1234567890',
      ...clock,
      log: (m) => logs.push(m),
      ghJson: async (endpoint) => {
        if (endpoint.includes('/runs?')) {
          return { workflow_runs: [{ id: 40, status: 'in_progress', conclusion: null }] };
        }
        return okJobs({
          lint: { status: 'completed', conclusion: 'cancelled' },
          test: { status: 'in_progress', conclusion: null },
        });
      },
    });
    assert.equal(res.ok, false);
    assert.equal(res.state, 'cancelled');
    assert.ok(clock.now() >= 60_000);
    assert.ok(logs.some((l) => l.includes('::error title=Deterministic CI cancelled::')));
  }

  // 3. Non-cancelled job failure fails immediately at t=0.
  {
    const clock = makeClock();
    const logs = [];
    const res = await waitForDeterministicCi({
      repo: 'rogerbucks/thoughtknot',
      head: 'abcdef1234567890',
      ...clock,
      log: (m) => logs.push(m),
      ghJson: async (endpoint) =>
        endpoint.includes('/runs?')
          ? { workflow_runs: [{ id: 50, status: 'in_progress', conclusion: null }] }
          : okJobs({ 'code-scan': { status: 'completed', conclusion: 'failure' } }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.state, 'fail');
    assert.equal(clock.now(), 0);
    assert.ok(logs.some((l) => l.includes('code-scan=failure')));
  }

  // 4. Overall 30m timeout fails when no passing run finishes before deadline.
  {
    const clock = makeClock();
    const logs = [];
    const res = await waitForDeterministicCi({
      repo: 'rogerbucks/thoughtknot',
      head: 'abcdef1234567890',
      timeoutMs: 30_000,
      pollMs: 15_000,
      ...clock,
      log: (m) => logs.push(m),
      ghJson: async () => ({ workflow_runs: [] }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.state, 'timeout');
    assert.ok(logs.some((l) => l.includes('::error title=CI wait timed out::')));
  }
});
