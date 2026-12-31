// The list of workspaces: spaces.json in the settings folder (#3553). Only the web app writes it. Every other program
// reads it. A list that is missing, damaged or changed by hand is never replaced by itself: the user is asked first.
// `app` is { configDir, spacesRoot, keyStore }: where the list and the folders are, and who keeps the app key.
import fs from 'node:fs';
import path from 'node:path';
import { LEVELS } from './ai-levels.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import {
  areConnections,
  areJobs,
  areLevels,
  openConnection,
  outsideConnection,
  withConnectionOn,
} from './space-access.mjs';
import {
  LIST_SEEN_KEY,
  assertSpaceCode,
  isRealFolder,
  isSpaceCode,
  needsRepair,
  readJsonIfThere,
  realPlace,
  spaceRoot,
  writeJsonSafely,
  writeSpaceFile,
} from './space-files.mjs';
import { requireAppKey, sealOfList } from './space-keys.mjs';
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
    areLevels(entry.levels) &&
    areJobs(entry.jobs)
  );
}

function isGoodList(list) {
  return (
    isPlainObject(list) &&
    list.format === LIST_FORMAT &&
    typeof list.appKeyId === 'string' &&
    Number.isSafeInteger(list.number) &&
    list.number > 0 &&
    areConnections(list.connections) &&
    Array.isArray(list.spaces) &&
    list.spaces.every(isGoodEntry) &&
    new Set(list.spaces.map((s) => s.code)).size === list.spaces.length &&
    list.spaces.filter((s) => s.first).length <= 1
  );
}

function sealFor(app, { seal: _seal, ...list }) {
  const appKey = requireAppKey(app.keyStore, list.appKeyId);
  try {
    return sealOfList(appKey, JSON.stringify(list));
  } finally {
    appKey.fill(0);
  }
}

/** Returns the list, or null when there is none. A damaged one, or one from a newer app, is refused. */
export function readSpaceList(app) {
  let list;
  try {
    list = readJsonIfThere(listPath(app.configDir));
  } catch {
    throw needsRepair('list', "The list of workspaces can't be read.");
  }
  if (list === null) return null;
  if (!isGoodList(list)) throw needsRepair('list', 'The list of workspaces is damaged, or is from a newer app.');
  if (list.seal !== sealFor(app, list))
    throw needsRepair('list', 'The list of workspaces was changed outside the app.');
  return list;
}

export function requireSpaceList(app) {
  const list = readSpaceList(app);
  if (!list) throw needsRepair('list', 'The list of workspaces is missing.');
  return list;
}

/** For a job: the list, when `firstRoot` is the folder of its first workspace. Null without a list, or for another folder. */
export function listFor(app, firstRoot) {
  if (!fs.existsSync(listPath(app.configDir))) return null;
  const list = requireSpaceList(app);
  const first = list.spaces.find((entry) => entry.first);
  return first && realPlace(first.root) === realPlace(firstRoot) ? list : null;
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

/** The number of the newest list that a database was opened with. */
export const listSeenBy = (db) => Number(db.meta()[LIST_SEEN_KEY] ?? 0);

/**
 * Refuses a list that is older than one that this database has seen, such as from an old copy of the settings folder. It
 * could give an assistant back what the user took away. Only the web app `mayNote` a newer number.
 */
export function checkListNumber(list, db, { mayNote }) {
  const seen = listSeenBy(db);
  if (list.number < seen) throw needsRepair('list', 'This list of workspaces is an older copy.');
  if (list.number === seen || !mayNote) return;
  try {
    db.writeImmediate((raw) =>
      raw
        .prepare(
          'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        )
        .run(LIST_SEEN_KEY, String(list.number)),
    );
  } catch (err) {
    // A busy database learns it the next time that the list is read. The list itself is saved.
    if (!String(err?.code).startsWith('SQLITE_BUSY')) throw err;
  }
}

/**
 * Call it inside withListLock. The list before this change is kept beside it. The number only goes up. It starts from the
 * clock, so a list that is made again is newer than all before it, also when they can't be read. With `app.db`, the
 * database of the first workspace, that one knows the number at once.
 */
function saveList(app, { number: before = 0, ...unsealed }) {
  const { configDir } = app;
  const numbered = { ...unsealed, number: Math.max(before + 1, Date.now()) };
  const list = { ...numbered, seal: sealFor(app, numbered) };
  if (!isGoodList(list)) throw new Refusal('schema', 'This list of workspaces is not complete, so it was not saved.');
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const last = readSpaceList(app);
  if (last) writeJsonSafely(lastGoodPath(configDir), last);
  writeJsonSafely(listPath(configDir), list);
  if (app.db) checkListNumber(list, app.db, { mayNote: true });
  return list;
}

/** Makes the first list, or makes it again. Then no assistant has anything, not even as before. Inside withListLock. */
export function startSpaceList(
  app,
  { appKeyId, spaces, rebuiltAt = null, seen = 0, tokensBefore = [], plugin = null },
) {
  if (readSpaceList(app)) throw new Refusal('already_exists', 'There is already a list of workspaces.');
  const { code } = spaces.find((s) => s.first);
  const isOn = rebuiltAt === null;
  const connections = [openConnection(code, { isOn }), outsideConnection(code, { isOn, before: tokensBefore })];
  if (plugin) connections.push(plugin);
  return saveList(app, { format: LIST_FORMAT, number: seen, appKeyId, rebuiltAt, connections, spaces });
}

/** Puts a damaged list aside, never deletes it. A good one stays, and is refused. Call it inside withListLock. */
export function setAsideDamagedList(app, { newAppKey = false, isOlder = false, seen = 0 } = {}) {
  const { configDir } = app;
  const setAside = () => fs.renameSync(listPath(configDir), path.join(configDir, `spaces.damaged-${Date.now()}.json`));
  let good;
  try {
    good = readSpaceList(app);
  } catch (err) {
    // With another app key the list may well be good, so that needs the user's word.
    if (err?.code !== 'needs_repair' || (err.part === 'app-key' && !newAppKey)) throw err;
    setAside();
    return;
  }
  if (good && (isOlder || good.number < seen)) return void setAside();
  if (good) throw new Refusal('already_exists', 'There is already a list of workspaces.');
}

/** Adds one workspace. Call it inside withListLock. */
export function addToSpaceList(app, entry) {
  const list = requireSpaceList(app);
  return saveList(app, { ...list, spaces: [...list.spaces, entry] });
}

/** Use changeAccess in spaces.mjs, which also tells the databases. */
export function saveAccess(app, change) {
  return withListLock(app.configDir, () => {
    const before = requireSpaceList(app);
    return { before, after: saveList(app, change(before)) };
  });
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
    // The first one takes who it took before. A new one takes no outside assistant until the user says so.
    levels: first ? [...LEVELS] : LEVELS.filter((level) => level !== 'untrusted'),
    jobs: {},
  };
}

/** Moves a workspace from one state to the next. `from` must be its state now, so two changes can't cross. */
export function changeSpaceState(app, code, { from, to }) {
  return withListLock(app.configDir, () => {
    const list = requireSpaceList(app);
    const entry = findSpace(list, code);
    if (entry.state !== from) throw new Refusal('conflict', 'This workspace was just changed. Look at it again.');
    if (!NEXT_STATES[from].includes(to)) throw new Refusal('schema', `A workspace can't go from ${from} to ${to}.`);
    // A restore raises the number first, so that no program goes on with what it has open, also after a crash.
    const restores = entry.restores + (to === 'restoring' ? 1 : 0);
    const changed = { ...entry, state: to, restores };
    let next = { ...list, spaces: list.spaces.map((s) => (s === entry ? changed : s)) };
    // One that shows no secret must not come back with the notes when they are taken out of the archive.
    const open = entry.first && to === 'archived' && list.connections.find((one) => one.kind === 'open');
    if (open) next = withConnectionOn(next, open.id, false);
    saveList(app, next);
    const root = rootOf(entry, app.spacesRoot);
    if (!entry.first && isRealFolder(root)) writeSpaceFile(root, changed);
    return changed;
  });
}

/**
 * Runs one job, such as an update or a restore, while nothing else uses the workspace. If it can't start, the state goes
 * back. If it fails half way, the workspace stays shut for repair, unless the error says that it `isUnchanged`.
 */
export async function runAlone(app, code, { during, waitMs }, job) {
  const before = findSpace(requireSpaceList(app), code).state;
  const move = (from, to) => changeSpaceState(app, code, { from, to });
  move(before, during);
  let release;
  try {
    release = await waitUntilAlone(app.configDir, code, { waitMs });
  } catch (err) {
    move(during, before);
    throw err;
  }
  try {
    const result = await job();
    move(during, before === 'repair' ? 'ready' : before);
    return result;
  } catch (err) {
    move(during, err?.isUnchanged ? before : 'repair');
    throw err;
  } finally {
    release();
  }
}

/** At a start: a workspace that says it is being updated or restored, with nobody doing it, was left by a crash. */
export function settleSpaceStates(app) {
  const left = [];
  for (const { code, state } of requireSpaceList(app).spaces) {
    if (state !== 'updating' && state !== 'restoring') continue;
    const release = tryAlone(app.configDir, code);
    if (!release) continue;
    try {
      changeSpaceState(app, code, { from: state, to: 'repair' });
      left.push(code);
    } finally {
      release();
    }
  }
  return left;
}
