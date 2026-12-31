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

function openLock(configDir, name, timeout) {
  const dir = path.join(configDir, 'space-locks');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return new Database(path.join(dir, `${name}.sqlite`), { timeout });
}

function take(configDir, name, { alone, timeout = 0 }) {
  const db = openLock(configDir, name, timeout);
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
  const release = take(configDir, assertSpaceCode(code), { alone: false });
  if (!release) throw new Refusal('unavailable', 'This workspace is busy. Try again in a moment.');
  return release;
}

/** Returns the function that lets go, or null when something still holds the workspace. */
export function tryAlone(configDir, code) {
  return take(configDir, assertSpaceCode(code), { alone: true });
}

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
  const release = take(configDir, 'list', { alone: true, timeout: LIST_WAIT_MS });
  if (!release) throw new Refusal('unavailable', 'The list of workspaces is busy. Try again in a moment.');
  try {
    return fn();
  } finally {
    release();
  }
}
