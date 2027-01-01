// proves: storage_contract
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runBackupCli, runDualTierBackup } from '../src/backup-cli.mjs';
import { PrivateBlobStore, ResearchBlobStore } from '../src/blob-store.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { PrivateKeyRing } from '../src/crypto-vault.mjs';
import { EnvKeyProvider } from '../src/key-ring.mjs';
import { openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';
import { createVaultBackup, listVaultBackups, restoreVaultBackup, verifyVaultBackup } from '../src/vault-backup.mjs';

const TEST_KEY = crypto.randomBytes(32).toString('hex');

test('Tier 2 backup copies blobs first, takes encrypted SQLite snapshot, verifies manifest, detects tampering, and restores', () => {
  const srcVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-t2-src-'));
  const backupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-t2-out-'));
  const dstVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-t2-dst-'));
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });

  const db = openResearchDb({ dbPath: path.join(srcVault, 'research.sqlite'), keyProvider });
  try {
    const repo = new CoreRepository(db);
    const blobStore = new ResearchBlobStore(path.join(srcVault, 'blobs'));
    const payload = Buffer.from('Tier 2 research binary artifact content', 'utf8');
    const stored = blobStore.put(payload, { mime: 'text/plain', ext: 'txt' });

    repo.createNode({ id: 'n1', role: 'element', kind: 'note', title: 'Backup Target', topic: 't1' });
    repo.registerBlob(stored);
    repo.attachBlobToNode('n1', stored.blobId);

    const snapDir = path.join(backupRoot, 'snap-2026-12-29T10-00-00Z');
    const { manifest } = createVaultBackup({
      vaultRoot: srcVault,
      backupDir: snapDir,
      tier: 'tier2_research',
      studioDb: db,
    });
    assert.deepEqual(manifest.referenced_blob_sha256, [stored.sha256]);
    assert.equal(manifest.locked_ciphertext_backup, false);

    // Encrypted snapshot contains no plaintext title.
    const rawSnap = fs.readFileSync(path.join(snapDir, 'research.sqlite'));
    assert.equal(rawSnap.includes(Buffer.from('Backup Target')), false);

    // Deep verify passes.
    const ver = verifyVaultBackup(snapDir, { keyProvider });
    assert.equal(ver.verified, true);
    assert.equal(ver.deep.integrityOk, true);
    assert.equal(ver.deep.referencedBlobCount, 1);

    // Listing works.
    const listed = listVaultBackups(backupRoot, { tier: 'tier2_research' });
    assert.equal(listed.count, 1);
    assert.equal(listed.latest, 'snap-2026-12-29T10-00-00Z');

    // Restore into a clean vault and read back both DB node and blob.
    const restored = restoreVaultBackup(snapDir, dstVault, { keyProvider });
    assert.equal(restored.restored, true);
    assert.equal(restored.restoredBlobCount, 1);

    const restoredDb = openResearchDb({ dbPath: path.join(dstVault, 'research.sqlite'), keyProvider });
    try {
      const node = new CoreRepository(restoredDb).getNode('n1');
      assert.equal(node.title, 'Backup Target');
      const restoredBlob = new ResearchBlobStore(path.join(dstVault, 'blobs')).get(stored.sha256, { ext: 'txt' });
      assert.deepEqual(restoredBlob, payload);
    } finally {
      restoredDb.close();
    }

    // Tampering with a backed-up blob causes verification and restore to fail closed.
    const relBlob = Object.keys(manifest.blob_files)[0];
    fs.appendFileSync(path.join(snapDir, 'blobs', 'research', relBlob), 'tampered');
    assert.throws(() => verifyVaultBackup(snapDir), /SHA-256 mismatch/);
  } finally {
    db.close();
    fs.rmSync(srcVault, { recursive: true, force: true });
    fs.rmSync(backupRoot, { recursive: true, force: true });
    fs.rmSync(dstVault, { recursive: true, force: true });
  }
});

test('Tier 1 private backup supports both unlocked snapshot and locked closed-ciphertext copy with verified restore', () => {
  const srcVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-t1-src-'));
  const backupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-t1-out-'));
  const dstVault = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-t1-dst-'));
  const privRoot = path.join(srcVault, 'private');
  fs.mkdirSync(privRoot, { recursive: true, mode: 0o700 });
  const keyRing = new PrivateKeyRing(privRoot, { autoLockMs: 0 });
  keyRing.init('tier1-backup-passphrase-14');

  const db = openPrivateDb({ dbPath: path.join(srcVault, 'private.sqlite'), keyRing, ownerRole: 'server' });
  let storedBlob;
  try {
    const repo = new CoreRepository(db);
    const blobStore = new PrivateBlobStore(path.join(srcVault, 'blobs'), {
      blobKey: db.subkeys.blobKey,
      blobIdKey: db.subkeys.blobIdKey,
    });
    const secretBuf = Buffer.from('Top-secret Tier 1 document bytes', 'utf8');
    storedBlob = blobStore.put(secretBuf, { mime: 'application/pdf' });
    repo.createNode({ id: 'p-node-1', role: 'element', kind: 'note', title: 'Private Vault Secret', topic: 'priv' });
    repo.registerBlob(storedBlob);
    repo.attachBlobToNode('p-node-1', storedBlob.blobId);

    // 1. Unlocked Tier 1 snapshot.
    const unlockedSnap = path.join(backupRoot, 'snap-unlocked');
    const { manifest } = createVaultBackup({
      vaultRoot: srcVault,
      backupDir: unlockedSnap,
      tier: 'tier1_private',
      studioDb: db,
    });
    assert.deepEqual(manifest.referenced_blob_sha256, [storedBlob.sha256]);
    assert.equal(verifyVaultBackup(unlockedSnap, { keyRing }).deep.integrityOk, true);

    // 2. Close/lock cleanly (checkpoints + zeroizes -wal/-shm) and take locked ciphertext backup.
    db.close();
    const lockedSnap = path.join(backupRoot, 'snap-locked');
    const lockedRes = createVaultBackup({
      vaultRoot: srcVault,
      backupDir: lockedSnap,
      tier: 'tier1_private',
      studioDb: null,
    });
    assert.equal(lockedRes.manifest.locked_ciphertext_backup, true);
    assert.equal(Object.keys(lockedRes.manifest.blob_files).length, 1);

    // Verify and restore locked snapshot into dstVault.
    const verLocked = verifyVaultBackup(lockedSnap, { keyRing });
    assert.equal(verLocked.verified, true);
    assert.equal(verLocked.deep.integrityOk, true);

    const resRestore = restoreVaultBackup(lockedSnap, dstVault, { keyRing });
    assert.equal(resRestore.restored, true);
    const restoredDb = openPrivateDb({ dbPath: path.join(dstVault, 'private.sqlite'), keyRing, ownerRole: 'server' });
    try {
      const n = new CoreRepository(restoredDb).getNode('p-node-1');
      assert.equal(n.title, 'Private Vault Secret');
      const restoredBlobStore = new PrivateBlobStore(path.join(dstVault, 'blobs'), {
        blobKey: restoredDb.subkeys.blobKey,
        blobIdKey: restoredDb.subkeys.blobIdKey,
      });
      const plain = restoredBlobStore.get(storedBlob.blobId, { expectedSha256: storedBlob.sha256 });
      assert.equal(plain.toString('utf8'), 'Top-secret Tier 1 document bytes');
    } finally {
      restoredDb.close();
    }
  } finally {
    try {
      db.close();
    } catch {
      // Already closed.
    }
    keyRing.lock();
    fs.rmSync(srcVault, { recursive: true, force: true });
    fs.rmSync(backupRoot, { recursive: true, force: true });
    fs.rmSync(dstVault, { recursive: true, force: true });
  }
});

test('restoring over a vault keeps what it replaces, and puts it back when a step fails (#3435)', (t) => {
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tk-restore-over-')));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const keyProvider = new EnvKeyProvider({ keyHex: TEST_KEY });
  const [live, vault, snap] = ['live', 'vault', 'snap'].map((name) => path.join(tmp, name));
  const titles = (dir) => {
    const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
    try {
      return db.db
        .prepare('SELECT title FROM nodes ORDER BY title')
        .all()
        .map((row) => row.title);
    } finally {
      db.close();
    }
  };
  const db = openResearchDb({ dbPath: path.join(live, 'research.sqlite'), keyProvider });
  const add = (title) =>
    new CoreRepository(db).createNode({ id: title, role: 'element', kind: 'note', title, topic: 't1' });
  add('old');
  createVaultBackup({ vaultRoot: live, backupDir: snap, tier: 'tier2_research', studioDb: db });
  add('newest');
  // As after a power cut: the newest note is only in the file beside the database.
  fs.cpSync(live, vault, { recursive: true });
  db.close();
  assert.ok(fs.statSync(path.join(vault, 'research.sqlite-wal')).size > 0);
  const files = () => fs.readdirSync(vault).map((name) => [name, fs.statSync(path.join(vault, name)).size]);
  const before = files();

  const rename = fs.renameSync;
  const failing = t.mock.method(fs, 'renameSync', (from, to) => {
    if (from.includes('.restoring-') && to === path.join(vault, 'research.sqlite')) throw new Error('disk full');
    return rename(from, to);
  });
  assert.throws(
    () => restoreVaultBackup(snap, vault, { overwrite: true, keyProvider }),
    /disk full The vault is as it was before the restore\./,
  );
  failing.mock.restore();
  assert.deepEqual(files(), before);
  assert.deepEqual(fs.readdirSync(tmp).sort(), ['live', 'snap', 'vault']);

  // A power cut after each step in turn: the next opening finds the old notes or the restored ones, never a mix of both.
  const script = `
    import fs from 'node:fs';
    import { restoreVaultBackup } from ${JSON.stringify(new URL('../src/vault-backup.mjs', import.meta.url).href)};
    let left = Number(process.argv[3]);
    for (const name of ['renameSync', 'rmSync']) {
      const real = fs[name];
      fs[name] = (...args) => {
        real(...args);
        if (--left === 0) process.kill(process.pid, 'SIGKILL');
      };
    }
    restoreVaultBackup(process.argv[1], process.argv[2], { overwrite: true });`;
  let cuts = 0;
  let undone = 0;
  const at = (dir) => ({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
  for (let status = null; status === null; cuts += 1) {
    const [home, cut] = [path.join(tmp, `cut-${cuts}`), path.join(tmp, `cut-${cuts}`, 'vault')];
    fs.cpSync(vault, cut, { recursive: true });
    ({ status } = spawnSync(process.execPath, ['--input-type=module', '-e', script, snap, cut, String(cuts + 1)]));
    const goingOn = path.join(cut, '.restore-going-on.json');
    const wasGoingOn = fs.existsSync(goingOn);
    // Whoever opens it first mends it, also one that only reads.
    openResearchDb({ ...at(cut), readonly: true }).close();
    const found = fs
      .readdirSync(home)
      .map((name) => path.join(home, name))
      .filter((dir) => fs.existsSync(path.join(dir, 'research.sqlite')) && titles(dir).includes('newest'));
    assert.ok(found.length > 0, `cut ${cuts + 1} lost the newest note`);
    assert.equal(fs.existsSync(goingOn), false, 'the opening finished it');
    const isDone = !wasGoingOn && fs.readdirSync(home).length > 1 && !titles(cut).includes('newest');
    assert.deepEqual(titles(cut), isDone ? ['old'] : ['newest', 'old']);
    undone += wasGoingOn ? 1 : 0;
  }
  assert.ok(cuts > 5 && undone > 3);

  let said = '';
  const hasWal = () => fs.existsSync(path.join(vault, 'research.sqlite-wal'));
  const onKept = (dir) => (said = hasWal() ? dir : 'too late');
  const { replacedDir } = restoreVaultBackup(snap, vault, { overwrite: true, keyProvider, onKept });
  assert.equal(said, replacedDir);
  assert.deepEqual(titles(vault), ['old']);
  assert.deepEqual(titles(replacedDir), ['newest', 'old']);
  assert.equal(restoreVaultBackup(snap, path.join(tmp, 'new'), { keyProvider }).replacedDir, '');
});

test('a backup of a vault folder that is not there fails, and makes no folder', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bak-none-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.throws(() => runDualTierBackup({ vaultRoot: path.join(root, 'gone') }), /vault folder is missing/);
  assert.deepEqual(fs.readdirSync(root), []);
});

test('without the key file, private notes are not backed up over the older copies that have it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bak-key-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vaultRoot = path.join(root, 'vault');
  const keyRing = new PrivateKeyRing(path.join(vaultRoot, 'private'), { autoLockMs: 0 });
  keyRing.init('tier1-backup-passphrase-14');
  openPrivateDb({ dbPath: path.join(vaultRoot, 'private.sqlite'), keyRing, ownerRole: 'server' }).close();
  const backupDir = path.join(root, 'backups');
  const good = runDualTierBackup({ vaultRoot, backupDir, keep: 1 }).results.private;
  assert.equal(good.vaultKeyIncluded, true);

  fs.rmSync(keyRing.metaPath);
  const args = ['--vault', vaultRoot, '--backup-dir', backupDir, '--keep', '1', '--quiet'];
  assert.equal(runBackupCli(args), 1);
  assert.deepEqual(fs.readdirSync(backupDir), [good.snapshot]);

  // An older vault, with a sealed file for each note and no database.
  fs.rmSync(path.join(vaultRoot, 'private.sqlite'));
  assert.equal(runDualTierBackup({ vaultRoot, backupDir }).results.private.reason, 'private.sqlite not found');
  const notes = path.join(vaultRoot, 'private', 'items');
  fs.mkdirSync(notes, { recursive: true });
  fs.writeFileSync(path.join(notes, 'n1.sealed.json'), '{}');
  assert.equal(runDualTierBackup({ vaultRoot, backupDir }).results.private.keyMissing, true);
  assert.equal(runBackupCli(args), 1);
});
