#!/usr/bin/env node
// no-report
// Which pull requests wait for Claude's review before they merge, and what that review said (#3294, #4011).
// Automatic GitHub Claude review is scoped to ship/release cuts, workflows, and repository guards (plus pull requests
// labelled `claude-review`). Routine pull requests rely on deterministic CI, CodeQL, local pre-ready review, and the
// ten-reviewer shipping gate in docs/agents/SHIPPING.md.
//
// Usage: node scripts/review-gate.mjs scope    changed paths on stdin; prints true or false
//        node scripts/review-gate.mjs verdict  review JSON in $REVIEW; annotates the pull request, and fails on a
//                                              serious finding or when there is no review to read
//        node scripts/review-gate.mjs quota    execution log path in $EXECUTION_FILE (or JSON on stdin); prints true
//                                              when Claude failed due to plan/rate quota (never on auth errors)
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The gated areas. An entry that ends in `/` or `*` matches what starts with it; any other entry is one exact file. */
export const RISKY = {
  'ship releases': ['ships.json', 'scripts/ships.mjs', 'scripts/plugin-release.mjs'],
  'workflows and guards': ['.github/', 'scripts/review-gate.mjs', 'scripts/check-*', 'scripts/code-scan.mjs'],
};

const matches = (path, entry) => (/[/*]$/.test(entry) ? path.startsWith(entry.replace(/\*$/, '')) : path === entry);

/** Words alone never wait: claude-review.yml does not run for a pull request that changes only Markdown. */
export function isRisky(paths) {
  const entries = Object.values(RISKY).flat();
  return paths.some((path) => !path.endsWith('.md') && entries.some((entry) => matches(path, entry)));
}

const AUTH_ERROR_RE =
  /(?:authentication_error|authentication_failed|failed\s+to\s+authenticate|invalid[_\s-]?(?:token|api[_\s-]?key)|token[_\s-]?(?:expired|revoked)|unauthorized|\b401\b)/i;
const QUOTA_ERROR_RE =
  /(?:rate[_\s-]?limit|usage[_\s-]?limit|out\s+of\s+extra\s+usage|quota[_\s-]?exceeded|insufficient_quota|credit\s+balance\s+is\s+too\s+low|billing_error|plan\s+limit|session\s+limit|weekly\s+limit|\b429\b|hit\s+your\s+limit)/i;

/**
 * Parses claude-code-action's JSON execution log (`SDKMessage[]`) and checks only trusted SDK error fields on the
 * terminal `result` record (plus top-level `assistant`/`system` error codes) — never untrusted `user` tool outputs.
 */
export function isQuotaExhausted(rawJson) {
  let messages;
  try {
    messages = JSON.parse(String(rawJson ?? ''));
  } catch {
    return false;
  }
  if (!Array.isArray(messages)) return false;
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
    return { ok: false, missing: true, summary: `### Claude review\n\n${text}\n`, annotations: [`::error::${text}`] };
  }
  const serious = review.findings.filter((f) => f.severity === 'serious').length;
  const annotations = review.findings.map((f) => {
    const level = f.severity === 'serious' ? 'error' : 'warning';
    const line = Number.isInteger(f.line) && f.line > 0 ? `,line=${f.line}` : '';
    return `::${level} file=${escapeProperty(f.path)}${line}::${escapeData(f.text)}`;
  });
  const list = review.findings.map((f) => `- **${f.severity}** \`${f.path}:${f.line}\` ${f.text}`).join('\n');
  const summary = `### Claude review: ${serious} serious, ${review.findings.length - serious} minor\n\n${review.summary}\n\n${list}\n`;
  return { ok: serious === 0, missing: false, summary, annotations };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  if (command === 'scope') {
    console.log(isRisky(readFileSync(0, 'utf8').split('\n').filter(Boolean)));
  } else if (command === 'verdict') {
    const { ok, summary, annotations } = readVerdict(process.env.REVIEW ?? '');
    for (const line of annotations) console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    if (!ok) process.exitCode = 1;
  } else if (command === 'quota') {
    const file = process.env.EXECUTION_FILE ?? '';
    const text = file && existsSync(file) ? readFileSync(file, 'utf8') : file ? '' : readFileSync(0, 'utf8');
    console.log(isQuotaExhausted(text));
  } else {
    console.error('Usage: node scripts/review-gate.mjs scope | verdict | quota');
    process.exitCode = 2;
  }
}
