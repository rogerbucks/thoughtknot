// Consistent encrypted backups & verified restore for Tier 2 and Tier 1 SQLite3MC vaults (#3115 Slice 3).
// Copies immutable blobs/ first, then takes an atomic encrypted SQLite snapshot.
// Writes a versioned manifest with db_sha256 and referenced_blob_sha256.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { zeroWipeDir } from './db-rehearsal.mjs';
import { Refusal, isSafeRelPath } from './schema.mjs';
import { openPrivateDb, openResearchDb, zeroizeSidecars } from './sqlite-engine.mjs';

const BACKUP_FORMAT_VERSION = 1;
const SQLITE_PLAINTEXT_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
const SHA_CHUNK_BYTES = 64 * 1024;

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const buf = Buffer.allocUnsafe(SHA_CHUNK_BYTES);
  const fd = fs.openSync(filePath, 'r');
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function assertEncryptedSnapshotHeader(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(SQLITE_PLAINTEXT_HEADER.length);
    const read = fs.readSync(fd, header, 0, header.length, 0);
    if (read >= SQLITE_PLAINTEXT_HEADER.length && header.equals(SQLITE_PLAINTEXT_HEADER)) {
      throw new Refusal('corrupt', 'Refusing unencrypted backup snapshot: detected plaintext SQLite header.');
    }
  } finally {
    fs.closeSync(fd);
  }
}

function snapshotOpenEncryptedDb(studioDb, destDbPath, { mode, dirMode }) {
  fs.mkdirSync(path.dirname(destDbPath), { recursive: true, mode: dirMode });
  const tmp = `${destDbPath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  try {
    // SQLite3MC's better-sqlite3 db.backup() rejects encrypted sources; VACUUM INTO takes
    // an atomic online encrypted snapshot even while concurrent readers hold WAL frames.
    studioDb.db.prepare('VACUUM INTO ?').run(tmp);
    fs.chmodSync(tmp, mode);
    assertEncryptedSnapshotHeader(tmp);
    fs.renameSync(tmp, destDbPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // Best-effort temp cleanup.
    }
    throw err;
  }
}

function copyFileAtomic(src, dest, { mode, dirMode }) {
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: dirMode });
  const tmp = `${dest}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.copyFileSync(src, tmp);
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, dest);
}

function copyTreeImmutable(srcRoot, destRoot, { fileMode, dirMode }) {
  const blobFiles = {};
  if (!fs.existsSync(srcRoot)) return blobFiles;
  const walk = (dir, relBase) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = relBase ? path.posix.join(relBase, entry.name) : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        const dest = path.join(destRoot, rel);
        copyFileAtomic(full, dest, { mode: fileMode, dirMode });
        blobFiles[rel] = sha256File(dest);
      }
    }
  };
  walk(srcRoot, '');
  return blobFiles;
}

function queryReferencedBlobShas(studioDb) {
  const rows = studioDb.db
    .prepare(
      `SELECT DISTINCT b.sha256
       FROM blobs b
       INNER JOIN node_blobs nb ON nb.blob_id = b.blob_id
       ORDER BY b.sha256 ASC`,
    )
    .all();
  return rows.map((r) => r.sha256);
}

function assertCleanLockedDb(dbPath) {
  if (!fs.existsSync(dbPath)) throw new Refusal('not_found', `Database file not found: ${dbPath}`);
  const walPath = `${dbPath}-wal`;
  if (fs.existsSync(walPath) && fs.statSync(walPath).size > 0) {
    throw new Refusal(
      'precondition',
      'Cannot back up a locked database with an uncheckpointed -wal file; close or lock cleanly first.',
    );
  }
}

/**
 * Creates a consistent encrypted backup snapshot:
 * 1. Copies immutable blobs/<tier>/ first.
 * 2. Takes an atomic encrypted SQLite snapshot (checkpointed copy if open, or closed ciphertext copy if locked).
 * 3. Writes versioned backup-manifest.json with db_sha256 and referenced_blob_sha256[].
 */
export function createVaultBackup({
  vaultRoot,
  backupDir,
  tier = 'tier2_research',
  studioDb = null,
  now = new Date(),
} = {}) {
  if (tier !== 'tier1_private' && tier !== 'tier2_research') {
    throw new Refusal('schema', `Unknown privacy tier for backup: ${String(tier)}`);
  }
  const isPrivate = tier === 'tier1_private';
  const dirMode = isPrivate ? 0o700 : 0o755;
  const fileMode = isPrivate ? 0o600 : 0o644;
  const dbFile = isPrivate ? 'private.sqlite' : 'research.sqlite';
  const tierSubdir = isPrivate ? 'private' : 'research';
  const absVault = path.resolve(vaultRoot);
  const absSnap = path.resolve(backupDir);

  if (studioDb && studioDb.privacyTier !== tier) {
    throw new Refusal('privacy', `Backup tier "${tier}" does not match open DB tier "${studioDb.privacyTier}".`);
  }

  fs.mkdirSync(absSnap, { recursive: true, mode: dirMode });

  // 1. Copy immutable blobs FIRST so no DB row in the snapshot can reference a blob missing from backup.
  const srcBlobsDir = path.join(absVault, 'blobs', tierSubdir);
  const destBlobsDir = path.join(absSnap, 'blobs', tierSubdir);
  const blobFiles = copyTreeImmutable(srcBlobsDir, destBlobsDir, { fileMode, dirMode });

  // 2. Take atomic encrypted DB snapshot.
  const srcDbPath = studioDb ? studioDb.dbPath : path.join(absVault, dbFile);
  const destDbPath = path.join(absSnap, dbFile);
  let referencedBlobSha256 = [];
  let lockedCiphertextBackup = false;

  if (studioDb && studioDb.isOpen()) {
    snapshotOpenEncryptedDb(studioDb, destDbPath, { mode: fileMode, dirMode });
    referencedBlobSha256 = queryReferencedBlobShas(studioDb);
  } else {
    assertCleanLockedDb(srcDbPath);
    lockedCiphertextBackup = true;
    copyFileAtomic(srcDbPath, destDbPath, { mode: fileMode, dirMode });
    assertEncryptedSnapshotHeader(destDbPath);
  }

  const dbSha256 = sha256File(destDbPath);
  const dbByteSize = fs.statSync(destDbPath).size;

  // 3. Write versioned manifest.
  const manifestBody = {
    format_version: BACKUP_FORMAT_VERSION,
    privacy_tier: tier,
    created_at: (now instanceof Date ? now : new Date(now)).toISOString(),
    db_file: dbFile,
    db_sha256: dbSha256,
    db_byte_size: dbByteSize,
    locked_ciphertext_backup: lockedCiphertextBackup,
    referenced_blob_sha256: referencedBlobSha256,
    blob_files: blobFiles,
  };
  const manifest = {
    ...manifestBody,
    manifest_sha256: sha256Canonical(manifestBody),
  };
  fs.writeFileSync(path.join(absSnap, 'backup-manifest.json'), `${canonicalJson(manifest)}\n`, { mode: fileMode });
  return { snapshotDir: absSnap, manifest };
}

function deepVerifySnapshotDb(absSnap, manifest, { keyProvider, keyRing }) {
  const isPrivate = manifest.privacy_tier === 'tier1_private';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-verify-'));
  fs.chmodSync(tmpDir, 0o700);
  const copyPath = path.join(tmpDir, manifest.db_file);
  let handle = null;
  try {
    fs.copyFileSync(path.join(absSnap, manifest.db_file), copyPath);
    handle = isPrivate
      ? openPrivateDb({ dbPath: copyPath, keyRing, ownerRole: 'server' })
      : openResearchDb({ dbPath: copyPath, keyProvider });

    const integrity = handle.db.pragma('integrity_check');
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok') {
      throw new Refusal('corrupt', 'Backup DB failed PRAGMA integrity_check.');
    }
    const fks = handle.db.pragma('foreign_key_check');
    if (fks.length > 0) throw new Refusal('corrupt', `Backup DB failed PRAGMA foreign_key_check (${fks.length}).`);

    const dbShas = queryReferencedBlobShas(handle);
    if (!manifest.locked_ciphertext_backup) {
      if (canonicalJson(dbShas) !== canonicalJson(manifest.referenced_blob_sha256 || [])) {
        throw new Refusal('corrupt', 'Backup manifest referenced_blob_sha256 does not match DB node_blobs.');
      }
    }
    // Verify every referenced blob exists in snapshot blobs/<tier>/.
    const rows = handle.db
      .prepare('SELECT DISTINCT b.blob_id, b.sha256 FROM blobs b INNER JOIN node_blobs nb ON nb.blob_id = b.blob_id')
      .all();
    const blobKeys = Object.keys(manifest.blob_files || {});
    for (const r of rows) {
      const expectedMatch = isPrivate
        ? blobKeys.includes(`${r.blob_id}.enc`)
        : blobKeys.some((k) => k.startsWith(`${r.sha256.slice(0, 2)}/${r.sha256}.`));
      if (!expectedMatch) {
        throw new Refusal('corrupt', `Referenced blob ${r.blob_id} is missing from backup blobs/.`);
      }
    }
    return { integrityOk: true, fkViolations: 0, referencedBlobCount: rows.length };
  } finally {
    try {
      handle?.close();
    } catch {
      // Ignore close error.
    }
    if (isPrivate) zeroWipeDir(tmpDir);
    else fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/** Verifies backup manifest signature, DB SHA-256, blob file hashes, and optional deep SQLite integrity. */
export function verifyVaultBackup(snapshotDir, { keyProvider = null, keyRing = null } = {}) {
  const absSnap = path.resolve(snapshotDir);
  const manifestPath = path.join(absSnap, 'backup-manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Refusal('not_found', 'backup-manifest.json not found.');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const { manifest_sha256: expectedSig, ...body } = manifest;
  if (sha256Canonical(body) !== expectedSig) {
    throw new Refusal('corrupt', 'Backup manifest_sha256 verification failed.');
  }

  const dbPath = path.join(absSnap, manifest.db_file);
  if (!fs.existsSync(dbPath)) throw new Refusal('corrupt', `Missing backup DB file: ${manifest.db_file}`);
  const actualDbSha = sha256File(dbPath);
  if (actualDbSha !== manifest.db_sha256) {
    throw new Refusal('corrupt', 'Backup DB SHA-256 does not match manifest.');
  }
  const tierSubdir = manifest.privacy_tier === 'tier1_private' ? 'private' : 'research';
  const blobsBase = path.join(absSnap, 'blobs', tierSubdir);
  for (const [rel, expectedSha] of Object.entries(manifest.blob_files || {})) {
    if (!isSafeRelPath(rel)) throw new Refusal('corrupt', `Unsafe blob path in backup manifest: ${rel}`);
    const full = path.join(blobsBase, rel);
    if (!fs.existsSync(full)) throw new Refusal('corrupt', `Missing backup blob file: ${rel}`);
    if (sha256File(full) !== expectedSha) {
      throw new Refusal('corrupt', `Backup blob SHA-256 mismatch: ${rel}`);
    }
  }

  let deep = null;
  if (
    (manifest.privacy_tier === 'tier2_research' && keyProvider) ||
    (manifest.privacy_tier === 'tier1_private' && keyRing)
  ) {
    deep = deepVerifySnapshotDb(absSnap, manifest, { keyProvider, keyRing });
  }
  return {
    verified: true,
    privacyTier: manifest.privacy_tier,
    dbSha256: actualDbSha,
    blobFileCount: Object.keys(manifest.blob_files || {}).length,
    referencedBlobCount: (manifest.referenced_blob_sha256 || []).length,
    lockedCiphertextBackup: Boolean(manifest.locked_ciphertext_backup),
    deep,
    manifest,
  };
}

/** Verifies and restores a backup snapshot into a target vault root (blobs first, then DB). */
export function restoreVaultBackup(
  snapshotDir,
  targetVaultRoot,
  { overwrite = false, keyProvider = null, keyRing = null } = {},
) {
  const verification = verifyVaultBackup(snapshotDir, { keyProvider, keyRing });
  const { manifest } = verification;
  const isPrivate = manifest.privacy_tier === 'tier1_private';
  const dirMode = isPrivate ? 0o700 : 0o755;
  const fileMode = isPrivate ? 0o600 : 0o644;
  const absSnap = path.resolve(snapshotDir);
  const absTarget = path.resolve(targetVaultRoot);
  const targetDbPath = path.join(absTarget, manifest.db_file);

  if (fs.existsSync(targetDbPath) && !overwrite) {
    throw new Refusal('conflict', `Target database already exists: ${targetDbPath} (pass overwrite=true to replace).`);
  }

  fs.mkdirSync(absTarget, { recursive: true, mode: dirMode });
  const tierSubdir = isPrivate ? 'private' : 'research';
  const srcBlobs = path.join(absSnap, 'blobs', tierSubdir);
  const dstBlobs = path.join(absTarget, 'blobs', tierSubdir);
  const restoredBlobs = copyTreeImmutable(srcBlobs, dstBlobs, { fileMode, dirMode });

  zeroizeSidecars(targetDbPath);
  copyFileAtomic(path.join(absSnap, manifest.db_file), targetDbPath, { mode: fileMode, dirMode });

  return {
    restored: true,
    privacyTier: manifest.privacy_tier,
    dbPath: targetDbPath,
    dbSha256: manifest.db_sha256,
    restoredBlobCount: Object.keys(restoredBlobs).length,
  };
}

/** Lists verified backup snapshots under backupRoot, newest first. */
export function listVaultBackups(backupRoot, { tier = null } = {}) {
  const absRoot = path.resolve(backupRoot);
  if (!fs.existsSync(absRoot)) return { count: 0, latest: null, snapshots: [] };
  const snapshots = [];
  for (const entry of fs.readdirSync(absRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(absRoot, entry.name, 'backup-manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (tier && m.privacy_tier !== tier) continue;
      snapshots.push({
        name: entry.name,
        createdAt: m.created_at,
        privacyTier: m.privacy_tier,
        dbSha256: m.db_sha256,
        dbByteSize: m.db_byte_size,
        referencedBlobCount: Array.isArray(m.referenced_blob_sha256) ? m.referenced_blob_sha256.length : 0,
      });
    } catch {
      // Skip malformed directory.
    }
  }
  snapshots.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return {
    count: snapshots.length,
    latest: snapshots[0]?.name || null,
    snapshots,
  };
}
