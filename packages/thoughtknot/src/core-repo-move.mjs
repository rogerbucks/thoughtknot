// Putting items inside another note, and taking them up a level (#3369). A move takes the old place away and makes a new
// one, so the item itself never changes. Each is one entry in the change log, and either all of it is saved or none.
import { detectPlacementCycle } from './core-constraints.mjs';
import { asShown, change, isNote, joinedTo, keptOf, nodeRow, readPlaces } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { Refusal } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MAX_MOVED = 500;
const named = (node) => `"${node?.title || 'Untitled'}"`;

/** A plain note becomes able to hold others when the first item is put in it. Its id, words, links and check stay. */
function openUp(db, ctx, note) {
  if (note.role === 'container') return note;
  if (note.role !== 'element' || !isNote(note)) throw new Refusal('schema', `${named(note)} can’t hold other items.`);
  change(db, ctx, 'nodes', note, { role: 'container', default_layout: note.default_layout ?? 'flow' });
  return nodeRow(db, note.id);
}

function refuseLoop(db, note, childId) {
  if (note.id === childId) throw new Refusal('schema', `${named(note)} can’t go inside itself.`);
  if (!detectPlacementCycle(db, note.id, childId)) return;
  const [inner, outer] = [named(note), named(nodeRow(db, childId))];
  throw new Refusal('schema', `${inner} is inside ${outer}, so ${outer} can’t go inside it.`);
}

/** Adds one item to a note, as POST /placements does. The user can add to a plain note, and an assistant can't. */
export function placeItem(repo, input, rawCtx) {
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return repo.studioDb.writeImmediate((db) => {
    const note = nodeRow(db, String(input?.parent_id));
    if (note && nodeRow(db, String(input?.child_id))) {
      refuseLoop(db, note, input.child_id);
      if (ctx.actorKind === 'human') openUp(db, ctx, note);
    }
    // With no order given, it goes at the end.
    const spot = input.order_idx === undefined && note ? makeRoom(db, ctx, note, null, 1)[0] : {};
    return joinedTo(repo, db).createPlacement({ ...input, ...spot }, ctx);
  }).result;
}

/** The least room between two items. Less than this and very large numbers can no longer be told apart. */
const ROOM = 0.001;

/**
 * Where new places go: after everything, or straight after a given place. When there is no room behind that one, the
 * items that follow it move along.
 */
function makeRoom(db, ctx, note, afterId, count) {
  const live = db.prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL').all(note.id);
  if (!afterId) {
    const last = Math.floor(Math.max(-1, ...live.map((p) => p.order_idx)));
    return Array.from({ length: count }, (_, i) => ({ order_idx: last + 1 + i }));
  }
  const behind = live.find((p) => p.id === afterId);
  if (!behind) throw new Refusal('conflict', 'Some of these items have changed or moved since.');
  const inColumns = note.default_layout === 'columns';
  const shown = asShown({ default_layout: inColumns ? 'columns' : 'flow' }, live);
  const later = shown.slice(shown.indexOf(behind) + 1).filter((p) => !inColumns || (p.col ?? 0) === (behind.col ?? 0));
  const next = later[0]?.order_idx ?? behind.order_idx + 1;
  const fits = (next - behind.order_idx) / (count + 1);
  const gap = fits > ROOM ? fits : 1;
  const moved = new Map();
  /** Moves the places that follow along, as far as is needed, so that each still comes after the one before it. */
  const push = (places, field, from) => {
    let last = from;
    for (const place of places) {
      if (place[field] > last) break;
      last += 1;
      moved.set(place, { ...moved.get(place), [field]: last });
    }
  };
  if (gap !== fits) push(later, 'order_idx', behind.order_idx + gap * count);
  // Tabs have an order of their own, in whole numbers, when it was set.
  const { col, tab_order: tab } = behind;
  if (tab !== null) {
    const isAfter = (p) => p.tab_order !== null && (p.tab_order > tab || (p.tab_order === tab && p.id > behind.id));
    push(asShown({ default_layout: 'tabs' }, live.filter(isAfter)), 'tab_order', tab + count);
  }
  for (const [place, patch] of moved) change(db, ctx, 'placements', place, patch);
  return Array.from({ length: count }, (_, i) => ({
    order_idx: behind.order_idx + gap * (i + 1),
    col,
    tab_order: tab === null ? null : tab + i + 1,
  }));
}

/**
 * Moves items of one note into another, in the order they show. With `keep` they stay where they were as well. `after`
 * is a place in the receiving note to put them behind. Without it they go at the end.
 */
export function moveItems(repo, { from, to, places, keep = false, after = null }, rawCtx) {
  if (![from, to, after ?? ''].every((id) => typeof id === 'string') || !Array.isArray(places) || places.length === 0) {
    throw new Refusal('schema', 'from, to and places are required.');
  }
  if (places.length > MAX_MOVED) throw new Refusal('schema', `At most ${MAX_MOVED} items can be moved at once.`);
  // Moving what the user has placed is for the user to do.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return repo.studioDb.writeImmediate((db) => {
    const [source, target] = [from, to].map((id) => nodeRow(db, id));
    if (!source || !target) throw new Refusal('not_found', `Node not found: ${source ? to : from}`);
    if (from === to) throw new Refusal('schema', `They are in ${named(target)} already.`);
    if (target.kind === 'grouping') throw new Refusal('schema', 'A research grouping can’t hold other items.');
    const rows = readPlaces(db, source, places);
    for (const row of rows) refuseLoop(db, target, row.child_id);
    const has = db.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND child_id = ? AND deleted_at IS NULL');
    // An item that is there already, or was in the first note twice, is not doubled.
    const isNew = (row, i) => !has.get(to, row.child_id) && rows.findIndex((r) => r.child_id === row.child_id) === i;
    const fresh = rows.filter(isNew);
    if (keep && fresh.length === 0) throw new Refusal('schema', `They are in ${named(target)} already.`);
    openUp(db, ctx, target);
    const spots = makeRoom(db, ctx, target, after, fresh.length);
    const joined = joinedTo(repo, db);
    if (!keep) for (const row of rows) change(db, ctx, 'placements', row, { deleted_at: ctx.now }, 'delete');
    const made = fresh.map((row, i) =>
      joined.createPlacement(
        {
          parent_id: to,
          child_id: row.child_id,
          ...spots[i],
          ...keptOf(row),
        },
        ctx,
      ),
    );
    return { placements: made, count: keep ? fresh.length : new Set(rows.map((r) => r.child_id)).size };
  }).result;
}
