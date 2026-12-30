// Regression guard: prevent user-visible "Studio" branding from returning,
// and verify that silent legacy studio-* runtime fallbacks are removed (fail-loud).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { APP_URI, SERVER_INFO, resolveDefaultVaultRoot } from '../src/mcp-html.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);
const REPO_ROOT = path.resolve(PKG_DIR, '..', '..');

const BANNED_BRANDING_RE =
  /\b(?:ThoughtKnot Studio|Mission Studio|Visual Studio|Unified Studio|Studio UI|local Studio|restart Studio|Studio started|Studio host|Studio Publisher|Main Studio)\b/i;

function dispatchHttp(server, { method = 'GET', url = '/', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const rawBody = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'localhost:8787',
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headers = {};
    const chunks = [];
    res.setHeader = (k, v) => {
      res.headers[k.toLowerCase()] = v;
    };
    res.writeHead = (code, hdrs = {}) => {
      res.statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) res.headers[k.toLowerCase()] = v;
    };
    res.write = (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    res.end = (chunk) => {
      if (chunk) res.write(chunk);
      const text = Buffer.concat(chunks).toString('utf8');
      resolve({
        status: res.statusCode,
        headers: res.headers,
        text,
        json: () => JSON.parse(text),
      });
    };
    server.emit('request', req, res);
  });
}

test('zero user-visible "Studio" branding across UI, MCP schemas, package metadata, and README', () => {
  const webFiles = fs
    .readdirSync(path.join(PKG_DIR, 'web'))
    .filter((f) => /\.(html|js|css|json)$/.test(f))
    .map((f) => path.join(PKG_DIR, 'web', f));
  const files = [
    ...webFiles,
    path.join(PKG_DIR, 'src', 'mcp-html.mjs'),
    path.join(PKG_DIR, 'src', 'mcp-tools-schema.mjs'),
    path.join(PKG_DIR, 'src', 'watcher-mcp.mjs'),
    path.join(PKG_DIR, 'package.json'),
    path.join(REPO_ROOT, 'package.json'),
    path.join(REPO_ROOT, 'README.md'),
  ];

  const violations = [];
  for (const fp of files) {
    const rel = path.relative(REPO_ROOT, fp);
    const lines = fs.readFileSync(fp, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (
        (rel.endsWith('stage2-slash-actions.js') || rel.endsWith('research-scope.js')) &&
        line.includes("=== 'Main Studio'")
      ) {
        return;
      }
      if (rel.endsWith('mission-theme.css') && line.trim().startsWith('/*')) return;
      const m = BANNED_BRANDING_RE.exec(line);
      if (m) violations.push(`${rel}:${idx + 1}: "${m[0]}"`);
    });
  }
  assert.deepEqual(violations, [], `Found leftover user-visible Studio branding:\n${violations.join('\n')}`);
});

test('MCP server identity and tools are strictly canonical and refuse legacy aliases', async () => {
  assert.equal(SERVER_INFO.name, 'thoughtknot');
  assert.equal(APP_URI, 'ui://thoughtknot/app.html');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-no-studio-mcp-'));
  try {
    const { handleRequest, close } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'none.json'),
    });
    const toolsRes = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const names = toolsRes.result.tools.map((t) => t.name);
    assert.ok(names.length >= 20);
    for (const name of names) {
      assert.ok(name === 'open_thoughtknot' || name.startsWith('thoughtknot_'), `Unexpected tool name: ${name}`);
      assert.ok(!name.toLowerCase().includes('studio'), `Tool name still contains studio: ${name}`);
    }

    const legacyOpen = await handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'open_thoughtknot_studio', arguments: {} },
    });
    assert.equal(legacyOpen.error.code, -32602);
    assert.match(legacyOpen.error.message, /Unknown tool/i);

    const legacySnap = await handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'studio_app_snapshot', arguments: {} },
    });
    assert.equal(legacySnap.error.code, -32602);
    assert.match(legacySnap.error.message, /Unknown tool/i);
    close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Fail-loud: legacy studio.json, studio-vault, STUDIO_VAULT_ROOT, /studio, /api/studio/rpc, and x-studio-csrf are not silently accepted', async () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-strict-home-'));
  const cfgDir = path.join(fakeHome, '.config', 'thoughtknot');
  const legacyVault = path.join(fakeHome, '.thoughtknot', 'studio-vault');
  const canonicalVault = path.join(fakeHome, '.thoughtknot', 'vault');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.mkdirSync(legacyVault, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'studio.json'), JSON.stringify({ fastmailMailbox: 'LegacyMail' }));

  try {
    // 1. Settings does NOT silently read legacy studio.json.
    const settings = new AppSettingsStore({ configDir: cfgDir });
    assert.equal(settings.getSettings().fastmailMailbox, 'References');

    // 2. Default vault ignores STUDIO_VAULT_ROOT and does NOT fall back to studio-vault.
    assert.equal(resolveDefaultVaultRoot(fakeHome, {}), canonicalVault);
    assert.equal(resolveDefaultVaultRoot(fakeHome, { STUDIO_VAULT_ROOT: '/custom/legacy' }), canonicalVault);
    assert.equal(
      resolveDefaultVaultRoot(fakeHome, { THOUGHTKNOT_VAULT_ROOT: '/custom/new', STUDIO_VAULT_ROOT: '/custom/legacy' }),
      '/custom/new',
    );

    // 3. Legacy /studio HTML, /api/studio/rpc, and x-studio-csrf are rejected.
    const cleanVault = path.join(fakeHome, 'clean-vault');
    fs.mkdirSync(cleanVault, { recursive: true });
    const { server, accessSecret } = createStudioServer({
      vaultRoot: cleanVault,
      configDir: cfgDir,
      autoLockMs: 0,
      researchKeyHex,
    });
    try {
      const legacyPage = await dispatchHttp(server, { url: '/studio' });
      assert.equal(legacyPage.status, 404);

      const login = await dispatchHttp(server, {
        method: 'POST',
        url: '/api/auth/login',
        headers: { 'content-type': 'application/json' },
        body: { secret: accessSecret },
      });
      const cookie = login.headers['set-cookie'].split(';')[0];
      const { csrf } = login.json();

      const legacyCsrf = await dispatchHttp(server, {
        method: 'POST',
        url: '/api/thoughtknot/rpc',
        headers: { cookie, 'x-studio-csrf': csrf, 'content-type': 'application/json' },
        body: { name: 'thoughtknot_app_snapshot', arguments: {} },
      });
      assert.equal(legacyCsrf.status, 403);

      const legacyRpc = await dispatchHttp(server, {
        method: 'POST',
        url: '/api/studio/rpc',
        headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
        body: { name: 'thoughtknot_app_snapshot', arguments: {} },
      });
      assert.equal(legacyRpc.status, 404);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});
