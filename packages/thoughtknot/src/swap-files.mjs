// Puts the files of a backup in the place of the ones in a folder with notes. It either happens as a whole or not at all,
// also when the power goes half-way: a small file says that it is going on, and the next opening puts the old files back.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Refusal, isPlainObject, isSafeRelPath } from './schema.mjs';
import { readJsonIfThere, realPlace, syncFolder, writeJsonSafely } from './space-files.mjs';
import { tryPlaceAlone } from './space-locks.mjs';

const GOING_ON = '.restore-going-on.json';
export const BEING_PUT_BACK = 'A backup of these notes is being put back. Try again in a moment.';
const STAGING = '.restoring-';

export function copyFileAtomic(src, dest, { mode, dirMode }) {
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: dirMode });
  const tmp = `${dest}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  // Clone where the disk supports it (APFS), so repeated backups of unchanged files take no extra space.
  fs.copyFileSync(src, tmp, fs.constants.COPYFILE_FICLONE);
  fs.chmodSync(tmp, mode);
  fs.renameSync(tmp, dest);
}

/** Copies one file with its permissions. A power cut after this cannot lose the copy. */
function copyForSure(from, to, mode = fs.statSync(from).mode & 0o777) {
  copyFileAtomic(from, to, { mode, dirMode: 0o700 });
  const fd = fs.openSync(to, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  syncFolder(path.dirname(to));
}

const isDb = (rel) => rel.includes('.sqlite');

/** `made` are the files that a restore brings, and `old` those that were there before and are kept in `replaced`. */
function putBack(root, { replaced, made, old }) {
  for (const rel of made) if (!old.includes(rel)) fs.rmSync(path.join(root, rel), { force: true });
  // The database first, because every note is in it.
  for (const rel of [...old.filter(isDb), ...old.filter((one) => !isDb(one))]) {
    copyForSure(path.join(replaced, rel), path.join(root, rel));
  }
}

function endOf(root) {
  fs.rmSync(path.join(root, GOING_ON), { force: true });
  syncFolder(root);
}

const areRels = (all) => Array.isArray(all) && all.every((rel) => typeof rel === 'string' && isSafeRelPath(rel));

/** Undoes a restore that stopped half-way. Only for who has the folder alone. Returns whether there was one. */
export function finishRestore(dir) {
  if (!isRestoring(dir)) return false;
  const root = realPlace(dir);
  let going = null;
  try {
    going = readJsonIfThere(path.join(root, GOING_ON));
  } catch {
    // Said below.
  }
  const { id, made, old } = isPlainObject(going) ? going : {};
  const isGood = typeof id === 'string' && /^[\w-]{1,60}$/.test(id) && areRels(made) && areRels(old);
  const replaced = `${root}.replaced-${id}`;
  if (!isGood || !old.every((rel) => fs.existsSync(path.join(replaced, rel)))) {
    throw new Refusal('corrupt', `A restore of ${root} stopped half-way, and the files from before are not all there.`);
  }
  putBack(root, { replaced, made, old });
  endOf(root);
  fs.rmSync(path.join(root, `${STAGING}${id}`), { recursive: true, force: true });
  return true;
}

export const isRestoring = (root) => fs.existsSync(path.join(root, GOING_ON));

/** Before notes are opened. A restore that is going on now is left alone, and one that was stopped is undone. */
export function settleRestore(root) {
  if (!isRestoring(root)) return;
  const release = tryPlaceAlone(root);
  if (!release) throw new Refusal('unavailable', BEING_PUT_BACK);
  try {
    finishRestore(root);
  } finally {
    release();
  }
}

/**
 * Puts every file in place, and puts the old ones back if any part of it fails. First, everything that will be replaced
 * is copied to a folder beside the vault, with the newest changes that a database keeps in files of its own. That folder
 * stays, so a whole old vault exists even if the power goes half-way. Returns it, or '' when nothing was replaced.
 */
export function swapFilesIn(dir, files, onKept = () => {}) {
  const vaultRoot = realPlace(dir);
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(3).toString('hex')}`;
  const staging = path.join(vaultRoot, `${STAGING}${id}`);
  const replaced = `${vaultRoot}.replaced-${id}`;
  const at = (rel) => path.join(vaultRoot, rel);
  const made = files.map(({ rel }) => rel);
  const beside = made
    .filter((rel) => rel.endsWith('.sqlite'))
    .flatMap((rel) => ['-wal', '-shm', '-journal'].map((end) => rel + end));
  const old = [...made, ...beside].filter((rel) => fs.existsSync(at(rel)));
  let isChanging = false;
  try {
    for (const { from, rel, mode = 0o600 } of files) copyForSure(from, path.join(staging, rel), mode);
    for (const rel of old) copyForSure(at(rel), path.join(replaced, rel));
    if (old.length) {
      syncFolder(path.dirname(replaced));
      onKept(replaced);
    }
    isChanging = true;
    writeJsonSafely(at(GOING_ON), { id, made, old });
    // Never the new database beside the old one's changes.
    for (const rel of beside) fs.rmSync(at(rel), { force: true });
    if (beside.length) syncFolder(vaultRoot);
    for (const { rel, dirMode = 0o700 } of files) {
      fs.mkdirSync(path.dirname(at(rel)), { recursive: true, mode: dirMode });
      fs.renameSync(path.join(staging, rel), at(rel));
      syncFolder(path.dirname(at(rel)));
    }
    endOf(vaultRoot);
  } catch (err) {
    try {
      if (isChanging) {
        putBack(vaultRoot, { replaced, made, old });
        endOf(vaultRoot);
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
