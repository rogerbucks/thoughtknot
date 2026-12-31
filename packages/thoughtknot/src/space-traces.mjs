// What is left of a list of workspaces when the list itself is gone or damaged (#3553). It is only for finding what is
// missing. Nothing here says who may read what.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject } from './schema.mjs';
import { isRealFolder, isSpaceCode, readJsonIfThere, realPlace } from './space-files.mjs';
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

/** Whether there is a list, good or not, or anything left of one. Then nobody gets notes without asking the list. */
export const hasListOrTraces = (app) => isThere(listPath(app.configDir)) || hasTraces(app);

/** Whether this folder is one of a workspace, or was. It is asked before the notes in it are opened. */
export function isInList({ configDir, spacesRoot }, root) {
  const place = realPlace(root);
  if (place === realPlace(spacesRoot) || place.startsWith(realPlace(spacesRoot) + path.sep)) return true;
  return [listPath(configDir), lastGoodPath(configDir)]
    .flatMap((file) => readRoughly(file).spaces ?? [])
    .some((entry) => typeof entry?.root === 'string' && realPlace(entry.root) === place);
}

/** Every workspace that some file knows, by its code, with the entry of the list where there is one, and the first one. */
export function readTraces({ configDir, spacesRoot }) {
  const known = new Map(
    [...codesSetAside(spacesRoot), ...Object.keys(readRoughly(backupNotesPath(configDir)))]
      .filter(isSpaceCode)
      .map((code) => [code, null]),
  );
  let first = null;
  let number = 0;
  let restores = 0;
  for (const file of [lastGoodPath(configDir), listPath(configDir)]) {
    const list = readRoughly(file);
    if (Number.isSafeInteger(list.number) && list.number < Date.now() + FAR_AHEAD_MS) {
      number = Math.max(number, list.number);
    }
    for (const entry of Array.isArray(list.spaces) ? list.spaces : []) {
      if (!isPlainObject(entry) || !isSpaceCode(entry.code)) continue;
      if (entry.first) {
        first = entry;
        continue;
      }
      known.set(entry.code, entry);
      if (Number.isSafeInteger(entry.restores)) restores = Math.max(restores, Math.min(entry.restores, 1e9));
    }
  }
  return { known, first, number, restores };
}
