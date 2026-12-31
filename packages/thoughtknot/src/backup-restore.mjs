// Shared atomic file helpers, backup verification, and safe restore for SQLite3MC vaults (#3115, #3231).

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { zeroWipeDir } from './db-rehearsal.mjs';
import { Refusal, isSafeRelPath } from './schema.mjs';
import { CODE_KEY } from './space-files.mjs';
import { openPrivateDb, openResearchDb } from './sqlite-engine.mjs';
import { SEALED_SUFFIX, queryStoredFileRefs } from './stored-files.mjs';

const SHA_CHUNK_BYTES = 64 * 1024;

export function sha256File(filePath) {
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

export function copyFileAtomic(src, dest, { mode, dirMode }) {
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: dirMode });
  const tmp = `${dest}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  // Clone where the disk supports it (APFS), so repeated backups of unchanged files take no extra space.
  fs.copyFileSync(src, tmp, fs.constants.COPYFILE_FICLONE);
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, dest);
}

export function copyTreeImmutable(srcRoot, destRoot, { fileMode, dirMode }) {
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

export function queryReferencedBlobShas(studioDb) {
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

/** `missing` is every file a record needs and the backup lacks; `lost` leaves out those already gone at backup time. */
function findMissingStoredFiles(handle, manifest) {
  const held = manifest.stored_files || {};
  const missing = queryStoredFileRefs(handle).filter((rel) => !held[rel] && !held[`${rel}${SEALED_SUFFIX}`]);
  const known = new Set(manifest.missing_stored_files || []);
  return { missing, lost: missing.filter((rel) => !known.has(rel)) };
}

function deepVerifySnapshotDb(absSnap, manifest, { keyProvider, keyRing, allowMissingFiles }) {
  const isPrivate = manifest.privacy_tier === 'tier1_private';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bkp-verify-'));
  fs.chmodSync(tmpDir, 0o700);
  const copyPath = path.join(tmpDir, manifest.db_file);
  let handle = null;
  try {
    fs.copyFileSync(path.join(absSnap, manifest.db_file), copyPath);
    handle = isPrivate
      ? openPrivateDb({ dbPath: copyPath, keyRing, ownerRole: 'server' })
      : openResearchDb({ dbPath: copyPath, keyProvider, readonly: true });

    const code = handle.meta()[CODE_KEY];
    // Private notes from before there were workspaces have no code.
    if (manifest.space && code !== manifest.space.code && (code || !isPrivate)) {
      throw new Refusal('corrupt', 'This backup holds the notes of another workspace.');
    }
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
    const { missing, lost } = findMissingStoredFiles(handle, manifest);
    if (lost.length > 0 && !allowMissingFiles) {
      throw new Refusal('corrupt', `Backup is missing ${lost.length} file(s) that records depend on.`);
    }
    return {
      code: code ?? null,
      integrityOk: true,
      fkViolations: 0,
      referencedBlobCount: rows.length,
      missingStoredFiles: missing,
    };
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

function verifyFileHashes(baseDir, files, label) {
  for (const [rel, expectedSha] of Object.entries(files || {})) {
    if (!isSafeRelPath(rel)) throw new Refusal('corrupt', `Unsafe ${label} path in backup manifest: ${rel}`);
    const full = path.join(baseDir, rel);
    if (!fs.existsSync(full)) throw new Refusal('corrupt', `Missing backup ${label} file: ${rel}`);
    if (sha256File(full) !== expectedSha) {
      throw new Refusal('corrupt', `Backup ${label} SHA-256 mismatch: ${rel}`);
    }
  }
}

/** Verifies backup manifest signature, DB SHA-256, optional wrapped vault key, blob hashes, and deep SQLite integrity. */
export function verifyVaultBackup(snapshotDir, { keyProvider = null, keyRing = null, allowMissingFiles = false } = {}) {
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

  let vaultKeyIncluded = false;
  if (manifest.vault_key_file) {
    if (!isSafeRelPath(manifest.vault_key_file)) {
      throw new Refusal('corrupt', `Unsafe vault key path in backup manifest: ${manifest.vault_key_file}`);
    }
    const keyPath = path.join(absSnap, manifest.vault_key_file);
    if (!fs.existsSync(keyPath)) {
      throw new Refusal('corrupt', `Missing backup vault key file: ${manifest.vault_key_file}`);
    }
    if (sha256File(keyPath) !== manifest.vault_key_sha256) {
      throw new Refusal('corrupt', 'Backup vault key SHA-256 mismatch.');
    }
    vaultKeyIncluded = true;
  }

  const tierSubdir = manifest.privacy_tier === 'tier1_private' ? 'private' : 'research';
  verifyFileHashes(path.join(absSnap, 'blobs', tierSubdir), manifest.blob_files, 'blob');
  verifyFileHashes(path.join(absSnap, tierSubdir), manifest.stored_files, 'stored');
  verifyFileHashes(absSnap, manifest.space?.files, 'workspace');

  let deep = null;
  if (
    (manifest.privacy_tier === 'tier2_research' && keyProvider) ||
    (manifest.privacy_tier === 'tier1_private' && keyRing)
  ) {
    deep = deepVerifySnapshotDb(absSnap, manifest, { keyProvider, keyRing, allowMissingFiles });
  }
  return {
    verified: true,
    privacyTier: manifest.privacy_tier,
    dbSha256: actualDbSha,
    storedFilesIncluded: Boolean(manifest.stored_files),
    storedFileCount: Object.keys(manifest.stored_files || {}).length,
    blobFileCount: Object.keys(manifest.blob_files || {}).length,
    referencedBlobCount: (manifest.referenced_blob_sha256 || []).length,
    lockedCiphertextBackup: Boolean(manifest.locked_ciphertext_backup),
    vaultKeyIncluded,
    vaultKeySha256: manifest.vault_key_sha256 || null,
    deep,
    manifest,
  };
}

/** Waits until a file, or the list of names in a folder, is on the disk and not only on its way there. */
function flush(at) {
  const fd = fs.openSync(at, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Copies one file with its permissions. A power cut after this cannot lose the copy. */
function copyForSure(from, to, mode = fs.statSync(from).mode & 0o777) {
  copyFileAtomic(from, to, { mode, dirMode: 0o700 });
  flush(to);
  flush(path.dirname(to));
}

/**
 * Puts every file in place, and puts the old ones back if any part of it fails. First, everything that will be replaced
 * is copied to a folder beside the vault, with the newest changes that a database keeps in files of its own. That folder
 * stays, so a whole old vault exists even if the power goes half-way. Returns it, or '' when nothing was replaced.
 */
function swapFilesIn(vaultRoot, files, onKept = () => {}) {
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const staging = path.join(vaultRoot, `.restoring-${id}`);
  const replaced = `${vaultRoot}.replaced-${id}`;
  const at = (rel) => path.join(vaultRoot, rel);
  const beside = files
    .filter(({ rel }) => rel.endsWith('.sqlite'))
    .flatMap(({ rel }) => ['-wal', '-shm', '-journal'].map((end) => rel + end));
  const old = [...files.map(({ rel }) => rel), ...beside].filter((rel) => fs.existsSync(at(rel)));
  let isChanging = false;
  try {
    for (const { from, rel, mode = 0o600 } of files) copyForSure(from, path.join(staging, rel), mode);
    for (const rel of old) copyForSure(at(rel), path.join(replaced, rel));
    if (old.length) {
      flush(path.dirname(replaced));
      onKept(replaced);
    }
    isChanging = true;
    // Never the new database beside the old one's changes.
    for (const rel of beside) fs.rmSync(at(rel), { force: true });
    if (beside.length) flush(vaultRoot);
    for (const { rel, dirMode = 0o700 } of files) {
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true, mode: dirMode });
      fs.renameSync(path.join(staging, rel), at(rel));
      flush(path.dirname(at(rel)));
    }
  } catch (err) {
    try {
      if (isChanging) {
        for (const { rel } of files) if (!old.includes(rel)) fs.rmSync(at(rel), { force: true });
        // The database first, because every note is in it.
        const isDb = (rel) => rel.includes('.sqlite');
        for (const rel of [...old.filter(isDb), ...old.filter((one) => !isDb(one))]) {
          copyForSure(path.join(replaced, rel), at(rel));
        }
      }
      fs.rmSync(replaced, { recursive: true, force: true });
      if (old.length) err.message += ' The vault is as it was before the restore.';
    } catch {
      err.message += ` The files from before are in ${replaced}.`;
    }
    throw err;
  } finally {
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      // Only copies of the backup are left in it.
    }
  }
  return old.length ? replaced : '';
}

/** Verifies and restores a backup snapshot into a target vault root. Blobs only add, so they go first. */
export function restoreVaultBackup(
  snapshotDir,
  targetVaultRoot,
  { overwrite = false, keyProvider = null, keyRing = null, onKept, check } = {},
) {
  // One lost original must not block getting the records back, so restore reports missing files instead of refusing.
  const verification = verifyVaultBackup(snapshotDir, { keyProvider, keyRing, allowMissingFiles: true });
  const { manifest } = verification;
  check?.(verification);
  const isPrivate = manifest.privacy_tier === 'tier1_private';
  const dirMode = isPrivate ? 0o700 : 0o755;
  const fileMode = isPrivate ? 0o600 : 0o644;
  const absSnap = path.resolve(snapshotDir);
  const absTarget = path.resolve(targetVaultRoot);
  const targetDbPath = path.join(absTarget, manifest.db_file);

  if (fs.existsSync(absTarget) && !overwrite) {
    const existingEntries = fs.readdirSync(absTarget);
    if (existingEntries.length > 0) {
      throw new Refusal(
        'conflict',
        `Target vault directory is not empty: ${absTarget} (pass overwrite=true or --force to replace).`,
      );
    }
  }

  fs.mkdirSync(absTarget, { recursive: true, mode: dirMode });
  if (isPrivate) fs.chmodSync(absTarget, 0o700);
  const tierSubdir = isPrivate ? 'private' : 'research';
  const srcBlobs = path.join(absSnap, 'blobs', tierSubdir);
  const dstBlobs = path.join(absTarget, 'blobs', tierSubdir);
  const restoredBlobs = copyTreeImmutable(srcBlobs, dstBlobs, { fileMode, dirMode });

  const storedFiles = Object.keys(manifest.stored_files || {});
  const keyFile = manifest.vault_key_file || '';
  // The research notes of a workspace don't open without these. The private notes have a key of their own.
  const isNeeded = (rel) => !isPrivate || !fs.existsSync(path.join(absTarget, rel));
  const about = Object.keys(manifest.space?.files ?? {}).filter(isNeeded);
  const files = [
    ...about.map((rel) => ({ from: path.join(absSnap, rel), rel })),
    ...storedFiles.map((rel) => ({ from: path.join(absSnap, tierSubdir, rel), rel: path.join(tierSubdir, rel) })),
    ...(keyFile ? [{ from: path.join(absSnap, keyFile), rel: keyFile }] : []),
    { from: path.join(absSnap, manifest.db_file), rel: manifest.db_file, mode: fileMode, dirMode },
  ];
  const replacedDir = swapFilesIn(absTarget, files, onKept);
  if (keyFile) fs.chmodSync(path.dirname(path.join(absTarget, keyFile)), 0o700);

  return {
    restored: true,
    privacyTier: manifest.privacy_tier,
    dbPath: targetDbPath,
    dbSha256: manifest.db_sha256,
    restoredBlobCount: Object.keys(restoredBlobs).length,
    restoredStoredFileCount: storedFiles.length,
    missingStoredFiles: verification.deep?.missingStoredFiles || manifest.missing_stored_files || [],
    restoredVaultKey: Boolean(keyFile),
    replacedDir,
  };
}
