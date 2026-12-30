// proves: storage_contract
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CoreRepository } from '../src/core-repo.mjs';
import { PrivateKeyRing } from '../src/crypto-vault.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { applyMigrations, openEncryptedSqlite, openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { createVaultBackup } from '../src/vault-backup.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(THIS_DIR, '..', 'web');
const SRC_DIR = path.resolve(THIS_DIR, '..', 'src');
const PLAINTEXT_SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'ascii');

test('nodes_fts rebuild and integrity-check pass after soft-deletes and search excludes soft-deleted rows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-a3-fts-'));
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, keyProvider });
  const store = new SqliteVaultStore(dir, { coordinator });
  try {
    const db = coordinator.researchDb;
    const repo = coordinator.researchRepo;

    repo.createNode({
      id: 'fts-live-1',
      role: 'element',
      kind: 'note',
      title: 'Solar Microgrid Live',
      topic: 'energy',
    });
    const dead = repo.createNode({
      id: 'fts-dead-1',
      role: 'element',
      kind: 'note',
      title: 'Solar Microgrid Archived',
      topic: 'energy',
    });

    // Soft-delete one node; both integrity-check and rebuild must succeed without error.
    repo.softDeleteNode(dead.id, { actorKind: 'human', source: 'test' });
    db.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");
    db.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
    db.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");

    // Verify search layers never return soft-deleted rows.
    const vaultHits = store.search('research', 'Microgrid');
    assert.deepEqual(
      vaultHits.map((h) => h.record_id),
      ['fts-live-1'],
    );
    const missionHits = await coordinator.missionAdapter.search({ zone: 'research', query: 'Microgrid' });
    assert.deepEqual(
      missionHits.items.map((h) => h.id),
      ['fts-live-1'],
    );
    assert.equal(Number(db.meta().schema_version) >= 3, true);
  } finally {
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('migration 003 upgrades pre-003 WHEN-guarded FTS5 triggers and repairs soft-delete integrity', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-a3-mig003-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const keyHex = crypto.randomBytes(32).toString('hex');
  try {
    const db = openEncryptedSqlite(dbPath, keyHex, { isPrivate: false });
    const mig001 = fs.readFileSync(path.join(SRC_DIR, 'migrations', '001_init.sql'), 'utf8');
    const mig002 = fs.readFileSync(path.join(SRC_DIR, 'migrations', '002_node_tags.sql'), 'utf8');
    db.exec(mig001);
    db.exec(mig002);
    // Re-install legacy WHEN-guarded triggers to simulate a pre-003 vault.
    db.exec(`
      DROP TRIGGER IF EXISTS trg_nodes_fts_ai;
      DROP TRIGGER IF EXISTS trg_nodes_fts_au;
      DROP TRIGGER IF EXISTS trg_nodes_fts_au_remove;
      DROP TRIGGER IF EXISTS trg_nodes_fts_au_insert;
      CREATE TRIGGER trg_nodes_fts_ai AFTER INSERT ON nodes WHEN NEW.deleted_at IS NULL BEGIN
        INSERT INTO nodes_fts(rowid, title, content_json, properties_json, topic)
        VALUES (NEW.rowid, NEW.title, NEW.content_json, NEW.properties_json, NEW.topic);
      END;
      CREATE TRIGGER trg_nodes_fts_au_remove AFTER UPDATE ON nodes WHEN OLD.deleted_at IS NULL BEGIN
        INSERT INTO nodes_fts(nodes_fts, rowid, title, content_json, properties_json, topic)
        VALUES ('delete', OLD.rowid, OLD.title, OLD.content_json, OLD.properties_json, OLD.topic);
      END;
      CREATE TRIGGER trg_nodes_fts_au_insert AFTER UPDATE ON nodes WHEN NEW.deleted_at IS NULL BEGIN
        INSERT INTO nodes_fts(rowid, title, content_json, properties_json, topic)
        VALUES (NEW.rowid, NEW.title, NEW.content_json, NEW.properties_json, NEW.topic);
      END;
      INSERT INTO vault_meta (key, value) VALUES ('privacy_tier', 'tier2_research');
      INSERT INTO vault_meta (key, value) VALUES ('schema_version', '2');
      INSERT INTO nodes (id, role, kind, title, topic, privacy_tier, created_at, updated_at, deleted_at)
        VALUES ('n-soft', 'element', 'note', 'Legacy SoftDeleted', 't1', 'tier2_research',
                '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z');
    `);

    const meta = applyMigrations(db, { privacyTier: 'tier2_research' });
    assert.equal(Number(meta.schema_version) >= 3, true);
    db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");
    db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
    db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");
    // Ensure old split triggers were dropped and single trg_nodes_fts_au handles undelete cleanly.
    const triggers = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_nodes_fts_%' ORDER BY name")
      .all()
      .map((r) => r.name);
    assert.deepEqual(triggers, ['trg_nodes_fts_ad', 'trg_nodes_fts_ai', 'trg_nodes_fts_au']);
    db.prepare('UPDATE nodes SET deleted_at = NULL WHERE id = ?').run('n-soft');
    assert.equal(
      db
        .prepare(
          "SELECT n.id FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid WHERE nodes_fts MATCH 'SoftDeleted' AND n.deleted_at IS NULL",
        )
        .all().length,
      1,
    );
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tier 1 close() skips zeroizeSidecars() when wal_checkpoint(TRUNCATE) is busy', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-a3-wal-close-'));
  const privDir = path.join(dir, 'private');
  const dbPath = path.join(dir, 'private.sqlite');
  fs.mkdirSync(privDir, { recursive: true, mode: 0o700 });
  const keyRing = new PrivateKeyRing(privDir, { autoLockMs: 0 });
  keyRing.init('a3-wal-close-passphrase-14');
  const db = openPrivateDb({ dbPath, keyRing, ownerRole: 'server' });
  const walPath = `${dbPath}-wal`;
  const origError = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  let reader = null;
  try {
    const repo = new CoreRepository(db);
    repo.createNode({ id: 'p-wal-1', role: 'element', kind: 'note', title: 'Initial Row', topic: 'priv' });

    // Hold a read transaction on a second handle so wal_checkpoint(TRUNCATE) cannot truncate committed WAL frames.
    reader = openEncryptedSqlite(dbPath, db.subkeys.dbKeyHex, { isPrivate: true });
    reader.pragma('busy_timeout = 100');
    reader.exec('BEGIN');
    reader.prepare('SELECT count(*) AS n FROM nodes').get();

    repo.createNode({ id: 'p-wal-2', role: 'element', kind: 'note', title: 'Committed WAL Row', topic: 'priv' });
    assert.equal(fs.existsSync(walPath) && fs.statSync(walPath).size > 0, true);

    db.close();
    assert.equal(fs.existsSync(walPath), true, 'WAL sidecar must NOT be zeroized/deleted when checkpoint is busy');
    assert.equal(fs.statSync(walPath).size > 0, true);
    assert.equal(
      logged.some((m) => m.includes('Refusing to zeroize WAL/SHM')),
      true,
    );

    // Committed WAL row must still be intact on the reader/reopen after releasing the lock.
    reader.exec('COMMIT');
    assert.equal(reader.prepare('SELECT id FROM nodes WHERE id = ?').get('p-wal-2')?.id, 'p-wal-2');
  } finally {
    console.error = origError;
    try {
      reader?.close();
    } catch {
      // Already closed.
    }
    try {
      db.close();
    } catch {
      // Already closed.
    }
    keyRing.lock();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('online encrypted backup produces ciphertext header, captures live WAL writes, and opens with vault key', () => {
  const srcVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-a3-bkp-src-'));
  const snapDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-a3-bkp-dst-'));
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  const db = openResearchDb({ dbPath: path.join(srcVault, 'research.sqlite'), keyProvider });
  let reader = null;
  try {
    const repo = new CoreRepository(db);
    repo.createNode({ id: 'b1', role: 'element', kind: 'note', title: 'Before Reader Lock', topic: 'main' });

    // Hold a reader snapshot so WAL stays active and uncheckpointed during online backup.
    reader = openEncryptedSqlite(db.dbPath, db.subkeys.dbKeyHex, { isPrivate: false });
    reader.pragma('busy_timeout = 100');
    reader.exec('BEGIN');
    reader.prepare('SELECT count(*) AS n FROM nodes').get();

    repo.createNode({ id: 'b2', role: 'element', kind: 'note', title: 'OnlineWalSnapshotMarker', topic: 'main' });

    createVaultBackup({
      vaultRoot: srcVault,
      backupDir: snapDir,
      tier: 'tier2_research',
      studioDb: db,
    });

    const outPath = path.join(snapDir, 'research.sqlite');
    const raw = fs.readFileSync(outPath);
    assert.equal(raw.subarray(0, 16).equals(PLAINTEXT_SQLITE_HEADER), false, 'Backup must not have plaintext header');
    assert.equal(
      raw.includes(Buffer.from('OnlineWalSnapshotMarker')),
      false,
      'Backup must not contain plaintext bytes',
    );

    const restored = openResearchDb({ dbPath: outPath, keyProvider });
    try {
      assert.equal(new CoreRepository(restored).getNode('b2')?.title, 'OnlineWalSnapshotMarker');
    } finally {
      restored.close();
    }

    const wrongProvider = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });
    assert.throws(() => openResearchDb({ dbPath: outPath, keyProvider: wrongProvider }), /Failed to open encrypted/);
  } finally {
    try {
      reader?.close();
    } catch {
      // Already closed.
    }
    db.close();
    fs.rmSync(srcVault, { recursive: true, force: true });
    fs.rmSync(snapDir, { recursive: true, force: true });
  }
});

test('backup-cli emits WARN status and exits non-zero when Tier 1 private.sqlite is skipped due to active WAL', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-a3-bkpcli-warn-'));
  const backupRoot = path.join(dir, 'backups');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  try {
    const rDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
    rDb.close();
    fs.writeFileSync(path.join(dir, 'private.sqlite'), 'stub-ciphertext');
    fs.writeFileSync(path.join(dir, 'private.sqlite-wal'), 'active-wal-bytes');

    const cliPath = path.join(SRC_DIR, 'backup-cli.mjs');
    let caught = null;
    try {
      execFileSync(process.execPath, [cliPath, '--once', '--vault', dir, '--backup-root', backupRoot], {
        env: { ...process.env, THOUGHTKNOT_RESEARCH_KEY: keyHex, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' },
        encoding: 'utf8',
      });
    } catch (err) {
      caught = err;
    }
    assert.ok(caught, 'Expected backup-cli to exit non-zero when Tier 1 is skipped due to active WAL.');
    assert.equal(caught.status, 1);
    assert.match(caught.stdout || '', /Status: WARN/);
    assert.match(caught.stdout || '', /active WAL/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('zero window.prompt() calls remain in packages/thoughtknot/web/', () => {
  const files = fs.readdirSync(WEB_DIR).filter((f) => /\.(js|html|mjs)$/i.test(f));
  const offenders = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(WEB_DIR, f), 'utf8');
    if (/window\.prompt\s*\(/.test(src)) offenders.push(f);
  }
  assert.deepEqual(offenders, []);
});

test('semantic contrast tokens --tk-on-brand and --tk-on-risk are declared for dark-auto and dark themes', () => {
  const themeCss = fs.readFileSync(path.join(WEB_DIR, 'mission-theme.css'), 'utf8');
  const darkThemeMatch = themeCss.match(/html\[data-theme='dark'\]\s*\{([^}]*)\}/);
  assert.ok(darkThemeMatch, 'Missing html[data-theme="dark"] block');
  assert.match(darkThemeMatch[1], /--tk-on-brand\s*:/);
  assert.match(darkThemeMatch[1], /--tk-on-risk\s*:/);

  const mediaMatch = themeCss.match(
    /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*html:not\(\[data-theme='light'\]\)\s*\{([^}]*)\}/,
  );
  assert.ok(mediaMatch, 'Missing @media (prefers-color-scheme: dark) html:not([data-theme="light"]) block');
  assert.match(mediaMatch[1], /--tk-on-brand\s*:/);
  assert.match(mediaMatch[1], /--tk-on-risk\s*:/);

  const chromeCss = fs.readFileSync(path.join(WEB_DIR, 'mm-chrome.css'), 'utf8');
  const cnavCss = fs.readFileSync(path.join(WEB_DIR, 'container-nav-bar.css'), 'utf8');
  assert.match(chromeCss, /\.mm-icon-btn\.danger\s*\{[^}]*var\(--tk-on-risk\)/);
  assert.match(chromeCss, /\.map-ctrl-btn-active\s*\{[^}]*var\(--tk-on-brand\)/);
  assert.match(cnavCss, /\.tk-cnav-btn\[aria-pressed='true'\][^}]*var\(--tk-on-brand/);
});
