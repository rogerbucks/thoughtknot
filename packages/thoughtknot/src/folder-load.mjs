// Writes what a folder brings in (#3589). See src/folder-load-items.mjs for how items and files are matched.
import { change, joinedTo } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { normalizeTag, tagNew } from './core-repo-tags-focus.mjs';
import { detectPromptInjection } from './core-security.mjs';
import {
  MOST_FILES,
  cleanFolder,
  cleanLoad,
  cleanPath,
  count,
  folderId,
  idFor,
  isFile,
  isLive,
  isRoot,
  itemId,
  listOf,
  loadedItems,
  originOf,
  parse,
} from './folder-load-items.mjs';
import { sha256Hex } from './intake-validate.mjs';
import { keepFile } from './media-files.mjs';
import { Refusal } from './schema.mjs';

/** The most notes in one request. */
export const MOST_AT_ONCE = 100;
const MOST_LOADS_KEPT = 1000;
const MOST_NOTE_BYTES = 900_000;
const TOPIC = 'workspace-main';
const holderOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);

export const ctxOf = (load) => ({
  actorKind: 'importer',
  actorId: 'folder-load',
  source: 'folder_load',
  txId: `folder/${load}`,
  now: nowUtcZ(),
});

function openLoad(db, { load, root: id }) {
  const row = db.prepare('SELECT id, properties_json FROM nodes WHERE id = ? AND deleted_at IS NULL').get(String(id));
  const entry = parse(row?.properties_json).loads?.find((l) => l.id === cleanLoad(load));
  if (!entry) throw new Refusal('not_found', 'The note for this folder is gone. Choose the folder again.');
  if (entry.state !== 'loading') throw new Refusal('conflict', 'This load is finished. Choose the folder again.');
  return row.id;
}

const exists = (db, table, id) => Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id));

function put(joined, db, { load, parent, child, order }, ctx) {
  const id = idFor('place', load, child);
  if (!exists(db, 'placements', id)) {
    joined.createPlacement({ id, parent_id: parent, child_id: child, order_idx: order }, ctx);
  }
}

/** The live notes for the folders inside one root, by path. */
const foldersOf = (db, rootId) =>
  new Map(
    loadedItems(db, 'folder')
      .filter(
        (o) =>
          isLive(o) && typeof o.props.loaded.folder === 'string' && (o.id === rootId || o.props.loaded.root === rootId),
      )
      .map((o) => [o.props.loaded.folder, o.id]),
  );

/** A folder whose note was deleted since is skipped, and what was in it goes one up. */
function holderIn(folders, path) {
  let at = holderOf(path);
  while (at && !folders.has(at)) at = holderOf(at);
  return folders.get(at);
}

/** The same for one file, without reading every folder when it is in one that this load made. */
function holderOfOne(db, { load, root, path }) {
  const id = folderId(load, holderOf(path));
  const isThere = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
  return isThere ? id : holderIn(foldersOf(db, root), path);
}

/** Makes the notes for the folders. Those of an earlier load of the same folder are used again. */
export function startLoad(repo, body) {
  const load = cleanLoad(body.load);
  const folder = cleanFolder(body.folder);
  const inside = [...new Set(listOf(body.folders, MOST_FILES).map((f) => cleanPath(f)))].sort();
  const ctx = ctxOf(load);
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const items = loadedItems(db, 'loads').filter((o) => isLive(o) && isRoot(o));
    let root = items.find((o) => o.props.loads.some((l) => l.id === load)) ?? items.find((o) => o.id === body.root);
    if (body.root && !root) throw new Refusal('conflict', 'The note for this folder is gone. Choose the folder again.');
    const entry = root?.props.loads.find((l) => l.id === load);
    if (entry && entry.state !== 'loading') throw new Refusal('conflict', 'This load is finished.');
    if (root?.props.loads.some((l) => l.state === 'loading' && l.id !== load)) {
      throw new Refusal('conflict', 'This folder is being loaded in another window. Choose it again to go on there.');
    }
    const own = { id: load, folder, at: ctx.now, state: 'loading' };
    const make = (path, properties) => {
      const id = folderId(load, path);
      const node = { id, role: 'container', kind: 'container', title: path ? nameOf(path) : folder, topic: TOPIC };
      if (!exists(db, 'nodes', id)) {
        joined.createNode({ ...node, default_layout: 'flow', properties_json: properties }, ctx);
      }
      return id;
    };
    if (!root) {
      root = { id: make('', { loaded: { load, folder: '' }, loads: [own] }) };
    } else if (!entry) {
      setLoads(db, ctx, root.id, (loads) => [...loads, own].slice(-MOST_LOADS_KEPT));
    }
    const folders = foldersOf(db, root.id);
    // A folder comes after the one that it is in, because its path is longer.
    inside.forEach((path, order) => {
      if (folders.has(path)) return;
      const id = make(path, { loaded: { load, root: root.id, folder: path } });
      put(joined, db, { load, parent: holderIn(folders, path), child: id, order }, ctx);
      folders.set(path, id);
    });
    return { load, root: root.id };
  }).result;
}

export function setLoads(db, ctx, rootId, next) {
  const row = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(rootId);
  if (!row) return;
  const props = parse(row.properties_json);
  change(db, ctx, 'nodes', row, { properties_json: JSON.stringify({ ...props, loads: next(props.loads ?? []) }) });
}

const cleanTags = (raw) => {
  const tags = new Set();
  for (const one of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    try {
      tags.add(normalizeTag(one));
    } catch {
      // It stays in the words of the note, where it came from.
    }
  }
  return [...tags].sort();
};

const contentOf = (text) => (text ? { blocks: [{ type: 'rich_text', text }] } : {});

/** Adds some notes, all or none of them. One that can't be a note is said to be refused, and the others go in. */
export function addNotes(repo, body) {
  const load = cleanLoad(body.load);
  const notes = listOf(body.notes, MOST_AT_ONCE);
  const ctx = ctxOf(load);
  return repo.studioDb.writeImmediate((db) => {
    const root = openLoad(db, body);
    const folders = foldersOf(db, root);
    const joined = joinedTo(repo, db);
    return notes.map((note) => {
      const loaded = originOf(note, load, root);
      const { path } = loaded;
      const id = itemId(load, loaded);
      if (exists(db, 'nodes', id)) return { path, id };
      const text = String(note.text ?? '');
      const content = contentOf(text);
      if (Buffer.byteLength(JSON.stringify(content)) > MOST_NOTE_BYTES) {
        return { path, why: 'The text is too long for one note.' };
      }
      const tags = cleanTags(note.tags);
      const row = { id, role: 'element', kind: 'note', title: String(note.title || nameOf(path)).slice(0, 500) };
      const properties = tags.length > 0 ? { loaded, tags } : { loaded };
      try {
        joined.createNode({ ...row, topic: TOPIC, content_json: content, properties_json: properties }, ctx);
      } catch (err) {
        // Refused before anything of it was written.
        if (err instanceof Refusal && err.code === 'schema') return { path, why: err.message };
        throw err;
      }
      tagNew(db, id, tags, ctx.now);
      put(joined, db, { load, parent: holderIn(folders, path), child: id, order: Number(note.order) || 0 }, ctx);
      return { path, id, ...(detectPromptInjection(text) ? { is_suspect: true } : {}) };
    });
  }).result;
}

/** Adds one file. It is stored first and gets its place after, and `finishLoad` places one that was cut off between. */
export function addFile(vault, about, buf) {
  const load = cleanLoad(about.load);
  const { repo } = vault;
  const { db } = repo.studioDb;
  const root = openLoad(db, about);
  const loaded = originOf({ ...about, size: buf.length }, load, root);
  if (sha256Hex(buf) !== loaded.sha256) {
    throw new Refusal('conflict', 'It changed while it was loading. Load the folder again to bring it in.');
  }
  const id = itemId(load, loaded);
  const ctx = ctxOf(load);
  if (!exists(db, 'nodes', id)) {
    keepFile(
      vault,
      { buf, name: nameOf(loaded.path), said: about.said, topic: TOPIC, id, properties: { loaded } },
      ctx,
    );
  }
  const parent = holderOfOne(db, loaded);
  repo.studioDb.writeImmediate((open) =>
    put(joinedTo(repo, open), open, { load, parent, child: id, order: Number(about.order) || 0 }, ctx),
  );
  return { path: loaded.path, id };
}

/** Links between the notes, for the lists of what is linked. The words have the link already. */
export function addLinks(repo, body) {
  const load = cleanLoad(body.load);
  const links = listOf(body.links, 500);
  const ctx = ctxOf(load);
  return repo.studioDb.writeImmediate((db) => {
    openLoad(db, body);
    const joined = joinedTo(repo, db);
    const live = db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL');
    let made = 0;
    for (const { from, to } of links) {
      const id = idFor('edge', load, from, to);
      if (from === to || !live.get(String(from)) || !live.get(String(to)) || exists(db, 'edges', id)) continue;
      joined.createEdge(
        { id, from_id: from, to_id: to, kind: 'relates_to', properties_json: { loaded: { load } } },
        ctx,
      );
      made += 1;
    }
    return { made };
  }).result;
}

/** Ends a load, and only when every file of the folder is accounted for. `brought` has the ids of those that came in. */
export function finishLoad(repo, body) {
  const load = cleanLoad(body.load);
  const brought = [...new Set(listOf(body.brought, MOST_FILES).map(String))];
  const [total, here, changed, refused] = [body.total, body.here, body.changed, body.refused].map(count);
  const ctx = ctxOf(load);
  return repo.studioDb.writeImmediate((db) => {
    const root = openLoad(db, body);
    const mine = new Map(
      loadedItems(db)
        .filter((o) => isFile(o) && o.props.loaded.load === load)
        .map((o) => [o.id, o]),
    );
    const isIn = brought.filter((id) => mine.has(id)).length;
    const missing = total - (isIn + here + changed + refused);
    if (missing !== 0 || isIn < brought.length) return { is_done: false, missing };
    const folders = foldersOf(db, root);
    const joined = joinedTo(repo, db);
    const hasPlace = db.prepare('SELECT 1 FROM placements WHERE child_id = ?');
    for (const one of mine.values()) {
      if (!isLive(one) || hasPlace.get(one.id)) continue;
      put(joined, db, { load, parent: holderIn(folders, one.props.loaded.path), child: one.id, order: 0 }, ctx);
    }
    const done = { state: 'done', done_at: ctx.now, total, loaded: isIn, here, changed, refused };
    setLoads(db, ctx, root, (loads) => loads.map((l) => (l.id === load ? { ...l, ...done } : l)));
    return { is_done: true, root, ...done };
  }).result;
}
