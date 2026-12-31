// Makes the list of workspaces again from their folders, after the user agreed to it (#3553). It only looks at the small
// files in each folder and opens no database. No assistant keeps its access.
import fs from 'node:fs';
import path from 'node:path';
import {
  CODE_KEY,
  FIRST_NAME,
  isRealFolder,
  isSpaceCode,
  needsRepair,
  readSpaceFile,
  spacePaths,
} from './space-files.mjs';
import { appKeyId, findOrMakeAppKey, readSpaceKey, sealSpaceName } from './space-keys.mjs';
import {
  SPACE_HOLDS,
  checkListNumber,
  listSeenBy,
  newSpaceEntry,
  setAsideDamagedList,
  startSpaceList,
} from './space-list.mjs';
import { withListLock } from './space-locks.mjs';

/** Anything but a workspace that is whole comes back as one to repair, so it is listed but not opened. */
function stateOf(root, about, appKey) {
  try {
    readSpaceKey(root, about.code, appKey).fill(0);
  } catch {
    return 'repair';
  }
  if (!fs.existsSync(spacePaths(root).research)) return 'repair';
  return about.state === 'ready' || about.state === 'archived' ? about.state : 'repair';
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
  return { code: about.code, name: about.name, holds, state: stateOf(root, about, appKey) };
}

/**
 * `db` is the research database that the web app has open in `vaultRoot`. Returns the list, and the folders that need a
 * look because they are not a workspace, or are a second copy of one. `newAppKey` is for a user whose app key is lost and
 * who has no recovery key at hand: the first workspace works again, and the others wait for that recovery key. `isOlder` is for
 * a list that another workspace refused as an older copy, which the first one can't see after both were put back.
 */
export function rebuildSpaceList({ vaultRoot, db, newAppKey = false, isOlder = false, ...app }) {
  const { spacesRoot, keyStore } = app;
  return withListLock(app.configDir, () => {
    const appKey = newAppKey ? findOrMakeAppKey(keyStore) : keyStore.find();
    if (!appKey) throw needsRepair('app-key', 'The app key is missing. Type its recovery key first.');
    try {
      const code = db.meta()[CODE_KEY];
      if (!isSpaceCode(code)) throw needsRepair('code', 'The first workspace has no code.');
      const name = sealSpaceName(appKey, code, FIRST_NAME);
      const root = path.resolve(vaultRoot);
      const spaces = [newSpaceEntry(null, { code, first: true, root, name, holds: [...SPACE_HOLDS] })];
      const odd = [];
      for (const folder of isRealFolder(spacesRoot) ? fs.readdirSync(spacesRoot).sort() : []) {
        // What a restore set aside, or didn't finish.
        if (folder.startsWith('.')) continue;
        const dir = path.join(spacesRoot, folder);
        if (!isRealFolder(dir) || fs.existsSync(spacePaths(dir).beingMade)) continue;
        const found = readFolder(dir, appKey);
        if (!found || found.code === code) odd.push(folder);
        else spaces.push({ ...newSpaceEntry({ spaces }, found), state: found.state });
      }
      const seen = listSeenBy(db);
      setAsideDamagedList(app, { newAppKey, isOlder, seen });
      const rebuiltAt = new Date().toISOString();
      const list = startSpaceList(app, { appKeyId: appKeyId(appKey), spaces, rebuiltAt, seen });
      checkListNumber(list, db, { mayNote: true });
      return { list, odd };
    } finally {
      appKey.fill(0);
    }
  });
}
