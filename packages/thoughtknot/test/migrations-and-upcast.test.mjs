// proves: storage_contract
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyBackupImport } from '../src/backup-import.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { canonicalJson, sha256Canonical } from '../src/core-repo-helpers.mjs';
import { BUNDLE_FORMAT_VERSION, exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { buildCanonicalBundleFromLegacy } from '../src/legacy-migrate-map.mjs';
import { verifyMigratedDb } from '../src/legacy-migrate.mjs';
import {
  applyMigrations,
  getLatestSchemaVersion,
  openEncryptedSqlite,
  openResearchDb,
  rebuildTableWithForeignKeysOff,
} from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(THIS_DIR, '..', 'src');
const BACKUP_IMPORT_CLI = path.join(SRC_DIR, 'backup-import.mjs');
const PLAINTEXT_SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
const DAY0 = '2026-12-01T00:00:00.000Z';

function listJsonFiles(rootDir) {
  if (!fs.existsSync(rootDir)) return [];
  const found = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.json') && entry.name !== '.vault-key.json') found.push(full);
    }
  };
  walk(rootDir);
  return found;
}

test('applyMigrations records SHA-256 checksums, detects drift, and snapshots existing DBs before pending migrations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-b3-mig-chk-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  try {
    // 1. Fresh DB records checksums for every migration and writes no pre-migration snapshot.
    const fresh = openResearchDb({ dbPath, keyProvider });
    const meta = fresh.meta();
    const latestVer = getLatestSchemaVersion();
    assert.equal(Number(meta.schema_version), latestVer);
    for (let v = 1; v <= latestVer; v += 1) {
      assert.match(meta[`migration_checksum_${v}`] || '', /^[a-f0-9]{64}$/);
    }
    assert.equal(
      fs.readdirSync(dir).some((f) => f.includes('.pre-mig-')),
      false,
    );

    // 2. Tampering with a recorded checksum fails closed on reopen.
    fresh.db.prepare("UPDATE vault_meta SET value = ? WHERE key = 'migration_checksum_1'").run('0'.repeat(64));
    fresh.close();
    assert.throws(() => openResearchDb({ dbPath, keyProvider }), /Migration checksum mismatch/);

    // 3. Upgrading an existing non-empty v2 DB creates an encrypted pre-migration snapshot.
    const oldDbPath = path.join(dir, 'upgrade.sqlite');
    const oldDb = openEncryptedSqlite(oldDbPath, keyHex, { isPrivate: false });
    oldDb.exec(fs.readFileSync(path.join(SRC_DIR, 'migrations', '001_init.sql'), 'utf8'));
    oldDb.exec(fs.readFileSync(path.join(SRC_DIR, 'migrations', '002_node_tags.sql'), 'utf8'));
    oldDb.exec(`
      INSERT INTO vault_meta (key, value) VALUES ('privacy_tier', 'tier2_research');
      INSERT INTO vault_meta (key, value) VALUES ('schema_version', '2');
      INSERT INTO nodes (id, role, kind, title, topic, privacy_tier, created_at, updated_at)
        VALUES ('pre-mig-node', 'element', 'note', 'Keep Me', 't1', 'tier2_research', '${DAY0}', '${DAY0}');
    `);
    const upgradedMeta = applyMigrations(oldDb, { privacyTier: 'tier2_research' });
    oldDb.close();

    assert.equal(Number(upgradedMeta.schema_version), latestVer);
    const snapPath = `${oldDbPath}.pre-mig-v2.bak`;
    assert.equal(fs.existsSync(snapPath), true);
    const snapBytes = fs.readFileSync(snapPath);
    assert.equal(snapBytes.subarray(0, 16).equals(PLAINTEXT_SQLITE_HEADER), false);
    const snapDb = openEncryptedSqlite(snapPath, keyHex, { isPrivate: false });
    try {
      assert.equal(snapDb.prepare('SELECT title FROM nodes WHERE id = ?').get('pre-mig-node')?.title, 'Keep Me');
      assert.equal(snapDb.prepare("SELECT value FROM vault_meta WHERE key = 'schema_version'").get()?.value, '2');
    } finally {
      snapDb.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rebuildTableWithForeignKeysOff preserves FK integrity, rolls back violations, and restores PRAGMA foreign_keys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-b3-fk-rebuild-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const keyProvider = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });
  const studioDb = openResearchDb({ dbPath, keyProvider });
  try {
    const db = studioDb.db;
    db.exec(`
      CREATE TABLE p (id TEXT PRIMARY KEY, label TEXT NOT NULL);
      CREATE TABLE c (id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES p(id));
      INSERT INTO p VALUES ('p1', 'One');
      INSERT INTO c VALUES ('c1', 'p1');
    `);

    // Must refuse when already in a transaction.
    db.exec('BEGIN');
    assert.throws(() => rebuildTableWithForeignKeysOff(db, () => {}), /outside an open transaction/);
    db.exec('ROLLBACK');

    // Valid rebuild keeps child references intact and restores foreign_keys = ON.
    rebuildTableWithForeignKeysOff(db, (tx) => {
      tx.exec('CREATE TABLE p_new (id TEXT PRIMARY KEY, label TEXT NOT NULL CHECK (length(label) > 0))');
      tx.exec('INSERT INTO p_new SELECT id, label FROM p');
      tx.exec('DROP TABLE p');
      tx.exec('ALTER TABLE p_new RENAME TO p');
    });
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(db.prepare('SELECT pid FROM c WHERE id = ?').get('c1')?.pid, 'p1');

    // Dropping referenced parent row triggers foreign_key_check rollback and restores foreign_keys = ON.
    assert.throws(
      () =>
        rebuildTableWithForeignKeysOff(db, (tx) => {
          tx.prepare('DELETE FROM p WHERE id = ?').run('p1');
        }),
      /foreign key violation/,
    );
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(db.prepare('SELECT id FROM p WHERE id = ?').get('p1')?.id, 'p1');
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildCanonicalBundleFromLegacy uses dynamic schema_version, prevents cross-collection ID collisions, and verifies node_tags/revisions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-b3-col-id-'));
  const bundleDir = path.join(dir, 'bundle');
  const dbPath = path.join(dir, 'research.sqlite');
  const keyProvider = new EnvKeyProvider({ keyHex: crypto.randomBytes(32).toString('hex') });
  const store = new VaultStore(dir, { autoLockMs: 0 });
  try {
    // Same raw legacy ID "shared" in both topics and items.
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 'shared',
      record: { name: 'Shared Topic', rev: 1 },
      source: 'host',
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'shared',
      record: { topic: 'shared', kind: 'note', name: 'Shared Note', rev: 1 },
      source: 'host',
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'other',
      record: { topic: 'shared', kind: 'note', name: 'Other Note', rev: 1 },
      source: 'host',
    });
    store.save({
      zone: 'research',
      collection: 'placements',
      id: 'pl-col',
      record: {
        topic: 'shared',
        parent_collection: 'topics',
        parent_id: 'shared',
        child_collection: 'items',
        child_id: 'shared',
        order_idx: 1,
        rev: 1,
      },
      source: 'host',
    });
    store.save({
      zone: 'research',
      collection: 'relations',
      id: 'rel-col',
      record: {
        topic: 'shared',
        from_collection: 'items',
        from: 'shared',
        to_collection: 'items',
        to: 'other',
        label: 'references',
        rev: 1,
      },
      source: 'host',
    });

    const { manifest, rowCounts, sampleTokens } = buildCanonicalBundleFromLegacy({
      zoneDir: path.join(dir, 'research'),
      bundleDir,
      privacyTier: 'tier2_research',
    });

    const latestVer = getLatestSchemaVersion();
    assert.equal(manifest.format_version, BUNDLE_FORMAT_VERSION);
    assert.equal(manifest.schema_version, latestVer);
    assert.equal(rowCounts.nodes, 3);
    assert.equal(rowCounts.placements, 1);
    assert.equal(rowCounts.edges, 1);
    assert.equal(rowCounts.node_tags, 0);
    assert.equal(rowCounts.revisions, 0);

    const studioDb = openResearchDb({ dbPath, keyProvider });
    try {
      importCanonicalBundle(bundleDir, studioDb);
      const check = verifyMigratedDb(studioDb, { expectedCounts: rowCounts, sampleTokens });
      assert.equal(check.counts.node_tags, 0);
      assert.equal(check.counts.revisions, 0);

      const placement = studioDb.db.prepare('SELECT parent_id, child_id FROM placements').get();
      assert.equal(placement.parent_id, 'shared');
      assert.equal(placement.child_id, 'items-shared');

      const edge = studioDb.db.prepare('SELECT from_id, to_id FROM edges').get();
      assert.equal(edge.from_id, 'items-shared');
      assert.equal(edge.to_id, 'other');
      assert.equal(Number(studioDb.meta().schema_version), latestVer);
    } finally {
      studioDb.close();
    }
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('importCanonicalBundle upcasts v1 bundles missing node_tags.jsonl and still rejects tampered or declared-missing files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-b3-upcast-'));
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  const dbA = openResearchDb({ dbPath: path.join(dir, 'a.sqlite'), keyProvider });
  const dbB = openResearchDb({ dbPath: path.join(dir, 'b.sqlite'), keyProvider });
  try {
    new CoreRepository(dbA).createNode(
      { id: 'n-upcast', role: 'element', kind: 'note', title: 'Legacy V1 Node', topic: 'arch' },
      { now: DAY0 },
    );
    const v1Dir = path.join(dir, 'v1-bundle');
    const v2Manifest = exportCanonicalBundle(dbA, v1Dir);

    // Downgrade exported bundle into a genuine pre-002 v1 bundle (no node_tags.jsonl, no node_tags hash).
    fs.unlinkSync(path.join(v1Dir, 'tables', 'node_tags.jsonl'));
    const tableHashes = { ...v2Manifest.table_hashes };
    delete tableHashes.node_tags;
    const rowCounts = { ...v2Manifest.row_counts };
    delete rowCounts.node_tags;
    const v1Body = {
      ...v2Manifest,
      format_version: 1,
      table_hashes: tableHashes,
      row_counts: rowCounts,
    };
    delete v1Body.bundle_sha256;
    const v1Manifest = { ...v1Body, bundle_sha256: sha256Canonical(v1Body) };
    fs.writeFileSync(path.join(v1Dir, 'manifest.json'), `${canonicalJson(v1Manifest)}\n`);

    const res = importCanonicalBundle(v1Dir, dbB);
    assert.equal(res.imported, true);
    assert.equal(res.format_version, 2);
    assert.equal(res.upcasted_from, 1);
    assert.equal(res.row_counts.node_tags, 0);
    assert.equal(new CoreRepository(dbB).getNode('n-upcast')?.title, 'Legacy V1 Node');
    assert.equal(dbB.db.prepare('SELECT count(*) AS n FROM node_tags').get().n, 0);

    // A v1 bundle that DECLARES table_hashes.node_tags while omitting the file must still fail closed.
    const declaredMissingDir = path.join(dir, 'v1-declared-missing');
    fs.cpSync(v1Dir, declaredMissingDir, { recursive: true });
    const badBody = {
      ...v1Body,
      table_hashes: { ...v1Body.table_hashes, node_tags: 'a'.repeat(64) },
    };
    fs.writeFileSync(
      path.join(declaredMissingDir, 'manifest.json'),
      `${canonicalJson({ ...badBody, bundle_sha256: sha256Canonical(badBody) })}\n`,
    );
    assert.throws(() => importCanonicalBundle(declaredMissingDir, dbB), /Missing table file: tables\/node_tags\.jsonl/);

    // A tampered v1 manifest fails bundle_sha256 verification before upcasting.
    const tamperedDir = path.join(dir, 'v1-tampered');
    fs.cpSync(v1Dir, tamperedDir, { recursive: true });
    fs.writeFileSync(
      path.join(tamperedDir, 'manifest.json'),
      `${canonicalJson({ ...v1Manifest, vault_id: 'tampered' })}\n`,
    );
    assert.throws(() => importCanonicalBundle(tamperedDir, dbB), /bundle_sha256 verification failed/);
  } finally {
    dbA.close();
    dbB.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('backup-import routes to SqliteVaultStore for encrypted SQLite vaults with zero stray .json files (library + CLI)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-b3-bkp-sqlite-'));
  const backupFile = path.join(dir, 'synthetic-backup.json');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyProvider = new EnvKeyProvider({ keyHex });
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyProvider });
  const store = new SqliteVaultStore(dir, { coordinator });
  const backupPayload = {
    format: 'thoughtknot-backup',
    version: 2,
    topics: [{ id: 't-sql', name: 'SQLite Topic', rev: 1 }],
    items: [
      {
        id: 'i-sql-1',
        topic: 't-sql',
        name: 'Imported Via SQLite',
        status: 'official',
        verifiedAt: '2026-12-25T10:00:00.000Z',
        rev: 1,
      },
    ],
    bin: [{ id: 'bin-1', collection: 'items', deletedAt: '2026-12-24T00:00:00.000Z' }],
    versions: [{ id: 'ver-1', recordId: 'i-sql-1', rev: 1 }],
  };
  try {
    const res = applyBackupImport(store, backupPayload, { zone: 'research', dryRun: false });
    assert.equal(res.counts.added, 2);
    assert.equal(res.counts.binSaved, 1);
    assert.equal(res.counts.versionsSaved, 1);
    assert.equal(store.get('research', 'items', 'i-sql-1')?.name, 'Imported Via SQLite');
    assert.deepEqual(JSON.parse(coordinator.researchDb.meta().backup_history_bin), backupPayload.bin);
    assert.deepEqual(JSON.parse(coordinator.researchDb.meta().backup_history_versions), backupPayload.versions);
    assert.deepEqual(listJsonFiles(path.join(dir, 'research')), []);
    assert.deepEqual(listJsonFiles(path.join(dir, 'private')), []);

    // Private zone routing also writes zero stray .sealed.json/.json files.
    store.keyRing.init('sqlite-backup-passphrase-14');
    const privRes = applyBackupImport(store, backupPayload, { zone: 'private', dryRun: false });
    assert.equal(privRes.counts.added, 2);
    assert.equal(privRes.counts.binSaved, 1);
    assert.deepEqual(listJsonFiles(path.join(dir, 'private')), []);
    coordinator.close();

    // CLI auto-detects research.sqlite and imports without writing any .json files in research/.
    fs.writeFileSync(
      backupFile,
      JSON.stringify({ ...backupPayload, items: [{ id: 'i-cli', topic: 't-sql', name: 'CLI SQLite Row', rev: 1 }] }),
    );
    const stdout = execFileSync(
      process.execPath,
      [BACKUP_IMPORT_CLI, '--backup', backupFile, '--vault', dir, '--zone', 'research'],
      {
        encoding: 'utf8',
        env: { ...process.env, THOUGHTKNOT_RESEARCH_KEY: keyHex, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' },
      },
    );
    const cliOut = JSON.parse(stdout);
    assert.equal(cliOut.counts.added, 1);
    assert.deepEqual(listJsonFiles(path.join(dir, 'research')), []);
    const verifyDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
    try {
      assert.equal(new CoreRepository(verifyDb).getNode('i-cli')?.title, 'CLI SQLite Row');
    } finally {
      verifyDb.close();
    }
  } finally {
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
