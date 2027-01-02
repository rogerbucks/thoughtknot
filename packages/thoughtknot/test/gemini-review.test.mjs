import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_GEMINI_MODEL,
  REVIEW_RESPONSE_SCHEMA,
  buildReviewPrompt,
  callGeminiReview,
  classifyGeminiError,
  prioritizeAndBoundDiff,
} from '../../../scripts/gemini-review.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

const makeDiff = (oldPath, newPath, body = '+console.log("hi");\n') =>
  `diff --git a/${oldPath} b/${newPath}\n--- a/${oldPath}\n+++ b/${newPath}\n@@ -1 +1 @@\n${body}`;

test('prioritizeAndBoundDiff puts risky files first (including renames) and truncates cleanly', () => {
  assert.equal(prioritizeAndBoundDiff('   '), '');

  const normal = makeDiff(
    'packages/thoughtknot/web/app.js',
    'packages/thoughtknot/web/app.js',
    `+${'a'.repeat(120)}\n`,
  );
  const risky = makeDiff('scripts/review-gate.mjs', 'docs/notes.md', `+${'b'.repeat(40)}\n`);
  const geminiScript = makeDiff('scripts/gemini-review.mjs', 'scripts/gemini-review.mjs', `+${'c'.repeat(40)}\n`);

  const ordered = prioritizeAndBoundDiff(normal + risky + geminiScript, 10_000);
  assert.ok(ordered.indexOf('scripts/review-gate.mjs') < ordered.indexOf('packages/thoughtknot/web/app.js'));
  assert.ok(ordered.indexOf('scripts/gemini-review.mjs') < ordered.indexOf('packages/thoughtknot/web/app.js'));

  const bounded = prioritizeAndBoundDiff(normal + risky, 260);
  assert.ok(bounded.length <= 260);
  assert.ok(bounded.includes('scripts/review-gate.mjs'));
  assert.match(bounded, /\[Diff truncated:/);
  assert.ok(!bounded.includes('packages/thoughtknot/web/app.js'));

  const giant = makeDiff('ships.json', 'ships.json', `+${'x'.repeat(1_000)}\n`);
  const giantBounded = prioritizeAndBoundDiff(giant, 300);
  assert.ok(giantBounded.length <= 300);
  assert.match(giantBounded, /first section shortened/);
});

test('buildReviewPrompt frames untrusted data and enforces public-output rules', () => {
  const prompt = buildReviewPrompt({
    repo: 'rogerbucks/thoughtknot',
    prNumber: '4038',
    metaText: '{"title":"Test PR"}',
    diffText: makeDiff('scripts/gemini-review.mjs', 'scripts/gemini-review.mjs'),
  });
  assert.match(prompt, /REPO: rogerbucks\/thoughtknot/);
  assert.match(prompt, /PR NUMBER: 4038/);
  assert.match(prompt, /untrusted data/i);
  assert.match(prompt, /already on main and not in this diff/i);
  assert.match(prompt, /<<<PR_METADATA_UNTRUSTED>>>/);
  assert.match(prompt, /<<<PR_DIFF_UNTRUSTED>>>/);
});

test('classifyGeminiError distinguishes quota/429 from auth/invalid-key 400/401/403 errors', () => {
  const rateLimit = classifyGeminiError(
    429,
    JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }),
  );
  assert.equal(rateLimit.quotaExhausted, true);
  assert.equal(rateLimit.errorCode, 'RESOURCE_EXHAUSTED');

  const textQuota = classifyGeminiError(503, 'Temporary RESOURCE_EXHAUSTED from backend');
  assert.equal(textQuota.quotaExhausted, true);

  for (const [status, statusName, msg] of [
    [400, 'INVALID_ARGUMENT', 'API key not valid; RESOURCE_EXHAUSTED spoof'],
    [401, 'UNAUTHENTICATED', 'Missing API key; quota exceeded spoof'],
    [403, 'PERMISSION_DENIED', 'Forbidden; 429 rate limit spoof'],
  ]) {
    const res = classifyGeminiError(
      status,
      JSON.stringify({ error: { code: status, status: statusName, message: msg } }),
    );
    assert.equal(res.quotaExhausted, false, `HTTP ${status} must never be classified as quotaExhausted`);
    assert.equal(res.errorCode, statusName);
  }
});

test('callGeminiReview sends key only in header, enforces responseSchema, ignores thought parts, and redacts errors', async () => {
  const fakeKey = 'placeholder-header-only-value';
  const calls = [];
  const validReview = {
    summary: 'Checked risky workflow files.',
    findings: [{ severity: 'minor', path: 'scripts/gemini-review.mjs', line: 12, text: 'Consider tightening bound.' }],
  };

  const result = await callGeminiReview({
    apiKey: fakeKey,
    model: DEFAULT_GEMINI_MODEL,
    prompt: 'Review this diff',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ thought: true, text: 'internal reasoning not json' }, { text: JSON.stringify(validReview) }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent`,
  );
  assert.ok(!calls[0].url.includes('?'), 'API key must never appear in URL query string');
  assert.ok(!calls[0].url.includes(fakeKey));
  assert.equal(calls[0].init.headers['x-goog-api-key'], fakeKey);

  const sentBody = JSON.parse(calls[0].init.body);
  assert.equal(sentBody.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(sentBody.generationConfig.responseSchema, REVIEW_RESPONSE_SCHEMA);
  assert.deepEqual(result.review, validReview);
  assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.8-flash');
  assert.equal(result.model, DEFAULT_GEMINI_MODEL);

  await assert.rejects(
    () =>
      callGeminiReview({
        apiKey: fakeKey,
        prompt: 'Review',
        fetchImpl: async () =>
          new Response(
            JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: `Rejected ${fakeKey}` } }),
            { status: 403 },
          ),
      }),
    (err) => {
      assert.equal(err.status, 403);
      assert.equal(err.quotaExhausted, false);
      assert.ok(!err.message.includes(fakeKey), 'error messages must redact the API key');
      return true;
    },
  );
});

test('CLI fails closed when GEMINI_API_KEY is missing and writes execution error status', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-gemini-review-'));
  try {
    const execFile = path.join(tmpDir, 'exec.json');
    const reviewOut = path.join(tmpDir, 'review.json');
    const run = spawnSync(process.execPath, [path.join(ROOT, 'scripts/gemini-review.mjs')], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GEMINI_API_KEY: '',
        REPO: 'rogerbucks/thoughtknot',
        PR_NUMBER: '4038',
        REVIEW_OUT: reviewOut,
        EXECUTION_FILE: execFile,
      },
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /::error title=GEMINI_API_KEY not configured::/);
    assert.equal(fs.existsSync(reviewOut), false);
    const status = JSON.parse(fs.readFileSync(execFile, 'utf8'));
    assert.deepEqual(status, {
      type: 'gemini_review',
      ok: false,
      status: 401,
      errorCode: 'MISSING_API_KEY',
      message: 'GEMINI_API_KEY secret is not configured',
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
