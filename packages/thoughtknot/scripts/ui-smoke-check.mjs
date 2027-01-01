#!/usr/bin/env node
// Zero-dependency repeatable UI smoke verifier for ThoughtKnot.
// Modes:
//   --ephemeral (default)  Starts a temp server on a loopback port against a temp vault & configDir.
//   --live <url>           Checks <url>/api/health and <url>/app over HTTP/HTTPS.
//   --ca <path>            Trust an explicit CA or self-signed cert PEM file in --live HTTPS mode.
//   --json / --quiet       Suppress human-readable SCRIPT REPORT footer for machine piping.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { createStudioServer } from '../src/server.mjs';

const REQUIRED_CSP_DIRECTIVES = [
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "object-src 'none'",
  "form-action 'self'",
];

const BANNED_BRANDING_RE =
  /\b(?:ThoughtKnot Studio|Mission Studio|Visual Studio|Unified Studio|Studio UI|local Studio|restart Studio|Studio started|Studio host|Studio Publisher|Main Studio)\b/i;

const CORE_GLOBALS = [
  {
    name: '__TK_TYPE_REGISTRY__',
    marker: 'window.__TK_TYPE_REGISTRY__ =',
    verify: (mod) =>
      typeof mod?.listTypes === 'function' && mod.listTypes().length > 0
        ? null
        : '__TK_TYPE_REGISTRY__.listTypes() returned empty or missing',
  },
  {
    name: '__TK_VIEW_REGISTRY__',
    marker: 'window.__TK_VIEW_REGISTRY__ =',
    verify: (mod) =>
      typeof mod?.listViews === 'function' && mod.listViews().length > 0
        ? null
        : '__TK_VIEW_REGISTRY__.listViews() returned empty or missing',
  },
  {
    name: '__TK_WORKBACK_CORE__',
    marker: 'window.__TK_WORKBACK_CORE__ =',
    verify: (mod) =>
      typeof mod?.computeWorkbackPlan === 'function' && typeof mod?.formatWorkbackSummary === 'function'
        ? null
        : '__TK_WORKBACK_CORE__ missing expected planner functions',
  },
];

function stripBlockComments(src, open, close) {
  let out = '';
  let start = 0;
  while (start < src.length) {
    const openIdx = src.indexOf(open, start);
    if (openIdx === -1) {
      out += src.slice(start);
      break;
    }
    out += `${src.slice(start, openIdx)} `;
    const closeIdx = src.indexOf(close, openIdx + open.length);
    if (closeIdx === -1) break;
    start = closeIdx + close.length;
  }
  return out;
}

function stripJsComments(src) {
  return stripBlockComments(src, '/*', '*/').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1');
}

function findTagOpenEnd(html, fromIdx) {
  let quote = '';
  for (let i = fromIdx; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function findTagClose(lowerHtml, tagName, fromIdx) {
  const needle = `</${tagName}`;
  let pos = fromIdx;
  while (pos < lowerHtml.length) {
    const idx = lowerHtml.indexOf(needle, pos);
    if (idx === -1) return null;
    const after = lowerHtml[idx + needle.length] || '';
    if (!after || after === '>' || after === '/' || /\s/.test(after)) {
      const end = lowerHtml.indexOf('>', idx + needle.length);
      return { start: idx, end: end === -1 ? lowerHtml.length - 1 : end };
    }
    pos = idx + needle.length;
  }
  return null;
}

function scanHtmlTagBlocks(html, tagName) {
  const lower = html.toLowerCase();
  const needle = `<${tagName}`;
  const blocks = [];
  let pos = 0;
  while (pos < lower.length) {
    const openStart = lower.indexOf(needle, pos);
    if (openStart === -1) break;
    const after = lower[openStart + needle.length] || '';
    if (after && after !== '>' && after !== '/' && !/\s/.test(after)) {
      pos = openStart + needle.length;
      continue;
    }
    const openEnd = findTagOpenEnd(html, openStart + needle.length);
    if (openEnd === -1) {
      blocks.push({ start: openStart, end: html.length, content: '' });
      break;
    }
    const close = findTagClose(lower, tagName, openEnd + 1);
    if (!close) {
      blocks.push({ start: openStart, end: html.length, content: html.slice(openEnd + 1) });
      break;
    }
    blocks.push({
      start: openStart,
      end: close.end + 1,
      content: html.slice(openEnd + 1, close.start),
    });
    pos = close.end + 1;
  }
  return blocks;
}

export function extractInlineScripts(html) {
  return scanHtmlTagBlocks(html, 'script').map((b) => b.content);
}

function stripHtmlTag(html, tagName) {
  const blocks = scanHtmlTagBlocks(html, tagName);
  if (!blocks.length) return html;
  let out = '';
  let cursor = 0;
  for (const b of blocks) {
    out += `${html.slice(cursor, b.start)} `;
    cursor = b.end;
  }
  return out + html.slice(cursor);
}

export function stripScriptsAndStyles(html) {
  let out = stripHtmlTag(html, 'script');
  out = stripHtmlTag(out, 'style');
  return stripBlockComments(out, '<!--', '-->');
}

function parseCliArgs(argv) {
  const opts = { mode: 'ephemeral', liveUrl: '', caPath: '', json: false, quiet: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ephemeral') {
      opts.mode = 'ephemeral';
    } else if (arg === '--live') {
      opts.mode = 'live';
      opts.liveUrl = argv[++i] || '';
      if (!opts.liveUrl) throw new Error('--live requires a target URL.');
    } else if (arg === '--ca') {
      opts.caPath = argv[++i] || '';
      if (!opts.caPath) throw new Error('--ca requires a PEM file path.');
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--quiet') {
      opts.quiet = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (opts.caPath && opts.mode !== 'live') {
    throw new Error('--ca is only valid with --live <url>.');
  }
  if (opts.mode === 'live') {
    const parsed = new URL(opts.liveUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
    }
  }
  return opts;
}

function printReport({ status, exitCode, summary, next, checks, json, quiet }) {
  if (json) {
    console.log(JSON.stringify({ status, exitCode, summary, checks }, null, 2));
    return;
  }
  if (quiet) return;
  console.log('\n=== SCRIPT REPORT ===');
  console.log(`Status: ${status} (exit ${exitCode})`);
  console.log(`Summary: ${summary}`);
  console.log(`Consider next (for Sara): ${next}`);
}

function httpGet(targetUrl, { ca = null, timeoutMs = 15_000 } = {}) {
  const u = new URL(targetUrl);
  const lib = u.protocol === 'https:' ? https : http;
  const reqOpts = {
    method: 'GET',
    hostname: u.hostname,
    port: u.port || (u.protocol === 'https:' ? 443 : 80),
    path: `${u.pathname}${u.search}`,
    timeout: timeoutMs,
    ...(u.protocol === 'https:' && ca ? { ca } : {}),
  };
  return new Promise((resolve, reject) => {
    const req = lib.request(reqOpts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const goesTo = res.headers.location ?? '';
        // The page of a workspace has an address of its own on the same server.
        if (res.statusCode === 302 && goesTo.startsWith('/s/') && !u.pathname.startsWith('/s/')) {
          return void resolve(httpGet(new URL(goesTo, u).href, { ca, timeoutMs }));
        }
        resolve({
          status: res.statusCode || 0,
          headers: res.headers,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms: ${targetUrl}`));
    });
    req.on('error', reject);
    req.end();
  });
}

function checkCsp(cspHeader, label, failures) {
  const csp = String(cspHeader || '');
  if (!csp) {
    failures.push(`${label}: missing Content-Security-Policy header`);
    return;
  }
  for (const directive of REQUIRED_CSP_DIRECTIVES) {
    if (!csp.includes(directive)) {
      failures.push(`${label}: CSP missing "${directive}"`);
    }
  }
  const directives = csp
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  const scriptSrc = directives.find((d) => /^script-src\s+/i.test(d));
  if (!scriptSrc) {
    failures.push(`${label}: CSP missing "script-src" directive`);
  } else if (/\bunsafe-eval\b|\bdata:|\*/i.test(scriptSrc.slice('script-src'.length))) {
    failures.push(`${label}: CSP script-src contains unsafe source (${scriptSrc})`);
  }
}

function checkHtmlSafetyAndCopy(html, label, failures) {
  const scripts = extractInlineScripts(html);
  for (let i = 0; i < scripts.length; i += 1) {
    const clean = stripJsComments(scripts[i]);
    if (/\.(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(/.test(clean)) {
      failures.push(`${label}: executable HTML injection sink in script #${i}`);
    }
    if (/\bwindow\.prompt\s*\(/.test(clean)) {
      failures.push(`${label}: executable window.prompt() call in script #${i}`);
    }
    for (const line of clean.split('\n')) {
      if (line.includes("=== 'Main Studio'")) continue;
      const m = BANNED_BRANDING_RE.exec(line);
      if (m) failures.push(`${label}: legacy branding "${m[0]}" in script #${i}`);
    }
  }
  const visibleHtml = stripScriptsAndStyles(html);
  if (/\bStudio\b/.test(visibleHtml)) {
    failures.push(`${label}: user-visible "Studio" copy detected`);
  }
}

function checkMcpAppMarkers(html, label, failures, { expectBridge = false } = {}) {
  const hostBarTag = (/<div[^>]*id="hostAuthBar"[^>]*>/.exec(html) || [])[0] || '';
  if (!hostBarTag) failures.push(`${label}: missing #hostAuthBar`);
  else if (!/\bhidden\b/.test(hostBarTag)) failures.push(`${label}: #hostAuthBar must be hidden in MCP App HTML`);

  if (!html.includes('--tk-on-brand')) failures.push(`${label}: missing --tk-on-brand contrast token`);
  if (!html.includes('--tk-on-risk')) failures.push(`${label}: missing --tk-on-risk contrast token`);
  if (!/@container\s+mm-shell\b/.test(html)) failures.push(`${label}: missing @container mm-shell rules`);

  const scripts = extractInlineScripts(html);
  const appIdx = scripts.findIndex(
    (s) => s.includes('function initHostAuthBar()') && s.includes('window.__tkStudioUpdate ='),
  );
  if (appIdx === -1) {
    failures.push(`${label}: missing inline app script defining initHostAuthBar/__tkStudioUpdate`);
  } else {
    const appCode = scripts[appIdx];
    if (
      !/typeof\s+window\.__tkHostApi\s*!==\s*['"]function['"]/.test(appCode) ||
      !/el\.hostAuthBar\.hidden\s*=\s*false/.test(appCode)
    ) {
      failures.push(`${label}: initHostAuthBar() must unhide #hostAuthBar when window.__tkHostApi is present`);
    }
  }
  if (expectBridge) {
    const bridgeIdx = scripts.findIndex(
      (s) => s.includes('window.__tkStudioCallTool =') && s.includes('window.__tkHostApi ='),
    );
    if (bridgeIdx === -1) {
      failures.push(`${label}: missing inline bridge script defining __tkStudioCallTool/__tkHostApi`);
    } else if (appIdx !== -1 && bridgeIdx >= appIdx) {
      failures.push(`${label}: bridge script (#${bridgeIdx}) must load before app script (#${appIdx})`);
    }
  }
}

function runHostAuthBarSmokeInVm(html, label, failures, { expectVisible = false } = {}) {
  const scripts = extractInlineScripts(html);
  const appCode = scripts.find((s) => s.includes('function initHostAuthBar()'));
  if (!appCode) return;
  const start = appCode.indexOf('function initHostAuthBar()');
  const end = appCode.indexOf('initHostAuthBar();', start);
  if (start === -1 || end === -1) {
    failures.push(`${label}: could not locate initHostAuthBar() invocation`);
    return;
  }
  const hostAuthBar = { hidden: true };
  const makeBtn = () => ({ hidden: true, textContent: '', onclick: null, addEventListener() {} });
  const el = {
    hostAuthBar,
    hostAuthBtn: makeBtn(),
    hostVaultBtn: makeBtn(),
    hostConfirmsBtn: makeBtn(),
    hostVaultError: { textContent: '', hidden: true },
    hostVaultDialog: null,
    hostVaultCancel: null,
    hostVaultPass: null,
    hostVaultForm: null,
    hostConfirmDialog: null,
    hostConfirmAccept: null,
    hostConfirmReject: null,
  };
  const win = expectVisible
    ? {
        __tkHostApi: async () => ({ privateVault: { initialised: false, unlocked: false }, pendingConfirms: 0 }),
      }
    : {};
  const ctx = vm.createContext({
    window: win,
    el,
    setStatus() {},
    say: (key) => key,
    clearSessionData() {},
    renderAll() {},
    callTool: async () => ({}),
  });
  try {
    const snippet = appCode.slice(start, end + 'initHostAuthBar();'.length);
    new vm.Script(snippet, { filename: 'initHostAuthBar.inline.js' }).runInContext(ctx);
    if (expectVisible && hostAuthBar.hidden !== false) {
      failures.push(`${label}: #hostAuthBar stayed hidden when window.__tkHostApi was defined`);
    }
    if (!expectVisible && hostAuthBar.hidden !== true) {
      failures.push(`${label}: #hostAuthBar unexpectedly unhid without window.__tkHostApi`);
    }
  } catch (err) {
    failures.push(`${label}: initHostAuthBar threw in vm sandbox: ${err?.message || err}`);
  }
}

function runCoreScriptsInVm(html, label, failures) {
  const scripts = extractInlineScripts(html);
  const win = {};
  const ctx = vm.createContext({
    window: win,
    console,
    Math,
    Number,
    String,
    Boolean,
    Object,
    Array,
    JSON,
    Set,
    Map,
    RegExp,
    Date,
    Error,
    TypeError,
    RangeError,
    Symbol,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    structuredClone,
  });
  for (const spec of CORE_GLOBALS) {
    const code = scripts.find((s) => s.includes(spec.marker));
    if (!code) {
      failures.push(`${label}: missing inlined core script for ${spec.name}`);
      continue;
    }
    try {
      new vm.Script(code, { filename: `${spec.name}.inline.js` }).runInContext(ctx);
      const err = spec.verify(win[spec.name]);
      if (err) failures.push(`${label}: ${err}`);
    } catch (err) {
      failures.push(`${label}: ${spec.name} threw in vm sandbox: ${err?.message || err}`);
    }
  }
}

async function runEphemeralSmoke() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-ui-smoke-'));
  const vaultRoot = path.join(tmpDir, 'vault');
  const configDir = path.join(tmpDir, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  // Never read or make a key in the real Keychain of a Mac for a vault that is thrown away.
  process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
  const { server } = createStudioServer({ vaultRoot, configDir, autoLockMs: 0, researchKeyHex });
  const failures = [];
  const checks = [];

  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const rootRes = await httpGet(`${baseUrl}/`);
    if (rootRes.status !== 200) failures.push(`GET / returned HTTP ${rootRes.status}`);
    checkCsp(rootRes.headers['content-security-policy'], 'GET /', failures);
    checkHtmlSafetyAndCopy(rootRes.text, 'GET /', failures);
    checks.push('GET / 200 + CSP + copy');

    const appRes = await httpGet(`${baseUrl}/app`);
    if (appRes.status !== 200) failures.push(`GET /app returned HTTP ${appRes.status}`);
    checkCsp(appRes.headers['content-security-policy'], 'GET /app', failures);
    checkHtmlSafetyAndCopy(appRes.text, 'GET /app', failures);
    checkMcpAppMarkers(appRes.text, 'GET /app', failures, { expectBridge: true });
    runCoreScriptsInVm(appRes.text, 'GET /app', failures);
    runHostAuthBarSmokeInVm(appRes.text, 'GET /app', failures, { expectVisible: true });
    checks.push('GET /app 200 + CSP + safety + tokens + @container + bridge/auth + VM');

    const mcpHtml = buildMcpAppHtml({ mcpBridgeJs: '' });
    checkHtmlSafetyAndCopy(mcpHtml, 'buildMcpAppHtml', failures);
    checkMcpAppMarkers(mcpHtml, 'buildMcpAppHtml', failures, { expectBridge: false });
    runCoreScriptsInVm(mcpHtml, 'buildMcpAppHtml', failures);
    runHostAuthBarSmokeInVm(mcpHtml, 'buildMcpAppHtml', failures, { expectVisible: false });
    checks.push('buildMcpAppHtml safety + #hostAuthBar hidden + VM');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return { checks, failures };
}

async function runLiveSmoke(liveUrl, { caPath = '' }) {
  const base = liveUrl.replace(/\/+$/, '');
  const failures = [];
  const checks = [];
  let ca = null;
  if (caPath) {
    const resolvedCa = path.resolve(caPath);
    if (!fs.existsSync(resolvedCa)) throw new Error(`CA certificate file not found: ${resolvedCa}`);
    ca = [...tls.rootCertificates, fs.readFileSync(resolvedCa)];
  }

  const healthRes = await httpGet(`${base}/api/health`, { ca });
  if (healthRes.status !== 200) {
    failures.push(`GET /api/health returned HTTP ${healthRes.status}`);
  } else {
    try {
      const data = JSON.parse(healthRes.text);
      if (!data?.ok) failures.push('GET /api/health JSON missing ok: true');
    } catch {
      failures.push('GET /api/health returned non-JSON response');
    }
  }
  checks.push('GET /api/health 200');

  const appRes = await httpGet(`${base}/app`, { ca });
  if (appRes.status !== 200) failures.push(`GET /app returned HTTP ${appRes.status}`);
  checkCsp(appRes.headers['content-security-policy'], 'GET /app', failures);
  checkHtmlSafetyAndCopy(appRes.text, 'GET /app', failures);
  checkMcpAppMarkers(appRes.text, 'GET /app', failures, { expectBridge: true });
  // Security: never execute untrusted inline <script> fetched from --live <url> inside node:vm.
  checks.push('GET /app 200 + CSP + safety + tokens + @container + bridge/auth');

  return { checks, failures };
}

export async function runUiSmokeCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log('Usage: node scripts/ui-smoke-check.mjs [--ephemeral | --live <url> [--ca <path>]] [--json] [--quiet]');
    return 0;
  }
  const { checks, failures } =
    opts.mode === 'live' ? await runLiveSmoke(opts.liveUrl, { caPath: opts.caPath }) : await runEphemeralSmoke();
  const ok = failures.length === 0;
  const summary = ok
    ? `UI smoke (${opts.mode}) passed ${checks.length}/${checks.length} checks.`
    : `UI smoke (${opts.mode}) failed ${failures.length} check(s): ${failures.join('; ')}`;
  printReport({
    status: ok ? 'OK' : 'FAIL',
    exitCode: ok ? 0 : 1,
    summary,
    next: ok
      ? 'UI smoke checks are green; proceed with test:ai or live verification.'
      : 'Fix the reported CSP, DOM sink, branding, token, or VM execution errors before pushing.',
    checks: ok ? checks : failures,
    json: opts.json,
    quiet: opts.quiet,
  });
  return ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runUiSmokeCli()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      printReport({
        status: 'FAIL',
        exitCode: 1,
        summary: `UI smoke error: ${err?.message || err}`,
        next: 'Verify CLI flags, target URL reachability, and server startup environment.',
        checks: [],
        json: process.argv.includes('--json'),
        quiet: process.argv.includes('--quiet'),
      });
      process.exitCode = 1;
    });
}
