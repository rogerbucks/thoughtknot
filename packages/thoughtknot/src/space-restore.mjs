// Puts a backup of a workspace in its place (#3553, docs/design/workspaces.md, "Backup, restore and updates"). A whole new
// folder is made beside the old one first. The old one is then set aside, and nothing in it is changed or deleted.
import fs from 'node:fs';
import path from 'node:path';
import { keyInside, readBackupNotes, spaceBackupDir, wasOpened } from './space-backup.mjs';
import { restoreVaultBackup, verifyVaultBackup } from './backup-restore.mjs';
import { Refusal } from './schema.mjs';
import { isRealFolder, isSpaceCode, readJsonIfThere, readSpaceFile, realPlace, spacePaths } from './space-files.mjs';
import { findSpace, listPath, readSpaceList, requireSpaceList, rootOf, runAlone } from './space-list.mjs';
import { tryAlone, tryPlaceAlone } from './space-locks.mjs';
import { mendSwap, newFolderOf, swapFolders } from './space-swap.mjs';
import { tellSpace } from './spaces.mjs';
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

/** For a half that is gone: the newest copy that was opened, or else the newest that nobody tried. Never a damaged one. */
function bestOf(dir, half) {
  const all = listVaultBackups(dir, { tier: TIERS[half] }).snapshots.map(({ name }) => name);
  const isOpened = (name) => wasOpened(path.join(dir, name));
  return all.find((name) => isOpened(name) === true) ?? all.find((name) => isOpened(name) === null) ?? null;
}

function assertCopyOf(app, copy, code) {
  const { manifest } = verifyVaultBackup(copy, { keyProvider: keyInside(copy, app), allowMissingFiles: true });
  if (manifest.space?.code !== code) throw new Refusal('conflict', 'This is a backup of another workspace.');
}

const isThere = {
  research: (root) => fs.existsSync(spacePaths(root).research),
  // One without the other can't be opened.
  private: (root) =>
    fs.existsSync(spacePaths(root).private) && fs.existsSync(path.join(root, 'private', '.vault-key.json')),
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
  mendIfAlone(app, code);
  for (const half of entry.holds) {
    if (!picked[half] && !isThere[half](root)) picked[half] = pickCopy(dir, half, bestOf(dir, half));
  }
  if (!picked.research && !isThere.research(root)) {
    throw new Refusal('not_found', 'The research notes of this workspace are gone, and there is no backup of them.');
  }
  // All of them are checked before anything has to stop.
  const copies = Object.entries(picked).filter(([, copy]) => copy);
  for (const [, copy] of copies) assertCopyOf(app, copy, code);

  const done = await runAlone(app, code, { during: 'restoring', waitMs }, () => {
    const made = newFolderOf(app.spacesRoot, code);
    let isSwapped = false;
    try {
      // From a restore that a crash stopped. Only copies are in it.
      fs.rmSync(made, { recursive: true, force: true });
      fs.mkdirSync(made, { mode: 0o700 });
      for (const half of entry.holds) if (!picked[half]) keepHalf(half, root, made);
      for (const [, copy] of copies) {
        restoreVaultBackup(copy, made, { overwrite: true, keyProvider: keyInside(copy, app) });
      }
      const setAside = swapFolders({ spacesRoot: app.spacesRoot, code, now });
      isSwapped = true;
      return { code, setAside, from: Object.fromEntries(copies.map(([half, copy]) => [half, path.basename(copy)])) };
    } catch (err) {
      fs.rmSync(made, { recursive: true, force: true });
      if (!isSwapped && (isRealFolder(root) || entry.state === 'repair')) err.isUnchanged = true;
      throw err;
    }
  });
  // The notes that came back don't know the newest list.
  tellSpace(app, code);
  return done;
}

/** The notes from before a restore that stopped half-way are looked for before a backup takes their place. */
function mendIfAlone(app, code) {
  const release = tryAlone(app.configDir, code);
  if (!release) return;
  try {
    mendSwap(app.spacesRoot, code);
  } finally {
    release();
  }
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
  // Every program that has notes open holds their folder, also without a list of workspaces.
  const hasNotes = ['research', 'private'].some((half) => fs.existsSync(spacePaths(to)[half]));
  const releases = [];
  const isFree = (release) => Boolean(release && releases.push(release));
  const release = () => releases.splice(0).forEach((letGo) => letGo());
  if ((hasNotes && !isFree(tryPlaceAlone(to))) || (first && !isFree(tryAlone(app.configDir, first.code)))) {
    release();
    throw new Refusal(
      'unavailable',
      'ThoughtKnot still uses these notes. Close the app and Antigravity, then try again.',
    );
  }
  return {
    release,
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
