// Consistent encrypted backups & verified restore for Tier 2 and Tier 1 SQLite3MC vaults (#3115 Slice 3).
// Copies immutable blobs/ (and wrapped Tier 1 .vault-key.json) first, then takes an atomic encrypted SQLite snapshot.
// Writes a versioned manifest with db_sha256, referenced_blob_sha256, and optional vault_key_sha256.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { endEmptying } from './core-repo-bin-empty.mjs';
import { countVault } from './backup-counts.mjs';
import {
  copyFileAtomic,
  copyTreeImmutable,
  findMissingBlobs,
  queryReferencedBlobShas,
  readBlobRefs,
  restoreVaultBackup,
  sha256File,
  verifyVaultBackup,
} from './backup-restore.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { Refusal } from './schema.mjs';
import { SEALED_SUFFIX, listStoredFiles, queryStoredFileRefs, sealResearchFile } from './stored-files.mjs';

export { restoreVaultBackup, verifyVaultBackup };

const BACKUP_FORMAT_VERSION = 2;
const SQLITE_PLAINTEXT_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
const TIER1_KEY_REL_PATH = 'private/.vault-key.json';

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

/** Copies the files records point to. Plain research files are sealed on the way, so a backup never holds plain text. */
function copyStoredFiles({ srcZoneDir, destZoneDir, isPrivate, studioDb }) {
  const storedFiles = {};
  let unsealedSkipped = 0;
  for (const rel of listStoredFiles(srcZoneDir)) {
    const src = path.join(srcZoneDir, rel);
    const sealed = rel.endsWith(SEALED_SUFFIX);
    if (!sealed && isPrivate) {
      unsealedSkipped += 1;
      continue;
    }
    const destRel = sealed ? rel : `${rel}${SEALED_SUFFIX}`;
    const dest = path.join(destZoneDir, destRel);
    if (sealed) {
      copyFileAtomic(src, dest, { mode: 0o600, dirMode: 0o700 });
    } else {
      if (!studioDb?.isOpen()) {
        throw new Refusal('precondition', 'Open research.sqlite first: this vault has files that must be sealed.');
      }
      const env = sealResearchFile(fs.readFileSync(src), studioDb.subkeys.blobKey, destRel);
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
      fs.writeFileSync(dest, `${JSON.stringify(env)}\n`, { mode: 0o600 });
    }
    storedFiles[destRel] = sha256File(dest);
  }
  return { storedFiles, unsealedSkipped };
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
 * 1. Copies immutable blobs/<tier>/ (and passphrase-wrapped private/.vault-key.json for Tier 1) first.
 * 2. Takes an atomic encrypted SQLite snapshot (VACUUM INTO if open, or closed ciphertext copy if locked).
 * 3. Copies the files records point to, always sealed.
 * 4. Writes versioned backup-manifest.json with db_sha256, referenced_blob_sha256[], and vault_key_sha256.
 */
export function createVaultBackup({
  vaultRoot,
  backupDir,
  tier = 'tier2_research',
  studioDb = null,
  now = new Date(),
  space = null,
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
  if (isPrivate) fs.chmodSync(absSnap, 0o700);

  // 1. Copy immutable blobs FIRST so no DB row in the snapshot can reference a blob missing from backup.
  const srcBlobsDir = path.join(absVault, 'blobs', tierSubdir);
  const destBlobsDir = path.join(absSnap, 'blobs', tierSubdir);
  const blobFiles = copyTreeImmutable(srcBlobsDir, destBlobsDir, { fileMode, dirMode });

  // 1b. For Tier 1, include passphrase-wrapped private/.vault-key.json (mode 0600) when present.
  let vaultKeyFile = null;
  let vaultKeySha256 = null;
  if (isPrivate) {
    const srcKeyPath = path.join(absVault, TIER1_KEY_REL_PATH);
    if (fs.existsSync(srcKeyPath)) {
      const destKeyPath = path.join(absSnap, TIER1_KEY_REL_PATH);
      copyFileAtomic(srcKeyPath, destKeyPath, { mode: 0o600, dirMode: 0o700 });
      fs.chmodSync(path.dirname(destKeyPath), 0o700);
      vaultKeyFile = TIER1_KEY_REL_PATH;
      vaultKeySha256 = sha256File(destKeyPath);
    }
  }

  // 1c. Which workspace it is of (#3553), and what is needed to open it without its folder. The number of changes is read
  // before the copy: a change in between then only makes the next backup a new one.
  let spaceNote = null;
  if (space) {
    const files = {};
    for (const name of space.files) {
      const dest = path.join(absSnap, name);
      copyFileAtomic(path.join(absVault, name), dest, { mode: 0o600, dirMode: 0o700 });
      files[name] = sha256File(dest);
    }
    const isOpen = Boolean(studioDb?.isOpen());
    spaceNote = {
      code: space.code,
      files,
      ...(space.restores === undefined ? {} : { restores: space.restores }),
      ...(isOpen ? { change_seq: studioDb.changeSeq() } : {}),
    };
  }

  // 2. Take atomic encrypted DB snapshot.
  const srcDbPath = studioDb ? studioDb.dbPath : path.join(absVault, dbFile);
  const destDbPath = path.join(absSnap, dbFile);
  let referencedBlobSha256 = [];
  let lockedCiphertextBackup = false;
  let storedFileRefs = null;
  let missingBlobs = [];
  let counts = null;

  if (studioDb && studioDb.isOpen()) {
    // What the user removed for good must not be in the copy.
    endEmptying(studioDb);
    const before = isPrivate ? null : countVault(studioDb);
    snapshotOpenEncryptedDb(studioDb, destDbPath, { mode: fileMode, dirMode });
    // Only when nothing was written meanwhile, or the copy would look wrong later. How much is private is not written down.
    if (before && canonicalJson(countVault(studioDb)) === canonicalJson(before)) counts = before;
    referencedBlobSha256 = queryReferencedBlobShas(studioDb);
    storedFileRefs = queryStoredFileRefs(studioDb);
    missingBlobs = findMissingBlobs(readBlobRefs(studioDb), blobFiles, isPrivate);
  } else {
    assertCleanLockedDb(srcDbPath);
    lockedCiphertextBackup = true;
    copyFileAtomic(srcDbPath, destDbPath, { mode: fileMode, dirMode });
    assertEncryptedSnapshotHeader(destDbPath);
  }

  // 2b. Copy the files records point to AFTER the snapshot. Capture writes a file before its record, so every
  // record in the snapshot already has its file on disk.
  const { storedFiles, unsealedSkipped } = copyStoredFiles({
    srcZoneDir: path.join(absVault, tierSubdir),
    destZoneDir: path.join(absSnap, tierSubdir),
    isPrivate,
    studioDb,
  });
  const missingStoredFiles = storedFileRefs?.filter(
    (rel) => !storedFiles[rel] && !storedFiles[`${rel}${SEALED_SUFFIX}`],
  );

  const dbSha256 = sha256File(destDbPath);
  const dbByteSize = fs.statSync(destDbPath).size;

  // 4. Write versioned manifest.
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
    stored_files: storedFiles,
    ...(counts ? { counts } : {}),
    ...(spaceNote ? { space: spaceNote } : {}),
    ...(missingStoredFiles ? { missing_stored_files: [...missingStoredFiles, ...missingBlobs] } : {}),
    ...(unsealedSkipped ? { unsealed_files_skipped: unsealedSkipped } : {}),
    ...(vaultKeyFile ? { vault_key_file: vaultKeyFile, vault_key_sha256: vaultKeySha256 } : {}),
  };
  const manifest = {
    ...manifestBody,
    manifest_sha256: sha256Canonical(manifestBody),
  };
  fs.writeFileSync(path.join(absSnap, 'backup-manifest.json'), `${canonicalJson(manifest)}\n`, { mode: fileMode });
  return { snapshotDir: absSnap, manifest };
}

const filesUnder = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter((one) => one.isFile())
        .map((one) => path.relative(dir, path.join(one.parentPath, one.name)).split(path.sep).join('/'))
    : [];

/** Whether a backup has every file that is there now, and no other. One can go, come back or be sealed on its own. */
export function hasSameFiles(vaultRoot, manifest) {
  const isPrivate = manifest.privacy_tier === 'tier1_private';
  const zone = isPrivate ? 'private' : 'research';
  const all = listStoredFiles(path.join(vaultRoot, zone));
  const sealed = all.filter((rel) => rel.endsWith(SEALED_SUFFIX));
  const plain = all.filter((rel) => !rel.endsWith(SEALED_SUFFIX));
  const stored = isPrivate ? sealed : [...sealed, ...plain.map((rel) => `${rel}${SEALED_SUFFIX}`)];
  const isSame = (now, then) =>
    canonicalJson([...new Set(now)].sort()) === canonicalJson(Object.keys(then || {}).sort());
  return (
    isSame(stored, manifest.stored_files) &&
    isSame(filesUnder(path.join(vaultRoot, 'blobs', zone)), manifest.blob_files) &&
    (isPrivate ? plain.length : 0) === (manifest.unsealed_files_skipped || 0)
  );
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
        vaultKeyIncluded: Boolean(m.vault_key_file),
        ...(m.counts ? { counts: m.counts } : {}),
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
