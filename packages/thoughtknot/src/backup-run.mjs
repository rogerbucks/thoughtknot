// One pass of the backup job over one folder with notes (#3188, #3231). Research notes are opened read-only, so a backup
// never updates their format. Private notes are copied while they are locked, with their wrapped key.
import fs from 'node:fs';
import path from 'node:path';
import { assertRoom, pruneTierSnapshots } from './backup-plan.mjs';
import { isEmptying } from './core-data-empty.mjs';
import { endEmptying } from './core-repo-bin-empty.mjs';
import { isPrivateKeyMissing } from './crypto-vault.mjs';
import { createResearchKeyProvider } from './key-ring.mjs';
import { Refusal } from './schema.mjs';
import { CODE_KEY } from './space-files.mjs';
import { openResearchDb } from './sqlite-engine.mjs';
import { createVaultBackup, listVaultBackups } from './vault-backup.mjs';

export const timestampSlug = (date) => date.toISOString().replace(/[:.]/g, '-');

/** Half a backup is of no use, and nothing would ever delete it. */
export function copyOrClear(given) {
  const isNew = !fs.existsSync(given.backupDir);
  try {
    return createVaultBackup(given);
  } catch (err) {
    if (isNew) fs.rmSync(given.backupDir, { recursive: true, force: true });
    throw err;
  }
}

/** Why the private notes can't be copied now, or null when they can. */
export function whyNoPrivateCopy(vaultRoot) {
  const dbPath = path.join(vaultRoot, 'private.sqlite');
  const wal = fs.statSync(`${dbPath}-wal`, { throwIfNoEntry: false });
  if (fs.existsSync(dbPath) && wal?.size > 0) {
    return {
      skipped: true,
      notCopied: true,
      reason: 'private.sqlite has active WAL (unlocked); lock cleanly before backup',
    };
  }
  // Something that stopped half-way in a save.
  if (fs.existsSync(dbPath) && fs.statSync(`${dbPath}-journal`, { throwIfNoEntry: false })?.size > 0) {
    return {
      skipped: true,
      notCopied: true,
      notClosed: true,
      reason: 'private.sqlite was not closed cleanly; unlock and lock it once',
    };
  }
  // A copy without the key can't be opened, and it would push out the older ones that can.
  if (isPrivateKeyMissing(vaultRoot)) {
    return { skipped: true, keyMissing: true, reason: 'the key file of the private notes is missing' };
  }
  return fs.existsSync(dbPath) ? null : { skipped: true, reason: 'private.sqlite not found' };
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Whether it is no problem yet that there is no new copy: the private notes are open now, and their newest copy is not a
 * week old. Without any copy, the week starts when their key file was last written.
 */
export function canWait(vaultRoot, { notCopied, notClosed }, newestAt, now = new Date()) {
  if (!notCopied || notClosed) return false;
  const key = fs.statSync(path.join(vaultRoot, 'private', '.vault-key.json'), { throwIfNoEntry: false });
  const since = newestAt ? Date.parse(newestAt) : (key?.mtimeMs ?? 0);
  return now.getTime() - since <= WEEK_MS;
}

/**
 * Copies the locked private notes with `copy`, which returns the new folder. Nothing stops the user from unlocking them
 * meanwhile, so a copy that they changed under is thrown away. Returns why there is no copy, or null.
 */
export function copyWhileLocked(vaultRoot, copy) {
  const markOf = () =>
    ['private.sqlite', path.join('private', '.vault-key.json')]
      .map((rel) => fs.statSync(path.join(vaultRoot, rel), { bigint: true, throwIfNoEntry: false }))
      .map((stat) => stat && `${stat.ino}:${stat.size}:${stat.mtimeNs}`)
      .join();
  const before = markOf();
  const dir = copy();
  if (markOf() === before && !whyNoPrivateCopy(vaultRoot)) return null;
  fs.rmSync(dir, { recursive: true, force: true });
  return { skipped: true, notCopied: true, reason: 'the private notes were unlocked while they were copied' };
}

const sizesOf = (manifest) => ({
  dbSha256: manifest.db_sha256,
  dbByteSize: manifest.db_byte_size,
  blobCount: Object.keys(manifest.blob_files || {}).length,
  storedFileCount: Object.keys(manifest.stored_files || {}).length,
});

/**
 * What the user removed for good and the app hadn't cleared yet must not be in a copy. This connection updates no format.
 * When another program has the vault, the copy is made all the same: it still says what is to be cleared, so an app that
 * opens it does that.
 */
function finishRemoving(researchDb) {
  if (!isEmptying(researchDb.db)) return;
  const own = researchDb.openAnother({ readonly: false });
  try {
    endEmptying(own);
  } catch (err) {
    if (!/^SQLITE_(?:BUSY|LOCKED)/.test(String(err?.code))) throw err;
  } finally {
    own.close();
  }
}

/** Runs one dual-tier encrypted backup pass across research.sqlite (read-only) and private.sqlite with retention pruning. */
export function runDualTierBackup({
  vaultRoot,
  backupRoot = null,
  backupDir = null,
  keep = 30,
  keyProvider = null,
  env = process.env,
  now = new Date(),
} = {}) {
  const absVault = path.resolve(vaultRoot);
  if (!fs.existsSync(absVault))
    throw new Refusal('not_found', `The vault folder is missing: ${absVault}. No backup was made.`);
  const absBackupRoot = path.resolve(backupDir || backupRoot || path.join(absVault, 'backups'));
  const stamp = timestampSlug(now);
  fs.mkdirSync(absBackupRoot, { recursive: true, mode: 0o700 });

  let space = null;
  /** Which workspace these notes are, once there is a list of them (#3553). */
  let about = null;
  const checkSpace = (researchDb = null) =>
    (space = assertRoom({ vaultRoot: absVault, backupRoot: absBackupRoot, researchDb, keep }));
  const copy = (name, tier, studioDb) =>
    copyOrClear({
      vaultRoot: absVault,
      now,
      backupDir: path.join(absBackupRoot, name),
      tier,
      studioDb,
      space: about,
    }).manifest;

  const results = { research: null, private: null };
  const pruned = { research: [], private: [] };

  const researchPath = path.join(absVault, 'research.sqlite');
  if (fs.existsSync(researchPath)) {
    const kp = keyProvider || createResearchKeyProvider({ env });
    const db = openResearchDb({ dbPath: researchPath, keyProvider: kp, readonly: true });
    try {
      finishRemoving(db);
      checkSpace(db);
      const code = db.meta()[CODE_KEY];
      about = code ? { code, files: [] } : null;
      const snapshot = `research-${stamp}`;
      const manifest = copy(snapshot, 'tier2_research', db);
      const missingStoredFiles = manifest.missing_stored_files || [];
      results.research = { snapshot, ...sizesOf(manifest), missingStoredFiles };
      pruned.research = pruneTierSnapshots(absBackupRoot, 'tier2_research', keep);
    } finally {
      db.close();
    }
  } else {
    checkSpace();
    // A folder that has private notes or backups had research notes too.
    const isLost =
      fs.existsSync(path.join(absVault, 'private.sqlite')) ||
      Boolean(listVaultBackups(absBackupRoot, { tier: 'tier2_research' }).latest);
    results.research = { skipped: true, isLost, reason: 'research.sqlite not found' };
  }

  results.private = whyNoPrivateCopy(absVault);
  if (!results.private) {
    const snapshot = `private-${stamp}`;
    let manifest;
    results.private = copyWhileLocked(absVault, () => {
      manifest = copy(snapshot, 'tier1_private', null);
      return path.join(absBackupRoot, snapshot);
    }) ?? {
      snapshot,
      ...sizesOf(manifest),
      unsealedFilesSkipped: manifest.unsealed_files_skipped || 0,
      vaultKeyIncluded: Boolean(manifest.vault_key_file),
      lockedCiphertextBackup: true,
    };
    if (results.private.snapshot) pruned.private = pruneTierSnapshots(absBackupRoot, 'tier1_private', keep);
  }

  const sameDisk = fs.statSync(absVault).dev === fs.statSync(absBackupRoot).dev;
  return { ok: true, vaultRoot: absVault, backupRoot: absBackupRoot, sameDisk, keep, space, stamp, results, pruned };
}
