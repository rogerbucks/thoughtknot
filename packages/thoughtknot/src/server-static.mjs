// Static PWA file serving, /app HTTP bridge HTML, and JSON HTTP utilities.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMcpAppHtml } from './mcp-handlers.mjs';
import { Refusal } from './schema.mjs';
import { applyLook } from './text-size-css.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(THIS_DIR, '..', 'web');
const ROUTER_PATH = path.resolve(THIS_DIR, 'router.mjs');

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MIME = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
});

const HTTP_BRIDGE_JS = `${fs.readFileSync(path.join(WEB_DIR, 'space-address.js'), 'utf8')}
  (function () {
    const space = window.__TK_SPACE__;
    async function signInWithModal() {
      if (!window.__TK_PASSKEYS__ || typeof window.__TK_PASSKEYS__.openNativeAuthDialog !== 'function') {
        throw new Error('Sign-in dialog unavailable.');
      }
      const data = await window.__TK_PASSKEYS__.openNativeAuthDialog();
      space.signedIn(data && data.csrf);
      return data;
    }
    window.__tkStudioCallTool = async function (name, args, _retryDepth = 0) {
      const csrf = await space.token('/api/thoughtknot/rpc');
      const r = await fetch(space.at('/api/thoughtknot/rpc'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-thoughtknot-csrf': csrf },
        body: JSON.stringify({ name, arguments: args || {} }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 403 && data.code === 'auth' && _retryDepth < 1) {
        await signInWithModal();
        return window.__tkStudioCallTool(name, args, _retryDepth + 1);
      }
      if (!r.ok || data.isError) throw new Error((data.content && data.content[0] && data.content[0].text) || data.error || 'RPC failed');
      return data;
    };
    window.__tkHostApi = async function (url, opts, _retryDepth = 0) {
      const csrf = await space.token(url);
      const method = (opts && opts.method) || 'GET';
      const headers = { 'x-thoughtknot-csrf': csrf };
      const file = opts && opts.file;
      if (opts && opts.body !== undefined) headers['content-type'] = 'application/json';
      if (file) Object.assign(headers, { 'content-type': file.type || 'application/octet-stream', 'x-thoughtknot-name': encodeURIComponent(file.name) });
      const r = await fetch(space.at(url), {
        method,
        credentials: 'same-origin',
        headers,
        body: file || (opts && opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
        signal: opts && opts.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (r.status === 403 && data.code === 'auth' && _retryDepth < 1 && !(opts && opts.skipAuthPrompt)) {
        await signInWithModal();
        return window.__tkHostApi(url, opts, _retryDepth + 1);
      }
      if (!r.ok) throw Object.assign(new Error((data.error && window.__TK_WHY__ ? window.__TK_WHY__(data, r.status) : data.error) || data.message || ('HTTP ' + r.status)), { status: r.status, code: data.code || '' });
      return data;
    };
    window.addEventListener('DOMContentLoaded', () => {
      window.__tkStudioCallTool('thoughtknot_app_snapshot', {}).then((res) => {
        if (typeof window.__tkStudioUpdate === 'function') window.__tkStudioUpdate(res.structuredContent);
      }).catch((err) => {
        const st = document.getElementById('status');
        if (st) st.textContent = 'Sign in required or error: ' + (err.message || err);
      });
    });
  })();
`;

export function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

/** `most` is for the few routes that take more than a screen usually sends. */
export async function readJsonBody(req, most = MAX_BODY_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > most) throw new Refusal('schema', `Request body exceeds ${most / 1024 / 1024} MB limit.`);
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Refusal('schema', 'Request body must be valid JSON.');
  }
}

export function statusForRefusal(code) {
  if (['locked', 'auth', 'ask_again', 'wrong_key', 'egress_blocked', 'trust', 'forbidden'].includes(code)) return 403;
  if (code === 'rate_limited') return 429;
  if (code === 'not_found') return 404;
  if (code === 'too_big') return 413;
  if (code === 'aborted' || code === 'already_exists' || code === 'conflict' || code === 'reload') return 409;
  if (code === 'precondition') return 428;
  if (code === 'confirm_required') return 202;
  if (code === 'ai_auth') return 502;
  if (code === 'ai_unavailable' || code === 'unavailable' || code === 'needs_repair') return 503;
  return 400;
}

/** The scripts written into the page, each by its hash, so that the browser runs no other (#3606). */
export function scriptHashes(html) {
  return html
    .split('<script>')
    .slice(1)
    .map((part) => part.slice(0, part.indexOf('</script>')))
    .map((script) => `'sha256-${crypto.createHash('sha256').update(script).digest('base64')}'`)
    .join(' ');
}

/** A test copy says so from the first moment, also before anybody has signed in. web/app-version.js adds the ship later. */
function markTest(html) {
  if (process.env.THOUGHTKNOT_TEST_COPY !== '1') return html;
  return html
    .replace('<title>ThoughtKnot</title>', '<title>TEST · ThoughtKnot</title>')
    .replace(/<span [^>]*id="app-?version-?badge"[^>]*><\/span>/i, (span) =>
      span
        .replace('class="mm-badge"', 'class="mm-badge tk-test-flag"')
        .replace(' hidden', '')
        .replace('></', '>TEST</'),
    );
}

export function serveStaticOrStudio(method, pathname, res) {
  if (method !== 'GET') return false;
  if (pathname === '/lib/router.mjs') {
    res.writeHead(200, {
      'content-type': MIME['.mjs'],
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(fs.readFileSync(ROUTER_PATH, 'utf8'));
    return true;
  }
  if (pathname === '/app' || pathname === '/app/') {
    const pwaHeadTags = [
      '  <link rel="manifest" href="/manifest.json" />',
      '  <link rel="icon" href="/icon.svg" type="image/svg+xml" />',
      '  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
      '  <meta name="theme-color" content="#0f172a" />',
      '  <meta name="apple-mobile-web-app-capable" content="yes" />',
      '  <meta name="apple-mobile-web-app-title" content="ThoughtKnot" />',
    ].join('\n');
    // The browser gets the fonts from the app itself. Antigravity can't, so there they are in the page.
    const html = markTest(
      buildMcpAppHtml({ mcpBridgeJs: HTTP_BRIDGE_JS, isServed: true }).replace(
        '</head>',
        () => `${pwaHeadTags}\n</head>`,
      ),
    );
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'content-security-policy': `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' ${scriptHashes(html)}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'`,
    });
    res.end(html);
    return true;
  }
  if (pathname.startsWith('/api/') || pathname === '/mcp/external') return false;
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (rel.includes('..')) {
    sendJson(res, 400, { error: 'Invalid path.' });
    return true;
  }
  const filePath = path.resolve(WEB_DIR, rel);
  if (!filePath.startsWith(WEB_DIR + path.sep) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    sendJson(res, 404, { error: 'Not found.' });
    return true;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': rel === 'index.html' ? 'no-store' : 'no-cache',
    'x-content-type-options': 'nosniff',
    ...(ext === '.html' ? { 'referrer-policy': 'no-referrer' } : {}),
    'content-security-policy':
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
  });
  if (ext === '.css') res.end(applyLook(fs.readFileSync(filePath, 'utf8')));
  else if (rel === 'index.html') res.end(markTest(fs.readFileSync(filePath, 'utf8')));
  else res.end(fs.readFileSync(filePath));
  return true;
}
