// Making and opening workspaces (#3553, docs/design/workspaces.md). Opening never creates: a missing folder, database or
// key is an error for the user to look at.
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';
import { newPluginConnection } from './space-access.mjs';
import { hasTraces } from './space-traces.mjs';
import {
  CODE_KEY,
  FIRST_NAME,
  isRealFolder,
  isSpaceCode,
  needsRepair,
  newSpaceCode,
  readSpaceFile,
  realPlace,
  spacePaths,
  spaceRoot,
  writeSpaceFile,
} from './space-files.mjs';
import {
  appKeyId,
  findOrMakeAppKey,
  makeSpaceKey,
  openSpaceName,
  readSpaceKey,
  requireAppKey,
  sealSpaceName,
  writePluginSecret,
} from './space-keys.mjs';
import {
  COLOURS,
  SYMBOLS,
  addToSpaceList,
  checkListNumber,
  findSpace,
  newSpaceEntry,
  readSpaceList,
  requireSpaceList,
  saveAccess,
  saveLook,
  rootOf,
  startSpaceList,
} from './space-list.mjs';
import { holdSpace, withListLock } from './space-locks.mjs';
import { getLatestSchemaVersion, openResearchDb } from './sqlite-engine.mjs';
import { setWorkflow } from './workflow.mjs';

const MAX_NAME = 80;

export const SPACE_KINDS = Object.freeze({
  client: ['research'],
  personal: ['research', 'private'],
  private: ['private'],
});

export function cleanName(raw) {
  const name = typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > MAX_NAME || /\p{C}/u.test(name)) {
    throw new Refusal('schema', `A workspace needs a name of 1 to ${MAX_NAME} characters.`);
  }
  return name;
}

const sameName = (a, b) => a.normalize('NFKC').toLowerCase() === b.normalize('NFKC').toLowerCase();

/** Through a link in place of the folder, a list that is made again would not find the workspaces in it. */
export function assertRealSpacesRoot({ spacesRoot }) {
  if (fs.lstatSync(spacesRoot, { throwIfNoEntry: false }) && !isRealFolder(spacesRoot))
    throw needsRepair('place', 'The folder of the workspaces is a link to another place.');
}

/** Writes in a database which workspace it is of. */
export function writeCode(db, code) {
  db.writeImmediate((raw) => raw.prepare('INSERT INTO vault_meta (key, value) VALUES (?, ?)').run(CODE_KEY, code));
}

/** The names, for the signed-in user. A name that can't be opened is null and never stops the list. */
export function readSpaceNames(list, appKey) {
  return new Map(
    list.spaces.map((entry) => {
      try {
        return [entry.code, openSpaceName(appKey, entry.code, entry.name)];
      } catch {
        return [entry.code, null];
      }
    }),
  );
}

/**
 * Makes today's notes the first workspace. `db` is the research database that the web app has open in `vaultRoot`. The
 * list is written before the mark in the database, so a stop between the two is mended by the next start.
 */
export function adoptFirstSpace({ vaultRoot, db, ...app }) {
  const root = path.resolve(vaultRoot);
  return withListLock(app.configDir, () => {
    const marked = db.meta()[CODE_KEY] ?? null;
    const list = readSpaceList(app);
    if (!list && (marked || hasTraces(app))) throw needsRepair('list', 'The list of workspaces is missing.');
    const first = list?.spaces.find((s) => s.first);
    if (list && !first) throw needsRepair('list', 'The first workspace is not in the list.');
    if (first) {
      if (realPlace(first.root) !== realPlace(root))
        throw needsRepair('place', 'The app was given another folder than the one in the list.');
      if (marked && marked !== first.code) throw needsRepair('code', 'These are the notes of another workspace.');
      checkListNumber(list, db, { mayNote: true });
      if (!marked) writeCode(db, first.code);
      return first;
    }
    const appKey = findOrMakeAppKey(app.keyStore);
    try {
      const code = newSpaceCode();
      const name = sealSpaceName(appKey, code, FIRST_NAME);
      const entry = newSpaceEntry(null, { code, first: true, root, name, holds: ['research', 'private'] });
      const tokensBefore = app.tokensBefore?.() ?? [];
      // The secret is there before the list, so the plugin is never locked out by a stop between the two.
      const { connection, secret } = newPluginConnection(code);
      writePluginSecret(app.configDir, secret);
      const made = startSpaceList(app, {
        appKeyId: appKeyId(appKey),
        spaces: [entry],
        tokensBefore,
        plugin: connection,
      });
      writeCode(db, code);
      checkListNumber(made, db, { mayNote: true });
      return entry;
    } finally {
      appKey.fill(0);
    }
  });
}

function assertNewName(list, appKey, name, code = null) {
  for (const [other, taken] of readSpaceNames(list, appKey)) {
    if (other !== code && taken !== null && sameName(taken, name)) {
      throw new Refusal('already_exists', 'A workspace with this name is already there.');
    }
  }
}

/** The same name, with a number behind it when another one has it. */
export function freeName(list, appKey, name) {
  const taken = [...readSpaceNames(list, appKey).values()].filter(Boolean);
  let free = name;
  for (let at = 2; taken.some((one) => sameName(one, free)); at += 1) free = `${name.slice(0, MAX_NAME - 8)} (${at})`;
  return free;
}

/** Gives a workspace another name, colour or symbol. What isn't given stays. */
export function changeLook(app, code, { name: rawName, colour, symbol }) {
  const name = rawName === undefined ? null : cleanName(rawName);
  if (colour !== undefined && !COLOURS.includes(colour)) throw new Refusal('schema', 'Pick one of the colours.');
  if (symbol !== undefined && !SYMBOLS.includes(symbol)) throw new Refusal('schema', 'Pick one of the symbols.');
  return withListLock(app.configDir, () => {
    const list = requireSpaceList(app);
    const appKey = requireAppKey(app.keyStore, list.appKeyId);
    try {
      if (name) assertNewName(list, appKey, name, code);
      return saveLook(app, code, {
        ...(name ? { name: sealSpaceName(appKey, code, name) } : {}),
        ...(colour ? { colour } : {}),
        ...(symbol ? { symbol } : {}),
      });
    } finally {
      appKey.fill(0);
    }
  });
}

/** The workflow that a kind starts with. The user can change it at any time. */
const STARTS_WITH = Object.freeze({ client: 'check', personal: 'straight', private: 'straight' });

/** Makes a new, empty workspace. The entry in the list comes last, so one that is half made is never seen. */
export function createSpace({ name: rawName, kind, ...app }) {
  const name = cleanName(rawName);
  if (!Object.hasOwn(SPACE_KINDS, kind)) throw new Refusal('schema', 'Pick what the workspace is for.');
  return withListLock(app.configDir, () => {
    const list = requireSpaceList(app);
    const appKey = requireAppKey(app.keyStore, list.appKeyId);
    try {
      assertNewName(list, appKey, name);
      const code = newSpaceCode();
      const root = spaceRoot(app.spacesRoot, code);
      const files = spacePaths(root);
      fs.mkdirSync(app.spacesRoot, { recursive: true, mode: 0o700 });
      assertRealSpacesRoot(app);
      fs.mkdirSync(root, { mode: 0o700 });
      fs.writeFileSync(files.beingMade, '', { mode: 0o600, flag: 'wx', flush: true });
      const masterKey = makeSpaceKey(root, code, appKey);
      try {
        const db = openResearchDb({ dbPath: files.research, masterKey, vaultId: code });
        try {
          writeCode(db, code);
          setWorkflow(db, STARTS_WITH[kind]);
        } finally {
          db.close();
        }
      } finally {
        masterKey.fill(0);
      }
      const holds = [...SPACE_KINDS[kind]];
      // The name of one with only private notes is private too (space-private-only.mjs).
      const sealed = holds.includes('research') ? { name: sealSpaceName(appKey, code, name) } : {};
      const entry = newSpaceEntry(list, { code, ...sealed, holds });
      entry.format = getLatestSchemaVersion();
      writeSpaceFile(root, entry);
      addToSpaceList(app, entry);
      fs.rmSync(files.beingMade);
      return entry;
    } finally {
      appKey.fill(0);
    }
  });
}

/**
 * At a start: removes what a crash left half made. Such a folder has the file .being-made and is not in the list, so
 * nobody ever opened it. Without a list nothing is removed.
 */
export function clearHalfMadeSpaces(app) {
  const { spacesRoot } = app;
  return withListLock(app.configDir, () => {
    const listed = new Set(requireSpaceList(app).spaces.map((s) => s.code));
    if (!isRealFolder(spacesRoot)) return [];
    const cleared = [];
    for (const code of fs.readdirSync(spacesRoot)) {
      if (!isSpaceCode(code)) continue;
      const root = spaceRoot(spacesRoot, code);
      if (!isRealFolder(root)) continue;
      if (listed.has(code)) {
        // It was finished just before a stop. The mark must not outlive the list, or the folder would look half made.
        fs.rmSync(spacePaths(root).beingMade, { force: true });
        continue;
      }
      // An empty folder is from a stop before the mark was there.
      if (!fs.existsSync(spacePaths(root).beingMade) && fs.readdirSync(root).length > 0) continue;
      fs.rmSync(root, { recursive: true });
      cleared.push(code);
    }
    return cleared;
  });
}

/** Runs something that opens the database, and turns "missing, damaged or wrong key" into a repair. */
function openOrRepair(open) {
  try {
    return open();
  } catch (err) {
    if (/locked|busy/i.test(String(err?.message)) || String(err?.code).startsWith('SQLITE_BUSY')) {
      throw new Refusal('unavailable', 'This workspace is busy. Try again in a moment.');
    }
    if (err instanceof Refusal && !['auth', 'corrupt', 'not_found'].includes(err.code)) throw err;
    throw needsRepair('research', "The notes of this workspace can't be opened.");
  }
}

function openChecked({ dbPath, masterKey, code, readonly, mayUpdate, anyFormat }) {
  // The first look is read-only, so it can't make a file or change a format.
  const look = openOrRepair(() => openResearchDb({ dbPath, masterKey, readonly: true }));
  let meta;
  try {
    meta = openOrRepair(() => look.meta());
  } finally {
    look.close();
  }
  if (meta[CODE_KEY] !== code) throw needsRepair('code', 'These are the notes of another workspace.');
  const isOldGood = mayUpdate || anyFormat;
  if (!isOldGood && Number(meta.schema_version) < getLatestSchemaVersion()) {
    throw new Refusal('precondition', 'Open this workspace in the browser first. It has to be updated.');
  }
  return openOrRepair(() => openResearchDb({ dbPath, masterKey, readonly, isAsItIs: anyFormat }));
}

/**
 * Opens the research notes of one workspace and holds it until `close`. `firstKeys` is the key provider of today's
 * notes. Only the first workspace may use it. With `anyFormat` one that still has to be updated opens as it is, for a
 * backup or to note the number of the list.
 * Only the web app `mayNote` the number of a newer list. `isAlone` is for the job that shut the workspace (space-care.mjs).
 */
export function openSpace({ firstKeys, code, ...rest }) {
  const { readonly = false, mayUpdate = false, mayNote = false, anyFormat = false, ...more } = rest;
  const { isAlone = false, isArchivedToo = false, ...app } = more;
  findSpace(requireSpaceList(app), code);
  const release = isAlone ? () => {} : holdSpace(app.configDir, code);
  let masterKey = null;
  try {
    // Read again now that it is held: a change of state waits for holds, so this answer stays true.
    const list = requireSpaceList(app);
    const entry = findSpace(list, code);
    const states = isAlone ? ['updating'] : isArchivedToo ? ['ready', 'archived'] : ['ready'];
    if (!states.includes(entry.state)) {
      throw Object.assign(new Refusal('unavailable', "This workspace can't be opened now."), { state: entry.state });
    }
    const root = rootOf(entry, app.spacesRoot);
    const { research: dbPath, beingMade } = spacePaths(root);
    if (!isRealFolder(root)) throw needsRepair('folder', 'The folder of this workspace is missing.');
    if (!fs.existsSync(dbPath)) throw needsRepair('research', 'The notes of this workspace are missing.');
    if (entry.first) {
      masterKey = firstKeys.getMasterKey({ createIfMissing: false });
    } else {
      if (readSpaceFile(root).code !== code) throw needsRepair('code', 'This folder is from another workspace.');
      const appKey = requireAppKey(app.keyStore, list.appKeyId);
      try {
        masterKey = readSpaceKey(root, code, appKey);
      } finally {
        appKey.fill(0);
      }
      fs.rmSync(beingMade, { force: true });
    }
    const db = openChecked({ dbPath, masterKey, code, readonly, mayUpdate, anyFormat });
    try {
      checkListNumber(list, db, { mayNote: mayNote && !readonly });
    } catch (err) {
      db.close();
      throw err;
    }
    const close = () => {
      try {
        db.close();
      } finally {
        release();
      }
    };
    return { code, entry, root, db, close };
  } catch (err) {
    release();
    throw err;
  } finally {
    masterKey?.fill(0);
  }
}

/**
 * Tells one workspace the number of the newest list, so that an older copy of the list can't open it. The change of the
 * list is saved already. One that can't be opened now learns the number when it is opened next.
 */
export function tellSpace(app, code) {
  if (findSpace(requireSpaceList(app), code).first) return;
  try {
    openSpace({ ...app, code, mayNote: true, anyFormat: true, isArchivedToo: true }).close();
  } catch (err) {
    if (!(err instanceof Refusal)) throw err;
  }
}

/**
 * Changes who may use what, for the signed-in user. `change` is one of the functions in space-access.mjs. Every workspace
 * that it is about is told the number of the new list, so an older copy can't give back what was taken away.
 */
export function changeAccess(app, change) {
  const { before, after } = saveAccess(app, change);
  const about = (list, { code, levels, jobs }) =>
    JSON.stringify([levels, jobs, list.connections.filter((one) => one.spaces.includes(code))]);
  for (const entry of after.spaces) {
    const old = before.spaces.find((one) => one.code === entry.code);
    if (entry.first || about(before, old) === about(after, entry)) continue;
    tellSpace(app, entry.code);
  }
  return after;
}
