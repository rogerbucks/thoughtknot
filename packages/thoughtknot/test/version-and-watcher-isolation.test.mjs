// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PrivateKeyRing } from '../src/crypto-vault.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { getLatestSchemaVersion, openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { runDueWatchers } from '../src/watcher-daemon.mjs';

const keyProvider = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-guard-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setVersion(handle, version) {
  handle.db.prepare("UPDATE vault_meta SET value = ? WHERE key = 'schema_version'").run(String(version));
  // An upgrade that does not say which older app can still open the vault takes this mark away.
  handle.db.prepare("DELETE FROM vault_meta WHERE key = 'oldest_reader_version'").run();
  handle.close();
}

test('a vault upgraded by a newer version is refused in both tiers and left unchanged', (t) => {
  const dir = tempDir(t);
  const keyRing = new PrivateKeyRing(path.join(dir, 'private'), { autoLockMs: 0 });
  fs.mkdirSync(path.join(dir, 'private'));
  keyRing.init('correct horse battery staple');
  const research = path.join(dir, 'research.sqlite');
  const next = getLatestSchemaVersion() + 1;
  setVersion(openResearchDb({ dbPath: research, keyProvider }), next);
  const dbPath = path.join(dir, 'private.sqlite');
  setVersion(openPrivateDb({ dbPath, keyRing }), next);

  const before = fs.readFileSync(research);
  const tooNew = { code: 'schema_too_new', message: /Update ThoughtKnot/ };
  assert.throws(() => openResearchDb({ dbPath: research, keyProvider }), tooNew);
  assert.throws(() => openResearchDb({ dbPath: research, keyProvider, readonly: true }), tooNew);
  assert.throws(() => openPrivateDb({ dbPath, keyRing }), tooNew);
  assert.deepEqual(fs.readFileSync(research), before);
});

test('a badly formed watcher is marked failed and the next one still runs', async (t) => {
  const dir = tempDir(t);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, keyProvider });
  t.after(() => coordinator.close());
  const store = new SqliteVaultStore(dir, { coordinator, autoLockMs: 0 });
  const watcher = (id, source) => {
    const record = { id, kind: 'watcher', name: id, topic: 'workspace-main', enabled: true, source, rev: 1 };
    store.save({ zone: 'research', collection: 'recipes', id, record, source: 'page' });
  };
  watcher('a-bad', { adapter: 'rss', url: '' });
  watcher('b-good', { adapter: 'rss', url: 'https://www.cisa.gov/feed.xml', allowed_hosts: ['www.cisa.gov'] });
  const fetchImpl = async () =>
    new Response('<rss><channel></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } });

  const nowIso = '2026-12-30T00:00:00.000Z';
  const out = await runDueWatchers(store, { fetchImpl, nowIso });
  assert.equal(out.errors, 1);
  const bad = store.get('research', 'recipes', 'a-bad');
  assert.equal(bad.last_status, 'error');
  assert.match(bad.last_summary.error, /Invalid feed URL/);
  assert.equal(store.get('research', 'recipes', 'b-good').last_status, 'no_changes');
  assert.equal((await runDueWatchers(store, { fetchImpl, nowIso })).due_count, 0, 'neither is due again at once');
});
