// Brings the workspaces of another Mac here from their backups, with the recovery key that was saved there (#3553). Each gets
// a new wrap with the app key of this Mac. The backups stay as they are, and no assistant gets anything.
import fs from 'node:fs';
import path from 'node:path';
import { restoreVaultBackup } from './backup-restore.mjs';
import { Refusal } from './schema.mjs';
import { keyInside } from './space-backup.mjs';
import {
  LIST_SEEN_KEY,
  isRealFolder,
  isSpaceCode,
  readSpaceFile,
  spacePaths,
  spaceRoot,
  syncFolder,
  writeSpaceFile,
} from './space-files.mjs';
import { readSpaceKey, sealSpaceName, openSpaceName } from './space-keys.mjs';
import { SPACE_HOLDS, addToSpaceList, newSpaceEntry, requireSpaceList } from './space-list.mjs';
import { withListLock } from './space-locks.mjs';
import { withAppKey, wrapAgain } from './space-recovery.mjs';
import { goodOf } from './space-restore.mjs';
import { clearSwap, newFolderOf } from './space-swap.mjs';
import { assertRealSpacesRoot, freeName } from './spaces.mjs';
import { openResearchDb } from './sqlite-engine.mjs';

/** The number of the list on the other Mac says nothing about the list here. */
function forgetList(root, code, appKey) {
  const masterKey = readSpaceKey(root, code, appKey);
  try {
    const db = openResearchDb({ dbPath: spacePaths(root).research, masterKey, isAsItIs: true });
    try {
      db.writeImmediate((raw) => raw.prepare('DELETE FROM vault_meta WHERE key = ?').run(LIST_SEEN_KEY));
      return Number(db.meta().schema_version);
    } finally {
      db.close();
    }
  } finally {
    masterKey.fill(0);
  }
}

function bringOne(app, code, dir, oldKey) {
  const there = { ...app, keyStore: { find: () => Buffer.from(oldKey) } };
  const made = newFolderOf(app.spacesRoot, code);
  const found = { research: goodOf(there, dir, 'research', code), private: goodOf(there, dir, 'private', code) };
  const copies = { research: found.research.name, private: found.private.name };
  const older = Object.entries(found).flatMap(([half, { olderThan }]) =>
    olderThan ? [{ half, made: olderThan }] : [],
  );
  if (!copies.research) throw new Refusal('not_found', 'there is no good copy of its research notes');
  const [research, hidden] = [copies.research, copies.private].map((name) => name && path.join(dir, name));
  clearSwap(app.spacesRoot, code);
  fs.rmSync(made, { recursive: true, force: true });
  fs.mkdirSync(made, { mode: 0o700 });
  try {
    for (const copy of [research, hidden].filter(Boolean)) {
      restoreVaultBackup(copy, made, { overwrite: true, keyProvider: keyInside(copy, there) });
    }
    return withListLock(app.configDir, () =>
      withAppKey(app, (appKey) => {
        const list = requireSpaceList(app);
        if (list.spaces.some((one) => one.code === code)) throw new Refusal('conflict', 'it is here already');
        const about = readSpaceFile(made);
        const sealed = wrapAgain(made, code, oldKey, appKey);
        // One with only private notes has its name in those, and it is not known here.
        const name = sealed && sealSpaceName(appKey, code, freeName(list, appKey, openSpaceName(appKey, code, sealed)));
        const holds = SPACE_HOLDS.filter((held) => about.holds.includes(held));
        const entry = newSpaceEntry(list, { code, name, holds });
        entry.format = forgetList(made, code, appKey);
        if (about.state === 'archived') entry.state = 'archived';
        writeSpaceFile(made, entry);
        const root = spaceRoot(app.spacesRoot, code);
        if (fs.existsSync(root)) throw new Refusal('conflict', 'a folder with its code is here already');
        // Until it is in the list it counts as half made, so after a stop the next start clears it. The backup stays.
        fs.writeFileSync(spacePaths(made).beingMade, '', { mode: 0o600, flush: true });
        fs.renameSync(made, root);
        try {
          syncFolder(app.spacesRoot);
          addToSpaceList(app, entry);
        } catch (err) {
          const isListed = requireSpaceList(app).spaces.some((one) => one.code === code);
          if (!isListed) fs.rmSync(root, { recursive: true, force: true });
          throw err;
        }
        fs.rmSync(spacePaths(root).beingMade, { force: true });
        return { code, ok: true, hasPrivate: Boolean(hidden), createdFrom: path.basename(research), older };
      }),
    );
  } finally {
    fs.rmSync(made, { recursive: true, force: true });
  }
}

/**
 * `backupRoot` is the folder with the backups of the other Mac, which has the folder `spaces`. Returns a line for each
 * workspace in it. One that can't be brought doesn't stop the others.
 */
export function bringSpaces(app, { backupRoot, oldKey }) {
  const known = new Set(requireSpaceList(app).spaces.map((one) => one.code));
  const from = path.join(backupRoot, 'spaces');
  if (!isRealFolder(from)) throw new Refusal('not_found', 'There are no backups of workspaces in this folder.');
  assertRealSpacesRoot(app);
  fs.mkdirSync(app.spacesRoot, { recursive: true, mode: 0o700 });
  return fs
    .readdirSync(from)
    .filter((code) => isSpaceCode(code) && isRealFolder(path.join(from, code)))
    .sort()
    .map((code) => {
      if (known.has(code)) return { code, ok: false, isHere: true, reason: 'it is here already' };
      try {
        return bringOne(app, code, path.join(from, code), oldKey);
      } catch (err) {
        return { code, ok: false, reason: err.message };
      }
    });
}
