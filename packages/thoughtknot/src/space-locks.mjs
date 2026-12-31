// Who is using a workspace right now, across the web app, the plugin and the jobs (#3553). The locks are SQLite's own
// file locks, so the system lets go of them when a program stops, also after a crash. Nothing is stored in the files.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { Refusal } from './schema.mjs';
import { assertSpaceCode } from './space-files.mjs';

const POLL_MS = 50;
const LIST_WAIT_MS = 5000;

// Without this, a lock whose release function was dropped would open by itself when memory is cleaned up.
const held = new Set();

/** Says that a folder with notes is open. It is in the folder itself, so it works with any settings folder. */
export const PLACE_LOCK = '.in-use';

function fileOf(configDir, name) {
  const dir = path.join(configDir, 'space-locks');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return path.join(dir, `${name}.sqlite`);
}

function take(file, { alone, timeout = 0 }) {
  const db = new Database(file, { timeout });
  try {
    db.exec(alone ? 'BEGIN EXCLUSIVE' : 'BEGIN');
    // A plain BEGIN locks nothing until the first read.
    if (!alone) db.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch (err) {
    db.close();
    if (String(err?.code).startsWith('SQLITE_BUSY')) return null;
    throw err;
  }
  held.add(db);
  return () => {
    if (held.delete(db)) db.close();
  };
}

/** Says that something is running in this workspace. Many can hold at once. Returns the function that lets go. */
export function holdSpace(configDir, code) {
  const release = take(fileOf(configDir, assertSpaceCode(code)), { alone: false });
  if (!release) throw new Refusal('unavailable', 'This workspace is busy. Try again in a moment.');
  return release;
}

/** The same, but null when something has it alone just now. */
export const tryHold = (configDir, code) => take(fileOf(configDir, assertSpaceCode(code)), { alone: false });

/** Returns the function that lets go, or null when something still holds the workspace. */
export function tryAlone(configDir, code) {
  return take(fileOf(configDir, assertSpaceCode(code)), { alone: true });
}

/**
 * Held by everything that has the notes in a folder open to save in them, with or without a list of workspaces. Null while
 * a restore has the folder alone. A folder that nobody can write in needs no lock.
 */
export function holdPlace(root) {
  try {
    return take(path.join(root, PLACE_LOCK), { alone: false });
  } catch (err) {
    if (/^SQLITE_(CANTOPEN|READONLY)/.test(String(err?.code))) return () => {};
    throw err;
  }
}

/** For a restore. Returns the function that lets go, or null when something has these notes open. */
export const tryPlaceAlone = (root) => take(path.join(root, PLACE_LOCK), { alone: true });

/** Waits until nothing holds the workspace. Change its state first, or new holds keep coming. */
export async function waitUntilAlone(configDir, code, { waitMs = 30_000 } = {}) {
  const until = Date.now() + waitMs;
  for (;;) {
    const release = tryAlone(configDir, code);
    if (release) return release;
    if (Date.now() >= until) throw new Refusal('unavailable', 'Something is still using this workspace.');
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Runs one short change to the list, or to the app key, while no other program makes one. */
export function withListLock(configDir, fn) {
  const release = take(fileOf(configDir, 'list'), { alone: true, timeout: LIST_WAIT_MS });
  if (!release) throw new Refusal('unavailable', 'The list of workspaces is busy. Try again in a moment.');
  try {
    return fn();
  } finally {
    release();
  }
}
