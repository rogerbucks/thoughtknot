// Where a workspace's files are, and how the small files about it are written (#3553). A workspace is called a space in
// code. Its folder is named by its code, so no path is ever built from a name or read from a list that was edited.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Refusal, isPlainObject } from './schema.mjs';

const CODE_LENGTH = 12;
const CODE_LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const CODE_RE = /^[a-z0-9]{12}$/;

const SPACE_FILE_FORMAT = 'thoughtknot-space-v1';
/** The row in a workspace's own database that says which one it is. In the first one it also says that a list was made. */
export const CODE_KEY = 'space_code';
/** Starts the name of what is kept about a copy to or from another workspace. No tool reads it. */
export const COPIED = 'copied/';
/** In the private database of a workspace with only private notes: its name. */
export const PRIVATE_NAME_KEY = 'space_name';
/** The number of the newest list that this database was opened with. */
export const LIST_SEEN_KEY = 'space_list_seen';
export const FIRST_NAME = 'My notes';
/** Whether this version of the app uses the list of workspaces. scripts/plugin-spaces.mjs reads this line before going back. */
export const SPACES_ON = false;

/** Small letters only, because the usual Mac disk treats A and a as the same folder. */
export function newSpaceCode() {
  return Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join('');
}

export function isSpaceCode(code) {
  return typeof code === 'string' && CODE_RE.test(code);
}

export function assertSpaceCode(code) {
  if (!isSpaceCode(code)) throw new Refusal('not_found', 'There is no workspace at this address.');
  return code;
}

/** Every workspace but the first one is in here, in a folder named by its code. */
export function resolveSpacesRoot(homeDir = os.homedir()) {
  return path.join(homeDir, '.thoughtknot', 'spaces');
}

/** The folder that a path really means, through links, and with the letters as the disk has them. It may not be there yet. */
export function realPlace(dir) {
  const full = path.resolve(dir);
  try {
    return fs.realpathSync.native(full);
  } catch {
    const parent = path.dirname(full);
    return parent === full ? full : path.join(realPlace(parent), path.basename(full));
  }
}

export function spacePaths(root) {
  return {
    root,
    about: path.join(root, 'space.json'),
    key: path.join(root, 'space-key.json'),
    research: path.join(root, 'research.sqlite'),
    private: path.join(root, 'private.sqlite'),
    beingMade: path.join(root, '.being-made'),
  };
}

export function spaceRoot(spacesRoot, code) {
  return path.join(path.resolve(spacesRoot), assertSpaceCode(code));
}

/** The app can't use this workspace until the user has looked at it. `part` says what is missing or wrong. */
export function needsRepair(part, message) {
  return Object.assign(new Refusal('needs_repair', message), { part });
}

/** A link in place of a folder could point outside the app's own folder, so it doesn't count as one. */
export function isRealFolder(dir) {
  return fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;
}

export function syncFolder(dir) {
  const fd = fs.openSync(dir, 'r');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** Swaps in a whole new file, for this user only. It is on the disk when this returns: a lost key can't be made again. */
export function writeJsonSafely(filePath, data) {
  const dir = path.dirname(filePath);
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, `${JSON.stringify(data, null, 2)}\n`);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, filePath);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  syncFolder(dir);
}

/** Returns null only when there is no such file. One that is there but can't be read is an error, never "none". */
export function readJsonIfThere(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
  return JSON.parse(text);
}

/** The file in a workspace's folder that says which one it is. The list can be made again from these. */
export function writeSpaceFile(root, { code, state, holds, name }) {
  const about = { format: SPACE_FILE_FORMAT, code: assertSpaceCode(code), state, holds, name };
  writeJsonSafely(spacePaths(root).about, about);
}

export function readSpaceFile(root) {
  let about;
  try {
    about = readJsonIfThere(spacePaths(root).about);
  } catch {
    throw needsRepair('about', "The file that says which workspace this is can't be read.");
  }
  if (!about) throw needsRepair('about', 'The file that says which workspace this is has gone.');
  if (!isPlainObject(about) || about.format !== SPACE_FILE_FORMAT || !isSpaceCode(about.code)) {
    throw needsRepair('about', 'The file that says which workspace this is is damaged.');
  }
  return about;
}
