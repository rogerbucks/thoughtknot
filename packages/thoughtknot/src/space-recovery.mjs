// The recovery key of the workspaces (#3553, docs/design/workspaces.md, "Keys"): how it is written, whether the user saved
// it, and what it opens again. It is the app key. The first workspace has a recovery key of its own (recovery-key.mjs).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';
import { checkSpace } from './space-care.mjs';
import {
  isRealFolder,
  isSpaceCode,
  needsRepair,
  readJsonIfThere,
  readSpaceFile,
  spacePaths,
  writeJsonSafely,
} from './space-files.mjs';
import { appKeyId, openSpaceName, readSpaceKey, requireAppKey, sealSpaceName, wrapSpaceKey } from './space-keys.mjs';
import { listPath, requireSpaceList, rootOf, saveLook } from './space-list.mjs';
import { withListLock } from './space-locks.mjs';
import { rebuildSpaceList } from './space-rebuild.mjs';

/** So that nobody takes it for the other recovery key, which has no letter and no check at its end. */
const LETTER = 'W';
export const KEY_PARTS = 8;

const checkOf = (hex) => crypto.createHash('sha256').update(`${LETTER}${hex}`).digest('hex').slice(0, 4);
const partsOf = (hex) => hex.toUpperCase().match(/.{8}/g);

export function sayAppKey(appKey) {
  const hex = appKey.toString('hex');
  return [LETTER, ...partsOf(hex), checkOf(hex).toUpperCase()].join('-');
}

/** Reads what the user typed. Spaces, dashes and small letters don't matter. */
export function readAppKey(typed) {
  const clean = typeof typed === 'string' ? typed.replace(/[\s-]/g, '').toLowerCase() : '';
  if (/^[0-9a-f]{64}$/.test(clean)) {
    throw new Refusal('auth', 'That looks like the recovery key of your first notes. This one starts with W.');
  }
  const [, hex, check] = /^w([0-9a-f]{64})([0-9a-f]{4})$/.exec(clean) ?? [];
  if (!hex) throw new Refusal('auth', 'That is not the whole key. It starts with W and has nine parts after it.');
  if (check !== checkOf(hex)) throw new Refusal('auth', 'One of the characters is not right. Look at it once more.');
  return Buffer.from(hex, 'hex');
}

/** Whether `typed` is part `number` of the key, counted from 1. */
export function isPartOf(appKey, number, typed) {
  const clean = typeof typed === 'string' ? typed.replace(/[\s-]/g, '').toUpperCase() : '';
  return partsOf(appKey.toString('hex'))[number - 1] === clean;
}

// --- Whether it is saved ---

const savedPath = (configDir) => path.join(configDir, 'app-key-saved.json');

/** With another app key, the one that was saved is of no use. */
export function isKeySaved({ configDir }, list) {
  try {
    return readJsonIfThere(savedPath(configDir))?.appKeyId === list.appKeyId;
  } catch {
    return false;
  }
}

export const noteKeySaved = ({ configDir }, id) =>
  writeJsonSafely(savedPath(configDir), { appKeyId: id, at: new Date().toISOString() });

export function withAppKey(app, fn) {
  const appKey = requireAppKey(app.keyStore, requireSpaceList(app).appKeyId);
  try {
    return fn(appKey);
  } finally {
    appKey.fill(0);
  }
}

// --- What it opens again ---

/** The id of the app key that this folder was made with, or null. */
export function keyIdIn(root) {
  try {
    return readJsonIfThere(spacePaths(root).key)?.appKeyId ?? null;
  } catch {
    return null;
  }
}

/** The name in the folder. After a stop it can be sealed with the new key already. */
function nameIn(sealed, code, keys) {
  for (const key of keys) {
    try {
      return openSpaceName(key, code, sealed);
    } catch {
      // The other key, then.
    }
  }
  throw needsRepair('about', 'The name of this workspace is damaged.');
}

/**
 * Wraps the key of one workspace again, with the app key of this Mac. `saveName` gets its name, sealed with that one too.
 * The old wrap is replaced last, so after a stop the old key still opens it and all of this can be done again.
 */
export function wrapAgain(root, code, oldKey, appKey, saveName = () => {}) {
  const masterKey = readSpaceKey(root, code, oldKey);
  try {
    const old = readSpaceFile(root).name;
    // One with only private notes has its name in those.
    const name = old === undefined ? undefined : sealSpaceName(appKey, code, nameIn(old, code, [oldKey, appKey]));
    saveName(name);
    wrapSpaceKey(root, code, appKey, masterKey);
    return name;
  } finally {
    masterKey.fill(0);
  }
}

/** Whether some file here was made with this key. Any other must not become the app key. */
function isKnownHere({ configDir, spacesRoot }, id) {
  let listed = null;
  try {
    listed = readJsonIfThere(listPath(configDir))?.appKeyId;
  } catch {
    // The folders say it too.
  }
  const codes = isRealFolder(spacesRoot) ? fs.readdirSync(spacesRoot).filter(isSpaceCode) : [];
  return listed === id || codes.some((code) => keyIdIn(path.join(spacesRoot, code)) === id);
}

/** Opens the workspaces that wait for their old app key, and wraps their keys with the new one. Returns their codes. */
async function openWaiting(app, oldKey) {
  const id = appKeyId(oldKey);
  const waiting = requireSpaceList(app).spaces.filter(
    (entry) => !entry.first && entry.state === 'repair' && keyIdIn(rootOf(entry, app.spacesRoot)) === id,
  );
  if (waiting.length === 0) throw new Refusal('auth', 'This key opens none of the workspaces that wait for one.');
  // Each by itself, so a damaged one doesn't keep the others shut.
  const opened = [];
  let fault = null;
  for (const entry of waiting) {
    const { code } = entry;
    try {
      withListLock(app.configDir, () =>
        withAppKey(app, (appKey) => {
          const saveName = (name) => void saveLook(app, code, { name });
          wrapAgain(rootOf(entry, app.spacesRoot), code, oldKey, appKey, saveName);
        }),
      );
    } catch (err) {
      // A busy Keychain or list is not about this one, so the user can try again.
      if (!(err instanceof Refusal) || err.code === 'unavailable') throw err;
      fault ??= err;
      continue;
    }
    // From here this key is not needed for it any more, whatever the check says.
    try {
      await checkSpace(app, code);
      opened.push(code);
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      const isBusy = err.code === 'unavailable';
      fault ??= isBusy
        ? new Refusal('unavailable', 'The key fits. The workspace is busy now, so check it again soon.')
        : err;
    }
  }
  if (opened.length === 0) throw fault;
  return opened;
}

/**
 * Takes the recovery key that the user typed. Without an app key on this Mac it becomes the app key again. When there is
 * another one, which is never replaced, the workspaces are given that one. `first` has the notes of the first workspace.
 */
export async function useRecoveryKey(app, typed, { vaultRoot, db }) {
  const oldKey = readAppKey(typed);
  let here = null;
  try {
    here = app.keyStore.find();
    if (!here) {
      const id = appKeyId(oldKey);
      if (!isKnownHere(app, id)) throw new Refusal('auth', 'None of your workspaces was made with this key.');
      app.keyStore.add(oldKey);
      noteKeySaved(app, id);
      return;
    }
    if (here.equals(oldKey)) throw new Refusal('conflict', 'This key is on this Mac already.');
    let isListed = true;
    try {
      requireSpaceList(app);
    } catch (err) {
      if (err?.code !== 'needs_repair') throw err;
      isListed = false;
    }
    if (!isListed) {
      if (!isKnownHere(app, appKeyId(oldKey))) {
        throw new Refusal('auth', 'None of your workspaces was made with this key.');
      }
      rebuildSpaceList({ ...app, vaultRoot, db, newAppKey: true });
    }
    await openWaiting(app, oldKey);
  } finally {
    oldKey.fill(0);
    here?.fill(0);
  }
}
