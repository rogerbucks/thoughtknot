// proves: sqlcipher_fail_closed
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { deriveCollectionLists } from '../src/type-registry.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

function makeMemoryKeyProvider() {
  let key = null;
  return {
    getKey: () => key,
    setKey: (k) => {
      key = Buffer.from(k);
    },
  };
}

function makeTempDirs(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const vaultRoot = path.join(root, 'vault');
  const cfgDir = path.join(root, 'cfg');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  return { root, vaultRoot, cfgDir, configPath: path.join(cfgDir, 'thoughtknot.json') };
}

function callTool(mcp, id, name, args = {}) {
  return mcp.handleRequest({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

test('thoughtknot_list and thoughtknot_get return live SQLCipher records and filter by topic or area', async () => {
  const { root, vaultRoot, cfgDir, configPath } = makeTempDirs('tk-sc-live-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const liveData = {
    now: [
      { itemId: 'now-1', etag: 'rev:1', payload: { title: 'Ship patch', topic: 'alpha' } },
      { item_id: 'now-2', etag: 'rev:2', payload: { title: 'Review budget', area: 'beta' } },
      { id: 'now-3', etag: 'rev:3', payload: { title: 'Unrelated task', topic: 'gamma' } },
    ],
    risks: [{ itemId: 'risk-1', etag: 'rev:4', payload: { title: 'Daemon outage', topic: 'alpha', severity: 'high' } }],
    glossary: [
      { itemId: 'gloss-1', etag: 'rev:5', payload: { term: 'SQLCipher', definition: 'Encrypted SQLite storage' } },
    ],
  };
  const fakeSqlCipher = {
    async list({ zone, store }) {
      assert.equal(zone, 'research');
      return liveData[store] || [];
    },
    async get({ zone, store, id }) {
      assert.equal(zone, 'research');
      return (liveData[store] || []).find((r) => (r.itemId || r.item_id || r.id) === id) || null;
    },
    async backupStatus() {
      return { count: 1, latest: 'snap-1' };
    },
    async derived() {
      return {};
    },
  };
  const mcp = createStudioMcpHandler({ vaultRoot, configPath, settingsStore, sqlcipher: fakeSqlCipher });
  try {
    const nowAll = await callTool(mcp, 1, 'thoughtknot_list', { collection: 'now' });
    assert.equal(nowAll.result.isError, undefined);
    assert.equal(nowAll.result.structuredContent.count, 3);
    assert.deepEqual(
      nowAll.result.structuredContent.records.map((r) => ({ id: r.id, etag: r.etag, store: r.store })),
      [
        { id: 'now-1', etag: 'rev:1', store: 'now' },
        { id: 'now-2', etag: 'rev:2', store: 'now' },
        { id: 'now-3', etag: 'rev:3', store: 'now' },
      ],
    );

    const byTopic = await callTool(mcp, 2, 'thoughtknot_list', { collection: 'now', topic: 'alpha' });
    assert.deepEqual(
      byTopic.result.structuredContent.records.map((r) => r.id),
      ['now-1'],
    );

    const byArea = await callTool(mcp, 3, 'thoughtknot_list', { collection: 'now', topic: 'beta' });
    assert.deepEqual(
      byArea.result.structuredContent.records.map((r) => r.id),
      ['now-2'],
    );

    const risksList = await callTool(mcp, 4, 'thoughtknot_list', { collection: 'risks' });
    assert.equal(risksList.result.structuredContent.count, 1);
    assert.equal(risksList.result.structuredContent.records[0].title, 'Daemon outage');

    const getNow = await callTool(mcp, 5, 'thoughtknot_get', { collection: 'now', id: 'now-2' });
    assert.equal(getNow.result.isError, undefined);
    assert.equal(getNow.result.structuredContent.record.title, 'Review budget');
    assert.equal(getNow.result.structuredContent.record.etag, 'rev:2');
    assert.equal(getNow.result.structuredContent.record.store, 'now');

    const getRisk = await callTool(mcp, 6, 'thoughtknot_get', { collection: 'risks', id: 'risk-1' });
    assert.equal(getRisk.result.isError, undefined);
    assert.equal(getRisk.result.structuredContent.record.severity, 'high');

    const glossaryList = await callTool(mcp, 7, 'thoughtknot_list', { collection: 'glossary' });
    assert.equal(glossaryList.result.isError, undefined);
    assert.equal(glossaryList.result.structuredContent.count, 1);
    assert.equal(glossaryList.result.structuredContent.records[0].term, 'SQLCipher');

    const getGlossary = await callTool(mcp, 8, 'thoughtknot_get', { collection: 'glossary', id: 'gloss-1' });
    assert.equal(getGlossary.result.isError, undefined);
    assert.equal(getGlossary.result.structuredContent.record.definition, 'Encrypted SQLite storage');
  } finally {
    mcp.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Configured SQLCipher with missing credentials fails closed on reads and writes without writing local JSON', async () => {
  const prevUrl = process.env.THOUGHTKNOT_SQLCIPHER_URL;
  const prevTok = process.env.THOUGHTKNOT_SQLCIPHER_TOKEN;
  delete process.env.THOUGHTKNOT_SQLCIPHER_URL;
  delete process.env.THOUGHTKNOT_SQLCIPHER_TOKEN;
  const { root, vaultRoot, cfgDir, configPath } = makeTempDirs('tk-sc-fail-closed-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  settingsStore.updateSettings({ sqlcipherUrl: 'http://127.0.0.1:8788' });
  const mcp = createStudioMcpHandler({ vaultRoot, configPath, settingsStore });
  try {
    const snapRes = await callTool(mcp, 1, 'thoughtknot_app_snapshot');
    const snap = snapRes.result.structuredContent;
    assert.equal(snap.sqlcipherConfigured, true);
    assert.equal(snap.sqlcipherConnected, false);
    assert.equal(snap.sqlcipherError, 'SQLCipher is configured but credentials/token could not be loaded.');

    const listRes = await callTool(mcp, 2, 'thoughtknot_list', { collection: 'now' });
    assert.equal(listRes.result.isError, true);
    assert.match(listRes.result.content[0].text, /refusing local JSON fallback read for now/i);

    const getRes = await callTool(mcp, 3, 'thoughtknot_get', { collection: 'now', id: 'now-1' });
    assert.equal(getRes.result.isError, true);
    assert.match(getRes.result.content[0].text, /refusing local JSON fallback read for now/i);

    const saveRes = await callTool(mcp, 4, 'thoughtknot_app_save', {
      collection: 'now',
      record: { id: 'now-1', topic: 'workspace-main', title: 'Should not write locally' },
    });
    assert.equal(saveRes.result.isError, true);
    assert.match(saveRes.result.content[0].text, /refusing local JSON fallback write for now/i);

    const delRes = await callTool(mcp, 5, 'thoughtknot_app_delete', { collection: 'now', id: 'now-1' });
    assert.equal(delRes.result.isError, true);
    assert.match(delRes.result.content[0].text, /refusing local JSON fallback write for now/i);

    const nowDir = path.join(vaultRoot, 'research', 'now');
    assert.equal(fs.existsSync(nowDir), false, 'local JSON now/ directory must not be created');
  } finally {
    mcp.close();
    fs.rmSync(root, { recursive: true, force: true });
    if (prevUrl !== undefined) process.env.THOUGHTKNOT_SQLCIPHER_URL = prevUrl;
    if (prevTok !== undefined) process.env.THOUGHTKNOT_SQLCIPHER_TOKEN = prevTok;
  }
});

test('SQLCipher adapter rejection surfaces redacted sqlcipherError in snapshot and fails thoughtknot_list', async () => {
  const { root, vaultRoot, cfgDir, configPath } = makeTempDirs('tk-sc-down-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const secretToken = 'secret-daemon-tok-9999';
  const downAdapter = {
    token: secretToken,
    async list() {
      throw new Error(`connect ECONNREFUSED 127.0.0.1:8788 (Bearer ${secretToken})`);
    },
    async backupStatus() {
      return null;
    },
  };
  const mcp = createStudioMcpHandler({ vaultRoot, configPath, settingsStore, sqlcipher: downAdapter });
  try {
    const snapRes = await callTool(mcp, 1, 'thoughtknot_app_snapshot');
    const snap = snapRes.result.structuredContent;
    assert.equal(snap.sqlcipherConfigured, true);
    assert.equal(snap.sqlcipherConnected, false);
    assert.ok(snap.sqlcipherError && snap.sqlcipherError.length > 0);
    assert.equal(snap.sqlcipherError.includes(secretToken), false, 'token must be redacted from sqlcipherError');
    assert.match(snap.sqlcipherError, /ECONNREFUSED/);

    const listRes = await callTool(mcp, 2, 'thoughtknot_list', { collection: 'now' });
    assert.equal(listRes.result.isError, true);
    assert.match(listRes.result.content[0].text, /ECONNREFUSED/);
  } finally {
    mcp.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('Unconfigured local-only mode keeps DEFAULT_SETTINGS.sqlcipherUrl inert and allows local VaultStore CRUD', async () => {
  const prevUrl = process.env.THOUGHTKNOT_SQLCIPHER_URL;
  const prevTok = process.env.THOUGHTKNOT_SQLCIPHER_TOKEN;
  delete process.env.THOUGHTKNOT_SQLCIPHER_URL;
  delete process.env.THOUGHTKNOT_SQLCIPHER_TOKEN;
  const { root, vaultRoot, cfgDir, configPath } = makeTempDirs('tk-sc-local-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const mcp = createStudioMcpHandler({ vaultRoot, configPath, settingsStore });
  try {
    const snapRes = await callTool(mcp, 1, 'thoughtknot_app_snapshot');
    const snap = snapRes.result.structuredContent;
    assert.equal(snap.sqlcipherConfigured, false);
    assert.equal(snap.sqlcipherConnected, false);
    assert.equal(snap.sqlcipherError, null);

    const saveRes = await callTool(mcp, 2, 'thoughtknot_app_save', {
      collection: 'now',
      record: { id: 'local-now-1', topic: 'workspace-main', title: 'Local task' },
    });
    assert.equal(saveRes.result.isError, undefined);

    const listRes = await callTool(mcp, 3, 'thoughtknot_list', { collection: 'now' });
    assert.equal(listRes.result.isError, undefined);
    assert.equal(listRes.result.structuredContent.count, 1);
    assert.equal(listRes.result.structuredContent.records[0].title, 'Local task');

    const getRes = await callTool(mcp, 4, 'thoughtknot_get', { collection: 'now', id: 'local-now-1' });
    assert.equal(getRes.result.isError, undefined);
    assert.equal(getRes.result.structuredContent.record.title, 'Local task');

    const delRes = await callTool(mcp, 5, 'thoughtknot_app_delete', { collection: 'now', id: 'local-now-1' });
    assert.equal(delRes.result.isError, undefined);

    const afterDel = await callTool(mcp, 6, 'thoughtknot_list', { collection: 'now' });
    assert.equal(afterDel.result.structuredContent.count, 0);

    // Local-vault fallback populates ALL 16 LIVE_MISSION_STORES dynamically in snapshot
    const allLiveStores = deriveCollectionLists().LIVE_MISSION_STORES;
    assert.equal(allLiveStores.length, 16);
    for (const s of allLiveStores) {
      assert.ok(Array.isArray(snap.missionStores[s]), `local snapshot missing missionStores.${s}`);
    }
  } finally {
    mcp.close();
    fs.rmSync(root, { recursive: true, force: true });
    if (prevUrl !== undefined) process.env.THOUGHTKNOT_SQLCIPHER_URL = prevUrl;
    if (prevTok !== undefined) process.env.THOUGHTKNOT_SQLCIPHER_TOKEN = prevTok;
  }
});

test('thoughtknot_app_restore routes live SQLCipher restores with current etag, official downgrade, create-on-deleted, and fails closed', async () => {
  const { root, vaultRoot, cfgDir, configPath } = makeTempDirs('tk-sc-restore-');
  const settingsStore = new AppSettingsStore({ configDir: cfgDir, keyProvider: makeMemoryKeyProvider() });
  const calls = [];
  const liveData = {
    risks: [
      {
        itemId: 'r-1',
        etag: 'rev:5',
        payload: { id: 'r-1', title: 'Changed Risk', trust_status: 'not checked', topic: 'workspace-main' },
      },
    ],
  };
  const fakeSqlCipher = {
    async list({ store }) {
      return liveData[store] || [];
    },
    async get({ store, id }) {
      return (liveData[store] || []).find((r) => (r.itemId || r.id) === id) || null;
    },
    async patch({ zone, store, id, patch, expectedEtag, reason, actorKind }) {
      calls.push({ op: 'patch', zone, store, id, patch, expectedEtag, reason, actorKind });
      const item = { itemId: id, id, etag: 'rev:6', payload: { ...patch, id } };
      liveData[store] = [item];
      return { item, itemId: id, etag: 'rev:6' };
    },
    async create({ zone, store, payload, reason, actorKind }) {
      calls.push({ op: 'create', zone, store, payload, reason, actorKind });
      const item = { itemId: payload.id, id: payload.id, etag: 'rev:1', payload: { ...payload } };
      liveData[store] = [...(liveData[store] || []), item];
      return { item, itemId: payload.id, etag: 'rev:1' };
    },
    async backupStatus() {
      return null;
    },
  };
  const mcp = createStudioMcpHandler({ vaultRoot, configPath, settingsStore, sqlcipher: fakeSqlCipher });
  try {
    mcp.store.save({
      zone: 'research',
      collection: 'journal',
      id: 'ver-risk-patch',
      record: {
        id: 'ver-risk-patch',
        collection: 'risks',
        recordId: 'r-1',
        action: 'update',
        before: {
          id: 'r-1',
          title: 'Original Official Risk',
          trust_status: 'official',
          status: 'official',
          verifiedAt: '2026-12-01T00:00:00.000Z',
          verified_at: '2026-12-01T00:00:00.000Z',
          etag: 'rev:1',
          rev: 1,
        },
      },
      source: 'mcp_app',
    });
    const patchRes = await callTool(mcp, 1, 'thoughtknot_app_restore', {
      versionId: 'ver-risk-patch',
      started_from: 5,
    });
    assert.equal(patchRes.result.isError, undefined);
    assert.match(patchRes.result.content[0].text, /SQLCipher/);
    const patchCall = calls.find((c) => c.op === 'patch');
    assert.ok(patchCall, 'restore must route through sqlcipherAdapter.patch');
    assert.equal(patchCall.expectedEtag, 'rev:5', 'must use current etag, not stale ver.before.etag');
    assert.equal(patchCall.patch.trust_status, 'not checked');
    assert.equal(patchCall.patch.status, 'not checked');
    assert.equal(patchCall.patch.verifiedAt, undefined);
    assert.equal(patchCall.patch.verified_at, undefined);
    assert.equal(mcp.store.get('research', 'risks', 'r-1'), null, 'must not write to local JSON');

    // Restore a deleted live record -> routes through create
    mcp.store.save({
      zone: 'research',
      collection: 'journal',
      id: 'ver-risk-del',
      record: {
        id: 'ver-risk-del',
        collection: 'risks',
        recordId: 'r-deleted',
        action: 'delete',
        before: { id: 'r-deleted', title: 'Deleted Risk', trust_status: 'not checked', rev: 2 },
      },
      source: 'mcp_app',
    });
    const createRes = await callTool(mcp, 2, 'thoughtknot_app_restore', { versionId: 'ver-risk-del' });
    assert.equal(createRes.result.isError, undefined);
    const createCall = calls.find((c) => c.op === 'create');
    assert.ok(createCall, 'restoring missing live record must call sqlcipherAdapter.create');
    assert.equal(createCall.payload.id, 'r-deleted');
  } finally {
    mcp.close();
    fs.rmSync(root, { recursive: true, force: true });
  }

  // Configured but unavailable SQLCipher must fail closed on restore
  const prevUrl = process.env.THOUGHTKNOT_SQLCIPHER_URL;
  const prevTok = process.env.THOUGHTKNOT_SQLCIPHER_TOKEN;
  delete process.env.THOUGHTKNOT_SQLCIPHER_URL;
  delete process.env.THOUGHTKNOT_SQLCIPHER_TOKEN;
  const off = makeTempDirs('tk-sc-restore-off-');
  const offSettings = new AppSettingsStore({ configDir: off.cfgDir, keyProvider: makeMemoryKeyProvider() });
  offSettings.updateSettings({ sqlcipherUrl: 'http://127.0.0.1:8788' });
  const offMcp = createStudioMcpHandler({
    vaultRoot: off.vaultRoot,
    configPath: off.configPath,
    settingsStore: offSettings,
  });
  try {
    offMcp.store.save({
      zone: 'research',
      collection: 'journal',
      id: 'ver-off',
      record: {
        id: 'ver-off',
        collection: 'risks',
        recordId: 'r-off',
        action: 'update',
        before: { id: 'r-off', title: 'Offline Risk', rev: 1 },
      },
      source: 'mcp_app',
    });
    const res = await callTool(offMcp, 3, 'thoughtknot_app_restore', { versionId: 'ver-off' });
    assert.equal(res.result.isError, true);
    assert.match(res.result.content[0].text, /refusing local JSON fallback write for risks/i);
  } finally {
    offMcp.close();
    fs.rmSync(off.root, { recursive: true, force: true });
    if (prevUrl !== undefined) process.env.THOUGHTKNOT_SQLCIPHER_URL = prevUrl;
    if (prevTok !== undefined) process.env.THOUGHTKNOT_SQLCIPHER_TOKEN = prevTok;
  }
});

test('Guards: mcp-app.js surfaces SQLCipher Offline status safely and edited src files stay <= 390 lines', () => {
  const pkgRoot = path.resolve(import.meta.dirname, '..');
  const appJs = fs.readFileSync(path.join(pkgRoot, 'web', 'mcp-app.js'), 'utf8');
  assert.match(appJs, /state\.sqlcipherConfigured = Boolean\(snap\.sqlcipherConfigured\)/);
  assert.match(appJs, /state\.sqlcipherError = snap\.sqlcipherError \|\| ''/);
  assert.match(appJs, /SQLCipher Offline/);
  assert.match(appJs, /mm-badge risk/);
  assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(appJs), false);

  for (const rel of ['src/sqlcipher-adapter.mjs', 'src/mcp-handlers.mjs', 'src/mcp-tool-dispatch.mjs']) {
    const lines = fs.readFileSync(path.join(pkgRoot, rel), 'utf8').trimEnd().split('\n').length;
    assert.ok(lines <= 390, `${rel} has ${lines} lines (> 390)`);
  }
});
