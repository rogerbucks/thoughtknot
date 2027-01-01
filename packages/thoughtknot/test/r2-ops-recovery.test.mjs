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
import { sha256Canonical } from '../src/core-repo-helpers.mjs';
import { purgeRecord } from '../src/core-revisions.mjs';
import { PrivateKeyRing } from '../src/crypto-vault.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { openEncryptedSqlite, openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { applyMigrations } from '../src/sqlite-migrations.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { createVaultBackup, restoreVaultBackup, verifyVaultBackup } from '../src/vault-backup.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { startWatcherScheduler } from '../src/watcher-daemon.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(TEST_DIR, '..', 'src');
const TEST_KEY = crypto.randomBytes(32).toString('hex');

test('Tier 1 backup captures private/.vault-key.json (0600 + manifest hash), verifies tamper, and restores cleanly with permissions', () => {
  const srcVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-t1-src-'));
  const snapDir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-t1-bkp-')), 'snap');
  const dstVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-t1-dst-'));
  const privDir = path.join(srcVault, 'private');
  const testPassphrase = crypto.randomBytes(12).toString('hex');
  fs.mkdirSync(privDir, { recursive: true, mode: 0o700 });
  const keyRing = new PrivateKeyRing(privDir, { autoLockMs: 0 });
  keyRing.init(testPassphrase);

  const db = openPrivateDb({ dbPath: path.join(srcVault, 'private.sqlite'), keyRing, ownerRole: 'server' });
  try {
    new CoreRepository(db).createNode({ id: 'p1', role: 'element', kind: 'note', title: 'Recover Me', topic: 'priv' });
    db.close();

    const { manifest } = createVaultBackup({
      vaultRoot: srcVault,
      backupDir: snapDir,
      tier: 'tier1_private',
      studioDb: null,
    });
    assert.equal(manifest.vault_key_file, 'private/.vault-key.json');
    assert.match(manifest.vault_key_sha256, /^[a-f0-9]{64}$/);
    const snapKeyPath = path.join(snapDir, 'private', '.vault-key.json');
    assert.equal(fs.statSync(snapKeyPath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.join(snapDir, 'private')).mode & 0o777, 0o700);

    const ver = verifyVaultBackup(snapDir, { keyRing });
    assert.equal(ver.verified, true);
    assert.equal(ver.vaultKeyIncluded, true);
    assert.equal(ver.vaultKeySha256, manifest.vault_key_sha256);

    // Non-empty target is refused without overwrite/force.
    const marker = path.join(dstVault, 'existing.txt');
    fs.writeFileSync(marker, 'do-not-clobber');
    assert.throws(() => restoreVaultBackup(snapDir, dstVault, { keyRing }), /not empty/i);
    fs.unlinkSync(marker);

    // Clean restore recreates private/.vault-key.json (0600) so a fresh PrivateKeyRing can unlock with the passphrase.
    const restored = restoreVaultBackup(snapDir, dstVault, { keyRing });
    assert.equal(restored.restoredVaultKey, true);
    const dstKeyPath = path.join(dstVault, 'private', '.vault-key.json');
    assert.equal(fs.statSync(dstKeyPath).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.join(dstVault, 'private')).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dstVault, 'private.sqlite')).mode & 0o777, 0o600);

    const freshRing = new PrivateKeyRing(path.join(dstVault, 'private'), { autoLockMs: 0 });
    freshRing.unlockWithPassphrase(testPassphrase);
    const reopened = openPrivateDb({
      dbPath: path.join(dstVault, 'private.sqlite'),
      keyRing: freshRing,
      ownerRole: 'server',
    });
    try {
      assert.equal(new CoreRepository(reopened).getNode('p1')?.title, 'Recover Me');
    } finally {
      reopened.close();
      freshRing.lock();
    }

    // Tampering with .vault-key.json fails verification closed.
    fs.appendFileSync(snapKeyPath, ' ');
    assert.throws(() => verifyVaultBackup(snapDir), /vault key SHA-256 mismatch/i);
  } finally {
    keyRing.lock();
    fs.rmSync(srcVault, { recursive: true, force: true });
    fs.rmSync(path.dirname(snapDir), { recursive: true, force: true });
    fs.rmSync(dstVault, { recursive: true, force: true });
  }
});

test('backup-cli supports external --backup-dir, verify/restore subcommands, and does not auto-migrate live DB', () => {
  const srcVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-cli-src-'));
  const extBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-cli-ext-'));
  const dstVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-cli-dst-'));
  const cliPath = path.join(SRC_DIR, 'backup-cli.mjs');
  const keyHex = TEST_KEY;
  const env = { ...process.env, HOME: srcVault, THOUGHTKNOT_RESEARCH_KEY: keyHex, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' };

  try {
    const dbPath = path.join(srcVault, 'research.sqlite');
    const keyProvider = new EnvKeyProvider({ keyHex });
    const fullDb = openResearchDb({ dbPath, keyProvider });
    new CoreRepository(fullDb).createNode({
      id: 'n-ext',
      role: 'element',
      kind: 'note',
      title: 'External Backup',
      topic: 'ops',
    });
    fullDb.close();

    // Run backup to external --backup-dir.
    const bkpOut = JSON.parse(
      execFileSync(process.execPath, [cliPath, '--once', '--vault', srcVault, '--backup-dir', extBackupDir, '--json'], {
        env,
        encoding: 'utf8',
      }),
    );
    assert.equal(bkpOut.status, 'OK');
    assert.equal(bkpOut.backupRoot, path.resolve(extBackupDir));
    const snapDir = path.join(extBackupDir, bkpOut.results.research.snapshot);

    // Run verify subcommand.
    const verOut = JSON.parse(
      execFileSync(process.execPath, [cliPath, 'verify', '--from', snapDir, '--json'], { env, encoding: 'utf8' }),
    );
    assert.equal(verOut.verified, true);
    assert.equal(verOut.deep.integrityOk, true);

    // Run restore subcommand into clean target vault.
    const resOut = JSON.parse(
      execFileSync(process.execPath, [cliPath, 'restore', '--from', snapDir, '--to', dstVault, '--json'], {
        env,
        encoding: 'utf8',
      }),
    );
    assert.equal(resOut.restored, true);
    const restoredDb = openResearchDb({ dbPath: path.join(dstVault, 'research.sqlite'), keyProvider });
    try {
      assert.equal(new CoreRepository(restoredDb).getNode('n-ext')?.title, 'External Backup');
    } finally {
      restoredDb.close();
    }

    // Confirm live DB v2 schema is NOT mutated by backup-cli.
    const v2Vault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-v2-'));
    const v2Backup = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-v2-bkp-'));
    try {
      const v2DbPath = path.join(v2Vault, 'research.sqlite');
      const v2Prep = openResearchDb({ dbPath: v2DbPath, keyProvider });
      v2Prep.db.exec("UPDATE vault_meta SET value = '2' WHERE key = 'schema_version'");
      v2Prep.close();

      execFileSync(process.execPath, [cliPath, '--once', '--vault', v2Vault, '--backup-dir', v2Backup, '--json'], {
        env,
        encoding: 'utf8',
      });
      const checkRo = openResearchDb({ dbPath: v2DbPath, keyProvider, readonly: true });
      try {
        assert.equal(checkRo.meta().schema_version, '2');
      } finally {
        checkRo.close();
      }
      const preMigFiles = fs.readdirSync(v2Vault).filter((f) => f.includes('.pre-mig-v'));
      assert.equal(preMigFiles.length, 0);
    } finally {
      fs.rmSync(v2Vault, { recursive: true, force: true });
      fs.rmSync(v2Backup, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(srcVault, { recursive: true, force: true });
    fs.rmSync(extBackupDir, { recursive: true, force: true });
    fs.rmSync(dstVault, { recursive: true, force: true });
  }
});

test('watcher-daemon keeps timer refd by default and tracks consecutive failures with alert logging', async () => {
  const logs = [];
  const logger = {
    error: (msg) => logs.push(msg),
    warn: (msg) => logs.push(msg),
  };
  const fakeStore = {
    keyRing: { requireKey: () => {} },
    list: () => {
      throw new Error('boom-db-unavailable');
    },
  };
  const seen = [];
  const sched = startWatcherScheduler({
    store: fakeStore,
    zone: 'research',
    pollMs: 60_000,
    alertAfterFailures: 2,
    logger,
    onError: (_err, info) => seen.push(info.consecutiveFailures),
  });
  try {
    if (typeof sched.timer.hasRef === 'function') assert.equal(sched.timer.hasRef(), true);
    await sched.tick();
    await sched.tick();
    assert.deepEqual(seen, [1, 2]);
    assert.equal(sched.status().consecutiveFailures, 2);
    assert.ok(logs.some((m) => m.includes('ALERT')));
  } finally {
    sched.stop();
  }

  const unrefSched = startWatcherScheduler({
    store: fakeStore,
    zone: 'research',
    pollMs: 60_000,
    unrefTimer: true,
    logger,
  });
  try {
    if (typeof unrefSched.timer.hasRef === 'function') assert.equal(unrefSched.timer.hasRef(), false);
  } finally {
    unrefSched.stop();
  }
});

test('db-rehearsal CLI parses --vault and --vault= and uses ThoughtKnot host text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-reh-'));
  const cliPath = path.join(SRC_DIR, 'db-rehearsal.mjs');
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });
  const env = { ...process.env, THOUGHTKNOT_RESEARCH_KEY: TEST_KEY, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', CI: '' };
  try {
    const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
    new CoreRepository(db).createNode({
      id: 'reh-1',
      role: 'element',
      kind: 'note',
      title: 'Rehearsal Row',
      topic: 't',
    });
    db.close();

    const outSpace = JSON.parse(
      execFileSync(process.execPath, [cliPath, '--vault', dir, '--json'], { env, encoding: 'utf8' }),
    );
    assert.equal(outSpace.status, 'OK');
    assert.match(outSpace.summary, /Tier 2 rehearsal passed/);

    const outEq = JSON.parse(
      execFileSync(process.execPath, [cliPath, `--vault=${dir}`, '--json'], { env, encoding: 'utf8' }),
    );
    assert.equal(outEq.status, 'OK');
    assert.match(outEq.summary, /Tier 2 rehearsal passed/);

    let tier1Err = null;
    try {
      execFileSync(process.execPath, [cliPath, '--tier1'], { env, encoding: 'utf8' });
    } catch (err) {
      tier1Err = err;
    }
    assert.ok(tier1Err);
    assert.match(tier1Err.stdout || '', /ThoughtKnot host/);
    assert.doesNotMatch(tier1Err.stdout || '', /Studio host/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('openResearchDb passes createIfMissing: false when DB already exists on disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-keyguard-'));
  const dbPath = path.join(dir, 'research.sqlite');
  try {
    const createFlags = [];
    const mockProvider = {
      getMasterKey(opts = {}) {
        createFlags.push(opts.createIfMissing);
        return Buffer.from(TEST_KEY, 'hex');
      },
    };
    const first = openResearchDb({ dbPath, keyProvider: mockProvider });
    first.close();
    const second = openResearchDb({ dbPath, keyProvider: mockProvider });
    second.close();
    assert.deepEqual(createFlags, [true, false]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('sqlite-migrations prunes old .pre-mig-v*.bak snapshots beyond 3', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-migprune-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const keyHex = new EnvKeyProvider({ keyHex: TEST_KEY }).getMasterKey().toString('hex');
  try {
    for (const v of [0, 1, 3]) {
      fs.writeFileSync(`${dbPath}.pre-mig-v${v}.bak`, `old-${v}`);
    }
    const db = openEncryptedSqlite(dbPath, keyHex, { isPrivate: false });
    db.exec(fs.readFileSync(path.join(SRC_DIR, 'migrations', '001_init.sql'), 'utf8'));
    db.exec(fs.readFileSync(path.join(SRC_DIR, 'migrations', '002_node_tags.sql'), 'utf8'));
    db.exec(`
      INSERT INTO vault_meta (key, value) VALUES ('privacy_tier', 'tier2_research');
      INSERT INTO vault_meta (key, value) VALUES ('schema_version', '2');
    `);
    applyMigrations(db, { privacyTier: 'tier2_research' });
    db.close();

    const remaining = fs
      .readdirSync(dir)
      .filter((f) => f.includes('.pre-mig-v'))
      .sort();
    assert.deepEqual(remaining, [
      'research.sqlite.pre-mig-v1.bak',
      'research.sqlite.pre-mig-v2.bak',
      'research.sqlite.pre-mig-v3.bak',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('undelete logs a revision with updated_by_kind, proposedDigest is 64-hex canonical, and purge isolates ink_strokes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-rev-'));
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, keyProvider });
  const sqlStore = new SqliteVaultStore(dir, { coordinator, autoLockMs: 0 });
  const jsonDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-r2-json-'));
  const jsonStore = new VaultStore(jsonDir, { autoLockMs: 0 });

  try {
    // 1. Undelete logs a revision and sets updated_by_kind.
    const saved = sqlStore.save({
      zone: 'research',
      collection: 'items',
      id: 'it-undel',
      record: { topic: 't1', name: 'Original', note: 'hello', rev: 1 },
      source: 'host',
    });
    assert.equal(saved.status, 'saved');
    sqlStore.delete('research', 'items', 'it-undel');
    const saveAs = (source) =>
      sqlStore.save({
        zone: 'research',
        collection: 'items',
        id: 'it-undel',
        record: { topic: 't1', name: 'Restored', note: 'back', rev: 2 },
        source,
      });
    // Only the user brings something back from the bin (#3359).
    assert.throws(() => saveAs('ai'), /Use another one/);
    assert.equal(coordinator.researchRepo.getNode('it-undel'), null);
    assert.equal(saveAs('page').status, 'saved');
    const node = coordinator.researchRepo.getNode('it-undel');
    assert.equal(node.deleted_at, null);
    assert.equal(node.updated_by_kind, 'human');
    const revs = coordinator.researchRepo.listRevisions({ tableName: 'nodes', recordId: 'it-undel' });
    const undelRev = revs.find((r) => r.tx_id.startsWith('putback/'));
    assert.equal(undelRev.op, 'update');
    assert.equal(undelRev.actor_kind, 'human');
    const diffs = JSON.parse(undelRev.diff_json);
    assert.ok(diffs.some((d) => d.path === '/deleted_at' && d.after === null));

    // 2. proposedDigest is 64-hex sha256Canonical on both VaultStore and SqliteVaultStore.
    const recA = { topic: 't1', name: 'Digest Test', status: 'official', rev: 1 };
    const recB = { rev: 1, status: 'official', name: 'Digest Test', topic: 't1' };
    const expectedDigest = sha256Canonical({ ...recA, id: 'dig-1' });
    assert.match(expectedDigest, /^[a-f0-9]{64}$/);
    const holdSqlA = sqlStore.save({
      zone: 'research',
      collection: 'items',
      id: 'dig-1',
      record: recA,
      source: 'page',
    });
    const holdSqlB = sqlStore.save({
      zone: 'research',
      collection: 'items',
      id: 'dig-1',
      record: recB,
      source: 'page',
    });
    assert.equal(holdSqlA.proposedDigest, expectedDigest);
    assert.equal(holdSqlB.proposedDigest, expectedDigest);
    const holdJsonA = jsonStore.save({
      zone: 'research',
      collection: 'items',
      id: 'dig-1',
      record: recA,
      source: 'page',
    });
    const holdJsonB = jsonStore.save({
      zone: 'research',
      collection: 'items',
      id: 'dig-1',
      record: recB,
      source: 'page',
    });
    assert.equal(holdJsonA.proposedDigest, expectedDigest);
    assert.equal(holdJsonB.proposedDigest, expectedDigest);

    // 3. purgeRecord does NOT delete unrelated soft-deleted ink_strokes.
    const repo = coordinator.researchRepo;
    repo.createNode({ id: 'ink-a', role: 'element', kind: 'ink', title: 'Ink A', topic: 't1' });
    repo.createNode({ id: 'ink-b', role: 'element', kind: 'ink', title: 'Ink B', topic: 't1' });
    const mkStroke = (id, nodeId) => ({
      stroke_id: id,
      ink_node_id: nodeId,
      seq: 1,
      min_x: 0,
      min_y: 0,
      max_x: 1,
      max_y: 1,
      path_json: [[0, 0]],
      color: '#000',
    });
    repo.createInkStrokes([mkStroke('st-a', 'ink-a'), mkStroke('st-b', 'ink-b')], { actorKind: 'human' });
    const ts = new Date().toISOString();
    coordinator.researchDb.db
      .prepare('UPDATE ink_strokes SET deleted_at = ? WHERE stroke_id IN (?, ?)')
      .run(ts, 'st-a', 'st-b');
    purgeRecord(coordinator.researchDb, { tableName: 'nodes', recordId: 'ink-a', actorKind: 'human', now: ts });
    assert.equal(
      coordinator.researchDb.db.prepare('SELECT count(*) AS n FROM ink_strokes WHERE stroke_id = ?').get('st-a').n,
      0,
    );
    assert.equal(
      coordinator.researchDb.db.prepare('SELECT count(*) AS n FROM ink_strokes WHERE stroke_id = ?').get('st-b').n,
      1,
    );
  } finally {
    coordinator.close();
    jsonStore.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(jsonDir, { recursive: true, force: true });
  }
});
