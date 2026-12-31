// Backups of the workspaces beside the first one (#3553, docs/design/workspaces.md, "Backup, restore and updates"). Each
// has a folder of its own, named by its code, next to the backups of the first one. An older app doesn't look in there.
import fs from 'node:fs';
import path from 'node:path';
import { assertRoom, pruneTierSnapshots } from './backup-plan.mjs';
import { canWait, copyOrClear, copyWhileLocked, timestampSlug, whyNoPrivateCopy } from './backup-run.mjs';
import { sha256File, verifyVaultBackup } from './backup-restore.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonIfThere, spacePaths, writeJsonSafely } from './space-files.mjs';
import { readSpaceKey } from './space-keys.mjs';
import { listFor } from './space-list.mjs';
import { backupNotesPath } from './space-traces.mjs';
import { openSpace } from './spaces.mjs';
import { hasSameFiles, listVaultBackups } from './vault-backup.mjs';

const TIERS = Object.freeze({ research: 'tier2_research', private: 'tier1_private' });
/** Go into each backup, so that it can be opened and put back without the folder that it came from. */
const FILES = Object.freeze(['space.json', 'space-key.json']);

export const spaceBackupDir = (backupRoot, code) => path.join(backupRoot, 'spaces', code);

/** Opens a backup with the wrapped key that is inside it, and not with the one of the folder that it came from. */
export function keyInside(snapshotDir, app) {
  const { space } = readJsonIfThere(path.join(snapshotDir, 'backup-manifest.json')) ?? {};
  if (!space?.files?.['space-key.json']) return null;
  return {
    getMasterKey() {
      const appKey = app.keyStore.find();
      if (!appKey) throw new Refusal('auth', 'The app key is missing.');
      try {
        return readSpaceKey(snapshotDir, space.code, appKey);
      } finally {
        appKey.fill(0);
      }
    },
  };
}

export function newestOf(dir, tier) {
  const { latest } = listVaultBackups(dir, { tier });
  if (!latest) return null;
  return { name: latest, manifest: readJsonIfThere(path.join(dir, latest, 'backup-manifest.json')) };
}

const checkedPath = (dir) => path.join(dir, 'checked.json');

/** Whether a copy of private notes was opened: true, false when it is damaged, or null when nobody tried yet. */
export function wasOpened(dir) {
  try {
    return readJsonIfThere(checkedPath(dir))?.ok ?? null;
  } catch {
    return null;
  }
}

/** Opens the newest copy of the private notes with the key that is in use now. The backup job has no such key. */
export function checkPrivateCopy({ configDir, code, keyRing }) {
  const { folder } = readBackupNotes(configDir)[code] ?? {};
  const newest = folder && newestOf(folder, TIERS.private);
  if (!newest || !keyRing.isUnlocked()) return null;
  const dir = path.join(folder, newest.name);
  if (wasOpened(dir) !== null) return null;
  const write = (ok) => writeJsonSafely(checkedPath(dir), { ok, at: new Date().toISOString() });
  try {
    verifyVaultBackup(dir, { keyRing, allowMissingFiles: true });
  } catch (err) {
    if (['corrupt', 'auth'].includes(err?.code)) write(false);
    throw err;
  }
  write(true);
  return dir;
}

/** Whether the newest copy has all that is there now, is still whole, and opens with the key that is inside it. */
function isUnchanged(app, root, { dir, newest, isSame }) {
  if (!newest || !isSame(newest.manifest) || !hasSameFiles(root, newest.manifest)) return false;
  if (wasOpened(path.join(dir, newest.name)) === false) return false;
  const at = path.join(dir, newest.name);
  try {
    return verifyVaultBackup(at, { keyProvider: keyInside(at, app), allowMissingFiles: true }).verified;
  } catch {
    return false;
  }
}

/** What the newest copies had to leave out, so that a copy with a gap is never called safe without a word. */
function gapsIn(dir) {
  const count = (name, field) => newestOf(dir, TIERS[name])?.manifest?.[field] ?? 0;
  return {
    missingFiles: count('research', 'missing_stored_files').length || 0,
    unsealedFiles: count('private', 'unsealed_files_skipped'),
  };
}

/**
 * Backs up one workspace, also an archived one. In the answer `hasResearch` says that there is a good copy of that half,
 * also when the private half could not be copied. Without `keep` no older copy is removed.
 */
export function backUpSpace(app, entry, { backupRoot, keep = null, now = new Date() }) {
  const dir = spaceBackupDir(backupRoot, entry.code);
  // It is held until the copy is there, so no restore or update runs through it. An old format is copied as it is.
  const { root, db, close } = openSpace({
    ...app,
    code: entry.code,
    readonly: true,
    anyFormat: true,
    isArchivedToo: true,
  });
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const about = { code: entry.code, restores: entry.restores, files: FILES };
    const ownKey = sha256File(spacePaths(root).key);
    const isSameRestore = ({ space }) =>
      space?.code === entry.code && space.restores === entry.restores && space.files?.['space-key.json'] === ownKey;
    const copy = (name, studioDb) => {
      assertRoom({ vaultRoot: root, backupRoot: dir, researchDb: db, keep: keep ?? 30 });
      const snapshot = `${name}-${timestampSlug(now)}`;
      const at = path.join(dir, snapshot);
      copyOrClear({ vaultRoot: root, backupDir: at, tier: TIERS[name], studioDb, space: about, now });
      try {
        // A copy that was never opened proves nothing. Private notes can only be opened with their passphrase.
        verifyVaultBackup(at, { keyProvider: keyInside(at, app) });
      } catch (err) {
        fs.rmSync(at, { recursive: true, force: true });
        throw err;
      }
      return path.join(dir, snapshot);
    };
    // Only when the new one is kept, or a copy that fails each time would cost an older one each time.
    const prune = (name) => keep && pruneTierSnapshots(dir, TIERS[name], keep, wasOpened);
    const snapshots = [];
    const format = Number(db.meta().schema_version);
    const seq = db.changeSeq();
    const last = newestOf(dir, TIERS.research);
    const isSame = (manifest) => isSameRestore(manifest) && manifest.space.change_seq === seq;
    if (!isUnchanged(app, root, { dir, newest: last, isSame })) {
      snapshots.push(copy('research', db));
      prune('research');
    }

    const files = spacePaths(root);
    const hasPrivate = entry.holds.includes('private') && fs.existsSync(path.join(root, 'private', '.vault-key.json'));
    const why = hasPrivate || fs.existsSync(files.private) ? whyNoPrivateCopy(root) : null;
    const done = { snapshots, hasResearch: true, format, ...gapsIn(dir) };
    const notNow = (reason) => {
      const newestAt = listVaultBackups(dir, { tier: TIERS.private }).snapshots[0]?.createdAt;
      return { ...done, ok: false, reason: reason.reason, canWait: canWait(root, reason, newestAt, now) };
    };
    if (why) return notNow(why);
    if (fs.existsSync(files.private)) {
      const [sha, keySha] = [files.private, path.join(root, 'private', '.vault-key.json')].map(sha256File);
      const isSamePrivate = (manifest) =>
        isSameRestore(manifest) && manifest.db_sha256 === sha && manifest.vault_key_sha256 === keySha;
      if (!isUnchanged(app, root, { dir, newest: newestOf(dir, TIERS.private), isSame: isSamePrivate })) {
        const changed = copyWhileLocked(root, () => snapshots[snapshots.push(copy('private', null)) - 1]);
        if (changed) return { ...notNow(changed), snapshots: snapshots.slice(0, -1) };
        prune('private');
      }
    }
    return { ...done, ...gapsIn(dir), ok: true, state: snapshots.length ? 'copied' : 'unchanged' };
  } finally {
    close();
  }
}

/**
 * When each workspace was looked at and last had a good backup, and where, by its code. `folder` is there as soon as one
 * half was copied. What a copy had to leave out is counted. Only the backup job writes it.
 */
export function readBackupNotes(configDir) {
  try {
    const notes = readJsonIfThere(backupNotesPath(configDir));
    return isPlainObject(notes) ? notes : {};
  } catch {
    return {};
  }
}

/**
 * Backs up every workspace but the first one. Null without a list. One that fails is in the answer with `ok: false`, and
 * doesn't stop the others. `isSet` is for a copy that an install makes and may delete again, so it says nothing about the
 * backups of the job.
 */
export function backUpSpaces(app, { firstRoot, backupRoot, keep = 30, isSet = false, now = new Date() }) {
  const list = listFor(app, firstRoot);
  if (!list) return null;
  const notes = readBackupNotes(app.configDir);
  const at = now.toISOString();
  const results = [];
  for (const entry of list.spaces) {
    if (entry.first) continue;
    let done;
    try {
      done = backUpSpace(app, entry, { backupRoot, keep, now });
    } catch (err) {
      done = { ok: false, snapshots: [], reason: err.message };
    }
    results.push({ code: entry.code, ...done });
    const { ok, reason, hasResearch, format, missingFiles, unsealedFiles } = done;
    const { goodAt = null, ...before } = notes[entry.code] ?? {};
    notes[entry.code] = {
      folder: before.folder ?? null,
      format: before.format ?? null,
      ...(hasResearch
        ? { folder: spaceBackupDir(backupRoot, entry.code), format, missingFiles, unsealedFiles, researchAt: at }
        : {}),
      at,
      ok,
      goodAt: ok ? at : goodAt,
      ...(ok ? {} : { reason }),
    };
  }
  if (results.length && !isSet) writeJsonSafely(backupNotesPath(app.configDir), notes);
  return results;
}
