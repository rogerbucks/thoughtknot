// Where copies of a vault are kept, so that emptying the bin can say what still holds the items (#3359).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveConfigDir } from './mcp-html.mjs';
import { readBackupNotes, spaceBackupDir } from './space-backup.mjs';
import { isSpaceCode } from './space-files.mjs';
import { listSetAside } from './space-restore.mjs';

const list = (dir) => {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
};
const isInside = (dir, parent) => !path.relative(parent, dir).startsWith('..');

/** The same for a workspace beside the first one, which has its own backups (#3553). */
function foldersOfSpace(root, code, releases, configDir) {
  const { folder } = readBackupNotes(configDir)[code] ?? {};
  const found = folder && list(folder).length > 0 ? [folder] : [];
  for (const name of list(releases)) {
    const set = spaceBackupDir(path.join(releases, name), code);
    if (set !== folder && list(set).length > 0) found.push(set);
  }
  return [...found, ...listSetAside(path.dirname(root), code)];
}

/** Folders with a copy of this vault, as the user would write them. A throwaway vault has no copy from an update. */
export function foldersWithBackups(
  vaultRoot,
  { home = os.homedir(), temp = os.tmpdir(), configDir = resolveConfigDir(home) } = {},
) {
  const root = path.resolve(vaultRoot);
  const backups = path.join(root, 'backups');
  const releases = path.join(home, '.thoughtknot', 'release-backups');
  const code = path.basename(root);
  const isSpace = isSpaceCode(code) && fs.existsSync(path.join(root, 'space.json'));
  const found = isSpace ? foldersOfSpace(root, code, releases, configDir) : [];
  if (list(backups).some((name) => fs.existsSync(path.join(backups, name, 'backup-manifest.json'))))
    found.push(backups);
  if (list(root).some((name) => /\.pre-mig-v\d+\.bak$/.test(name))) found.push(root);
  const old = path.join(root, '.legacy-rollback');
  if (list(old).length > 0) found.push(old);
  if (!isSpace && !isInside(root, path.resolve(temp)) && list(releases).some((name) => name.startsWith('release-'))) {
    found.push(releases);
  }
  // A copy that the user kept after practising a restore.
  const practice = path.join(home, '.thoughtknot', 'practice');
  if (!isSpace && !isInside(root, path.resolve(temp)) && list(practice).some((name) => name.startsWith('kept-')))
    found.push(practice);
  return found.map((dir) => (isInside(dir, home) ? path.join('~', path.relative(home, dir)) : dir));
}
