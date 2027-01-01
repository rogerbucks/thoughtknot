// Tests for Issue #3295: released daily plugin copy, real package version badge,
// hot-reload OFF by default, --dev disposable vault mode, and 1-step rollback.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { PKG_VERSION, SERVER_INFO, buildMcpAppHtml, getRuntimeInfo } from '../src/mcp-html.mjs';
import { createHotReloadDispatcher, createStudioMcpHandler, parseMcpCliArgs } from '../src/mcp-server.mjs';
import { createStudioServer } from '../src/server.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(PKG_DIR, '..', '..');
const RELEASE_SCRIPT = path.join(REPO_ROOT, 'scripts', 'plugin-release.mjs');
const MCP_SERVER_PATH = path.join(PKG_DIR, 'src', 'mcp-server.mjs');
const DEV_PLUGIN_DIR = path.join(REPO_ROOT, 'plugins', 'thoughtknot-dev');
const DAILY_PLUGIN_DIR = path.join(REPO_ROOT, 'plugins', 'thoughtknot');

const UNSAFE_SINK_RE = /\b(?:innerHTML|outerHTML|insertAdjacentHTML|window\.prompt\s*\()/;

function writeModule(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(filePath, future, future);
}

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
      resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
    };
    server.emit('request', req, res);
  });
}

function startMcpCli(args, envOverrides = {}) {
  const proc = spawn(process.execPath, [MCP_SERVER_PATH, ...args], {
    env: { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', ...envOverrides },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rl = readline.createInterface({ input: proc.stdout });
  const pending = new Map();
  let stderr = '';
  proc.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    if (msg.id !== undefined && pending.has(msg.id)) {
      const { resolve } = pending.get(msg.id);
      pending.delete(msg.id);
      resolve(msg);
    }
  });
  const send = (msg) =>
    new Promise((resolve, reject) => {
      pending.set(msg.id, { resolve, reject });
      proc.stdin.write(JSON.stringify(msg) + '\n');
    });
  const stop = async () => {
    rl.close();
    proc.kill('SIGTERM');
    await new Promise((resolve) => proc.once('exit', resolve));
  };
  return { proc, send, stop, getStderr: () => stderr };
}

test('SERVER_INFO.version matches package.json and getRuntimeInfo reads release.json when present', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8'));
  assert.equal(PKG_VERSION, pkg.version);
  assert.equal(SERVER_INFO.version, pkg.version);
  assert.equal(SERVER_INFO.name, 'thoughtknot');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-runtime-meta-'));
  try {
    fs.writeFileSync(
      path.join(tmp, 'release.json'),
      JSON.stringify({ version: '0.10.0', tag: '0.10.0-test', commit: 'abc1234', ship: 4 }),
    );
    const info = getRuntimeInfo({ devMode: false, hotReload: false, releaseDir: tmp });
    assert.deepEqual(info, {
      version: '0.10.0',
      mode: 'release',
      releaseTag: '0.10.0-test',
      ship: 4,
      commit: 'abc1234',
      hotReload: false,
      appAddress: `http://localhost:${Number(process.env.THOUGHTKNOT_PORT) || 8787}`,
    });
    const devInfo = getRuntimeInfo({ devMode: true, hotReload: true, releaseDir: tmp });
    assert.equal(devInfo.mode, 'dev');
    assert.equal(devInfo.hotReload, true);

    const before = process.env.THOUGHTKNOT_PORT;
    process.env.THOUGHTKNOT_PORT = '9100';
    try {
      assert.equal(getRuntimeInfo({ https: true }).appAddress, 'https://localhost:9100');
      assert.equal(getRuntimeInfo({ devMode: true }).appAddress, 'http://localhost:9100');
      delete process.env.THOUGHTKNOT_PORT;
      assert.equal(getRuntimeInfo({ devMode: true }).appAddress, '', 'a test plugin never points at the real notes');
    } finally {
      if (before === undefined) delete process.env.THOUGHTKNOT_PORT;
      else process.env.THOUGHTKNOT_PORT = before;
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('the link to the app uses https when it is set up, and unreadable settings do not stop the plugin', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-runtime-https-'));
  const addressWith = async (getSettings) => {
    const mcp = createStudioMcpHandler({
      vaultRoot: tmp,
      configPath: path.join(tmp, 'missing.json'),
      settingsStore: { configDir: tmp, getSettings, getPublicStatus: () => ({ settings: {} }) },
    });
    try {
      const params = { name: 'thoughtknot_app_snapshot', arguments: {} };
      const out = await mcp.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
      return out.result.structuredContent.runtime.appAddress;
    } finally {
      mcp.close?.();
    }
  };
  try {
    assert.match(await addressWith(() => ({ tlsCertPath: '/made/up.pem' })), /^https:/);
    assert.match(
      await addressWith(() => {
        throw new Error('bad JSON');
      }),
      /^http:/,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('collectStudioSnapshot().runtime and GET /api/status expose version and mode', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-runtime-status-'));
  const vaultRoot = path.join(tmp, 'vault');
  const configDir = path.join(tmp, 'config');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(configDir, { recursive: true });
  const researchKeyHex = crypto.randomBytes(32).toString('hex');

  const mcp = createStudioMcpHandler({
    vaultRoot,
    configPath: path.join(configDir, 'missing.json'),
    devMode: true,
    hotReload: true,
  });
  try {
    const init = await mcp.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(init.result.serverInfo.version, PKG_VERSION);
    const snap = await mcp.handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_app_snapshot', arguments: {} },
    });
    assert.equal(snap.result.structuredContent.runtime.version, PKG_VERSION);
    assert.equal(snap.result.structuredContent.runtime.mode, 'dev');
    assert.equal(snap.result.structuredContent.runtime.hotReload, true);
  } finally {
    mcp.close();
  }

  const { server, accessSecret } = createStudioServer({ vaultRoot, configDir, autoLockMs: 0, researchKeyHex });
  try {
    const login = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const status = await dispatchHttp(server, { url: '/api/status', headers: { cookie } });
    assert.equal(status.status, 200);
    assert.equal(status.json().runtime.version, PKG_VERSION);
    assert.equal(status.json().runtime.mode, 'release');
    assert.equal(status.json().runtime.hotReload, false);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('both MCP App (/app) and browser PWA (/) render version badge with zero unsafe DOM sinks', () => {
  const mcpHtml = buildMcpAppHtml();
  assert.ok(mcpHtml.includes('id="appVersionBadge"'), 'mcp-shell.html missing appVersionBadge');
  assert.ok(mcpHtml.includes('appVersionBadge'), 'mcp-app.js missing appVersionBadge wiring');

  const indexHtml = fs.readFileSync(path.join(PKG_DIR, 'web', 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(PKG_DIR, 'web', 'app.js'), 'utf8');
  const mcpAppJs = fs.readFileSync(path.join(PKG_DIR, 'web', 'mcp-app.js'), 'utf8');
  assert.ok(indexHtml.includes('id="app-version-badge"'), 'index.html missing app-version-badge');
  assert.ok(appJs.includes('app-version-badge'), 'app.js missing app-version-badge wiring');

  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(UNSAFE_SINK_RE.test(stripComments(appJs)), false, 'web/app.js must not use unsafe DOM sinks');
  assert.equal(UNSAFE_SINK_RE.test(stripComments(mcpAppJs)), false, 'web/mcp-app.js must not use unsafe DOM sinks');

  const mcpShell = fs.readFileSync(path.join(PKG_DIR, 'web', 'mcp-shell.html'), 'utf8');
  assert.ok(
    mcpShell.indexOf('{{BRIDGE_JS}}') < mcpShell.indexOf('{{APP_JS}}'),
    '{{BRIDGE_JS}} must precede {{APP_JS}} in mcp-shell.html',
  );
});

test('createHotReloadDispatcher({ hotReload: false }) loads once and ignores subsequent file edits', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-no-reload-'));
  const handlersPath = path.join(dir, 'handlers.mjs');
  let dispatch;
  try {
    writeModule(
      handlersPath,
      [
        `export function createStudioMcpHandler() {`,
        `  return {`,
        `    async handleRequest(msg) { return { jsonrpc: '2.0', id: msg.id, result: { v: 'first' } }; },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );
    dispatch = await createHotReloadDispatcher({ handlersPath, srcDir: dir, hotReload: false });
    const first = await dispatch({ id: 1 });
    assert.deepEqual(first.result, { v: 'first' });

    writeModule(
      handlersPath,
      [
        `export function createStudioMcpHandler() {`,
        `  return {`,
        `    async handleRequest(msg) { return { jsonrpc: '2.0', id: msg.id, result: { v: 'second' } }; },`,
        `    close() {},`,
        `  };`,
        `}`,
        '',
      ].join('\n'),
    );
    const second = await dispatch({ id: 2 });
    assert.deepEqual(second.result, { v: 'first' });
  } finally {
    dispatch?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI flags: --dev refused with external-research; default CLI disables hot-reload; --dev enables reload + disposable vault', async () => {
  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 't1', '--dev']),
    /--dev cannot be used with --profile external-research/,
  );

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-cli-mode-'));
  const realVault = path.join(tmp, 'real-vault');
  const devMarkerVault = path.join(os.tmpdir(), 'thoughtknot-dev-vault');
  const fakeHome = path.join(tmp, 'home');
  const cfgDir = path.join(fakeHome, '.config', 'thoughtknot');
  fs.mkdirSync(realVault, { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'thoughtknot.json'), JSON.stringify({ vaultRoot: realVault }));
  const sentinelTopic = `real-only-${Date.now()}`;
  const seeded = createStudioMcpHandler({ vaultRoot: realVault, configPath: path.join(cfgDir, 'none.json') });
  await seeded.handleRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'thoughtknot_propose_note', arguments: { name: 'Real Secret Note', topic: sentinelTopic } },
  });
  seeded.close();

  const defaultCli = startMcpCli(['--vault', path.join(tmp, 'default-vault')], {
    HOME: fakeHome,
    THOUGHTKNOT_VAULT_ROOT: '',
    THOUGHTKNOT_DEV: '',
    THOUGHTKNOT_MCP_HOT_RELOAD: '',
  });
  try {
    const snap = await defaultCli.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'thoughtknot_app_snapshot', arguments: {} },
    });
    assert.equal(snap.result.structuredContent.runtime.mode, 'release');
    assert.equal(snap.result.structuredContent.runtime.hotReload, false);
  } finally {
    await defaultCli.stop();
  }

  const devCli = startMcpCli(['--dev'], {
    HOME: fakeHome,
    THOUGHTKNOT_VAULT_ROOT: '',
    THOUGHTKNOT_DEV: '',
    THOUGHTKNOT_MCP_WATCH: '0',
  });
  try {
    const snap = await devCli.send({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_app_snapshot', arguments: {} },
    });
    const sc = snap.result.structuredContent;
    assert.equal(sc.runtime.mode, 'dev');
    assert.equal(sc.runtime.hotReload, true);
    assert.equal(
      sc.items.some((it) => it.topic === sentinelTopic),
      false,
      '--dev must NOT open the ambient real vault from thoughtknot.json',
    );
    assert.ok(fs.existsSync(devMarkerVault), '--dev should create disposable temp vault directory');
  } finally {
    await devCli.stop();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('scripts/plugin-release.mjs installs immutable copies, updates atomically, and rolls back in 1 step', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-plugin-release-'));
  const fakeRepo = path.join(tmp, 'repo');
  const releasesDir = path.join(tmp, 'releases');
  const pkgSrc = path.join(fakeRepo, 'packages', 'thoughtknot', 'src');
  const pluginSrc = path.join(fakeRepo, 'plugins', 'thoughtknot');
  fs.mkdirSync(pkgSrc, { recursive: true });
  fs.mkdirSync(pluginSrc, { recursive: true });
  fs.writeFileSync(
    path.join(fakeRepo, 'packages', 'thoughtknot', 'package.json'),
    JSON.stringify({ name: '@thoughtknot/app', version: '0.10.0' }),
  );
  fs.writeFileSync(path.join(pkgSrc, 'mcp-server.mjs'), '// v1\n');
  fs.writeFileSync(path.join(pluginSrc, 'plugin.json'), JSON.stringify({ name: 'thoughtknot', version: '0.10.0' }));
  fs.writeFileSync(path.join(pluginSrc, 'mcp_config.json'), JSON.stringify({ mcpServers: {} }));

  try {
    const plainInstall = execFileSync(
      process.execPath,
      [
        RELEASE_SCRIPT,
        'install',
        '--source-dir',
        fakeRepo,
        '--releases-dir',
        releasesDir,
        '--tag',
        'v1',
        '--skip-npm-install',
      ],
      { encoding: 'utf8' },
    );
    assert.match(plainInstall, /=== SCRIPT REPORT ===/);
    assert.match(plainInstall, /Status: OK \(exit 0\)/);

    // Edit source repo; installed v1 snapshot must stay untouched.
    fs.writeFileSync(path.join(pkgSrc, 'mcp-server.mjs'), '// v2\n');
    fs.writeFileSync(
      path.join(fakeRepo, 'packages', 'thoughtknot', 'package.json'),
      JSON.stringify({ name: '@thoughtknot/app', version: '0.11.0' }),
    );
    const v1Server = fs.readFileSync(
      path.join(releasesDir, 'releases', 'v1', 'packages', 'thoughtknot', 'src', 'mcp-server.mjs'),
      'utf8',
    );
    assert.equal(v1Server, '// v1\n');

    const v2Json = JSON.parse(
      execFileSync(
        process.execPath,
        [
          RELEASE_SCRIPT,
          'install',
          '--source-dir',
          fakeRepo,
          '--releases-dir',
          releasesDir,
          '--tag',
          'v2',
          '--skip-npm-install',
          '--json',
        ],
        { encoding: 'utf8' },
      ),
    );
    assert.equal(v2Json.releaseId, 'v2');
    assert.equal(v2Json.previousReleaseId, 'v1');
    const v2Cfg = JSON.parse(
      fs.readFileSync(path.join(releasesDir, 'current', 'plugins', 'thoughtknot', 'mcp_config.json'), 'utf8'),
    );
    assert.ok(v2Cfg.mcpServers.thoughtknot.args.some((arg) => arg.endsWith('exec node "$1" --plugin')));
    assert.ok(
      v2Cfg.mcpServers.thoughtknot.args.includes(
        path.join(releasesDir, 'releases', 'v2', 'packages', 'thoughtknot', 'src', 'mcp-server.mjs'),
      ),
    );

    const listJson = JSON.parse(
      execFileSync(process.execPath, [RELEASE_SCRIPT, 'list', '--releases-dir', releasesDir, '--json'], {
        encoding: 'utf8',
      }),
    );
    assert.equal(listJson.releases.length, 2);

    const rollbackJson = JSON.parse(
      execFileSync(process.execPath, [RELEASE_SCRIPT, 'rollback', '--releases-dir', releasesDir, '--json'], {
        encoding: 'utf8',
      }),
    );
    assert.equal(rollbackJson.releaseId, 'v1');

    const statusJson = JSON.parse(
      execFileSync(process.execPath, [RELEASE_SCRIPT, 'status', '--releases-dir', releasesDir, '--json'], {
        encoding: 'utf8',
      }),
    );
    assert.equal(statusJson.current.id, 'v1');
    assert.equal(statusJson.previous.id, 'v2');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('daily and dev plugin manifests have distinct identities and valid config', () => {
  const daily = JSON.parse(fs.readFileSync(path.join(DAILY_PLUGIN_DIR, 'plugin.json'), 'utf8'));
  const dev = JSON.parse(fs.readFileSync(path.join(DEV_PLUGIN_DIR, 'plugin.json'), 'utf8'));
  const devCfg = JSON.parse(fs.readFileSync(path.join(DEV_PLUGIN_DIR, 'mcp_config.json'), 'utf8'));

  assert.equal(daily.name, 'thoughtknot');
  assert.equal(daily.version, PKG_VERSION);
  assert.equal(dev.name, 'thoughtknot-dev');
  assert.equal(dev.version, PKG_VERSION);
  assert.equal(dev.disabled, true);
  assert.deepEqual(Object.keys(devCfg.mcpServers), ['thoughtknot-dev']);
  assert.ok(devCfg.mcpServers['thoughtknot-dev'].args.some((a) => String(a).includes('--dev')));
});
