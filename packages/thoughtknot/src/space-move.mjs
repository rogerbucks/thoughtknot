// The list of workspaces names the folder of the first one (#3553). When the install moves that folder (#3338), the list has
// to name the new one, or the app refuses all notes. The move writes what this returns, as one of its own changes.
import fs from 'node:fs';
import { realPlace } from './space-files.mjs';
import { requireAppKey, sealOfList } from './space-keys.mjs';
import { readSpaceList } from './space-list.mjs';
import { lastGoodPath, listPath } from './space-traces.mjs';

/**
 * The files of the list with `to` as the folder of the first workspace, as `{ file, data, mode }`. Nothing when there is no
 * list, or when it names none of `names`, the ways to write the old folder. A list that can't be read or sealed throws.
 */
export function planFirstRoot(app, { names, to }) {
  const list = readSpaceList(app);
  const old = names.map(realPlace);
  if (!list?.spaces.some((entry) => entry.first && old.includes(realPlace(entry.root)))) return [];
  const { seal: _seal, ...rest } = list;
  const next = {
    ...rest,
    number: Math.max(list.number + 1, Date.now()),
    spaces: list.spaces.map((entry) => (entry.first ? { ...entry, root: to } : entry)),
  };
  const appKey = requireAppKey(app.keyStore, next.appKeyId);
  try {
    next.seal = sealOfList(appKey, JSON.stringify(next));
  } finally {
    appKey.fill(0);
  }
  const data = Buffer.from(`${JSON.stringify(next, null, 2)}\n`);
  // The copy that is kept beside it too, so that a repair from it never points at the old folder.
  return [listPath(app.configDir), lastGoodPath(app.configDir)]
    .filter((file) => fs.existsSync(file))
    .map((file) => ({ file, data, mode: fs.statSync(file).mode & 0o777 }));
}
