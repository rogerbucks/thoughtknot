// Makes the list of workspaces again from their folders, after the user agreed to it (#3553). It opens each database only to
// read which workspace it is of. No assistant keeps its access.
import fs from 'node:fs';
import path from 'node:path';
import { newPluginConnection } from './space-access.mjs';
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
} from './space-files.mjs';
import { appKeyId, findOrMakeAppKey, readSpaceKey, sealSpaceName, writePluginSecret } from './space-keys.mjs';
import {
  SPACE_HOLDS,
  checkListNumber,
  listSeenBy,
  newSpaceEntry,
  setAsideDamagedList,
  startSpaceList,
} from './space-list.mjs';
import { withListLock } from './space-locks.mjs';
import { readTraces } from './space-traces.mjs';
import { assertRealSpacesRoot, writeCode } from './spaces.mjs';
import { openResearchDb } from './sqlite-engine.mjs';

/** Anything but a workspace that is whole comes back as one to repair, so it is listed but not opened. */
function lookInto(root, about, appKey) {
  let masterKey = null;
  let db = null;
  try {
    masterKey = readSpaceKey(root, about.code, appKey);
    db = openResearchDb({ dbPath: spacePaths(root).research, masterKey, readonly: true });
    if (db.meta()[CODE_KEY] !== about.code) return { state: 'repair', seen: 0 };
    // After a crash, or a fault that was seen before, that the notes open is not enough.
    const isSure = ['ready', 'archived'].includes(about.state);
    if (!isSure && db.db.pragma('integrity_check', { simple: true }) !== 'ok') return { state: 'repair', seen: 0 };
    return { state: stateOf(about), seen: listSeenBy(db), format: Number(db.meta().schema_version) };
  } catch {
    return { state: 'repair', seen: 0 };
  } finally {
    masterKey?.fill(0);
    db?.close();
  }
}

/** One that a crash left while it was updated or restored is ready too, once its notes were found whole. */
function stateOf(about) {
  return about.state === 'archived' ? 'archived' : 'ready';
}

/** Returns null for a folder that is no workspace, or that is a copy of one under another name. */
function readFolder(root, appKey) {
  let about;
  try {
    about = readSpaceFile(root);
  } catch {
    return null;
  }
  if (about.code !== path.basename(root)) return null;
  const holds = SPACE_HOLDS.filter((held) => Array.isArray(about.holds) && about.holds.includes(held));
  if (holds.length === 0) return null;
  return { code: about.code, name: about.name, holds, ...lookInto(root, about, appKey) };
}

/** The restores go on from the highest one, so that nobody goes on with what is still open. */
const entryOf = (spaces, { state, format, ...about }, { restores }) => ({
  ...newSpaceEntry({ spaces }, about),
  state,
  restores: restores + 1,
  ...(format ? { format } : {}),
});

/** The code that the first workspace in this folder had in the list from before. */
const oldCodeOf = ({ first }, root) =>
  typeof first?.root === 'string' && realPlace(first.root) === realPlace(root) ? first.code : null;

/**
 * `db` is the research database that the web app has open in `vaultRoot`. Returns the list, and the folders that need a
 * look because they are not a workspace, or are a second copy of one. One that is known but has no folder is in the list for
 * repair, so that it can come back from a backup. `newAppKey` is for a user whose app key is lost and
 * who has no recovery key at hand: the first workspace works again, and the others wait for that recovery key. */
export function rebuildSpaceList({ vaultRoot, db, newAppKey = false, ...app }) {
  const { spacesRoot, keyStore } = app;
  return withListLock(app.configDir, () => {
    const appKey = newAppKey ? findOrMakeAppKey(keyStore) : keyStore.find();
    if (!appKey) throw needsRepair('app-key', 'The app key is missing. Type its recovery key first.');
    try {
      assertRealSpacesRoot(app);
      const traces = readTraces(app);
      let code = db.meta()[CODE_KEY];
      if (code !== undefined && !isSpaceCode(code)) throw needsRepair('code', 'The first workspace has a wrong code.');
      const root = path.resolve(vaultRoot);
      // The first notes can be from a backup from before there were workspaces. Their later backups have the old code.
      if (!code) writeCode(db, (code = oldCodeOf(traces, root) ?? newSpaceCode()));
      const name = sealSpaceName(appKey, code, FIRST_NAME);
      const spaces = [newSpaceEntry(null, { code, first: true, root, name, holds: [...SPACE_HOLDS] })];
      const odd = [];
      let seen = Math.max(listSeenBy(db), traces.number);
      for (const folder of isRealFolder(spacesRoot) ? fs.readdirSync(spacesRoot).sort() : []) {
        // What a restore set aside, or didn't finish. A code of it that has no folder is in the traces.
        if (folder.startsWith('.')) continue;
        const dir = path.join(spacesRoot, folder);
        if (!isRealFolder(dir) || fs.existsSync(spacePaths(dir).beingMade)) continue;
        const found = readFolder(dir, appKey);
        if (!found || found.code === code) odd.push(folder);
        else spaces.push(entryOf(spaces, found, traces));
        seen = Math.max(seen, found?.seen ?? 0);
      }
      for (const [lost, entry] of traces.known) {
        if (lost === code || spaces.some((one) => one.code === lost)) continue;
        const holds = SPACE_HOLDS.filter((held) => entry?.holds?.includes?.(held) ?? true);
        const about = {
          code: lost,
          name: entry?.name,
          holds: holds.length ? holds : [...SPACE_HOLDS],
          state: 'repair',
        };
        spaces.push(entryOf(spaces, about, traces));
      }
      setAsideDamagedList(app, { newAppKey, seen });
      const rebuiltAt = new Date().toISOString();
      // It gets a new secret and no workspace. The user gives it what it may use again.
      const { connection, secret } = newPluginConnection();
      writePluginSecret(app.configDir, secret);
      const list = startSpaceList(app, { appKeyId: appKeyId(appKey), spaces, rebuiltAt, seen, plugin: connection });
      checkListNumber(list, db, { mayNote: true });
      return { list, odd };
    } finally {
      appKey.fill(0);
    }
  });
}
