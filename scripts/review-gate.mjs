#!/usr/bin/env node
// no-report
// Which pull requests wait for automated review before they merge, and what that review said (#3294, #4011, #4038).
// Automatic GitHub Gemini review is scoped to ship/release cuts, workflows, and repository guards (plus pull requests
// labelled `gemini-review` or legacy `claude-review`). Routine pull requests rely on deterministic CI, CodeQL, local
// pre-ready review, and the ten-reviewer shipping gate in docs/agents/SHIPPING.md.
//
// Usage: node scripts/review-gate.mjs scope    changed paths on stdin; prints true or false
//        node scripts/review-gate.mjs verdict  review JSON in $REVIEW; annotates the pull request, and fails on a
//                                              serious finding or when there is no review to read
//        node scripts/review-gate.mjs quota    execution log path in $EXECUTION_FILE (or JSON on stdin); prints true
//                                              when review failed due to plan/rate quota (never on auth errors)
//        node scripts/review-gate.mjs ci-wait  waits for ci.yml on $REPO/$HEAD to pass (60s grace on cancellation)
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The gated areas. An entry that ends in `/` or `*` matches what starts with it; any other entry is one exact file. */
export const RISKY = {
  'ship releases': ['ships.json', 'scripts/ships.mjs', 'scripts/plugin-release.mjs'],
  'workflows and guards': [
    '.github/',
    'scripts/review-gate.mjs',
    'scripts/gemini-review.mjs',
    'scripts/check-*',
    'scripts/code-scan.mjs',
  ],
};

const matches = (path, entry) => (/[/*]$/.test(entry) ? path.startsWith(entry.replace(/\*$/, '')) : path === entry);

/** Automatic path-based gating ignores Markdown-only changes; `gemini-review` (or legacy `claude-review`) still runs it. */
export function isRisky(paths) {
  const entries = Object.values(RISKY).flat();
  return paths.some((path) => !path.endsWith('.md') && entries.some((entry) => matches(path, entry)));
}

export const AUTH_ERROR_RE =
  /(?:authentication_error|authentication_failed|failed\s+to\s+authenticate|invalid[_\s-]?(?:token|api[_\s-]?key)|api[_\s-]?key[_\s-]?(?:invalid|expired|missing)|missing[_\s-]?api[_\s-]?key|token[_\s-]?(?:expired|revoked)|permission[_\s-]?denied|unauthenticated|unauthorized|(?:http(?:\s+status)?|status(?:\s+code)?|code)[:=\s]*(?:401|403)\b|\((?:401|403)\))/i;
export const QUOTA_ERROR_RE =
  /(?:resource[_\s-]?exhausted|rate[_\s-]?limit|usage[_\s-]?limit|out\s+of\s+extra\s+usage|quota[_\s-]?exceeded|insufficient_quota|credit\s+balance\s+is\s+too\s+low|billing_error|plan\s+limit|session\s+limit|weekly\s+limit|\b429\b|hit\s+your\s+limit)/i;
export const NON_QUOTA_ERROR_CODES = new Set([
  'GH_CLI_ERROR',
  'MISSING_CONTEXT',
  'MISSING_API_KEY',
  'RISKY_DIFF_TRUNCATED',
  'DIFF_TOO_LARGE',
]);

/**
 * Parses either a Gemini review status object (`{ type: 'gemini_review', ok, status, errorCode, message }`) or
 * claude-code-action's `SDKMessage[]` execution log — checking only trusted error fields, never untrusted PR diffs.
 */
export function isQuotaExhausted(rawJson) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawJson ?? ''));
  } catch {
    return false;
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.type === 'gemini_review') {
    if (parsed.ok !== false) return false;
    const status = Number(parsed.status ?? 0);
    if (status === 400 || status === 401 || status === 403) return false;
    if (typeof parsed.errorCode === 'string' && NON_QUOTA_ERROR_CODES.has(parsed.errorCode)) return false;
    const reasons = Array.isArray(parsed.reasons) ? parsed.reasons.filter((v) => typeof v === 'string') : [];
    const errorText = [parsed.errorCode, ...reasons, parsed.message].filter((v) => typeof v === 'string').join('\n');
    if (AUTH_ERROR_RE.test(errorText)) return false;
    return (
      status === 429 ||
      parsed.quotaExhausted === true ||
      reasons.includes('RESOURCE_EXHAUSTED') ||
      QUOTA_ERROR_RE.test(errorText)
    );
  }
  if (!Array.isArray(parsed)) return false;
  const messages = parsed;
  const lastIndex = messages.findLastIndex((m) => m && typeof m === 'object' && m.type === 'result');
  if (lastIndex === -1) return false;
  const last = messages[lastIndex];
  const subtype = String(last.subtype ?? '');
  const isError = Boolean(last.is_error);
  if (subtype === 'error_max_turns' || (subtype === 'success' && !isError)) return false;

  const errorParts = [];
  if (isError && typeof last.result === 'string') errorParts.push(last.result);
  if (typeof last.error === 'string') errorParts.push(last.error);
  if (Array.isArray(last.errors)) {
    for (const item of last.errors) if (typeof item === 'string') errorParts.push(item);
  }
  if (errorParts.length === 0 && lastIndex > 0) {
    const prev = messages[lastIndex - 1];
    if (prev && typeof prev === 'object' && (prev.type === 'assistant' || prev.type === 'system')) {
      if (typeof prev.error === 'string') errorParts.push(prev.error);
    }
  }
  const errorText = errorParts.join('\n');
  if (!errorText) return false;
  return QUOTA_ERROR_RE.test(errorText) && !AUTH_ERROR_RE.test(errorText);
}

const escapeData = (text) => String(text).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (text) => escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

/** Turns the review's JSON into annotations, a summary page and pass or fail. No review counts as a fail. */
export function readVerdict(raw) {
  let review = null;
  try {
    review = JSON.parse(raw);
  } catch {
    // handled below, with a review that has the wrong shape
  }
  if (typeof review?.summary !== 'string' || !Array.isArray(review.findings)) {
    const text = 'The review left no result, so it does not count. Run this job again.';
    return {
      ok: false,
      missing: true,
      summary: `### Automated review\n\n${text}\n`,
      annotations: [`::error::${text}`],
    };
  }
  const serious = review.findings.filter((f) => f.severity === 'serious').length;
  const annotations = review.findings.map((f) => {
    const level = f.severity === 'serious' ? 'error' : 'warning';
    const line = Number.isInteger(f.line) && f.line > 0 ? `,line=${f.line}` : '';
    return `::${level} file=${escapeProperty(f.path)}${line}::${escapeData(f.text)}`;
  });
  const list = review.findings.map((f) => `- **${f.severity}** \`${f.path}:${f.line}\` ${f.text}`).join('\n');
  const summary = `### Automated review: ${serious} serious, ${review.findings.length - serious} minor\n\n${review.summary}\n\n${list}\n`;
  return { ok: serious === 0, missing: false, summary, annotations };
}

export const REQUIRED_CI_JOBS = ['lint', 'test', 'code-scan', 'public-readiness'];

/** Picks the newest `ci.yml` workflow run for `HEAD` (never falling back past a newest cancelled run). */
export function selectNewestCiRun(runsData) {
  const runs = [...(runsData?.workflow_runs ?? [])].sort((a, b) => Number(b?.id ?? 0) - Number(a?.id ?? 0));
  return runs[0] ?? null;
}

/**
 * Evaluates a `ci.yml` workflow run and its jobs for `ci-wait`.
 * Any non-cancelled failure fails immediately; cancelled runs or cancelled required jobs enter the 60s grace window.
 */
export function evaluateCiWaitRun(run, jobsData, head = '') {
  if (!run) return { state: 'pending', runId: null };
  const headShort = String(head || run.head_sha || '').slice(0, 12);
  if (run.status === 'completed' && run.conclusion === 'cancelled') {
    return {
      state: 'cancelled',
      runId: run.id,
      title: 'Deterministic CI cancelled',
      message: `CI run ${run.id} on ${headShort} was cancelled with no replacement run.`,
    };
  }
  if (!jobsData) return { state: 'transient', runId: run.id };

  const latest = new Map();
  for (const job of jobsData.jobs ?? []) {
    const name = job?.name;
    if (!REQUIRED_CI_JOBS.includes(name)) continue;
    const prev = latest.get(name);
    if (!prev || Number(job?.id ?? 0) > Number(prev?.id ?? 0)) latest.set(name, job);
  }

  const failed = REQUIRED_CI_JOBS.filter((name) => {
    const job = latest.get(name);
    return job?.status === 'completed' && job?.conclusion !== 'success' && job?.conclusion !== 'cancelled';
  });
  if (failed.length > 0) {
    const details = failed.map((name) => `${name}=${latest.get(name)?.conclusion}`).join(', ');
    return {
      state: 'fail',
      runId: run.id,
      title: 'Deterministic CI failed',
      message: `Fix ${details} before spending automated review quota.`,
    };
  }

  const cancelledJobs = REQUIRED_CI_JOBS.filter((name) => {
    const job = latest.get(name);
    return job?.status === 'completed' && job?.conclusion === 'cancelled';
  });
  if (cancelledJobs.length > 0) {
    return {
      state: 'cancelled',
      runId: run.id,
      title: 'Deterministic CI cancelled',
      message: `CI run ${run.id} on ${headShort} had cancelled job(s) (${cancelledJobs.join(', ')}) with no replacement run.`,
    };
  }

  if (run.status === 'completed') {
    const allPassed = REQUIRED_CI_JOBS.every((name) => {
      const job = latest.get(name);
      return job?.status === 'completed' && job?.conclusion === 'success';
    });
    if (allPassed) {
      return {
        state: 'pass',
        runId: run.id,
        message: `Deterministic CI passed on ${headShort} (run ${run.id}): ${REQUIRED_CI_JOBS.join(', ')}`,
      };
    }
    const missing = REQUIRED_CI_JOBS.map((name) => `${name}:${latest.get(name)?.conclusion ?? 'missing'}`).join(', ');
    return {
      state: 'fail',
      runId: run.id,
      title: 'Deterministic CI incomplete',
      message: `CI run ${run.id} finished without passing jobs (${missing}).`,
    };
  }

  return { state: 'pending', runId: run.id };
}

function defaultGhJson(endpoint, log = console.log) {
  try {
    const out = execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      timeout: 30_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(out);
  } catch (err) {
    log(`Transient GitHub API read error on ${endpoint}: ${err.message}`);
    return null;
  }
}

/** Polls `ci.yml` for `head` until all required jobs pass, fail, or exceed the cancellation/overall timeout. */
export async function waitForDeterministicCi({
  repo,
  head,
  ghJson = defaultGhJson,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  timeoutMs = 1_800_000,
  cancelledGraceMs = 60_000,
  pollMs = 15_000,
  log = console.log,
}) {
  const deadline = now() + timeoutMs;
  const headShort = String(head ?? '').slice(0, 12);
  let cancelledGraceUntil = null;

  while (true) {
    const runsData = await ghJson(
      `repos/${repo}/actions/workflows/ci.yml/runs?head_sha=${head}&event=pull_request&per_page=20`,
      log,
    );
    if (runsData) {
      const chosen = selectNewestCiRun(runsData);
      if (chosen) {
        const jobsData =
          chosen.status === 'completed' && chosen.conclusion === 'cancelled'
            ? null
            : await ghJson(`repos/${repo}/actions/runs/${chosen.id}/jobs?per_page=100`, log);
        const verdict = evaluateCiWaitRun(chosen, jobsData, head);
        if (verdict.state === 'pass') {
          log(verdict.message);
          return { ok: true, state: 'pass', runId: verdict.runId, message: verdict.message };
        }
        if (verdict.state === 'fail') {
          log(`::error title=${verdict.title}::${verdict.message}`);
          return { ok: false, state: 'fail', runId: verdict.runId, message: verdict.message };
        }
        if (verdict.state === 'cancelled') {
          if (cancelledGraceUntil === null) cancelledGraceUntil = now() + cancelledGraceMs;
          else if (now() >= cancelledGraceUntil) {
            log(`::error title=${verdict.title}::${verdict.message}`);
            return { ok: false, state: 'cancelled', runId: verdict.runId, message: verdict.message };
          }
        } else if (verdict.state === 'pending') {
          cancelledGraceUntil = null;
        }
      }
    }

    if (now() >= deadline) {
      const message = `Timed out waiting for deterministic CI workflow on ${headShort}.`;
      log(`::error title=CI wait timed out::${message}`);
      return { ok: false, state: 'timeout', message };
    }
    await sleep(pollMs);
  }
}

async function runCli() {
  const command = process.argv[2];
  if (command === 'scope') {
    console.log(isRisky(readFileSync(0, 'utf8').split('\n').filter(Boolean)));
  } else if (command === 'verdict') {
    const reviewOut = process.env.REVIEW_OUT ?? '';
    const rawReview = process.env.REVIEW || (reviewOut && existsSync(reviewOut) ? readFileSync(reviewOut, 'utf8') : '');
    const { ok, summary, annotations } = readVerdict(rawReview);
    for (const line of annotations) console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    if (!ok) process.exitCode = 1;
  } else if (command === 'quota') {
    const file = process.env.EXECUTION_FILE ?? '';
    const text = file && existsSync(file) ? readFileSync(file, 'utf8') : file ? '' : readFileSync(0, 'utf8');
    console.log(isQuotaExhausted(text));
  } else if (command === 'ci-wait') {
    const repo = (process.env.REPO ?? '').trim();
    const head = (process.env.HEAD ?? '').trim();
    if (!repo || !head) {
      console.error('Usage: REPO=owner/repo HEAD=<sha> node scripts/review-gate.mjs ci-wait');
      process.exitCode = 2;
      return;
    }
    const result = await waitForDeterministicCi({ repo, head });
    if (!result.ok) process.exitCode = 1;
  } else {
    console.error('Usage: node scripts/review-gate.mjs scope | verdict | quota | ci-wait');
    process.exitCode = 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
