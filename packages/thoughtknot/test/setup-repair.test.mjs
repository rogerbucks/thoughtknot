// Requirements: #3181
// Tests for strict Setup & Repair detection, non-destructive repair actions, HTTP routes,
// MCP snapshot gating, UI asset wiring (zero innerHTML), and CLI fail-loud checks.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { createStudioMcpHandler } from '../src/mcp-server.mjs';
import { createStudioServer } from '../src/server.mjs';
import { createLegacyEntryCheck, KEYCHAIN_PAIRS } from '../src/setup-repair-inspect.mjs';
import { inspectSetupState, runMigrateLegacy, runPointToFolder, runStartFresh } from '../src/setup-repair.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const PKG_DIR = path.resolve(new URL('..', import.meta.url).pathname);
const INTAKE_CLI = path.join(PKG_DIR, 'src', 'intake.mjs');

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

test('the Keychain is asked once about what is in order, and again about what is not (#4004)', () => {
  const asked = [];
  const entries = {};
  const look = createLegacyEntryCheck((service) => {
    asked.push(service);
    return entries[service] ?? 'no';
  });
  const [settings, research] = KEYCHAIN_PAIRS;
  const answers = (result) => [result.map((pair) => pair.legacy), asked.splice(0)];

  entries[settings.legacy] = 'yes';
  entries[research.legacy] = 'unknown';
  const all = [settings.legacy, settings.canonical, research.legacy];
  assert.deepEqual(answers(look()), [[settings.legacy], all]);
  assert.deepEqual(answers(look()), [[settings.legacy], all], 'neither is in order yet');

  entries[settings.canonical] = 'yes';
  delete entries[research.legacy];
  assert.deepEqual(answers(look()), [[], all], 'Recheck sees what was put right');
  assert.deepEqual(answers(look()), [[], []], 'and then nothing is asked any more');
});

test('inspectSetupState detects legacy vault, split-brain vault, legacy/split config, legacy env vars (no value leak), and Keychain', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-setup-inspect-'));
  try {
    const cfgDir = path.join(home, '.config', 'thoughtknot');
    const vaultRoot = path.join(home, '.thoughtknot', 'vault');
    const legacyVault = path.join(home, '.thoughtknot', 'studio-vault');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.mkdirSync(vaultRoot, { recursive: true });

    // Clean canonical setup
    const clean = inspectSetupState({
      vaultRoot,
      configDir: cfgDir,
      homeDir: home,
      env: {},
      vaultExistedBeforeBoot: true,
    });
    assert.equal(clean.needsSetup, false);
    assert.equal(clean.blockingCount, 0);

    // Legacy vault + config + env + Keychain
    fs.mkdirSync(path.join(legacyVault, 'research', 'items'), { recursive: true });
    fs.writeFileSync(path.join(legacyVault, 'research', 'items', 'n1.json'), '{"id":"n1"}');
    fs.writeFileSync(path.join(cfgDir, 'studio.json'), JSON.stringify({ fastmailMailbox: 'Bills' }));
    const secretVal = 'super-secret-env-value-do-not-leak';
    const detected = inspectSetupState({
      vaultRoot,
      configDir: cfgDir,
      homeDir: home,
      env: { STUDIO_SESSION_SECRET: secretVal },
      vaultExistedBeforeBoot: false,
      checkKeychain: (svc) => svc === 'thoughtknot-studio-settings',
    });
    assert.equal(detected.needsSetup, true);
    assert.equal(detected.canMigrate, true);
    const codes = detected.issues.map((i) => i.code);
    assert.ok(codes.includes('legacy_env_vars'));
    assert.ok(codes.includes('legacy_vault_found'));
    assert.ok(codes.includes('legacy_config_found'));
    assert.ok(codes.includes('legacy_keychain_entry'));
    assert.equal(JSON.stringify(detected).includes(secretVal), false);

    // Split-brain vault when canonical also has user records
    fs.mkdirSync(path.join(vaultRoot, 'research', 'items'), { recursive: true });
    fs.writeFileSync(path.join(vaultRoot, 'research', 'items', 'c1.json'), '{"id":"c1"}');
    fs.writeFileSync(path.join(cfgDir, 'thoughtknot.json'), JSON.stringify({ fastmailMailbox: 'Refs' }));
    const split = inspectSetupState({
      vaultRoot,
      configDir: cfgDir,
      homeDir: home,
      env: {},
      vaultExistedBeforeBoot: true,
    });
    assert.ok(split.issues.some((i) => i.code === 'split_brain_vault'));
    assert.ok(split.issues.some((i) => i.code === 'split_brain_config'));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('runMigrateLegacy moves legacy vault, migrates studio.json -> thoughtknot.json (archiving), copies Keychain, and refuses overwrite', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-setup-migrate-'));
  try {
    const cfgDir = path.join(home, '.config', 'thoughtknot');
    const vaultRoot = path.join(home, '.thoughtknot', 'vault');
    const legacyVault = path.join(home, '.thoughtknot', 'studio-vault');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.mkdirSync(path.join(legacyVault, 'research', 'items'), { recursive: true });
    fs.writeFileSync(path.join(legacyVault, 'research', 'items', 'alpha.json'), '{"id":"alpha"}');
    fs.writeFileSync(
      path.join(cfgDir, 'studio.json'),
      JSON.stringify({ vaultRoot: legacyVault, settingsKeychainService: 'thoughtknot-studio-settings' }),
    );

    const copied = [];
    const res = runMigrateLegacy({
      vaultRoot,
      configDir: cfgDir,
      homeDir: home,
      env: {},
      vaultExistedBeforeBoot: false,
      checkKeychain: (svc) => svc === 'thoughtknot-studio-settings',
      copyKeychainSecret: (from, to, acct) => {
        copied.push({ from, to, acct });
        return true;
      },
    });
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(path.join(vaultRoot, 'research', 'items', 'alpha.json')), true);
    assert.equal(fs.existsSync(legacyVault), false);
    assert.equal(fs.existsSync(path.join(cfgDir, 'studio.json')), false);
    assert.equal(fs.existsSync(path.join(cfgDir, 'studio.json.migrated')), true);
    const nextCfg = JSON.parse(fs.readFileSync(path.join(cfgDir, 'thoughtknot.json'), 'utf8'));
    assert.equal(nextCfg.vaultRoot, vaultRoot);
    assert.equal(nextCfg.settingsKeychainService, 'thoughtknot-settings');
    assert.equal(copied.length, 1);
    assert.equal(copied[0].from, 'thoughtknot-studio-settings');
    assert.equal(copied[0].to, 'thoughtknot-settings');

    // Refuse overwrite if legacy vault reappears while canonical has data.
    fs.mkdirSync(path.join(legacyVault, 'research', 'items'), { recursive: true });
    fs.writeFileSync(path.join(legacyVault, 'research', 'items', 'other.json'), '{"id":"other"}');
    assert.throws(
      () => runMigrateLegacy({ vaultRoot, configDir: cfgDir, homeDir: home, env: {} }),
      /already contains data/i,
    );
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('runPointToFolder and runStartFresh validate input, require confirm, and archive without deleting', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-setup-actions-'));
  try {
    const cfgDir = path.join(home, '.config', 'thoughtknot');
    const vaultRoot = path.join(home, '.thoughtknot', 'vault');
    const customFolder = path.join(home, 'my-existing-vault');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.mkdirSync(customFolder, { recursive: true });
    const appSettings = new AppSettingsStore({ configDir: cfgDir });

    assert.throws(
      () =>
        runPointToFolder({ targetVaultRoot: path.join(home, 'nope'), configDir: cfgDir, homeDir: home, appSettings }),
      /not found/i,
    );
    const ptr = runPointToFolder({ targetVaultRoot: customFolder, configDir: cfgDir, homeDir: home, appSettings });
    assert.equal(ptr.ok, true);
    assert.equal(appSettings.getSettings().vaultRoot, customFolder);

    assert.throws(
      () => runStartFresh({ vaultRoot, configDir: cfgDir, homeDir: home, appSettings, confirm: false }),
      /Confirm/i,
    );
    const legacyVault = path.join(home, '.thoughtknot', 'studio-vault');
    fs.mkdirSync(legacyVault, { recursive: true });
    fs.writeFileSync(path.join(legacyVault, 'keep.txt'), 'safe');
    fs.writeFileSync(path.join(cfgDir, 'studio.json'), '{}');
    const fresh = runStartFresh({ vaultRoot, configDir: cfgDir, homeDir: home, appSettings, confirm: true });
    assert.equal(fresh.ok, true);
    assert.equal(fresh.setupStatus.needsSetup, false);
    assert.equal(fs.existsSync(path.join(legacyVault + '.archived', 'keep.txt')), true);
    assert.equal(fs.existsSync(path.join(cfgDir, 'studio.json.archived')), true);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('HTTP /api/host/setup/*, MCP snapshot gating, UI asset zero-innerHTML, and CLI fail-loud', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-setup-e2e-'));
  const cfgDir = path.join(home, '.config', 'thoughtknot');
  const vaultRoot = path.join(home, '.thoughtknot', 'vault');
  const researchKeyHex = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(cfgDir, { recursive: true });
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.writeFileSync(path.join(cfgDir, 'studio.json'), JSON.stringify({ fastmailMailbox: 'OldBox' }));

  const { server, accessSecret } = createStudioServer({
    spaces: null,
    vaultRoot,
    configDir: cfgDir,
    autoLockMs: 0,
    researchKeyHex,
  });
  try {
    const login = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      body: { secret: accessSecret },
    });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const { csrf } = login.json();

    const status = await dispatchHttp(server, { url: '/api/status', headers: { cookie } });
    assert.equal(status.json().setupStatus.needsSetup, true);

    // CSRF required on mutating setup routes
    const noCsrf = await dispatchHttp(server, { method: 'POST', url: '/api/host/setup/migrate', headers: { cookie } });
    assert.equal(noCsrf.status, 403);

    // MCP snapshot exposes setupStatus.needsSetup and does not create a starter topic
    const mcp = createStudioMcpHandler({
      vaultRoot,
      configPath: path.join(cfgDir, 'thoughtknot.json'),
      researchKeyHex,
    });
    try {
      const snapRes = await mcp.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'thoughtknot_app_snapshot', arguments: {} },
      });
      assert.equal(snapRes.result.structuredContent.setupStatus.needsSetup, true);
      assert.equal(snapRes.result.structuredContent.topics.length, 0);
    } finally {
      mcp.close();
    }

    const setupRes = await dispatchHttp(server, {
      method: 'POST',
      url: '/api/host/setup/migrate',
      headers: { cookie, 'x-thoughtknot-csrf': csrf, 'content-type': 'application/json' },
      body: {},
    });
    assert.equal(setupRes.status, 200);
    assert.equal(setupRes.json().ok, true);
    assert.equal(setupRes.json().setupStatus.needsSetup, false);

    // Both UI shells include Setup & Repair UI and zero innerHTML sinks
    const mcpHtml = buildMcpAppHtml();
    assert.ok(mcpHtml.includes('id="setupRepairOverlay"'));
    assert.ok(mcpHtml.includes('__TK_SETUP_REPAIR__'));
    const indexHtml = fs.readFileSync(path.join(PKG_DIR, 'web', 'index.html'), 'utf8');
    assert.ok(indexHtml.includes('id="setup-repair-dialog"'));
    assert.ok(indexHtml.includes('/setup-repair-ui.js'));
    const uiJs = fs.readFileSync(path.join(PKG_DIR, 'web', 'setup-repair-ui.js'), 'utf8');
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(uiJs), false);

    // CLI fails loudly (exit 2) when legacy STUDIO_VAULT_ROOT is set
    let cliFailed = false;
    try {
      execFileSync(process.execPath, [INTAKE_CLI, '--vault', vaultRoot, '--zone', 'research', '--once'], {
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...process.env, STUDIO_VAULT_ROOT: '/tmp/old-legacy' },
      });
    } catch (err) {
      cliFailed = err.status === 2 && /setup repair required/i.test(String(err.stderr || ''));
    }
    assert.equal(cliFailed, true);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(home, { recursive: true, force: true });
  }
});
