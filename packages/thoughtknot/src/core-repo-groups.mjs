// Titled groups (#3366). A group is a note of kind "section" that holds others, so nothing new is stored. Each change
// here is one entry in the change log, and either all of it is saved or none. Ungrouping is deleting the group: what
// was inside moves up to where it was.
import crypto from 'node:crypto';
import { ROW_NOTE } from './core-data-store.mjs';
import { computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { detectPlacementCycle, validateNodeFields } from './core-constraints.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { propertiesToMove } from './sqlite-vault-links.mjs';

export const GROUP_KIND = 'section';
/** What can become a group. A research area, a map, a drawing or a photo is something else as well, so it can't. */
const NOTE_KINDS = new Set(['note', 'items', 'page', 'container', ROW_NOTE]);
/** The older part of the app finds an item by the list it is in. With no list named, that is its kind, which stays. */
export const isNote = ({ kind, properties_json: props }) =>
  NOTE_KINDS.has(kind) && (kind !== 'items' || Boolean(JSON.parse(props || '{}')._legacy_collection));
/** Layouts that a new group takes over from its note, so that the items keep the look they had. */
const SHARED_LAYOUTS = new Set(['flow', 'grid', 'columns']);
const MAX_GROUPED = 500;
/** How many columns the grid has. */
const ACROSS = 4;

export const nodeRow = (db, id) =>
  db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id) || null;

/** Writes the given fields of a row and logs what each one was before. */
export function change(db, ctx, table, row, patch, op = 'update') {
  const next = { ...row, ...patch, rev: row.rev + 1 };
  const all = table === 'nodes' ? { ...patch, updated_at: ctx.now, updated_by_kind: ctx.actorKind } : patch;
  const set = Object.keys(all).map((c) => `${c} = @${c}`);
  db.prepare(`UPDATE ${table} SET ${set.join(', ')}, rev = rev + 1 WHERE id = @id`).run({ ...all, id: row.id });
  logRevision(db, {
    txId: ctx.txId,
    recordRev: next.rev,
    tableName: table,
    recordId: row.id,
    op,
    diff: computeFieldDiffs(row, next, Object.keys(patch)),
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
  });
}

/** Puts places in the order the screen shows them in. */
export function asShown({ default_layout: layout }, places) {
  const lane = (p) => (layout === 'columns' ? (p.col ?? 0) : layout === 'tabs' ? (p.tab_order ?? p.order_idx) : 0);
  const next = (p) => (layout === 'tabs' ? 0 : p.order_idx);
  return [...places].sort((a, b) => lane(a) - lane(b) || next(a) - next(b) || (a.id < b.id ? -1 : 1));
}

/** Reads the places to group, in the order they show. One that changed or moved since it was read stops everything. */
export function readPlaces(db, parent, places) {
  const wanted = new Map(places.map((p) => [p?.id, p?.rev]));
  if (wanted.size !== places.length) throw new Refusal('schema', 'An item is listed twice.');
  const find = db.prepare('SELECT * FROM placements WHERE id = ? AND parent_id = ? AND deleted_at IS NULL');
  const rows = [...wanted].map(([id, rev]) => {
    const row = find.get(String(id), parent.id);
    if (!row || row.rev !== rev) throw new Refusal('conflict', 'Some of these items have changed or moved since.');
    return row;
  });
  return asShown(parent, rows);
}

export const named = (node) => `"${node?.title || 'Untitled'}"`;

/** A note can't go inside itself, also not by way of the notes in it. */
export function refuseLoop(db, note, childId) {
  if (note.id === childId) throw new Refusal('schema', `${named(note)} can’t go inside itself.`);
  if (!detectPlacementCycle(db, note.id, childId)) return;
  const [inner, outer] = [named(note), named(nodeRow(db, childId))];
  throw new Refusal('schema', `${inner} is inside ${outer}, so ${outer} can’t go inside it.`);
}

/** A plain note becomes able to hold others when the first item is put in it. Its id, words, links and check stay. */
export function openUp(db, ctx, note) {
  if (note.role === 'container') return note;
  if (note.role !== 'element' || !isNote(note)) throw new Refusal('schema', `${named(note)} can’t hold other items.`);
  change(db, ctx, 'nodes', note, { role: 'container', default_layout: note.default_layout ?? 'flow' });
  return nodeRow(db, note.id);
}

/** What a place keeps when its item moves to another note. */
export const keptOf = (row) => ({
  w: row.w,
  h: row.h,
  col_span: row.col_span,
  row_span: row.row_span,
  frozen_snapshot_id: row.frozen_snapshot_id,
  properties_json: propertiesToMove(row.properties_json),
});

/** The usual ways to add a note and its place check and log everything. This makes them join an open transaction. */
export function joinedTo(repo, db) {
  const inHere = { db, privacyTier: repo.studioDb.privacyTier, writeImmediate: (fn) => ({ result: fn(db) }) };
  return Object.create(repo, { studioDb: { value: inHere } });
}

/**
 * Puts items of one note in a new group, which goes where the first one was. Their places elsewhere stay. The old place
 * is taken away and a new one is made, as when a group is taken apart, so that saving an item again never puts it back
 * where it was.
 */
export function groupItems(repo, { parent_id: parentId, places, title = 'New group' }, rawCtx) {
  if (typeof parentId !== 'string' || !Array.isArray(places) || places.length === 0 || places.length > MAX_GROUPED) {
    throw new Refusal('schema', `parent_id and 1 to ${MAX_GROUPED} places are required.`);
  }
  // Moving what the user has placed is for the user to do.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return repo.studioDb.writeImmediate((db) => {
    const parent = nodeRow(db, parentId);
    if (!parent) throw new Refusal('not_found', `Node not found: ${parentId}`);
    if (parent.kind === 'grouping') throw new Refusal('schema', 'A research grouping can’t hold a titled group.');
    const rows = readPlaces(db, parent, places);
    const [first] = rows;
    const joined = joinedTo(repo, db);
    const layout = SHARED_LAYOUTS.has(parent.default_layout) ? parent.default_layout : 'flow';
    const group = joined.createNode(
      { role: 'container', kind: GROUP_KIND, title, topic: parent.topic, default_layout: layout },
      ctx,
    );
    const { col, order_idx, tab_order } = first;
    // On a map the group goes where its items start, and they keep their places to each other.
    const isOnMap = (row) => Number.isFinite(row.x) && Number.isFinite(row.y);
    const onMap = rows.filter(isOnMap);
    const [x, y] = ['x', 'y'].map((at) => (onMap.length > 0 ? Math.min(...onMap.map((row) => row[at])) : first[at]));
    // Items at the same spot show in the order of their ids, so this one follows the first item.
    const id = `${first.id}-${crypto.randomUUID().slice(0, 8)}`;
    const own = { id, parent_id: parentId, child_id: group.id, x, y, col, order_idx, tab_order, col_span: ACROSS };
    const placement = joined.createPlacement(own, ctx);
    const inside = new Set();
    for (const row of rows) {
      change(db, ctx, 'placements', row, { deleted_at: ctx.now }, 'delete');
      // An item that was in the note twice is in the group once.
      if (inside.has(row.child_id)) continue;
      const place = {
        parent_id: group.id,
        child_id: row.child_id,
        order_idx: inside.size,
        col: layout === 'columns' ? row.col : null,
        ...(isOnMap(row) ? { x: row.x - x, y: row.y - y } : {}),
        ...keptOf(row),
      };
      joined.createPlacement(place, ctx);
      inside.add(row.child_id);
    }
    return { group, placement, count: inside.size };
  }).result;
}

/**
 * What a group was before it was made one, from the change log. One that was added as a group becomes a plain note. A
 * layout that the user has picked since stays.
 */
function wasBefore(db, { id, default_layout: layout }) {
  const rows = db
    .prepare("SELECT diff_json, tx_id FROM revisions WHERE table_name = 'nodes' AND record_id = ? ORDER BY rev_id DESC")
    .all(id);
  for (const { diff_json, tx_id: txId } of rows) {
    const diff = JSON.parse(diff_json);
    if (!Array.isArray(diff)) continue;
    const before = Object.fromEntries(diff.map((d) => [d.path.slice(1), d]));
    if (before.kind?.after !== GROUP_KIND) continue;
    if (before.default_layout?.after !== layout) delete before.default_layout;
    const fields = ['kind', 'role', 'default_layout'].filter((field) => before[field]);
    return { txId, patch: Object.fromEntries(fields.map((field) => [field, before[field].before])) };
  }
  return { txId: null, patch: { kind: 'note' } };
}

/** A heading runs across the whole grid. Going back gives each place the width it had, unless it was changed since. */
function widen(db, ctx, id, to, txId) {
  const places = db.prepare('SELECT * FROM placements WHERE child_id = ? AND deleted_at IS NULL').all(id);
  const madeWide = db.prepare(
    "SELECT diff_json FROM revisions WHERE table_name = 'placements' AND record_id = ? AND tx_id = ?",
  );
  for (const place of places) {
    let width = ACROSS;
    if (to === 'note') {
      if (place.col_span !== ACROSS) continue;
      const diff = txId ? JSON.parse(madeWide.get(place.id, txId)?.diff_json || '[]') : [];
      width = txId ? (diff.find((d) => d.path === '/col_span')?.before ?? ACROSS) : 1;
    }
    if (place.col_span !== width) change(db, ctx, 'placements', place, { col_span: width });
  }
}

/** Turns a note into a group, or a group back into what it was. The id, words, links, places and check all stay. */
export function convertGroup(studioDb, { id, to, expected_rev: rev }, rawCtx) {
  if (to !== 'group' && to !== 'note') throw new Refusal('schema', 'to must be "group" or "note".');
  // What kind of thing a note is, is for the user to say.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return studioDb.writeImmediate((db) => {
    const node = nodeRow(db, String(id));
    if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
    if (node.rev !== rev) throw new Refusal('conflict', `Revision mismatch on nodes/${node.id}.`);
    const isGroup = node.kind === GROUP_KIND;
    if (to === 'group' ? isGroup && node.role === 'container' : !isGroup) return node;
    // It would show without its row, and to assistants too (#3542).
    if (node.kind === ROW_NOTE) throw new Refusal('schema', 'The note of a row can’t become a group.');
    if (to === 'group' && !((isGroup || isNote(node)) && ['element', 'container'].includes(node.role))) {
      throw new Refusal('schema', 'Only a note can become a group.');
    }
    const { patch, txId } =
      to === 'group'
        ? { patch: { kind: GROUP_KIND, role: 'container', default_layout: node.default_layout ?? 'flow' }, txId: null }
        : wasBefore(db, node);
    const holds = db.prepare('SELECT 1 FROM placements WHERE parent_id = ? LIMIT 1');
    // It holds items by now, or did, and those can come back from the bin. So it stays able to.
    if (patch.role === 'element' && holds.get(node.id)) {
      delete patch.role;
      delete patch.default_layout;
    }
    validateNodeFields({ ...node, ...patch }, { actorKind: ctx.actorKind, before: node });
    const changed = Object.entries(patch).filter(([field, value]) => node[field] !== value);
    change(db, ctx, 'nodes', node, Object.fromEntries(changed));
    widen(db, ctx, node.id, to, txId);
    return nodeRow(db, node.id);
  }).result;
}
