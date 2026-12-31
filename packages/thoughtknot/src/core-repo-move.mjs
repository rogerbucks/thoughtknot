// Putting items inside another note, and taking them up a level (#3369). A move takes the old place away and makes a new
// one, so the item itself never changes. Each is one entry in the change log, and either all of it is saved or none.
import { MAP_FIELDS, detectPlacementCycle } from './core-constraints.mjs';
import { changeDrawing } from './core-repo-drawings.mjs';
import { asShown, change, isNote, joinedTo, keptOf, nodeRow, readPlaces } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { NOTE_OPTIONS } from './core-repo-note-options.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MAX_MOVED = 500;
const MAX_ORDERED = 5000;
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
    if (input.order_idx === undefined && note) countAgain(db, ctx, note);
    const spot = input.order_idx === undefined && note ? makeRoom(db, ctx, note, {}, 1)[0] : {};
    return joinedTo(repo, db).createPlacement({ ...input, ...spot }, ctx);
  }).result;
}

/** The least room between two items. Less than this and very large numbers can no longer be told apart. */
const ROOM = 0.001;
/** Past this, two numbers that differ by that little are the same. The time in milliseconds is well below it. */
const MOST = 4e12;
const changedSince = () => new Refusal('conflict', 'Some of these items have changed or moved since.');
const placesIn = (db, id) => db.prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL').all(id);

/** The place of an item in a note. An item that an area lists has none until it is arranged, so it goes by its own id. */
function placeOf(live, { id = null, item = null }) {
  const place = live.find((p) => (id === null ? p.child_id === item : p.id === id));
  if (!place) throw changedSince();
  return place;
}

/** Counts the places of a note from 0 again, in the order they have, when its numbers are too large to go between. */
function countAgain(db, ctx, note) {
  const live = asShown({ default_layout: 'flow' }, placesIn(db, note.id));
  if (live.every((p) => Math.abs(p.order_idx) < MOST)) return;
  live.forEach((place, i) => place.order_idx !== i && change(db, ctx, 'placements', place, { order_idx: i }));
}

/**
 * Makes the order in which items show the stored one, as far as it is not: those of a sorted note, and those that an
 * area lists without a place. Those go after every item that has one, also after the ones that a filter hides. `order`
 * has the place or the item of each. In columns, each column has an order of its own.
 */
function keepOrder(repo, db, ctx, note, order, isLanes = false) {
  const live = placesIn(db, note.id);
  const joined = joinedTo(repo, db);
  const end = Math.max(-1, ...live.map((p) => p.order_idx));
  const lasts = new Map();
  for (const one of order) {
    const isLoose = one?.id === undefined && live.every((p) => p.child_id !== one?.item);
    if (isLoose) {
      if (typeof one?.item !== 'string' || !nodeRow(db, one.item)) throw changedSince();
      refuseLoop(db, note, one.item);
      const last = Math.floor(Math.max(lasts.get(0) ?? end, end)) + 1;
      lasts.set(0, last);
      joined.createPlacement({ parent_id: note.id, child_id: one.item, order_idx: last }, ctx);
      continue;
    }
    const place = placeOf(live, one);
    const lane = isLanes ? (place.col ?? 0) : 0;
    const last = lasts.get(lane) ?? -Infinity;
    if (place.order_idx > last) lasts.set(lane, place.order_idx);
    else {
      lasts.set(lane, Math.floor(last) + 1);
      change(db, ctx, 'placements', place, { order_idx: Math.floor(last) + 1 });
    }
  }
}

/** Gives a place another spot. Outside a layout with columns, it stays in the one it has. */
function putAt(db, ctx, row, spot, isLanes) {
  const next = Object.entries({ ...spot, col: isLanes ? spot.col : row.col });
  const patch = Object.fromEntries(next.filter(([field, value]) => value !== undefined && value !== row[field]));
  if (Object.keys(patch).length > 0) change(db, ctx, 'placements', row, patch);
}

/** The note was sorted by a field, and now has an order of its own. The rest of its options stay. */
function changeOptions(db, ctx, note, { id, rev } = {}, patch) {
  const row = db.prepare('SELECT * FROM view_overrides WHERE id = ? AND deleted_at IS NULL').get(String(id));
  if (!row || row.rev !== rev || row.target_container_id !== note.id) throw changedSince();
  const deltas = JSON.stringify({ ...JSON.parse(row.deltas_json), ...patch });
  change(db, ctx, 'view_overrides', row, { deltas_json: deltas, updated_at: ctx.now });
}

/**
 * Where places go: after everything, or straight after or before a given one. When there is no room there, the items
 * that follow move along. `without` are places that are on their way, so they take no room.
 */
function makeRoom(db, ctx, note, { after = null, before = null }, count, { without = [], isLanes = null } = {}) {
  const live = placesIn(db, note.id).filter((p) => !without.includes(p.id));
  if (!after && !before) {
    const last = Math.floor(Math.max(-1, ...live.map((p) => p.order_idx)));
    return Array.from({ length: count }, (_, i) => ({ order_idx: last + 1 + i }));
  }
  const by = placeOf(live, after ?? before);
  const inColumns = isLanes ?? note.default_layout === 'columns';
  const lane = asShown({ default_layout: 'flow' }, live).filter((p) => !inColumns || (p.col ?? 0) === (by.col ?? 0));
  const at = lane.indexOf(by) + (after ? 1 : 0);
  const [behind, later] = [lane[at - 1], lane.slice(at)];
  const next = later[0]?.order_idx ?? behind.order_idx + 1;
  const start = behind?.order_idx ?? next - count - 1;
  const fits = (next - start) / (count + 1);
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
  if (gap !== fits) push(later, 'order_idx', start + gap * count);
  // Tabs have an order of their own, in whole numbers, when it was set.
  const { col, tab_order: tab } = by;
  const first = tab + (after ? 1 : 0);
  if (tab !== null) {
    const isAfter = (p) =>
      p.tab_order !== null &&
      (p.tab_order > tab || (p.tab_order === tab && (p.id > by.id || (!after && p.id === by.id))));
    push(asShown({ default_layout: 'tabs' }, live.filter(isAfter)), 'tab_order', first + count - 1);
  }
  for (const [place, patch] of moved) change(db, ctx, 'placements', place, patch);
  return Array.from({ length: count }, (_, i) => ({
    order_idx: start + gap * (i + 1),
    col,
    tab_order: tab === null ? null : first + i,
  }));
}

/** What a request says about where items go. `after` and `before` have the place or the item to put them beside. */
function readSpot({ after = null, before = null, order = null }) {
  const isOne = (at) => at === null || ['id', 'item'].some((key) => typeof at?.[key] === 'string');
  if (!isOne(after) || !isOne(before) || (after && before) || (order !== null && !Array.isArray(order))) {
    throw new Refusal('schema', 'after, before and order are not valid.');
  }
  if (order?.length > MAX_ORDERED) throw new Refusal('schema', `At most ${MAX_ORDERED} items can be put in order.`);
  if (new Set(order?.map((one) => one?.id ?? one?.item)).size !== (order?.length ?? 0)) {
    throw new Refusal('schema', 'An item is in the order twice.');
  }
  return { spot: { after, before }, order };
}

function readMoved({ places = [], items = [] }, most = MAX_MOVED) {
  const isList = Array.isArray(places) && Array.isArray(items) && items.every((id) => typeof id === 'string');
  if (!isList || places.length + items.length === 0) throw new Refusal('schema', 'places are required.');
  if (places.length + items.length > most) {
    throw new Refusal('schema', `At most ${most} items can be moved at once.`);
  }
  return { places, items: [...new Set(items)] };
}

/** Items are sent without a place when they had none. One that has got one since is not what the user saw. */
function refusePlaced(db, note, items) {
  if (placesIn(db, note.id).some((p) => items.includes(p.child_id))) throw changedSince();
}

/** Where on a map items go, by their ids. */
function readAt(at = null) {
  if (at === null) return null;
  const isSpot = (one) =>
    isPlainObject(one) && ['x', 'y'].every((key) => Number.isFinite(one[key])) && isOnMap({ x: one.x, y: one.y });
  if (!isPlainObject(at) || !Object.values(at).every(isSpot)) throw new Refusal('schema', 'at is not valid.');
  return new Map(Object.entries(at).map(([id, { x, y }]) => [id, { x, y }]));
}

/**
 * Moves items of one note into another, in the order they show. With `keep` they stay where they were as well. `after`
 * or `before` is what to put them beside in the receiving note. Without it they go at the end. `items` are those that
 * have no place to take away, because an area lists them. `columns` says that the receiving note shows in columns, and
 * `at` says where on a map each item goes, by its id.
 */
export function moveItems(repo, input, rawCtx) {
  const { from, to, keep = false, after } = input;
  const columns = typeof input.columns === 'boolean' ? input.columns : null;
  if (![from, to].every((id) => typeof id === 'string')) throw new Refusal('schema', 'from and to are required.');
  const { places, items } = readMoved(input);
  const at = readAt(input.at);
  const { spot, order } = readSpot(typeof after === 'string' ? { ...input, after: { id: after } } : input);
  // Moving what the user has placed is for the user to do.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return repo.studioDb.writeImmediate((db) => {
    const [source, target] = [from, to].map((id) => nodeRow(db, id));
    if (!source || !target) throw new Refusal('not_found', `Node not found: ${source ? to : from}`);
    if (from === to) throw new Refusal('schema', `They are in ${named(target)} already.`);
    if (target.kind === 'grouping') throw new Refusal('schema', 'A research grouping can’t hold other items.');
    const rows = readPlaces(db, source, places);
    refusePlaced(db, source, items);
    const listed = [
      ...rows.map((row) => ({ child_id: row.child_id, ...keptOf(row) })),
      ...items.map((id) => ({ child_id: id })),
    ];
    for (const { child_id: id } of listed) refuseLoop(db, target, id);
    // An item that was in the first note twice is not doubled.
    const all = listed.filter((one, i) => listed.findIndex(({ child_id: id }) => id === one.child_id) === i);
    openUp(db, ctx, target);
    countAgain(db, ctx, target);
    // One that is there already is not doubled either. It goes to the spot that was asked for.
    const before = new Map(placesIn(db, to).map((p) => [p.child_id, p]));
    const hasSpot = Boolean(spot.after || spot.before || at);
    const moving = all.filter((one) => !before.has(one.child_id) || (hasSpot && !keep));
    const fresh = all.filter((one) => !before.has(one.child_id));
    if (keep && fresh.length === 0) throw new Refusal('schema', `They are in ${named(target)} already.`);
    const isMoving = (one) =>
      moving.some(({ child_id: id }) => id === one?.item || (one?.id && before.get(id)?.id === one.id));
    const isLanes = columns ?? target.default_layout === 'columns';
    if (order)
      keepOrder(
        repo,
        db,
        ctx,
        target,
        order.filter((one) => !isMoving(one)),
        isLanes,
      );
    const now = new Map(placesIn(db, to).map((p) => [p.child_id, p]));
    const without = moving.map((one) => now.get(one.child_id)?.id).filter(Boolean);
    const spots = makeRoom(db, ctx, target, spot, moving.length, { without, isLanes }).map((one, i) => ({
      ...one,
      ...at?.get(moving[i].child_id),
    }));
    const joined = joinedTo(repo, db);
    if (!keep) for (const row of rows) change(db, ctx, 'placements', row, { deleted_at: ctx.now }, 'delete');
    const made = moving.flatMap((one, i) => {
      const row = now.get(one.child_id);
      if (!row) return [joined.createPlacement({ parent_id: to, ...spots[i], ...one }, ctx)];
      putAt(db, ctx, row, spots[i], isLanes);
      return [];
    });
    return { placements: made, count: keep ? fresh.length : all.length };
  }).result;
}

/** The last change names the step in Undo, so the item that the user changed, which `last` says, goes last. */
const isNamed = ({ last }, { id, item }) => last !== undefined && [id, item].includes(last);

/**
 * Changes the order of items in their note. They keep the order they have among themselves. `isLanes` says that the
 * note shows in columns, each with an order of its own. `sorted` is the row of options that sort the note, which ends.
 * `kept` changes what is kept with some of the places in the same step, as `resizeItems` does.
 */
export function arrangeItems(repo, input, rawCtx) {
  const { in: id, columns = false, kept = [] } = input;
  if (typeof id !== 'string') throw new Refusal('schema', 'in is required.');
  const { places, items } = readMoved(input);
  const { spot, order } = readSpot(input);
  if (!spot.after && !spot.before) throw new Refusal('schema', 'after or before is required.');
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return repo.studioDb.writeImmediate((db) => {
    const note = nodeRow(db, id);
    if (!note) throw new Refusal('not_found', `Node not found: ${id}`);
    readPlaces(db, note, places);
    refusePlaced(db, note, items);
    changeKept(db, ctx, note, kept);
    if (input.sorted) changeOptions(db, ctx, note, input.sorted, { sort: [] });
    countAgain(db, ctx, note);
    if (order) keepOrder(repo, db, ctx, note, order, Boolean(columns));
    const live = placesIn(db, id);
    const wanted = [...places, ...items.map((item) => ({ item }))].map((one) => placeOf(live, one));
    const rows = asShown({ default_layout: columns ? 'columns' : 'flow' }, wanted);
    const without = rows.map((row) => row.id);
    const spots = makeRoom(db, ctx, note, spot, rows.length, { without, isLanes: Boolean(columns) });
    const isLast = ({ row }) => isNamed(input, { id: row.id, item: row.child_id });
    const all = rows.map((row, i) => ({ row, spot: spots[i] })).sort((a, b) => isLast(a) - isLast(b));
    for (const { row, spot: to } of all) putAt(db, ctx, row, to, Boolean(columns));
    return { count: rows.length };
  }).result;
}

/** What a size may change, and on a map the place too. Null is back to an automatic one. */
const SIZE_FIELDS = new Set(['col_span', 'row_span', 'properties_json', ...Object.keys(MAP_FIELDS)]);

const isOnMap = (patch) =>
  Object.entries(MAP_FIELDS).every(([field, [least, most]]) => {
    const n = patch[field] ?? null;
    return n === null || (Number.isFinite(n) && n >= least && n <= most);
  });

/** The map sends every item that has to stay where it shows. One that is too far out must not stop the others. */
function pulledIn(patch) {
  if (!isPlainObject(patch)) return patch;
  const within = (key, [least, most] = MAP_FIELDS[key]) => [key, Math.min(most, Math.max(least, patch[key]))];
  return { ...patch, ...Object.fromEntries(['x', 'y'].filter((key) => Number.isFinite(patch[key])).map((key) => within(key))) }; // prettier-ignore
}

function readSize(sent) {
  const patch = pulledIn(sent);
  const { col_span: across = 1, row_span: down = 1, properties_json: props = {} } = patch ?? {};
  const isSpan = (n) => Number.isInteger(n) && n >= 1 && n <= 12;
  const isValid = isPlainObject(patch) && Object.keys(patch).every((key) => SIZE_FIELDS.has(key));
  if (!isValid || !isOnMap(patch) || !isSpan(across) || !isSpan(down) || !isPlainObject(props)) {
    throw new Refusal('schema', 'The size is not valid.');
  }
  return { ...patch, ...(patch.properties_json ? { properties_json: JSON.stringify(props) } : {}) };
}

/** Changes what is kept with places of one note. The caller has checked that the user may. */
function changeKept(db, ctx, note, places) {
  const isList = note && Array.isArray(places) && places.every(isPlainObject);
  if (!isList) throw new Refusal('schema', 'places are not valid.');
  const patches = new Map(places.map((p) => [p.id, p.patch]));
  for (const row of readPlaces(db, note, places)) change(db, ctx, 'placements', row, readSize(patches.get(row.id)));
}

/** Keeps how much space is between the items of a note, beside its other options. `id` and `rev` are of the row it has. */
function saveSpace(repo, db, ctx, note, { id = null, rev, v, space }) {
  if (!Number.isFinite(space) || space <= 0 || space > 10) throw new Refusal('schema', 'The space is not valid.');
  if (id !== null) return void changeOptions(db, ctx, note, { id, rev }, { space });
  const input = {
    target_container_id: note.id,
    owner_id: NOTE_OPTIONS,
    persistence: 'saved',
    deltas_json: { v, space },
  };
  joinedTo(repo, db).createViewOverride(input, ctx);
}

/**
 * Gives items of one note a size, all of them or none. Each has its own `patch`, because other things are kept beside
 * the size. On a map that includes where they are. `items` have no place yet, because an area lists them, and get one to
 * keep the size with: where they show when `order` says so, and otherwise at the end. `drawings` move along, each as
 * `changeDrawing` takes it, and `options` has the new space between the items. `others` has `{ in, places }` of more notes.
 */
export function resizeItems(repo, input, rawCtx) {
  const { in: id, places = [], items = [], drawings = [], others = [], options = null, columns = false } = input;
  if (typeof id !== 'string') throw new Refusal('schema', 'in is required.');
  const isList = [places, items, drawings, others].every((list) => Array.isArray(list) && list.every(isPlainObject));
  if (!isList || (options !== null && !isPlainObject(options))) throw new Refusal('schema', 'places are required.');
  const loose = items.map((one) => one.item);
  if (readMoved({ places, items: loose }, MAX_ORDERED).items.length !== loose.length) {
    throw new Refusal('schema', 'An item is listed twice.');
  }
  const { order } = readSpot({ order: input.order ?? null });
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ() };
  return repo.studioDb.writeImmediate((db) => {
    const note = nodeRow(db, id);
    if (!note) throw new Refusal('not_found', `Node not found: ${id}`);
    readPlaces(db, note, places);
    refusePlaced(db, note, loose);
    if (loose.length > 0) {
      countAgain(db, ctx, note);
      keepOrder(repo, db, ctx, note, order ?? loose.map((item) => ({ item })), Boolean(columns));
    }
    const live = placesIn(db, id);
    const isLast = (one) => isNamed(input, one);
    const all = [...places, ...items].sort((a, b) => isLast(a) - isLast(b));
    for (const one of all) change(db, ctx, 'placements', placeOf(live, one), readSize(one.patch));
    for (const one of others) changeKept(db, ctx, nodeRow(db, String(one.in)), one.places);
    for (const one of drawings) changeDrawing(joinedTo(repo, db), one, ctx);
    if (options) saveSpace(repo, db, ctx, note, options);
    return { count: places.length + items.length };
  }).result;
}
