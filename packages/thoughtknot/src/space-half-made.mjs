// Workspaces that were not finished (#3553): what a stop left behind while one was made, and one that could not be made.
import fs from 'node:fs';
import { isRealFolder, isSpaceCode, spacePaths, spaceRoot } from './space-files.mjs';
import { requireSpaceList, takeOutOfSpaceList } from './space-list.mjs';
import { tryAlone, withListLock } from './space-locks.mjs';

/**
 * Removes one that could not be finished a moment ago, so nobody has an empty one without a name. Its private database is
 * from that same moment: nobody had its key yet, and `isEmpty` says that no note is in it.
 */
export function removeUnfinishedSpace(app, code, { isEmpty = false } = {}) {
  const release = tryAlone(app.configDir, code);
  if (!release) return false;
  try {
    return withListLock(app.configDir, () => {
      const root = spaceRoot(app.spacesRoot, code);
      const files = spacePaths(root);
      if (fs.existsSync(files.private) && !isEmpty) return false;
      // After a stop here, the next start removes the folder.
      fs.writeFileSync(files.beingMade, '', { mode: 0o600, flush: true });
      takeOutOfSpaceList(app, code);
      return clearHalfMade(root, false);
    });
  } finally {
    release();
  }
}

/** Returns whether the folder was removed. */
function clearHalfMade(root, isListed) {
  if (!isRealFolder(root)) return false;
  if (isListed) {
    // It was finished just before a stop. The mark must not outlive the list, or the folder would look half made.
    fs.rmSync(spacePaths(root).beingMade, { force: true });
    return false;
  }
  // An empty folder is from a stop before the mark was there.
  if (!fs.existsSync(spacePaths(root).beingMade) && fs.readdirSync(root).length > 0) return false;
  fs.rmSync(root, { recursive: true });
  return true;
}

/**
 * At a start: removes what a crash left half made. Such a folder has the file .being-made and is not in the list, so
 * nobody ever opened it. Without a list nothing is removed. A folder that can't be looked into is left, and `onFault` hears it.
 */
export function clearHalfMadeSpaces(app, { onFault = () => {} } = {}) {
  const { spacesRoot } = app;
  return withListLock(app.configDir, () => {
    const listed = new Set(requireSpaceList(app).spaces.map((s) => s.code));
    if (!isRealFolder(spacesRoot)) return [];
    const cleared = [];
    for (const code of fs.readdirSync(spacesRoot)) {
      if (!isSpaceCode(code)) continue;
      try {
        if (clearHalfMade(spaceRoot(spacesRoot, code), listed.has(code))) cleared.push(code);
      } catch (err) {
        onFault(err);
      }
    }
    return cleared;
  });
}
