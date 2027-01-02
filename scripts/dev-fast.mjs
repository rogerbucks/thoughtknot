#!/usr/bin/env node
// Fast single-command targeted test & invariant preflight runner for ThoughtKnot (#4007).
// Usage:
//   node scripts/dev-fast.mjs test <file...>
//   node scripts/dev-fast.mjs check [--base <ref>] [--mechanical-only] [--json] [--quiet]
//   node scripts/dev-fast.mjs ship-packet [base-ref] [--out <path>] [--json] [--quiet]
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRisky } from './review-gate.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_SRC_LINES = 385;
export const MAX_FN_LINES = 100;

const SINK_DOM_NAMES = ['inner' + 'HTML', 'outer' + 'HTML', 'insertAdjacent' + 'HTML'];
const SINK_PROMPT_NAME = 'window.' + 'prompt';
const STRICT_SINK_RE = new RegExp(`\\b(?:${SINK_DOM_NAMES.join('|')})\\b|\\bwindow\\.prompt\\s*\\(`);
const EXEC_SINK_RE = new RegExp(
  `\\.(?:${SINK_DOM_NAMES.slice(0, 2).join('|')})\\s*=|\\b${SINK_DOM_NAMES[2]}\\s*\\(|\\bwindow\\.prompt\\s*\\(`,
);

const CONTROL_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'else', 'do', 'try', 'finally']);
const PREFIX_KEYWORDS = new Set(['return', 'throw', 'typeof', 'await', 'new', 'delete', 'void', 'case', 'yield']);
const REGEX_PREV_RE = /^[=([{,!&|?:;~+\-*%<>^]$/;

/** Count lines in text matching wc -l / existing repo checks. */
export function countFileLines(text) {
  if (!text) return 0;
  return String(text)
    .replace(/\r?\n$/, '')
    .split(/\r?\n/).length;
}

function skipRegex(src, start) {
  let i = start + 1;
  let inClass = false;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') return start;
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '[' && !inClass) inClass = true;
    else if (ch === ']' && inClass) inClass = false;
    else if (ch === '/' && !inClass) return i;
    i += 1;
  }
  return start;
}

/** Strip JS single-line and block comments (respecting strings and regex literals) while keeping line numbers. */
export function stripJsComments(source) {
  let out = '';
  let i = 0;
  let quote = '';
  let prevTok = '';
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += source[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) {
        quote = '';
        prevTok = 'STR';
      }
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    if (ch === '/' && (!prevTok || REGEX_PREV_RE.test(prevTok) || PREFIX_KEYWORDS.has(prevTok))) {
      const end = skipRegex(source, i);
      if (end > i) {
        out += source.slice(i, end + 1);
        i = end + 1;
        prevTok = 'RE';
        continue;
      }
    }
    out += ch;
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < source.length && /[\w$]/.test(source[j])) j += 1;
      prevTok = source.slice(i, j);
      out += source.slice(i + 1, j);
      i = j;
      continue;
    }
    if (!/\s/.test(ch)) prevTok = ch;
    i += 1;
  }
  return out;
}

function skipQuoted(src, start, quote, onNewline) {
  let i = start + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') onNewline();
    if (ch === '\\') {
      if (src[i + 1] === '\n') onNewline();
      i += 2;
      continue;
    }
    if (quote === '`' && ch === '$' && src[i + 1] === '{') return { idx: i + 1, enteredTemplateExpr: true };
    if (ch === quote) return { idx: i, enteredTemplateExpr: false };
    i += 1;
  }
  return { idx: src.length - 1, enteredTemplateExpr: false };
}

function detectFnStart(tokens) {
  const n = tokens.length;
  if (n === 0) return null;
  const last = tokens[n - 1];
  if (last.val === '=>') {
    const eq = tokens.slice(0, -1).reverse();
    const named = eq.findIndex((t) => t.val === '=' || t.val === ':');
    const nameTok = named >= 0 ? eq[named + 1] : null;
    return nameTok && /^[A-Za-z_$][\w$]*$/.test(nameTok.val) ? nameTok.val : '(arrow)';
  }
  if (last.val !== ')') return null;
  let paren = 0;
  let openIdx = -1;
  for (let k = n - 1; k >= 0; k -= 1) {
    if (tokens[k].val === ')') paren += 1;
    else if (tokens[k].val === '(') {
      paren -= 1;
      if (paren === 0) {
        openIdx = k;
        break;
      }
    }
  }
  if (openIdx <= 0) return null;
  const before = tokens[openIdx - 1];
  if (before.val === 'function' || before.val === '*') return '(anonymous)';
  if (!/^[A-Za-z_$][\w$]*$/.test(before.val)) return null;
  if (CONTROL_KEYWORDS.has(before.val) || PREFIX_KEYWORDS.has(before.val)) return null;
  const prev2 = tokens[openIdx - 2]?.val;
  if (prev2 === 'function' || prev2 === '*') return before.val;
  if (prev2 === 'async' || prev2 === 'static' || prev2 === 'get' || prev2 === 'set') return before.val;
  if (prev2 && ['.', '?.', 'new'].includes(prev2)) return null;
  return before.val;
}

/** Find functions exceeding maxLines in JS/MJS source. */
export function findLongFunctions(source, { maxLines = MAX_FN_LINES } = {}) {
  const violations = [];
  const braceStack = [];
  const recent = [];
  let line = 1;
  let prevToken = '';
  const pushTok = (val) => {
    recent.push({ val, line });
    if (recent.length > 32) recent.shift();
    prevToken = val;
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '\n') {
      line += 1;
      continue;
    }
    if (/\s/.test(ch)) continue;
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      line += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 1;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const res = skipQuoted(source, i, ch, () => (line += 1));
      i = res.idx;
      if (res.enteredTemplateExpr) braceStack.push({ isTemplate: true, isFn: false });
      else pushTok('STR');
      continue;
    }
    if (ch === '/' && (!prevToken || REGEX_PREV_RE.test(prevToken) || PREFIX_KEYWORDS.has(prevToken))) {
      i = skipRegex(source, i);
      pushTok('RE');
      continue;
    }
    if (ch === '=' && next === '>') {
      pushTok('=>');
      i += 1;
      continue;
    }
    if (ch === '{') {
      const fnName = detectFnStart(recent);
      braceStack.push({ isFn: Boolean(fnName), name: fnName, startLine: line, isTemplate: false });
      recent.length = 0;
      prevToken = '{';
      continue;
    }
    if (ch === '}') {
      const frame = braceStack.pop();
      if (frame?.isTemplate) {
        const res = skipQuoted(source, i, '`', () => (line += 1));
        i = res.idx;
        if (res.enteredTemplateExpr) braceStack.push({ isTemplate: true, isFn: false });
        else pushTok('STR');
        continue;
      }
      if (frame?.isFn) {
        const span = line - frame.startLine + 1;
        if (span > maxLines)
          violations.push({ name: frame.name, startLine: frame.startLine, endLine: line, lines: span });
      }
      prevToken = '}';
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < source.length && /[\w$]/.test(source[j])) j += 1;
      pushTok(source.slice(i, j));
      i = j - 1;
      continue;
    }
    pushTok(ch);
  }
  return violations;
}

/** Filter out pre-existing long functions that did not grow relative to baseSource. */
export function filterNewOrGrownLongFunctions(currentHits, baseSource = null, { maxLines = MAX_FN_LINES } = {}) {
  if (!baseSource) return currentHits;
  const baseMaxByName = new Map();
  for (const hit of findLongFunctions(baseSource, { maxLines })) {
    baseMaxByName.set(hit.name, Math.max(baseMaxByName.get(hit.name) ?? 0, hit.lines));
  }
  return currentHits.filter((hit) => {
    const prev = baseMaxByName.get(hit.name);
    return prev === undefined || hit.lines > prev;
  });
}

/** Find forbidden DOM sinks (inner/outer/insertAdjacent HTML or window.prompt) in source text. */
export function findUnsafeDomSinks(source, relPath) {
  const clean = relPath.endsWith('.html') ? source : stripJsComments(source);
  const pattern = relPath.startsWith('scripts/') ? EXEC_SINK_RE : STRICT_SINK_RE;
  const hits = [];
  clean.split(/\r?\n/).forEach((lineText, idx) => {
    const m = pattern.exec(lineText);
    if (m) hits.push({ file: relPath, line: idx + 1, sink: m[0].trim() || SINK_PROMPT_NAME });
  });
  return hits;
}

/** Verify browser web/index.html changes also update Antigravity MCP App shell/wiring. */
export function checkUiParity(changedFiles, rootDir = REPO_ROOT) {
  const errors = [];
  const norm = new Set(changedFiles.map((f) => f.replaceAll('\\', '/')));
  const touchedBrowser = norm.has('packages/thoughtknot/web/index.html') || norm.has('packages/thoughtknot/web/app.js');
  const touchedMcp =
    norm.has('packages/thoughtknot/web/mcp-shell.html') ||
    norm.has('packages/thoughtknot/web/mcp-app.js') ||
    norm.has('packages/thoughtknot/src/mcp-html.mjs');
  if (touchedBrowser && !touchedMcp) {
    errors.push(
      'Browser UI changed without updating Antigravity MCP App (mcp-shell.html, mcp-app.js, or mcp-html.mjs).',
    );
  }
  if (norm.has('packages/thoughtknot/web/index.html') || norm.has('packages/thoughtknot/web/mcp-shell.html')) {
    const idxPath = path.join(rootDir, 'packages/thoughtknot/web/index.html');
    const mcpPath = path.join(rootDir, 'packages/thoughtknot/web/mcp-shell.html');
    if (!fs.existsSync(idxPath) || !fs.existsSync(mcpPath)) {
      errors.push('Both packages/thoughtknot/web/index.html and mcp-shell.html must exist.');
      return errors;
    }
    const idxHtml = fs.readFileSync(idxPath, 'utf8');
    const mcpHtml = fs.readFileSync(mcpPath, 'utf8');
    if (!idxHtml.includes('id="app-version-badge"')) errors.push('web/index.html missing #app-version-badge.');
    if (!mcpHtml.includes('id="appVersionBadge"')) errors.push('web/mcp-shell.html missing #appVersionBadge.');
    if (!mcpHtml.includes('id="hostAuthBar"')) errors.push('web/mcp-shell.html missing #hostAuthBar.');
    const bridgeAt = mcpHtml.indexOf('{{BRIDGE_JS}}');
    const appAt = mcpHtml.indexOf('{{APP_JS}}');
    if (bridgeAt < 0 || appAt < 0 || bridgeAt > appAt) {
      errors.push('web/mcp-shell.html must place {{BRIDGE_JS}} before {{APP_JS}}.');
    }
  }
  return errors;
}

function resolveMergeBase(rootDir, baseRef, { requireBase = false } = {}) {
  const git = (args) =>
    execFileSync('git', ['-C', rootDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    git(['rev-parse', '--verify', '--quiet', `${baseRef}^{commit}`]);
  } catch {
    if (requireBase) throw new Error(`Cannot resolve base ref "${baseRef}".`);
    return null;
  }
  try {
    return git(['merge-base', baseRef, 'HEAD']) || null;
  } catch {
    if (requireBase) throw new Error(`Cannot compute merge-base for "${baseRef}".`);
    return null;
  }
}

/** Collect changed files relative to baseRef plus working tree files. */
export function getChangedFiles(rootDir = REPO_ROOT, baseRef = 'origin/main', opts = {}) {
  const { includeDeleted = false, requireBase = false } = opts;
  const git = (args) =>
    execFileSync('git', ['-C', rootDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const mergeBase = resolveMergeBase(rootDir, baseRef, { requireBase });
  const files = new Set();
  if (mergeBase) {
    const diffArgs = includeDeleted
      ? ['diff', '--name-only', '--no-renames', `${mergeBase}..HEAD`]
      : ['diff', '--name-only', '--diff-filter=ACMR', `${mergeBase}..HEAD`];
    for (const f of git(diffArgs).split(/\r?\n/)) if (f.trim()) files.add(f.trim());
  }
  try {
    const wtArgs = includeDeleted
      ? ['diff', '--name-only', '--no-renames', 'HEAD']
      : ['diff', '--name-only', '--diff-filter=ACMR', 'HEAD'];
    for (const f of git(wtArgs).split(/\r?\n/)) if (f.trim()) files.add(f.trim());
    for (const f of git(['ls-files', '--others', '--exclude-standard']).split(/\r?\n/)) {
      if (f.trim()) files.add(f.trim());
    }
  } catch {
    /* ignore outside git repo */
  }
  const all = [...files].sort();
  return includeDeleted ? all : all.filter((f) => fs.existsSync(path.join(rootDir, f)));
}

function readGitBlobAt(rootDir, ref, relPath) {
  if (!ref) return null;
  try {
    return execFileSync('git', ['-C', rootDir, 'show', `${ref}:${relPath}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

/** Run mechanical invariants across changed files (line cap, new/grown function cap, DOM sinks, UI parity). */
export function runMechanicalChecks({
  rootDir = REPO_ROOT,
  changedFiles = null,
  baseRef = 'origin/main',
  requireBase = false,
  baseSourceReader = null,
  maxSrcLines = MAX_SRC_LINES,
  maxFnLines = MAX_FN_LINES,
} = {}) {
  const mergeBase = changedFiles ? null : resolveMergeBase(rootDir, baseRef, { requireBase });
  const files = (changedFiles ?? getChangedFiles(rootDir, baseRef, { requireBase })).map((f) =>
    f.replaceAll('\\', '/'),
  );
  const readBase = baseSourceReader ?? ((rel) => readGitBlobAt(rootDir, mergeBase, rel));
  const srcLineViolations = [];
  const longFunctions = [];
  const unsafeDomSinks = [];
  for (const rel of files) {
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    const isJs = /\.(?:mjs|js)$/.test(rel);
    const isHtml = rel.endsWith('.html');
    if (!isJs && !isHtml) continue;
    const text = fs.readFileSync(abs, 'utf8');
    if (isJs && rel.startsWith('packages/thoughtknot/src/')) {
      const lines = countFileLines(text);
      if (lines > maxSrcLines) srcLineViolations.push({ file: rel, lines, max: maxSrcLines });
    }
    const inCodeTree =
      rel.startsWith('packages/thoughtknot/src/') ||
      rel.startsWith('packages/thoughtknot/web/') ||
      rel.startsWith('scripts/');
    if (isJs && inCodeTree) {
      const hits = filterNewOrGrownLongFunctions(findLongFunctions(text, { maxLines: maxFnLines }), readBase(rel), {
        maxLines: maxFnLines,
      });
      for (const hit of hits) longFunctions.push({ file: rel, ...hit });
    }
    if (inCodeTree) unsafeDomSinks.push(...findUnsafeDomSinks(text, rel));
  }
  const parityErrors = checkUiParity(files, rootDir);
  const ok =
    srcLineViolations.length === 0 &&
    longFunctions.length === 0 &&
    unsafeDomSinks.length === 0 &&
    parityErrors.length === 0;
  return { ok, checkedFiles: files, srcLineViolations, longFunctions, unsafeDomSinks, parityErrors };
}

/** Build and write a compact ship-review digest packet for changed files (including deletions for isRisky). */
export function buildShipPacket({
  rootDir = REPO_ROOT,
  baseRef = 'origin/main',
  outPath = '',
  requireBase = true,
} = {}) {
  const git = (args) =>
    execFileSync('git', ['-C', rootDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const mergeBase = resolveMergeBase(rootDir, baseRef, { requireBase });
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const head = git(['rev-parse', '--short', 'HEAD']);
  const allChanged = getChangedFiles(rootDir, baseRef, { includeDeleted: true, requireBase });
  const existingChanged = allChanged.filter((f) => fs.existsSync(path.join(rootDir, f)));
  const mech = runMechanicalChecks({
    rootDir,
    changedFiles: existingChanged,
    baseSourceReader: (rel) => readGitBlobAt(rootDir, mergeBase, rel),
  });
  const risky = isRisky(allChanged);
  const commits = mergeBase ? git(['log', '--oneline', `${mergeBase}..HEAD`]) : '';
  const stat = mergeBase
    ? git(['diff', '--stat', '--no-renames', `${mergeBase}..HEAD`])
    : `${allChanged.length} file(s)`;
  const fileLines = allChanged.map((f) => {
    const abs = path.join(rootDir, f);
    if (!fs.existsSync(abs)) return `- \`${f}\` (deleted)`;
    const lines = /\.(?:mjs|js|html|md|json)$/.test(f) ? countFileLines(fs.readFileSync(abs, 'utf8')) : 'bin';
    return `- \`${f}\` (${lines} lines)`;
  });
  const packet = [
    `# ThoughtKnot Ship Packet (${branch} @ ${head})`,
    '',
    `- Base ref: \`${baseRef}\``,
    `- Automatic Claude PR review: ${risky ? 'YES (release, workflow, or guard path)' : 'NO (other paths — ship reviewers still review full scope)'}`,
    `- Mechanical invariants: ${mech.ok ? 'PASS' : 'FAIL'}`,
    '',
    '## Commits',
    commits || '(uncommitted changes only)',
    '',
    '## Changed Files',
    ...(fileLines.length ? fileLines : ['- (none)']),
    '',
    '## Diff Stat',
    stat || '(empty)',
    '',
    '## Mechanical Checks',
    `- src <= ${MAX_SRC_LINES} lines: ${mech.srcLineViolations.length} violation(s)`,
    `- new/grown functions <= ${MAX_FN_LINES} lines: ${mech.longFunctions.length} violation(s)`,
    `- unsafe DOM sinks: ${mech.unsafeDomSinks.length} violation(s)`,
    `- web/mcp-shell parity: ${mech.parityErrors.length} violation(s)`,
  ].join('\n');
  const target = outPath || path.join(os.tmpdir(), `tk-ship-packet-${head}.md`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, `${packet}\n`, 'utf8');
  return { outPath: target, packet, mechanical: mech, risky, changedCount: allChanged.length };
}

function printReport({ status, summary, next, json, quiet, data }) {
  if (json) return void process.stdout.write(`${JSON.stringify({ status, summary, ...(data || {}) })}\n`);
  if (quiet) return;
  process.stdout.write(
    `\n=== SCRIPT REPORT ===\nStatus: ${status}\nSummary: ${summary}\nConsider next (for Sara): ${next}\n`,
  );
}

function runTargetedTests(args, { json, quiet }) {
  const targets = args.filter((a) => a !== '--json' && a !== '--quiet');
  if (!targets.length) {
    printReport({
      status: 'FAIL (exit 2)',
      summary: 'No test file(s) provided to dev-fast.mjs test.',
      next: 'Pass one or more test files, e.g. npm run test:one -- test/dev-fast.test.js',
      json,
      quiet,
    });
    return 2;
  }
  const t0 = Date.now();
  const cmdArgs = [
    'scripts/run-ceiling.mjs',
    'node',
    '--test',
    '--test-timeout=300000',
    '--test-reporter=./scripts/quiet-reporter.mjs',
    ...targets,
  ];
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  const res = spawnSync(process.execPath, cmdArgs, { cwd: REPO_ROOT, stdio: 'inherit', env: childEnv });
  const ms = Date.now() - t0;
  const code = res.status ?? 1;
  printReport({
    status: code === 0 ? 'OK (exit 0)' : `FAIL (exit ${code})`,
    summary: `Targeted test run (${targets.length} target(s)) finished in ${ms}ms with exit ${code}.`,
    next: code === 0 ? 'Run npm run check:fast before pushing.' : 'Fix the failing targeted test and re-run test:one.',
    json,
    quiet,
    data: { exitCode: code, durationMs: ms, targets },
  });
  return code;
}

function formatMechanicalFailures(mech) {
  const lines = [];
  for (const v of mech.srcLineViolations) lines.push(`  ${v.file}: ${v.lines} lines (> ${v.max})`);
  for (const v of mech.longFunctions) lines.push(`  ${v.file}:${v.startLine} fn ${v.name}: ${v.lines} lines (> 100)`);
  for (const v of mech.unsafeDomSinks) lines.push(`  ${v.file}:${v.line} unsafe sink: ${v.sink}`);
  for (const e of mech.parityErrors) lines.push(`  parity: ${e}`);
  return lines;
}

function runCheckCommand(args, { json, quiet }) {
  let baseRef = 'origin/main';
  let explicitBase = false;
  let mechanicalOnly = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--base') {
      if (!args[i + 1]) throw new Error('Missing value for --base');
      baseRef = args[i + 1];
      explicitBase = true;
      i += 1;
    } else if (args[i] === '--mechanical-only') mechanicalOnly = true;
  }
  const t0 = Date.now();
  const mech = runMechanicalChecks({ rootDir: REPO_ROOT, baseRef, requireBase: explicitBase });
  const steps = [{ name: 'mechanical', ok: mech.ok, ms: Date.now() - t0 }];
  if (!mech.ok) {
    if (!json && !quiet) console.error(formatMechanicalFailures(mech).join('\n'));
    printReport({
      status: 'FAIL (exit 1)',
      summary: `Mechanical checks failed on ${mech.checkedFiles.length} changed file(s).`,
      next: 'Fix line-cap, function-cap, unsafe DOM sink, or UI parity violations above.',
      json,
      quiet,
      data: { exitCode: 1, steps, mechanical: mech },
    });
    return 1;
  }
  if (!json && !quiet) console.log(`PASS mechanical (${mech.checkedFiles.length} changed file(s), ${steps[0].ms}ms)`);
  const commands = mechanicalOnly
    ? []
    : [
        ['lint', 'npm', ['run', 'lint']],
        ['format:check', 'npm', ['run', 'format:check']],
        ['classification', process.execPath, ['scripts/check-classification.mjs', '--all']],
        ['data-guard', process.execPath, ['scripts/check-data-guard.mjs', '--all']],
        ['db:rehearsal', 'npm', ['run', 'db:rehearsal', '--workspace', 'packages/thoughtknot']],
        ['test:ai', 'npm', ['run', 'test:ai']],
      ];
  for (const [name, bin, binArgs] of commands) {
    const s0 = Date.now();
    const res = spawnSync(bin, binArgs, { cwd: REPO_ROOT, stdio: json ? 'pipe' : 'inherit', encoding: 'utf8' });
    const ms = Date.now() - s0;
    const ok = res.status === 0;
    steps.push({ name, ok, ms });
    if (!ok) {
      printReport({
        status: `FAIL (exit ${res.status ?? 1})`,
        summary: `check:fast failed at "${name}" (${ms}ms).`,
        next: `Fix the "${name}" failure and re-run npm run check:fast.`,
        json,
        quiet,
        data: { exitCode: res.status ?? 1, steps, failedStep: name },
      });
      return res.status ?? 1;
    }
    if (!json && !quiet) console.log(`PASS ${name} (${ms}ms)`);
  }
  printReport({
    status: 'OK (exit 0)',
    summary: `check:fast passed ${steps.length}/${steps.length} gate(s) in ${Date.now() - t0}ms.`,
    next: 'Push branch or generate ship-packet for review.',
    json,
    quiet,
    data: { exitCode: 0, steps },
  });
  return 0;
}

function main(argv = process.argv.slice(2)) {
  const json = argv.includes('--json');
  const quiet = argv.includes('--quiet');
  const [sub, ...rest] = argv;
  if (sub === 'test') return runTargetedTests(rest, { json, quiet });
  if (sub === 'check') return runCheckCommand(rest, { json, quiet });
  if (sub === 'ship-packet') {
    let baseRef = 'origin/main';
    let explicitBase = false;
    let outPath = '';
    for (let i = 0; i < rest.length; i += 1) {
      if (rest[i] === '--out' && rest[i + 1]) {
        outPath = rest[i + 1];
        i += 1;
      } else if (!rest[i].startsWith('-')) {
        baseRef = rest[i];
        explicitBase = true;
      }
    }
    const built = buildShipPacket({ rootDir: REPO_ROOT, baseRef, outPath, requireBase: explicitBase });
    if (!json && !quiet) console.log(`Ship packet written: ${built.outPath}`);
    printReport({
      status: built.mechanical.ok ? 'OK (exit 0)' : 'WARN (exit 1)',
      summary: `Ship packet (${built.changedCount} file(s), risky=${built.risky}) written to ${built.outPath}.`,
      next: 'Pass the ship packet path to tiered ship reviewers.',
      json,
      quiet,
      data: built,
    });
    return built.mechanical.ok ? 0 : 1;
  }
  printReport({
    status: 'FAIL (exit 2)',
    summary: 'Usage: dev-fast.mjs <test <file...> | check [--base ref] [--mechanical-only] | ship-packet [base]>',
    next: 'Run npm run test:one -- <file> or npm run check:fast.',
    json,
    quiet,
  });
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    printReport({
      status: 'FAIL (exit 1)',
      summary: `dev-fast failed: ${err?.message || 'unknown error'}`,
      next: 'Inspect the error and re-run dev-fast.mjs.',
      json: process.argv.includes('--json'),
      quiet: process.argv.includes('--quiet'),
    });
    process.exitCode = 1;
  }
}
