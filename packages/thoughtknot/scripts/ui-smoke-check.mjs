#!/usr/bin/env node
// Zero-dependency repeatable UI smoke verifier for ThoughtKnot.
// Modes:
//   --ephemeral (default)  Starts a temp server on a loopback port against a temp vault & configDir.
//   --live <url>           Checks <url>/api/health and <url>/app over HTTP/HTTPS.
//   --insecure             Allow self-signed/local dev TLS certs in --live mode only.
//   --json / --quiet       Suppress human-readable SCRIPT REPORT footer for machine piping.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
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

function extractInlineScripts(html) {
  const scripts = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    scripts.push(m[1] || '');
  }
  return scripts;
}

function stripScriptsAndStyles(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function parseCliArgs(argv) {
  const opts = { mode: 'ephemeral', liveUrl: '', insecure: false, json: false, quiet: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--ephemeral') {
      opts.mode = 'ephemeral';
    } else if (arg === '--live') {
      opts.mode = 'live';
      opts.liveUrl = argv[++i] || '';
      if (!opts.liveUrl) throw new Error('--live requires a target URL.');
    } else if (arg === '--insecure') {
      opts.insecure = true;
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
  if (opts.insecure && opts.mode !== 'live') {
    throw new Error('--insecure is only valid with --live <url>.');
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

function httpGet(targetUrl, { insecure = false, timeoutMs = 15_000 } = {}) {
  const u = new URL(targetUrl);
  const lib = u.protocol === 'https:' ? https : http;
  const reqOpts = {
    method: 'GET',
    hostname: u.hostname,
    port: u.port || (u.protocol === 'https:' ? 443 : 80),
    path: `${u.pathname}${u.search}`,
    timeout: timeoutMs,
    ...(u.protocol === 'https:' && insecure ? { rejectUnauthorized: false } : {}),
  };
  return new Promise((resolve, reject) => {
    const req = lib.request(reqOpts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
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

function checkMcpAppMarkers(html, label, failures) {
  const hostBarTag = (/<div[^>]*id="hostAuthBar"[^>]*>/.exec(html) || [])[0] || '';
  if (!hostBarTag) failures.push(`${label}: missing #hostAuthBar`);
  else if (!/\bhidden\b/.test(hostBarTag)) failures.push(`${label}: #hostAuthBar must be hidden in MCP App HTML`);

  if (!html.includes('--tk-on-brand')) failures.push(`${label}: missing --tk-on-brand contrast token`);
  if (!html.includes('--tk-on-risk')) failures.push(`${label}: missing --tk-on-risk contrast token`);
  if (!/@container\s+mm-shell\b/.test(html)) failures.push(`${label}: missing @container mm-shell rules`);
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
    checkMcpAppMarkers(appRes.text, 'GET /app', failures);
    runCoreScriptsInVm(appRes.text, 'GET /app', failures);
    checks.push('GET /app 200 + CSP + safety + tokens + @container + VM');

    const mcpHtml = buildMcpAppHtml({ mcpBridgeJs: '' });
    checkHtmlSafetyAndCopy(mcpHtml, 'buildMcpAppHtml', failures);
    checkMcpAppMarkers(mcpHtml, 'buildMcpAppHtml', failures);
    runCoreScriptsInVm(mcpHtml, 'buildMcpAppHtml', failures);
    checks.push('buildMcpAppHtml safety + #hostAuthBar hidden + VM');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return { checks, failures };
}

async function runLiveSmoke(liveUrl, { insecure }) {
  const base = liveUrl.replace(/\/+$/, '');
  const failures = [];
  const checks = [];

  const healthRes = await httpGet(`${base}/api/health`, { insecure });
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

  const appRes = await httpGet(`${base}/app`, { insecure });
  if (appRes.status !== 200) failures.push(`GET /app returned HTTP ${appRes.status}`);
  checkCsp(appRes.headers['content-security-policy'], 'GET /app', failures);
  checkHtmlSafetyAndCopy(appRes.text, 'GET /app', failures);
  checkMcpAppMarkers(appRes.text, 'GET /app', failures);
  runCoreScriptsInVm(appRes.text, 'GET /app', failures);
  checks.push('GET /app 200 + CSP + safety + tokens + @container + VM');

  return { checks, failures };
}

export async function runUiSmokeCli(argv = process.argv.slice(2)) {
  const opts = parseCliArgs(argv);
  if (opts.help) {
    console.log('Usage: node scripts/ui-smoke-check.mjs [--ephemeral | --live <url> [--insecure]] [--json] [--quiet]');
    return 0;
  }
  const { checks, failures } =
    opts.mode === 'live' ? await runLiveSmoke(opts.liveUrl, { insecure: opts.insecure }) : await runEphemeralSmoke();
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
