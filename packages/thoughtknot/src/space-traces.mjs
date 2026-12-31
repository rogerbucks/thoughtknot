// What is left of a list of workspaces when the list itself is gone or damaged (#3553). It is only for finding what is
// missing. Nothing here says who may read what.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject } from './schema.mjs';
import { isRealFolder, isSpaceCode, readJsonIfThere } from './space-files.mjs';
import { codesSetAside } from './space-swap.mjs';

export const listPath = (configDir) => path.join(configDir, 'spaces.json');
export const lastGoodPath = (configDir) => path.join(configDir, 'spaces.last-good.json');
export const backupNotesPath = (configDir) => path.join(configDir, 'space-backups.json');

/** A number that a hand could have written must not use up all the higher ones. */
const FAR_AHEAD_MS = 20 * 365 * 24 * 60 * 60 * 1000;

/** Whether a file is there. One in a folder that can't be read is not "gone", so that is an error. */
export const isThere = (file) => fs.statSync(file, { throwIfNoEntry: false }) !== undefined;

function readRoughly(file) {
  try {
    const found = readJsonIfThere(file);
    return isPlainObject(found) ? found : {};
  } catch {
    return {};
  }
}

const foldersIn = (spacesRoot) =>
  isRealFolder(spacesRoot) ? fs.readdirSync(spacesRoot).filter((name) => isSpaceCode(name)) : [];

/** Whether there was a list before, also when the notes don't say so because they are from an older backup. */
export const hasTraces = ({ configDir, spacesRoot }) =>
  isThere(lastGoodPath(configDir)) ||
  Object.keys(readRoughly(backupNotesPath(configDir))).length > 0 ||
  codesSetAside(spacesRoot).length > 0 ||
  foldersIn(spacesRoot).some((name) => isThere(path.join(spacesRoot, name, 'space.json')));

/** Every workspace that some file knows, by its code, with the entry of the list where there is one. */
export function readTraces({ configDir, spacesRoot }) {
  const known = new Map(
    [...codesSetAside(spacesRoot), ...Object.keys(readRoughly(backupNotesPath(configDir)))]
      .filter(isSpaceCode)
      .map((code) => [code, null]),
  );
  let number = 0;
  let restores = 0;
  for (const file of [lastGoodPath(configDir), listPath(configDir)]) {
    const list = readRoughly(file);
    if (Number.isSafeInteger(list.number) && list.number < Date.now() + FAR_AHEAD_MS) {
      number = Math.max(number, list.number);
    }
    for (const entry of Array.isArray(list.spaces) ? list.spaces : []) {
      if (!isPlainObject(entry) || !isSpaceCode(entry.code) || entry.first) continue;
      known.set(entry.code, entry);
      if (Number.isSafeInteger(entry.restores)) restores = Math.max(restores, Math.min(entry.restores, 1e9));
    }
  }
  return { known, number, restores };
}
