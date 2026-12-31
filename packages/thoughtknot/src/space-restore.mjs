// Puts a backup of a workspace in its place (#3553, docs/design/workspaces.md, "Backup, restore and updates"). A whole new
// folder is made beside the old one first. The old one is then set aside, and nothing in it is changed or deleted.
import fs from 'node:fs';
import path from 'node:path';
import { newestOf, readBackupNotes, spaceBackupDir, keyInside, wasOpened } from './space-backup.mjs';
import { restoreVaultBackup, verifyVaultBackup } from './backup-restore.mjs';
import { timestampSlug } from './backup-run.mjs';
import { Refusal } from './schema.mjs';
import {
  isRealFolder,
  isSpaceCode,
  readJsonIfThere,
  readSpaceFile,
  realPlace,
  spacePaths,
  syncFolder,
} from './space-files.mjs';
import { findSpace, listPath, readSpaceList, requireSpaceList, rootOf, runAlone } from './space-list.mjs';
import { tryAlone } from './space-locks.mjs';
import { listVaultBackups } from './vault-backup.mjs';

const TIERS = Object.freeze({ research: 'tier2_research', private: 'tier1_private' });
/** What belongs to each half. A database keeps its newest changes in the files beside it. */
const HALVES = Object.freeze({
  research: [
    ...['', '-wal', '-journal'].map((end) => `research.sqlite${end}`),
    'research',
    path.join('blobs', 'research'),
    'space.json',
    'space-key.json',
  ],
  private: [...['', '-wal', '-journal'].map((end) => `private.sqlite${end}`), 'private', path.join('blobs', 'private')],
});
const SET_ASIDE = '.set-aside';

const setAsideRoot = (spacesRoot) => path.join(spacesRoot, SET_ASIDE);

/** The folders of this workspace that a restore set aside, newest first. */
export function listSetAside(spacesRoot, code) {
  const dir = setAsideRoot(spacesRoot);
  if (!isRealFolder(dir)) return [];
  const names = fs.readdirSync(dir).filter((name) => name.startsWith(`${code}-`));
  return names
    .sort()
    .reverse()
    .map((name) => path.join(dir, name));
}

/** The folder with the backups that the job makes, or the one that `backupRoot` has for this workspace. */
function folderOf(app, code, backupRoot) {
  const dir = backupRoot ? spaceBackupDir(backupRoot, code) : readBackupNotes(app.configDir)[code]?.folder;
  if (!dir) throw new Refusal('not_found', 'There is no backup of this workspace yet.');
  return dir;
}

/** The copies to pick from, newest first. `isOpened` is false for private notes that are complete but not opened yet. */
export function listSpaceBackups(app, code, { backupRoot = '' } = {}) {
  findSpace(requireSpaceList(app), code);
  const dir = folderOf(app, code, backupRoot);
  const of = (name) =>
    listVaultBackups(dir, { tier: TIERS[name] }).snapshots.map(({ name: id, createdAt, counts = null }) => ({
      id,
      createdAt,
      counts,
      isOpened: name === 'research' || wasOpened(path.join(dir, id)) === true,
      isDamaged: wasOpened(path.join(dir, id)) === false,
    }));
  return { research: of('research'), private: of('private') };
}

/** A copy is named by its own folder's name, so no request can point at another place. */
function pickCopy(dir, half, id) {
  if (id === null) return null;
  if (!listVaultBackups(dir, { tier: TIERS[half] }).snapshots.some((one) => one.name === id)) {
    throw new Refusal('not_found', 'This backup is not there any more.');
  }
  return path.join(dir, id);
}

function assertCopyOf(app, copy, code) {
  const { manifest } = verifyVaultBackup(copy, { keyProvider: keyInside(copy, app), allowMissingFiles: true });
  if (manifest.space?.code !== code) throw new Refusal('conflict', 'This is a backup of another workspace.');
}

const isThere = {
  research: (root) => fs.existsSync(spacePaths(root).research),
  private: (root) =>
    fs.existsSync(spacePaths(root).private) || fs.existsSync(path.join(root, 'private', '.vault-key.json')),
};

function keepHalf(half, root, made) {
  for (const rel of HALVES[half]) {
    const from = path.join(root, rel);
    if (!fs.existsSync(from)) continue;
    fs.cpSync(from, path.join(made, rel), {
      recursive: true,
      errorOnExist: true,
      force: false,
      preserveTimestamps: true,
      verbatimSymlinks: true,
      mode: fs.constants.COPYFILE_FICLONE,
    });
  }
}

/** Sets the old folder aside and gives the new one its place. Returns where the old one is, or null without one. */
function swap({ spacesRoot, code, root, made, now }) {
  let aside = null;
  if (fs.lstatSync(root, { throwIfNoEntry: false })) {
    const dir = setAsideRoot(spacesRoot);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    aside = path.join(dir, `${code}-${timestampSlug(now)}`);
    if (fs.existsSync(aside)) throw new Refusal('conflict', 'A restore was made just now. Try again in a moment.');
    fs.renameSync(root, aside);
    syncFolder(dir);
  }
  try {
    fs.renameSync(made, root);
  } catch (err) {
    if (aside) fs.renameSync(aside, root);
    throw err;
  }
  syncFolder(spacesRoot);
  return aside;
}

/**
 * Makes one workspace again from its backups. `research` and `private` are names of copies from listSpaceBackups. A half
 * that isn't named stays as it is now, or comes from its newest copy when it is gone. Nothing else may use the workspace
 * meanwhile. If it stops before the old folder is set aside, the workspace is as it was.
 */
export async function restoreSpace(
  app,
  code,
  { research = null, private: hidden = null, backupRoot = '', waitMs, now = new Date() },
) {
  const entry = findSpace(requireSpaceList(app), code);
  if (entry.first) {
    throw new Refusal('precondition', 'The first workspace is not restored here yet. Use the backup command.');
  }
  if (!research && !hidden) throw new Refusal('schema', 'Pick a backup.');
  if (hidden && !entry.holds.includes('private')) {
    throw new Refusal('schema', 'This workspace holds no private notes.');
  }
  const dir = folderOf(app, code, backupRoot);
  const picked = { research: pickCopy(dir, 'research', research), private: pickCopy(dir, 'private', hidden) };
  const root = rootOf(entry, app.spacesRoot);
  for (const half of entry.holds) {
    if (!picked[half] && !isThere[half](root))
      picked[half] = pickCopy(dir, half, newestOf(dir, TIERS[half])?.name ?? null);
  }
  if (!picked.research && !isThere.research(root)) {
    throw new Refusal('not_found', 'The research notes of this workspace are gone, and there is no backup of them.');
  }
  // All of them are checked before anything has to stop.
  const copies = Object.entries(picked).filter(([, copy]) => copy);
  for (const [, copy] of copies) assertCopyOf(app, copy, code);

  return runAlone(app, code, { during: 'restoring', waitMs }, () => {
    const made = path.join(app.spacesRoot, `.restoring-${code}`);
    let isSwapped = false;
    try {
      // From a restore that a crash stopped. Only copies are in it.
      fs.rmSync(made, { recursive: true, force: true });
      fs.mkdirSync(made, { mode: 0o700 });
      for (const half of entry.holds) if (!picked[half]) keepHalf(half, root, made);
      for (const [, copy] of copies) {
        restoreVaultBackup(copy, made, { overwrite: true, keyProvider: keyInside(copy, app) });
      }
      const setAside = swap({ spacesRoot: app.spacesRoot, code, root, made, now });
      isSwapped = true;
      return { code, setAside, from: Object.fromEntries(copies.map(([half, copy]) => [half, path.basename(copy)])) };
    } catch (err) {
      fs.rmSync(made, { recursive: true, force: true });
      if (!isSwapped && (isRealFolder(root) || entry.state === 'repair')) err.isUnchanged = true;
      throw err;
    }
  });
}

/**
 * For the command line. Refuses to put a backup in the place of a workspace that it isn't of, and holds the first
 * workspace until the function that this returns is called. `check` is for restoreVaultBackup.
 */
export function guardPlace(app, target) {
  const to = realPlace(target);
  const parent = path.dirname(to);
  if (isSpaceCode(path.basename(to)) && parent === realPlace(app.spacesRoot)) {
    throw new Refusal(
      'conflict',
      'This is the folder of a workspace. Restore it in the app, or name a new, empty folder.',
    );
  }
  let first = null;
  if (fs.existsSync(listPath(app.configDir))) {
    let list;
    try {
      list = readSpaceList(app);
    } catch (err) {
      if (err?.code !== 'needs_repair') throw err;
      // The notes can be put back also when the list is damaged. Which folder is the first one is still in it, or not.
      list = readFirstRoughly(app);
    }
    const found = list?.spaces.find((one) => one.first);
    if (found && realPlace(found.root) === to) first = found;
  }
  const release = first && tryAlone(app.configDir, first.code);
  if (first && !release) {
    throw new Refusal(
      'unavailable',
      'ThoughtKnot still uses these notes. Close the app and Antigravity, then try again.',
    );
  }
  return {
    release: () => release?.(),
    check({ manifest, deep }) {
      const code = manifest.space?.code ?? deep?.code ?? null;
      const isUsed = isRealFolder(to) && fs.readdirSync(to).length > 0;
      // The other half of the same workspace may be there already. Only one beside the first has this file.
      const there = isUsed && fs.existsSync(spacePaths(to).about) ? readSpaceFile(to).code : null;
      const isBeside = Object.keys(manifest.space?.files ?? {}).length > 0;
      const isOther = first ? code && code !== first.code : there ? code !== there : isBeside && isUsed;
      if (isOther) throw new Refusal('conflict', 'This is a backup of another workspace, so nothing was changed.');
    },
  };
}

function readFirstRoughly(app) {
  try {
    const list = readJsonIfThere(listPath(app.configDir));
    const spaces = list.spaces.filter(
      (one) => one?.first === true && isSpaceCode(one.code) && typeof one.root === 'string',
    );
    return { spaces };
  } catch {
    return null;
  }
}
