// The list of workspaces: spaces.json in the settings folder (#3553). Only the web app writes it. Every other program
// reads it. A list that is missing or damaged is never replaced by itself: the user is asked first.
import fs from 'node:fs';
import path from 'node:path';
import { Refusal, isPlainObject } from './schema.mjs';
import {
  assertSpaceCode,
  isRealFolder,
  isSpaceCode,
  needsRepair,
  readJsonIfThere,
  spaceRoot,
  writeJsonSafely,
  writeSpaceFile,
} from './space-files.mjs';
import { tryAlone, waitUntilAlone, withListLock } from './space-locks.mjs';

const LIST_FORMAT = 'thoughtknot-spaces-v1';
export const SPACE_HOLDS = Object.freeze(['research', 'private']);

// A workspace that is still being made is not in the list yet: its folder has the file .being-made.
const NEXT_STATES = Object.freeze({
  ready: ['archived', 'updating', 'restoring', 'repair'],
  archived: ['ready', 'updating', 'restoring', 'repair'],
  updating: ['ready', 'archived', 'repair'],
  restoring: ['ready', 'archived', 'repair'],
  repair: ['ready', 'archived', 'restoring'],
});
const COLOURS = Object.freeze(['blue', 'green', 'amber', 'purple', 'teal', 'red', 'pink', 'grey']);
const SYMBOLS = Object.freeze(['circle', 'square', 'triangle', 'diamond', 'star', 'hexagon', 'leaf']);

export const listPath = (configDir) => path.join(configDir, 'spaces.json');
export const lastGoodPath = (configDir) => path.join(configDir, 'spaces.last-good.json');

function isGoodEntry(entry) {
  return (
    isPlainObject(entry) &&
    isSpaceCode(entry.code) &&
    typeof entry.first === 'boolean' &&
    (entry.first ? typeof entry.root === 'string' && path.isAbsolute(entry.root) : entry.root === undefined) &&
    Object.hasOwn(NEXT_STATES, entry.state) &&
    Array.isArray(entry.holds) &&
    entry.holds.length > 0 &&
    entry.holds.every((held) => SPACE_HOLDS.includes(held)) &&
    Number.isInteger(entry.restores) &&
    Array.isArray(entry.connections)
  );
}

function isGoodList(list) {
  return (
    isPlainObject(list) &&
    list.format === LIST_FORMAT &&
    typeof list.appKeyId === 'string' &&
    Array.isArray(list.spaces) &&
    list.spaces.every(isGoodEntry) &&
    new Set(list.spaces.map((s) => s.code)).size === list.spaces.length &&
    list.spaces.filter((s) => s.first).length <= 1
  );
}

/** Returns the list, or null when there is none. A damaged one, or one from a newer app, is refused. */
export function readSpaceList(configDir) {
  let list;
  try {
    list = readJsonIfThere(listPath(configDir));
  } catch {
    throw needsRepair('list', "The list of workspaces can't be read.");
  }
  if (list === null) return null;
  if (!isGoodList(list)) throw needsRepair('list', 'The list of workspaces is damaged, or is from a newer app.');
  return list;
}

export function requireSpaceList(configDir) {
  const list = readSpaceList(configDir);
  if (!list) throw needsRepair('list', 'The list of workspaces is missing.');
  return list;
}

/** The same answer for a code that is wrong and one that isn't there. */
export function findSpace(list, code) {
  const entry = list.spaces.find((s) => s.code === code);
  if (!entry) throw new Refusal('not_found', 'There is no workspace at this address.');
  return entry;
}

export function rootOf(entry, spacesRoot) {
  return entry.first ? entry.root : spaceRoot(spacesRoot, entry.code);
}

/** Call it inside withListLock. The list before this change is kept beside it. */
function saveList(configDir, list) {
  if (!isGoodList(list)) throw new Refusal('schema', 'This list of workspaces is not complete, so it was not saved.');
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const before = readSpaceList(configDir);
  if (before) writeJsonSafely(lastGoodPath(configDir), before);
  writeJsonSafely(listPath(configDir), list);
  return list;
}

/** Makes the first list. Call it inside withListLock. */
export function startSpaceList(configDir, { appKeyId, spaces, rebuiltAt = null }) {
  if (readSpaceList(configDir)) throw new Refusal('already_exists', 'There is already a list of workspaces.');
  return saveList(configDir, { format: LIST_FORMAT, appKeyId, rebuiltAt, spaces });
}

/** Puts a damaged list aside, never deletes it. A good one stays, and is refused. Call it inside withListLock. */
export function setAsideDamagedList(configDir, stamp = Date.now()) {
  let good;
  try {
    good = readSpaceList(configDir);
  } catch {
    fs.renameSync(listPath(configDir), path.join(configDir, `spaces.damaged-${stamp}.json`));
    return;
  }
  if (good) throw new Refusal('already_exists', 'There is already a list of workspaces.');
}

/** Adds one workspace. Call it inside withListLock. */
export function addToSpaceList(configDir, entry) {
  const list = requireSpaceList(configDir);
  return saveList(configDir, { ...list, spaces: [...list.spaces, entry] });
}

/** Picks the first colour and symbol that the latest ones don't have, so two beside each other never look the same. */
export function newSpaceEntry(list, { code, holds, name, first = false, root }) {
  const latest = list?.spaces ?? [];
  const pick = (all, field) => {
    const taken = new Set(latest.slice(1 - all.length).map((s) => s[field]));
    return all.find((one) => !taken.has(one));
  };
  return {
    code: assertSpaceCode(code),
    first,
    ...(first ? { root } : {}),
    name,
    holds,
    colour: pick(COLOURS, 'colour'),
    symbol: pick(SYMBOLS, 'symbol'),
    state: 'ready',
    restores: 0,
    lastBackupAt: null,
    dueAt: null,
    connections: [],
  };
}

/** Moves a workspace from one state to the next. `from` must be its state now, so two changes can't cross. */
export function changeSpaceState(configDir, spacesRoot, code, { from, to }) {
  return withListLock(configDir, () => {
    const list = requireSpaceList(configDir);
    const entry = findSpace(list, code);
    if (entry.state !== from) throw new Refusal('conflict', 'This workspace was just changed. Look at it again.');
    if (!NEXT_STATES[from].includes(to)) throw new Refusal('schema', `A workspace can't go from ${from} to ${to}.`);
    const changed = { ...entry, state: to };
    saveList(configDir, { ...list, spaces: list.spaces.map((s) => (s === entry ? changed : s)) });
    const root = rootOf(entry, spacesRoot);
    if (!entry.first && isRealFolder(root)) writeSpaceFile(root, changed);
    return changed;
  });
}

/**
 * Runs one job, such as an update or a restore, while nothing else uses the workspace. If it can't start, the state goes
 * back. If it fails half way, the workspace stays shut for repair.
 */
export async function runAlone(configDir, spacesRoot, code, { during, waitMs }, job) {
  const before = findSpace(requireSpaceList(configDir), code).state;
  const move = (from, to) => changeSpaceState(configDir, spacesRoot, code, { from, to });
  move(before, during);
  let release;
  try {
    release = await waitUntilAlone(configDir, code, { waitMs });
  } catch (err) {
    move(during, before);
    throw err;
  }
  try {
    const result = await job();
    move(during, before === 'repair' ? 'ready' : before);
    return result;
  } catch (err) {
    move(during, 'repair');
    throw err;
  } finally {
    release();
  }
}

/** At a start: a workspace that says it is being updated or restored, with nobody doing it, was left by a crash. */
export function settleSpaceStates(configDir, spacesRoot) {
  const left = [];
  for (const { code, state } of requireSpaceList(configDir).spaces) {
    if (state !== 'updating' && state !== 'restoring') continue;
    const release = tryAlone(configDir, code);
    if (!release) continue;
    try {
      changeSpaceState(configDir, spacesRoot, code, { from: state, to: 'repair' });
      left.push(code);
    } finally {
      release();
    }
  }
  return left;
}
