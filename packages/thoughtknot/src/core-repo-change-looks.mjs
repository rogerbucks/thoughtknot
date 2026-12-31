// What a change did to how a note looks (#3457, #3509): where its items stand, their order, its layout and settings, and
// when things move on its timeline. Each part says it in a shape that the screen can draw: before, after and what moved.
import { columnsIn, goneFields, howShown } from './core-repo-change-columns.mjs';
import { hasNoArea } from '../web/research-scope.js';
import { canonicalJson } from './core-repo-helpers.mjs';
import { settingParts } from './core-repo-change-settings.mjs';
import { parse, twoVersions } from './core-repo-change-values.mjs';
import { asShown } from './core-repo-groups.mjs';
import { readRow } from './core-repo-undo-rows.mjs';

const MOST_MOVES = 12;
const MOST_STILL = 60;
const MOST_ITEMS = 500;
/** Who the row belongs to that keeps how a note shows its items. */
const OPTIONS = 'app:options';
/** What the app keeps for itself on these rows. The user never sees it. */
const APPS_OWN =
  /^(?:rev|id|.*_id|.*_by_kind|.*_at|persistence|bin_state|snapshot_.*|properties_json|deltas_json|order_idx|tab_order|[xywh])$/;
const part = (name, more = {}) => ({ name, was: '', now: '', isLook: true, title: null, ...more });
const titleOf = (db, id) => (id && readRow(db, 'nodes', id)?.title) || 'Untitled';
const layout = (was, now, title) => part('Layout', { title, look: { kind: 'layout', was, now } });

/** Takes changes off a row again, the newest first, so it is as it was before them. No row: it was not there yet. */
function before(row, changes) {
  return changes.reduceRight((now, change) => {
    const [was] = twoVersions(change) ?? [];
    if (change.op === 'insert' || !was) return change.op === 'insert' ? null : now;
    return { ...now, ...was };
  }, row);
}

/** A row as it was after a change. Later changes are taken off it again. */
export function rowAt(db, table, id, revId) {
  const later = db.prepare(
    'SELECT * FROM revisions WHERE table_name = ? AND record_id = ? AND rev_id > ? ORDER BY rev_id',
  );
  return before(readRow(db, table, id), later.all(table, id, revId));
}

/** The rows of one table as they were before and after these changes. */
function versionsOf(db, table, rows) {
  const last = rows.at(-1).rev_id;
  return [...Map.groupBy(rows, (row) => row.record_id)].map(([id, changes]) => {
    const now = rowAt(db, table, id, last);
    return { id, was: before(now, changes), now, op: changes.at(-1).op };
  });
}

/** The items of a note as they stood after a change. */
function itemsAt(db, noteId, revId) {
  const rows = db.prepare('SELECT * FROM placements WHERE parent_id = ?').all(noteId);
  const changes = db
    .prepare(
      `SELECT r.* FROM revisions r JOIN placements p ON p.id = r.record_id
       WHERE r.table_name = 'placements' AND p.parent_id = ? AND r.rev_id > ? ORDER BY r.rev_id`,
    )
    .all(noteId, revId);
  const later = Map.groupBy(changes, (one) => one.record_id);
  return rows.map((row) => before(row, later.get(row.id) ?? [])).filter((one) => one && !one.deleted_at);
}

/** The items themselves as they were then. */
const nodesAt = (db, noteId, revId) =>
  itemsAt(db, noteId, revId)
    .slice(0, MOST_ITEMS)
    .map((one) => rowAt(db, 'nodes', one.child_id, revId))
    .filter((node) => node && !node.deleted_at);

/** The layout that a note was given by a change, with the fields that it showed before and doesn't show now. */
export function withGoneFields(db, part, noteId, revId) {
  const at = revId ?? db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  const ids = db.prepare(`SELECT id FROM view_overrides WHERE target_container_id = ? AND owner_id = '${OPTIONS}'`);
  const options = ids
    .pluck()
    .all(noteId)
    .map((id) => rowAt(db, 'view_overrides', id, at))
    .find((row) => row && !row.deleted_at);
  const columns = columnsIn(options);
  const [was, now] = [part.look.was, part.look.now].map((mode) => ({ mode, columns }));
  return { ...part, look: { ...part.look, ...goneFields(db, nodesAt(db, noteId, at), was, now) } };
}

/** A first choice of columns leaves out every other field that was in the table until then. */
function withLeftOut(db, part, { was, now, owner, revId }) {
  const columns = columnsIn(now);
  if (part.name !== 'Columns' || !columns || columnsIn(was)) return part;
  const mode = rowAt(db, 'nodes', owner, revId)?.default_layout;
  if (howShown(mode) !== 'chosen') return part;
  const left = goneFields(db, nodesAt(db, owner, revId), { mode, columns: null }, { mode, columns });
  return left.gone ? { ...part, look: { kind: 'columns', ...left } } : part;
}

const isPlaced = (one) => Number.isFinite(one?.x) && Number.isFinite(one?.y);
const boxOf = (one) => (isPlaced(one) ? { x: one.x, y: one.y, w: one.w, h: one.h } : null);
const differs = (one, keys) => keys.some((key) => (one.was[key] ?? null) !== (one.now[key] ?? null));
const sizeOf = ({ w, h }) => (w || h ? [w, h].map((n) => (n ? Math.round(n) : 'auto')).join(' × ') : '');

/** The items of a note before the change, also the ones that it took away. */
function itemsBefore(items, versions, noteId) {
  const touched = new Set(versions.map((one) => one.id));
  const then = versions.map((one) => one.was).filter((one) => one && !one.deleted_at && one.parent_id === noteId);
  return [...items.filter((one) => !touched.has(one.id)), ...then];
}

/** Which place each item has as the note shows them, counted from 1. */
const placesOf = (mode, items) => new Map(asShown({ default_layout: mode }, items).map((one, i) => [one.id, i + 1]));

/** The items that got another place in their list. In columns, each column has a list of its own. */
function orderParts(db, { mode, items, then, title }) {
  const lane = (one) => (mode === 'columns' ? (one.col ?? 0) : 0);
  return [...Map.groupBy(items, lane)].flatMap(([col, now]) => {
    const old = then.filter((one) => lane(one) === col);
    const [was, is] = [placesOf(mode, old), placesOf(mode, now)];
    // One that only closed the gap after another item left did not move.
    const [oldOnes, ones] = [old.filter((one) => is.has(one.id)), now.filter((one) => was.has(one.id))];
    const [before, after] = [placesOf(mode, oldOnes), placesOf(mode, ones)];
    const ordered = new Map(old.map((one) => [one.id, one]));
    const isMoved = (one) => ['order_idx', 'tab_order'].some((key) => ordered.get(one.id)[key] !== one[key]);
    const moves = ones
      .filter((one) => isMoved(one) && before.get(one.id) !== after.get(one.id) && was.get(one.id) !== is.get(one.id))
      .map((one) => ({ title: titleOf(db, one.child_id), was: was.get(one.id), now: is.get(one.id) }));
    if (moves.length === 0) return [];
    const more = Math.max(0, moves.length - MOST_MOVES);
    const look = { kind: 'order', moves: moves.slice(0, MOST_MOVES), count: now.length, more };
    return [part(mode === 'columns' ? `Order in column ${col + 1}` : 'Order', { title, look })];
  });
}

function placesPart(db, items, changed, title) {
  const ids = new Set(changed.map((one) => one.id));
  const still = items.filter((one) => !ids.has(one.id) && isPlaced(one)).slice(0, MOST_STILL);
  const moves = changed.map((one) => ({
    title: titleOf(db, one.now.child_id),
    was: boxOf(one.was),
    now: boxOf(one.now),
  }));
  const look = {
    kind: 'places',
    moves: moves.slice(0, MOST_MOVES),
    still: still.map((one) => ({ title: titleOf(db, one.child_id), ...boxOf(one) })),
    // The rest is on the picture too, without a number.
    others: moves.slice(MOST_MOVES, MOST_MOVES + MOST_STILL),
    more: Math.max(0, moves.length - MOST_MOVES),
  };
  return part('Places', { title, look });
}

/** Every other setting of a row that differs, by its name. */
function settingsOf(db, one, json, title, more = () => true) {
  const [was, now] = [one.was, one.now].map((row) => {
    const kept = Object.entries(row).filter(([key]) => !APPS_OWN.test(key) && key !== 'layout_mode' && more(key));
    return { row: Object.fromEntries(kept), json: row[json] };
  });
  const [a, b] = [one.was, one.now].map((row) => row.layout_mode ?? null);
  return [...(a === b ? [] : [layout(a, b, title)]), ...settingParts(db, was, now).map((it) => ({ ...it, title }))];
}

function placementLooks(db, rows) {
  const versions = versionsOf(db, 'placements', rows);
  const changed = versions.filter((one) => one.was && one.now && one.op === 'update');
  const parts = [];
  for (const [noteId, list] of Map.groupBy(changed, (one) => one.now.parent_id)) {
    const title = titleOf(db, noteId);
    const items = itemsAt(db, noteId, rows.at(-1).rev_id);
    const mode = rowAt(db, 'nodes', noteId, rows.at(-1).rev_id)?.default_layout;
    // Items keep their place on the canvas in every other layout, where only their size shows.
    const onCanvas = mode === 'spatial' ? ['x', 'y', 'w', 'h'] : ['x', 'y'];
    const placed = list.filter((one) => differs(one, onCanvas) && (isPlaced(one.was) || isPlaced(one.now)));
    if (placed.length > 0) parts.push(placesPart(db, items, placed, title));
    const sized = list.filter((one) => !placed.includes(one) && differs(one, ['w', 'h']));
    for (const one of sized) {
      parts.push(part('Size', { title: titleOf(db, one.now.child_id), was: sizeOf(one.was), now: sizeOf(one.now) }));
    }
    // On a canvas the order only says what lies on top.
    if (mode !== 'spatial') {
      parts.push(...orderParts(db, { mode, items, then: itemsBefore(items, versions, noteId), title }));
    }
    // A column is only seen in columns.
    const isSeen = (key) => key !== 'col' || mode === 'columns';
    for (const one of list)
      parts.push(...settingsOf(db, one, 'properties_json', titleOf(db, one.now.child_id), isSeen));
  }
  return parts;
}

function settingLooks(db, table, rows) {
  const owner = table === 'view_overrides' ? 'target_container_id' : 'container_id';
  const there = (row) => (row?.deleted_at ? null : row);
  return versionsOf(db, table, rows).flatMap((one) => {
    const [was, now] = [there(one.was), there(one.now)];
    const noteId = (one.now ?? one.was)?.[owner];
    const title = titleOf(db, noteId);
    if (table === 'timeline_tracks' && !(was && now)) {
      return [part('Timeline', { title, was: was?.name ?? '', now: now?.name ?? '' })];
    }
    // The name of a set of settings is the app's own.
    const isSeen = (key) => key !== 'name' || table === 'timeline_tracks';
    const about = { was, now, owner: noteId, revId: rows.at(-1).rev_id };
    return settingsOf(db, { was: was ?? {}, now: now ?? {} }, 'deltas_json', title, isSeen).map((it) =>
      table === 'view_overrides' ? withLeftOut(db, it, about) : it,
    );
  });
}

/** The rows of a timeline as they were after a change, also those that were taken off since. */
function cuesAt(db, trackId, revId) {
  const gone = `SELECT DISTINCT record_id FROM revisions WHERE table_name = 'timeline_cues' AND op = 'delete'
    AND rev_id > ? AND json_extract(diff_json, '$[0].before.track_id') = ?`;
  const ids = db.prepare(`SELECT id FROM timeline_cues WHERE track_id = ? UNION ${gone}`).pluck();
  return ids
    .all(trackId, revId, trackId)
    .map((id) => rowAt(db, 'timeline_cues', id, revId))
    .filter(Boolean);
}

const effectOf = (cue) => parse(cue.props_json || '{}').fx?.id ?? cue.id;

/** When an effect starts and ends, and what it does. An effect is often more than one row. */
function runOf(cues) {
  if (cues.length === 0) return null;
  const last = cues.toSorted((a, b) => a.at_ms - b.at_ms || a.duration_ms - b.duration_ms).at(-1);
  const { fx, ...props } = parse(last.props_json || '{}');
  const at = Math.min(...cues.map((one) => one.at_ms));
  const end = Math.max(...cues.map((one) => one.at_ms + (one.duration_ms ?? 0)));
  return { at, end, name: fx?.name ?? 'look', props };
}

/** Whether an item is still in this note, or in a note inside it. A drawing has no place of its own. */
function isStillIn(db, noteId, id) {
  const node = readRow(db, 'nodes', id);
  if (!node || node.deleted_at) return false;
  if (id === noteId || node.kind === 'ink') return true;
  const around = `WITH RECURSIVE around(id) AS (SELECT ? UNION SELECT p.parent_id FROM placements p
    JOIN around a ON p.child_id = a.id WHERE p.deleted_at IS NULL) SELECT 1 FROM around WHERE id = ?`;
  if (db.prepare(around).get(id, noteId)) return true;
  // The page of a topic also lists what is in no note.
  const note = readRow(db, 'nodes', noteId);
  const isTopic = note?.kind === 'topics' || parse(note?.properties_json || '{}')._legacy_collection === 'topics';
  const isHere = (topic) => !note.topic || hasNoArea({ topic }) || [note.topic, note.id].includes(topic);
  if (!isTopic || !isHere(node.topic)) return false;
  const holders = `SELECT n.topic FROM placements p JOIN nodes n ON n.id = p.parent_id
    WHERE p.child_id = ? AND p.deleted_at IS NULL AND n.deleted_at IS NULL AND n.kind IS NOT 'grouping'`;
  return !db.prepare(holders).pluck().all(id).some(isHere);
}

function timingLooks(db, rows) {
  const changed = versionsOf(db, 'timeline_cues', rows);
  const ids = new Set(changed.map((one) => one.id));
  const after = rows.at(-1).rev_id;
  const tracks = Map.groupBy(changed, (one) => (one.now ?? one.was)?.track_id);
  return [...tracks].flatMap(([trackId, list]) => {
    const track = readRow(db, 'timeline_tracks', trackId);
    const live = db.prepare('SELECT * FROM timeline_cues WHERE track_id = ?').all(trackId);
    const isThere = track && !track.deleted_at && !readRow(db, 'nodes', track.container_id)?.deleted_at;
    const inNote = Map.groupBy(isThere ? live : [], effectOf);
    const rest = cuesAt(db, trackId, after).filter((one) => !ids.has(one.id));
    const of = (which) => Map.groupBy([...list.map((one) => one[which]).filter(Boolean), ...rest], effectOf);
    const [was, now] = [of('was'), of('now')];
    const effects = new Set(list.flatMap((one) => [one.was, one.now].filter(Boolean).map(effectOf)));
    const items = [...effects].map((id) => {
      const target = (now.get(id) ?? was.get(id))[0].target_node_id;
      const title = target ? titleOf(db, target) : null;
      const [before, after] = [was, now].map((one) => runOf(one.get(id) ?? []));
      // It can be played only while the note still has it like this.
      const isMoving = after && after.end > after.at && (!target || isStillIn(db, track?.container_id, target));
      const isSame = isMoving && canonicalJson(runOf(inNote.get(id) ?? [])) === canonicalJson(after);
      const play = isSame ? { note: track.container_id, see: target ?? null } : null;
      return { title, was: before, now: after, play };
    });
    if (items.length === 0) return [];
    const more = Math.max(0, items.length - MOST_MOVES);
    const look = { kind: 'timing', items: items.slice(0, MOST_MOVES), more };
    return [part('Movement', { title: track ? titleOf(db, track.container_id) : null, look })];
  });
}

/** What the rows of one change did to the look, for each table that holds a look. */
export function looksOfRows(db, rows) {
  const of = (table) => rows.filter((row) => row.table_name === table);
  const [places, cues] = [of('placements'), of('timeline_cues')];
  return [
    ...(places.length > 0 ? placementLooks(db, places) : []),
    ...['view_overrides', 'timeline_tracks'].flatMap((table) => {
      const list = of(table);
      return list.length > 0 ? settingLooks(db, table, list) : [];
    }),
    ...(cues.length > 0 ? timingLooks(db, cues) : []),
  ];
}

/** The layout that a note itself was given. */
export const layoutPart = layout;
