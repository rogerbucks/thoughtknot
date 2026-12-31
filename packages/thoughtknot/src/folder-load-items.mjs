// Loading a folder of existing notes and files (#3589). The browser reads the folder and only sends copies, so nothing
// here can reach the originals. Every item says in `properties_json.loaded` which load brought it in, from which file and
// with which contents. That is how the same folder adds nothing twice, how a load that stopped goes on, and how one can
// be undone. The note for the folder itself keeps the list of its loads. See docs/design/folder-load.md.
import crypto from 'node:crypto';
import { sha256Hex } from './intake-validate.mjs';
import { FILE_LIMITS, assertFits, kindOfFile } from './media-files.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

/** The most files in one load. */
export const MOST_FILES = 20_000;
const SHA = /^[0-9a-f]{64}$/;
const LOAD_ID = /^load-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const parse = (text) => JSON.parse(text || '{}');
/** The same file with the same contents always gets the same id in a load, so sending it again adds nothing. */
export const idFor = (kind, ...parts) => `${kind}-${sha256Hex(Buffer.from(JSON.stringify(parts))).slice(0, 40)}`;
export const itemId = (load, { path, sha256 }) => idFor('loaded', load, 'file', path, sha256);
export const folderId = (load, folder) => idFor('loaded', load, 'folder', folder);

/** A path inside the folder, with `/` between its parts. macOS and Windows write some letters in two ways. */
export function cleanPath(raw, what = 'path') {
  const path = typeof raw === 'string' ? raw.normalize('NFC') : '';
  const isGood = path.length <= 1000 && path.split('/').every((part) => part && part !== '.' && part !== '..');
  if (!path || !isGood || path.includes('\0')) throw new Refusal('schema', `A ${what} in the folder can't be read.`);
  return path;
}

export function cleanFolder(raw) {
  const folder = cleanPath(raw, 'name');
  if (folder.includes('/')) throw new Refusal('schema', 'The name of the folder has a / in it.');
  return folder;
}

export const cleanLoad = (raw) => {
  if (!LOAD_ID.test(String(raw))) throw new Refusal('schema', 'This is not a load.');
  return raw;
};

export const listOf = (raw, most) => {
  if (!Array.isArray(raw)) throw new Refusal('schema', 'A list is missing.');
  if (raw.length > most) throw new Refusal('too_big', `That is ${raw.length} at once. The most is ${most}.`);
  return raw;
};

export const count = (raw) => {
  if (!Number.isSafeInteger(raw) || raw < 0) throw new Refusal('schema', 'A number is missing.');
  return raw;
};

/** What an item keeps about the file it came from. */
export function originOf(file, load, root) {
  if (!SHA.test(String(file?.sha256))) throw new Refusal('schema', 'A file came without its fingerprint.');
  const modified = Number.isFinite(Date.parse(file.modified)) ? new Date(file.modified).toISOString() : null;
  return { load, root, path: cleanPath(file.path), sha256: file.sha256, size: count(file.size), modified };
}

/**
 * Everything that loads brought in, also what is in the bin. Only the app itself can add something as an importer, and
 * `keepOrigin` keeps what it says, so an assistant can't make a file look as if it is here. `having` names a part that
 * the item must have, so that only those are read.
 */
export function loadedItems(db, having = 'loaded') {
  return db
    .prepare(
      `SELECT id, rev, role, title, deleted_at, updated_by_kind, properties_json FROM nodes
       WHERE created_by_kind = 'importer' AND instr(properties_json, ?) > 0`,
    )
    .all(`"${having}"`)
    .map(({ properties_json: props, ...row }) => ({ ...row, props: parse(props) }))
    .filter(({ props }) => isPlainObject(props.loaded));
}

/** The note for the whole folder is the one that holds the list of loads. */
export const isRoot = ({ props }) => props.loaded.folder === '' && Array.isArray(props.loads);
export const isFile = ({ props }) => typeof props.loaded.path === 'string';
export const isLive = (one) => one.deleted_at === null;

/** Which note is for this folder: the same name, and at least one file that it has too. */
function rootFor(items, folder, files) {
  const live = items.filter(isLive);
  const roots = live.filter((one) => isRoot(one) && one.props.loads.some((l) => l.folder === folder));
  const paths = new Set(files.map((f) => f.path));
  const shared = (root) =>
    live.filter((o) => isFile(o) && o.props.loaded.root === root.id && paths.has(o.props.loaded.path)).length;
  const isEmpty = (root) => !live.some((o) => isFile(o) && o.props.loaded.root === root.id);
  const found = roots.map((root) => ({ root, same: shared(root) })).filter((r) => r.same > 0 || isEmpty(r.root));
  return found.sort((a, b) => b.same - a.same)[0]?.root ?? null;
}

/** Pairs each file with an item that holds the same. Two files that are the same need two items. */
function matchFiles(items, root, files) {
  const [byPath, bySha] = [new Map(), new Map()];
  const push = (map, key, one) => (map.has(key) ? map.get(key).push(one) : map.set(key, [one]));
  for (const one of items.filter((o) => isLive(o) && isFile(o))) {
    const { path, sha256, size } = one.props.loaded;
    if (one.props.loaded.root === root?.id) push(byPath, path, one);
    // Every empty note is the same as every other, so only its place says which it is.
    if (size > 0) push(bySha, sha256, one);
  }
  const [used, out] = [new Set(), new Map()];
  const take = (file, list = []) => {
    // Those at the end that are taken are dropped, because thousands of files can be the same.
    while (list.length > 0 && used.has(list.at(-1).id)) list.pop();
    const one = list.findLast((o) => !used.has(o.id) && o.props.loaded.sha256 === file.sha256);
    if (!one) return;
    used.add(one.id);
    out.set(file.path, one);
  };
  const lastAt = new Map([...byPath].map(([path, list]) => [path, list.at(-1).id]));
  for (const file of files) take(file, byPath.get(file.path));
  for (const file of files) if (!out.has(file.path)) take(file, bySha.get(file.sha256));
  return { same: out, atPath: (path) => lastAt.get(path) ?? null };
}

/** Why a file can't come in, from its size and first bytes, or null. */
function tooBig({ size, head = '', type = '' }) {
  if (size <= Math.min(...Object.values(FILE_LIMITS))) return null;
  try {
    assertFits(kindOfFile(Buffer.from(String(head).slice(0, 64), 'hex'), String(type)).kind, size);
    return null;
  } catch (err) {
    return err.message;
  }
}

/** Says what would happen with each file, and stores nothing. A load that stopped is offered again. */
export function checkFolder({ studioDb }, body) {
  const folder = cleanFolder(body.folder);
  const files = listOf(body.files, MOST_FILES).map((f) => ({ ...f, ...originOf(f, null, null) }));
  if (new Set(files.map((f) => f.path)).size !== files.length) {
    throw new Refusal('schema', 'Two files in the folder have the same name.');
  }
  const items = loadedItems(studioDb.db);
  const root = rootFor(items, folder, files);
  const stopped = root?.props.loads.findLast((l) => l.state === 'loading' && l.folder === folder)?.id ?? null;
  const load = stopped ?? `load-${crypto.randomUUID()}`;
  const { same, atPath } = matchFiles(items, root, files);
  const inThis = new Map(
    items.filter((o) => stopped && isFile(o) && o.props.loaded.load === stopped).map((o) => [o.id, o]),
  );
  const states = files.map((file) => {
    const id = itemId(load, file);
    if (inThis.has(id)) return { path: file.path, state: 'done', id };
    const here = same.get(file.path);
    if (here) return { path: file.path, state: 'here', id: here.id };
    const why = file.isNote ? null : tooBig(file);
    if (why) return { path: file.path, state: 'refused', why };
    const was = atPath(file.path);
    return { path: file.path, state: was ? 'changed' : 'new', id, ...(was ? { was } : {}) };
  });
  return { load, is_again: Boolean(stopped), root: root?.id ?? null, files: states };
}

/** The loads so far, newest first, with how much of each is still here. */
export function listLoads({ studioDb }) {
  const items = loadedItems(studioDb.db);
  const left = new Map();
  for (const one of items) {
    const { load } = one.props.loaded;
    if (isLive(one) && isFile(one)) left.set(load, (left.get(load) ?? 0) + 1);
  }
  return items
    .filter(isRoot)
    .flatMap((root) =>
      root.props.loads.map((l) => ({ ...l, root: isLive(root) ? root.id : null, left: left.get(l.id) ?? 0 })),
    )
    .filter((l) => l.left > 0 || (l.root && l.state === 'loading'))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}
