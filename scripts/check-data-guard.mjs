#!/usr/bin/env node
// Fast fail-closed privacy and data-file guard for git pre-commit and pre-push hooks.
// Complements check-classification.mjs by catching what text-only scans skip:
// - Sensitive paths (private/, quarantine/, secret/, vault/, backups/) and DB/key/env files.
// - Binary/document/media/archive data files outside explicit fixture/asset folders.
// - Secrets (reusing quality-secrets.mjs) and Tier-1 privacy markers in data/note files.
// - Oversized blobs (>1 MB), non-noreply author emails, and optional ~/.config/thoughtknot/private-terms.txt.
//
// Usage:
//   node scripts/check-data-guard.mjs --staged          staged files + git user.email (pre-commit).
//   node scripts/check-data-guard.mjs --push            commits & changed files since origin/main (pre-push).
//   node scripts/check-data-guard.mjs --all             every tracked file (dry-run / CI audit).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProblems } from './check-classification.mjs';
import { findSecrets } from './quality-secrets.mjs';

export const MAX_BLOB_BYTES = 1_000_000;

const NO_ONE = /(@users\.noreply\.github\.com|^noreply@github\.com|^noreply@anthropic\.com|@example\.(com|org|net))$/i;

const ALWAYS_BLOCKED_EXT = new Set([
  '.sqlite',
  '.sqlite3',
  '.sqlite-wal',
  '.sqlite-shm',
  '.db',
  '.db-wal',
  '.db-shm',
  '.sqlcipher',
  '.pem',
  '.key',
  '.p12',
  '.pfx',
  '.jks',
  '.kdbx',
  '.enc',
]);

const ALWAYS_BLOCKED_NAME =
  /^(?:\.env(?:\.(?!example$|sample$|template$).+)?|id_rsa|id_ed25519|credentials\.json|thoughtknot\.json|studio\.json)$/i;
const SENSITIVE_DIR = /(^|\/)(?:private|quarantine|secrets?|vault|backups?|\.thoughtknot-vault|\.studio-vault)\//i;

const DATA_EXT = new Set([
  '.pdf',
  '.docx',
  '.doc',
  '.xlsx',
  '.xls',
  '.ods',
  '.odt',
  '.pptx',
  '.ppt',
  '.csv',
  '.tsv',
  '.jsonl',
  '.png',
  '.jpg',
  '.jpeg',
  '.heic',
  '.heif',
  '.webp',
  '.tiff',
  '.m4a',
  '.mp3',
  '.wav',
  '.ogg',
  '.mp4',
  '.mov',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.7z',
  '.rar',
]);

const ALLOWED_DATA_PATH = [
  /(^|\/)(?:tests?|spec)\/fixtures\//,
  /^python\/graph_spec\/conformance\//,
  /^packages\/research\/rebuild\/pictures\//,
  /^(?:docs|wiki|assets)\//,
  /^swift\/icons\//,
  // One exact file: an iPhone home screen icon must be a PNG (Roger, 31 Dec 2026, #3321).
  /^packages\/thoughtknot\/web\/apple-touch-icon\.png$/,
];

const DATA_TEXT_EXT = new Set(['.md', '.json', '.jsonl', '.yaml', '.yml', '.txt']);
const TEST_PATH = /(^|\/)(?:test|tests)\//;
const TIER1_MARKER = /^\s*"?(?:zone|privacy_tier|privacyTier)"?\s*[:=]\s*["']?(?:private|tier1|tier1_private)["']?\b/i;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const maskTerm = (t) => (t.length <= 2 ? '••' : `${t[0]}${'•'.repeat(Math.min(6, t.length - 2))}${t[t.length - 1]}`);

const weightedSum = (digits, weights) => weights.reduce((acc, w, i) => acc + Number(digits[i]) * w, 0);
const validAbn = (d) =>
  d.length === 11 &&
  !/^(\d)\1+$/.test(d) &&
  ((Number(d[0]) - 1) * 10 + weightedSum(d.slice(1), [1, 3, 5, 7, 9, 11, 13, 15, 17, 19])) % 89 === 0;
const validTfn = (d) =>
  d.length === 9 && !/^(\d)\1+$/.test(d) && weightedSum(d, [1, 4, 3, 7, 5, 8, 6, 9, 10]) % 11 === 0;
const validAcn = (d) =>
  d.length === 9 &&
  !/^(\d)\1+$/.test(d) &&
  (10 - (weightedSum(d, [8, 7, 6, 5, 4, 3, 2, 1]) % 10)) % 10 === Number(d[8]);
const validMedicare = (d) =>
  d.length === 10 &&
  /^[2-6]/.test(d) &&
  Number(d[9]) >= 1 &&
  weightedSum(d, [1, 3, 7, 9, 1, 3, 7, 9]) % 10 === Number(d[8]);

const AU_ID_RULES = [
  {
    rule: 'au-abn',
    what: 'looks like an Australian ABN',
    re: /\bABN\b[^\n]{0,20}?(\d{2}[ -]?\d{3}[ -]?\d{3}[ -]?\d{3})\b/gi,
    check: validAbn,
  },
  {
    rule: 'au-tfn',
    what: 'looks like an Australian TFN',
    re: /\b(?:TFN|tax\s*file(?:\s*number)?)\b[^\n]{0,20}?(\d{3}[ -]?\d{3}[ -]?\d{3})\b/gi,
    check: validTfn,
  },
  {
    rule: 'au-acn',
    what: 'looks like an Australian ACN',
    re: /\bACN\b[^\n]{0,20}?(\d{3}[ -]?\d{3}[ -]?\d{3})\b/gi,
    check: validAcn,
  },
  {
    rule: 'au-medicare',
    what: 'looks like an Australian Medicare number',
    re: /\bmedicare\b[^\n]{0,20}?([2-6]\d{3}[ -]?\d{5}[ -]?\d)\b/gi,
    check: validMedicare,
  },
  {
    rule: 'au-bsb',
    what: 'looks like an Australian BSB',
    re: /\bBSB\b\s*[:#=-]?\s*(?!000[- ]?000)(\d{3}[- ]?\d{3})\b/gi,
  },
  {
    rule: 'bank-account',
    what: 'looks like a bank account number',
    re: /\b(?:account|acct)\s*(?:no\.?|num(?:ber)?|#)\s*[:=-]?\s*(?!0{6,}|123456)(\d{6,12})\b/gi,
  },
  {
    rule: 'au-passport',
    what: 'looks like an Australian passport number',
    re: /\bpassport\b[^\n]{0,20}?\b([A-Z]{1,2}\d{7})\b/gi,
  },
];

/** Scan text for Australian financial/government IDs (ABN, TFN, ACN, Medicare, BSB, bank account, passport). */
export function findAuIdProblems(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const r of AU_ID_RULES) {
      for (const m of line.matchAll(r.re)) {
        const digits = (m[1] ?? '').replace(/[ -]/g, '');
        if (!r.check || r.check(digits)) {
          found.push({ line: i + 1, col: (m.index ?? 0) + 1, rule: r.rule, what: r.what });
          break;
        }
      }
    }
  });
  return found;
}

/** Load optional machine-local personal blocklist (~/.config/thoughtknot/private-terms.txt). */
export function loadPrivateTerms(termsPath = join(homedir(), '.config', 'thoughtknot', 'private-terms.txt')) {
  if (!existsSync(termsPath)) return [];
  let rawText;
  try {
    rawText = readFileSync(termsPath, 'utf8');
  } catch {
    return [];
  }
  const entries = [];
  rawText.split(/\r?\n/).forEach((raw, idx) => {
    const t = raw.trim();
    if (t.length < 3 || t.startsWith('#')) return;
    if (t.startsWith('re:')) {
      try {
        const pat = t.slice(3).trim();
        if (pat) entries.push({ line: idx + 1, len: pat.length, hint: 're:…', re: new RegExp(pat, 'i') });
      } catch {
        /* ignore malformed local regex */
      }
      return;
    }
    const digits = t.replace(/[\s-]/g, '');
    if (/^[\d\s-]+$/.test(t) && digits.length >= 6) {
      const sepRe = new RegExp(`(?<!\\d)${digits.split('').join('[\\s-]?')}(?!\\d)`);
      entries.push({ line: idx + 1, len: digits.length, hint: maskTerm(digits), re: sepRe });
      return;
    }
    entries.push({
      line: idx + 1,
      len: t.length,
      hint: maskTerm(t),
      re: new RegExp(`(?<![a-z0-9])${escapeRe(t)}(?![a-z0-9])`, 'i'),
    });
  });
  return entries;
}

/** Check a file path and raw buffer for disallowed data files, size limits, secrets, and Tier-1 markers. */
export function checkFileEntry(name, content, { privateTerms = [], runClassification = false } = {}) {
  const problems = [];
  const ext = extname(name).toLowerCase();
  const base = basename(name);

  if (SENSITIVE_DIR.test(name))
    problems.push({
      name,
      line: 0,
      rule: 'sensitive-path',
      what: 'file inside a private/quarantine/vault/secret/backup folder',
    });
  if (ALWAYS_BLOCKED_EXT.has(ext) || ALWAYS_BLOCKED_NAME.test(base)) {
    problems.push({
      name,
      line: 0,
      rule: 'blocked-data-file',
      what: 'database, key, encrypted, or env file must never be committed',
    });
  } else if (DATA_EXT.has(ext) && !ALLOWED_DATA_PATH.some((re) => re.test(name))) {
    problems.push({
      name,
      line: 0,
      rule: 'unapproved-data-file',
      what: `data/media file (${ext}) outside fixture or asset allowlist`,
    });
  }
  if (content.length > MAX_BLOB_BYTES) {
    problems.push({ name, line: 0, rule: 'large-file', what: `file exceeds ${MAX_BLOB_BYTES} bytes` });
  }
  if (content.subarray(0, 8000).includes(0)) return problems;

  const text = content.toString('utf8');
  if (runClassification) {
    for (const p of findProblems(text)) problems.push({ name, line: p.line, rule: p.rule, what: p.what });
  }
  for (const s of findSecrets(text))
    problems.push({ name, line: s.line, rule: s.rule, what: 'looks like a secret or credential' });
  for (const idp of findAuIdProblems(text)) problems.push({ name, ...idp });

  const lines = text.split(/\r?\n/);
  if (DATA_TEXT_EXT.has(ext) && !TEST_PATH.test(name)) {
    lines.forEach((line, i) => {
      if (TIER1_MARKER.test(line))
        problems.push({ name, line: i + 1, rule: 'tier1-marker', what: 'Tier-1 / private zone marker in data file' });
    });
  }
  if (privateTerms.length) {
    lines.forEach((line, i) => {
      for (const entry of privateTerms) {
        const m =
          typeof entry === 'string'
            ? (() => {
                const idx = line.toLowerCase().indexOf(entry);
                return idx >= 0 ? { index: idx, 0: entry } : null;
              })()
            : entry instanceof RegExp
              ? entry.exec(line)
              : entry.re.exec(line);
        if (m) {
          const col = (m.index ?? 0) + 1;
          const len = entry.len ?? m[0].length;
          const ref = entry.line
            ? `private-terms.txt:${entry.line} (${entry.hint}, ${len} chars)`
            : `local private-terms blocklist (${len} chars)`;
          problems.push({ name, line: i + 1, col, rule: 'private-term', what: `matches ${ref}` });
          break;
        }
      }
    });
  }
  return problems;
}

/** Check an email address against the no-reply / non-personal allowlist. */
export function checkAuthorEmail(email, label = 'git user.email') {
  if (!email || !NO_ONE.test(email.trim())) {
    return [
      { name: label, line: 0, rule: 'author-email', what: 'use a GitHub noreply email (not a personal address)' },
    ];
  }
  return [];
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 30 });
const splitNull = (buf) => buf.toString('utf8').split('\0').filter(Boolean);

function checkStaged(privateTerms) {
  const problems = [];
  try {
    const email = git('config', '--get', 'user.email').toString('utf8').trim();
    problems.push(...checkAuthorEmail(email));
  } catch {
    problems.push(...checkAuthorEmail(''));
  }
  const files = splitNull(git('diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'));
  for (const name of files) {
    problems.push(...checkFileEntry(name, git('show', `:${name}`), { privateTerms }));
  }
  return problems;
}

function checkPush(privateTerms) {
  const problems = [];
  if (process.env.ALLOW_DIRTY_PUSH !== '1') {
    const dirty = git('status', '--porcelain', '-uall').toString('utf8').split(/\r?\n/).filter(Boolean);
    for (const line of dirty) {
      problems.push({
        name: line.slice(3).trim(),
        line: 0,
        rule: 'dirty-worktree',
        what: 'uncommitted file in worktree (commit, stash, or set ALLOW_DIRTY_PUSH=1)',
      });
    }
  }
  let base;
  try {
    base = git('merge-base', 'origin/main', 'HEAD').toString('utf8').trim();
  } catch {
    return problems;
  }
  const log = git('log', `${base}..HEAD`, '--format=%H%x00%ae%x00%ce%x01').toString('utf8');
  for (const rec of log.split('\x01')) {
    const [sha, author, committer] = rec.trim().split('\x00');
    if (!sha) continue;
    for (const email of new Set([author, committer])) {
      problems.push(...checkAuthorEmail(email, `commit ${sha.slice(0, 8)}`));
    }
  }
  const files = splitNull(git('diff', '--name-only', '-z', '--diff-filter=ACMR', `${base}..HEAD`));
  for (const name of files) {
    problems.push(...checkFileEntry(name, git('show', `HEAD:${name}`), { privateTerms, runClassification: true }));
  }
  return problems;
}

function checkAll(privateTerms) {
  const problems = [];
  for (const name of splitNull(git('ls-files', '-z'))) {
    if (!existsSync(name)) continue;
    problems.push(...checkFileEntry(name, readFileSync(name), { privateTerms }));
  }
  return problems;
}

function main(argv) {
  const mode = argv[0] ?? '--staged';
  const privateTerms = loadPrivateTerms();
  const problems =
    mode === '--all' ? checkAll(privateTerms) : mode === '--push' ? checkPush(privateTerms) : checkStaged(privateTerms);
  if (!problems.length) return 0;
  console.error(
    `Refused by data-guard: ${problems.length} privacy/data-file problem${problems.length === 1 ? '' : 's'}.`,
  );
  for (const p of problems) {
    const loc = p.line ? (p.col ? `${p.name}:${p.line}:${p.col}` : `${p.name}:${p.line}`) : p.name;
    console.error(`  ${loc} — ${p.what} (${p.rule})`);
  }
  console.error(
    'Keep personal/vault data outside git (e.g. ~/.thoughtknot/vault) or move synthetic fixtures under tests/fixtures/.',
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
