// The folders that a restore of a workspace leaves beside it (#3553): the new one while it is made, and the old one, which
// is set aside whole. A stop between the two leaves the workspace without a folder, and that is mended here.
import fs from 'node:fs';
import path from 'node:path';
import { timestampSlug } from './backup-run.mjs';
import { Refusal } from './schema.mjs';
import { isRealFolder, spaceRoot, syncFolder } from './space-files.mjs';

const SET_ASIDE = '.set-aside';
const BEING_MADE = '.restoring-';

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

/** Sets the old folder aside and gives the new one its place. Returns where the old one is, or null without one. */
export function swapFolders({ spacesRoot, code, now }) {
  const root = spaceRoot(spacesRoot, code);
  let aside = null;
  if (fs.lstatSync(root, { throwIfNoEntry: false })) {
    const dir = setAsideRoot(spacesRoot);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    aside = path.join(dir, `${code}-${timestampSlug(now)}`);
    if (fs.existsSync(aside)) throw new Refusal('conflict', 'A restore was made just now. Try again in a moment.');
    fs.renameSync(root, aside);
    syncFolder(dir);
  }
  try {
    fs.renameSync(newFolderOf(spacesRoot, code), root);
  } catch (err) {
    if (aside) fs.renameSync(aside, root);
    throw err;
  }
  syncFolder(spacesRoot);
  return aside;
}

/**
 * Puts the old folder back when a restore stopped after it was set aside. The new one, which is still there, is the sign
 * of it. Only for who has the workspace alone. Returns whether the workspace has a folder now.
 */
export function mendSwap(spacesRoot, code) {
  const root = spaceRoot(spacesRoot, code);
  const made = newFolderOf(spacesRoot, code);
  const [newest] = listSetAside(spacesRoot, code);
  if (!fs.lstatSync(root, { throwIfNoEntry: false }) && newest && isRealFolder(made)) {
    fs.renameSync(newest, root);
    syncFolder(spacesRoot);
  }
  return isRealFolder(root);
}
