// Which backups stay, and the space that they need (#3590).
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';
import { SEALED_SUFFIX, listStoredFiles } from './stored-files.mjs';
import { listVaultBackups } from './vault-backup.mjs';

const DAYS = 31;
const MONTHS = 12;
/** Room for fewer than this many more backups is low: about five days of them, enough to do something about it. */
const LOW = 20;
/** How much bigger a file gets when it is sealed. */
const SEALING = 1.4;

/**
 * The newest `keep` all stay. Of the ones before them, the last of each day stays for a month, and the last of each
 * month for a year. Days and months without a backup don't count, so a Mac that was off for long loses nothing by it.
 * `snapshots` is newest first.
 */
export function chooseToDrop(snapshots, keep) {
  const kept = new Set(snapshots.slice(0, keep));
  for (const [length, limit] of [
    ['2026-12-31'.length, DAYS],
    ['2026-12'.length, MONTHS],
  ]) {
    const seen = new Set();
    for (const one of snapshots) {
      const when = String(one.createdAt ?? '').slice(0, length);
      if (!when) kept.add(one);
      else if (!seen.has(when) && seen.size < limit) {
        seen.add(when);
        kept.add(one);
      }
    }
  }
  return snapshots.filter((one) => !kept.has(one));
}

/**
 * Deletes the older snapshots of one privacy tier that `chooseToDrop` names, and returns their names. `wasOpened` says of
 * a copy whether it was opened. The newest one that was, and the newest that isn't known to be damaged, always stay.
 */
export function pruneTierSnapshots(backupRoot, tier, keep, wasOpened = () => null) {
  const maxKeep = Math.max(1, Math.floor(Number(keep) || 30));
  const listed = listVaultBackups(backupRoot, { tier });
  const opened = listed.snapshots.map((one) => wasOpened(path.join(path.resolve(backupRoot), one.name)));
  const safe = [opened.indexOf(true), opened.findIndex((ok) => ok !== false)].map((at) => listed.snapshots[at]);
  const toDrop = chooseToDrop(listed.snapshots, maxKeep).filter((one) => !safe.includes(one));
  const pruned = [];
  for (const snap of toDrop) {
    const full = path.join(path.resolve(backupRoot), snap.name);
    fs.rmSync(full, { recursive: true, force: true });
    pruned.push(snap.name);
  }
  return pruned;
}

/** A file can go away while this looks at it, and that is no reason to stop a backup. */
const sizeOf = (file) => fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;

function sizeInside(dir) {
  if (!fs.existsSync(dir)) return 0;
  const files = fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((one) => one.isFile());
  return files.reduce((sum, one) => sum + sizeOf(path.join(one.parentPath, one.name)), 0);
}

/** What a copy of an open database takes. The file itself also has empty pages, and newer changes in a file beside it. */
function sizeOfOpen({ db }) {
  const [pages, empty, size] = ['page_count', 'freelist_count', 'page_size'].map((name) =>
    db.pragma(name, { simple: true }),
  );
  return (pages - empty) * size;
}

/**
 * In bytes: `next` for one more backup, `year` for all that stay once there is a year of them, and `free`. On the disk
 * of the vault itself, a Mac keeps the files that didn't change only once, so there only the databases take room, and
 * the files that are sealed on the way.
 */
export function measureSpace({ vaultRoot, backupRoot, researchDb = null, keep = 30 }) {
  const isSameDisk = fs.statSync(vaultRoot).dev === fs.statSync(backupRoot).dev;
  const isShared = isSameDisk && process.platform === 'darwin';
  const at = (...names) => path.join(vaultRoot, ...names);
  let next = researchDb?.isOpen() ? sizeOfOpen(researchDb) : sizeOf(at('research.sqlite'));
  next += sizeOf(at('private.sqlite'));
  if (!isShared) next += sizeInside(at('blobs'));
  for (const zone of ['research', 'private']) {
    for (const rel of listStoredFiles(at(zone))) {
      if (!rel.endsWith(SEALED_SUFFIX)) next += zone === 'research' ? sizeOf(at(zone, rel)) * SEALING : 0;
      else if (!isShared) next += sizeOf(at(zone, rel));
    }
  }
  const { bavail, bsize } = fs.statfsSync(backupRoot);
  const free = bavail * bsize;
  const most = keep + DAYS + MONTHS;
  // Once all are there, each new one takes the place of an older one.
  const toCome = Math.max(2, most - listVaultBackups(backupRoot, { tier: 'tier2_research' }).count);
  return { next, year: next * most, free, isLow: free < next * Math.min(LOW, toCome), isFull: free < next * 1.2 };
}

/** Such as "1.5 GB". */
export function sayBytes(bytes) {
  const [size, unit] = bytes >= 1e9 ? [bytes / 1e9, 'GB'] : [bytes / 1e6, 'MB'];
  return `${Math.ceil(size * 10) / 10} ${unit}`;
}

/** Refuses before anything is written, because a backup that fails half-way is no backup. */
export function assertRoom(given) {
  const space = measureSpace(given);
  if (!space.isFull) return space;
  const why = `It needs ${sayBytes(space.next)}, and ${sayBytes(space.free)} is free. No backup was made.`;
  throw new Refusal('unavailable', `The disk is too full for a backup. ${why}`);
}
