// The folders that a restore of a workspace leaves beside it (#3553): the new one while it is made, and the old one, which
// is set aside whole. A stop between the two leaves the workspace without a folder, and that is mended here.
import fs from 'node:fs';
import path from 'node:path';
import { timestampSlug } from './backup-run.mjs';
import { Refusal } from './schema.mjs';
import { isRealFolder, readJsonIfThere, spaceRoot, syncFolder, writeJsonSafely } from './space-files.mjs';

const SET_ASIDE = '.set-aside';
const BEING_MADE = '.restoring-';

/** Names the folder that is being set aside. It is there only between the two steps, so an older one is never taken. */
const markOf = (spacesRoot, code) => path.join(spacesRoot, `.swapping-${code}.json`);

const setAsideRoot = (spacesRoot) => path.join(spacesRoot, SET_ASIDE);
export const newFolderOf = (spacesRoot, code) => path.join(spacesRoot, `${BEING_MADE}${code}`);

/** The folders of this workspace that a restore set aside, newest first. */
export function listSetAside(spacesRoot, code) {
  const dir = setAsideRoot(spacesRoot);
  if (!isRealFolder(dir)) return [];
  const names = fs.readdirSync(dir).filter((name) => name.startsWith(`${code}-`));
  return names
    .sort()
    .reverse()
    .map((name) => path.join(dir, name));
}

/** The codes of all that a restore ever set aside, or didn't finish. */
export function codesSetAside(spacesRoot) {
  if (!isRealFolder(spacesRoot)) return [];
  const aside = isRealFolder(setAsideRoot(spacesRoot)) ? fs.readdirSync(setAsideRoot(spacesRoot)) : [];
  const half = fs.readdirSync(spacesRoot).filter((name) => name.startsWith(BEING_MADE));
  return [...aside.map((name) => name.split('-')[0]), ...half.map((name) => name.slice(BEING_MADE.length))];
}

/** Before a restore starts, and when it is over. What an earlier one left must not count for this one. */
export const clearSwap = (spacesRoot, code) => fs.rmSync(markOf(spacesRoot, code), { force: true });

function asideIn(spacesRoot, code) {
  let mark = null;
  try {
    mark = readJsonIfThere(markOf(spacesRoot, code));
  } catch {
    // Not written to the end, so nothing was set aside yet.
  }
  return listSetAside(spacesRoot, code).find((dir) => path.basename(dir) === mark?.aside) ?? null;
}

/** Sets the old folder aside and gives the new one its place. Returns where the old one is, or null without one. */
export function swapFolders({ spacesRoot, code, now }) {
  const root = spaceRoot(spacesRoot, code);
  let aside = null;
  if (fs.lstatSync(root, { throwIfNoEntry: false })) {
    const dir = setAsideRoot(spacesRoot);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    aside = path.join(dir, `${code}-${timestampSlug(now)}`);
    if (fs.existsSync(aside)) throw new Refusal('conflict', 'A restore was made just now. Try again in a moment.');
    writeJsonSafely(markOf(spacesRoot, code), { aside: path.basename(aside) });
    fs.renameSync(root, aside);
  }
  try {
    if (aside) syncFolder(path.dirname(aside));
    fs.renameSync(newFolderOf(spacesRoot, code), root);
  } catch (err) {
    if (aside) fs.renameSync(aside, root);
    clearSwap(spacesRoot, code);
    throw err;
  }
  syncFolder(spacesRoot);
  clearSwap(spacesRoot, code);
  return aside;
}

/**
 * Puts the old folder back when a restore stopped after it was set aside. The mark names that folder, and the new
 * one is still there. Only for who has the workspace alone. Returns whether the workspace has a folder now.
 */
export function mendSwap(spacesRoot, code) {
  const root = spaceRoot(spacesRoot, code);
  const made = newFolderOf(spacesRoot, code);
  const aside = asideIn(spacesRoot, code);
  if (!fs.lstatSync(root, { throwIfNoEntry: false }) && aside && isRealFolder(made)) {
    fs.renameSync(aside, root);
    syncFolder(spacesRoot);
  }
  clearSwap(spacesRoot, code);
  return isRealFolder(root);
}
