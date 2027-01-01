// The changes that Undo can step through, read from the change log (#3359). There is no second log: each undo is an
// entry of its own, with one row in it that names the change it took back and the entries it wrote.
import { isPenChange, regrouped } from './core-repo-drawing-parts.mjs';
import { isFrontChange } from './core-repo-ink-fronts.mjs';
import { FRAME } from '../web/ink-frames.js';
import { DRAWING_OWNER } from './core-constraints.mjs';
import { dataWords, didSomething } from './core-data-undo.mjs';
import { ROW_NOTE } from './core-data-store.mjs';
import { isDataEntry } from './core-data-work.mjs';
import { DELETED, isPartOfRow, PUT_BACK } from './core-repo-bin.mjs';
import {
  STAMPS,
  isFirstPlace,
  isMapMove,
  isOrder,
  isSize,
  lastPlace,
  sizeWords,
  spaced,
} from './core-repo-steps-places.mjs';
import { drawingOf } from './core-repo-undo-ink.mjs';
import { TABLES, diffOf, readRow } from './core-repo-undo-rows.mjs';
import { UNDO_REACH } from './core-revisions.mjs';
import { isSettings, settingsLabel, plainWords } from './settings-log.mjs';

export const STEPS = 'steps';
/** What the name of an entry starts with that merged two fields. */
export const MERGED = 'merge/';
/** What an entry starts with that only kept the place of a link. Nothing on the screen changed, so Undo passes it by. */
export const LINKED = 'link/';
const CHECKS = { 'check/': 'Checked', 'uncheck/': 'Took the check off' };

export const readSteps = (row) => JSON.parse(row.diff_json);

/** The note that a deletion or a put back is named after. */
export const noteOf = (entry) => decodeURIComponent(entry.split('/')[1]);

export const rowsOfEntry = (db, entry) =>
  db
    .prepare(
      `SELECT * FROM revisions WHERE tx_id = ? AND table_name NOT IN ('${STEPS}', 'reviews') ORDER BY rev_id ASC`,
    )
    .all(entry);

const isKnown = (r) =>
  isDataEntry(r) ||
  (TABLES[r.table_name] &&
    (r.op === 'insert' ||
      (r.op === 'batch' && r.table_name === 'ink_strokes') ||
      (['update', 'delete'].includes(r.op) && diffOf(r)?.every((d) => d.path?.startsWith('/')))));

const saysSomething = (r) => {
  if (isDataEntry(r)) return didSomething(JSON.parse(r.diff_json));
  return r.op !== 'update' || diffOf(r).some((d) => !STAMPS.has(d.path) && d.before !== d.after);
};

/**
 * Whether there is something to take back, and Undo knows how to take back every row. Some older ways of saving kept
 * only part of what was there.
 */
export const canTakeBack = (rows) => rows.every(isKnown) && rows.some(saysSomething);

function changeOf(rows) {
  const fields = new Set(rows.filter((r) => r.op === 'update').flatMap((r) => (diffOf(r) || []).map((d) => d.path)));
  return (...names) => names.some((n) => fields.has(`/${n}`));
}

/** The new value of a field, for a row that has one. */
const became = (row, field) => row && diffOf(row)?.find((d) => d.path === `/${field}`)?.after;

/** What happened, in the user's words, and the row that names what it happened to. */
function wordsFor(db, all) {
  // The words that a drawing is on go with its lines, unless nothing else changed.
  const isPlace = (r) => r.table_name === 'spans' && drawingOf(readRow(db, 'spans', r.record_id));
  const place = all.find(isPlace);
  const rows = all.filter((r) => !isPlace(r));
  if (rows.length === 0 && place) return ['Moved a drawing on', place];
  return describeRows(db, rows);
}

/** Whether a point is on the straight line between two others, give or take the rounding of it. */
function isBetween([x, y], [ax, ay], [bx, by]) {
  const long = Math.hypot(bx - ax, by - ay);
  return Math.abs(Math.hypot(x - ax, y - ay) + Math.hypot(bx - x, by - y) - long) < long * 1e-3;
}

/**
 * Whether a part of a line is left, which is what rubbing out does. The points between its new ends were there before,
 * and an end that is new is on the line.
 */
function isRubbedOut(row) {
  const path = diffOf(row)?.find((d) => d.path === '/path_json');
  if (!path) return false;
  const [was, now] = [path.before, path.after].map((raw) => JSON.parse(raw));
  const had = new Set(was.map(String));
  const isOn = (at) => had.has(String(at)) || was.some((to, i) => i > 0 && isBetween(at, was[i - 1], to));
  return now.length <= was.length && now.slice(1, -1).every((at) => had.has(String(at))) && now.every(isOn);
}

/** Moments and what the playhead runs on are kept beside the note, under the name of the timeline (#3345). */
const isTimeline = (db, r) =>
  r.table_name.startsWith('timeline') ||
  (r.table_name === 'view_overrides' && readRow(db, 'view_overrides', r.record_id)?.owner_id === 'app:timeline');

/** A sound has a track of its own beside the one of the timeline (#3345). */
function isSound(db, r) {
  const track = readRow(db, 'timeline_tracks', r.record_id) || wasRow(db, r);
  // A sound whose file was deleted for good has no item any more, and it still says how long it was.
  return Boolean(track?.audio_node_id || track?.duration_ms);
}

function timelineWords(db, rows, row) {
  const tracks = rows.filter((r) => r.table_name === 'timeline_tracks' && r.op !== 'update');
  const track = tracks.find((r) => !isSound(db, r));
  if (track) return [track.op === 'insert' ? 'Added a timeline to' : 'Took the timeline off', track];
  const [sound] = tracks;
  if (sound) return [sound.op === 'insert' ? 'Added a sound to' : 'Took a sound off', sound];
  return ['Changed the timeline of', row];
}

/** The row with the first versions of the lines of a drawing, when they changed (#3400). */
const tidied = (db, rows) =>
  // Rubbing out a line, or a part of it, lets go of its first version too.
  !rows.some((r) => r.table_name === 'ink_strokes' && (r.op === 'delete' || isRubbedOut(r))) &&
  besideIt(db, rows, (row) => row?.owner_id === DRAWING_OWNER);
/** Whether a frame of a flip-book is what changed (#3402). */
const framed = (db, rows) => besideIt(db, rows, (row) => row?.name?.startsWith(FRAME));
const besideIt = (db, rows, isIts) =>
  rows.find((r) => r.table_name === 'view_overrides' && isIts(readRow(db, 'view_overrides', r.record_id)));
const wentBack = (row) => row?.op === 'delete';

const isInk = (db, row) => Boolean(row) && readRow(db, 'nodes', row.record_id)?.kind === 'ink';

function describeRows(db, rows) {
  const find = (table, op) => rows.find((r) => r.table_name === table && r.op === op);
  const entry = rows[0].tx_id;
  if (entry.startsWith(DELETED)) {
    const gone = { table_name: 'nodes', record_id: noteOf(entry) };
    const isGroup = db.prepare('SELECT kind FROM nodes WHERE id = ?').get(gone.record_id)?.kind === 'section';
    return [isGroup && find('placements', 'insert') ? 'Ungrouped' : 'Deleted', gone];
  }
  if (entry.startsWith(PUT_BACK)) return ['Put back', { table_name: 'nodes', record_id: noteOf(entry) }];
  const check = Object.keys(CHECKS).find((prefix) => entry.startsWith(prefix));
  if (check) return [CHECKS[check], { table_name: 'nodes', record_id: noteOf(entry) }];
  if (entry.startsWith(MERGED)) return ['Merged the field', find('fields', 'delete')];
  const has = changeOf(rows);
  // The note of a row is a part of what was done to its table.
  const isOfRow = (r) => rows.some(isDataEntry) && readRow(db, 'nodes', r.record_id)?.kind === ROW_NOTE;
  const made = rows.find((r) => r.table_name === 'nodes' && r.op === 'insert' && !isOfRow(r));
  const node = find('nodes', 'update');
  const place = find('placements', 'update');
  const [data] = tablesOf(rows);
  const field = find('fields', 'update');
  const line = find('ink_strokes', 'update');
  const known = [
    // A new table brings its fields along.
    [made && find('fields', 'insert') && made, 'Added'],
    [find('fields', 'insert'), 'Added the field'],
    [find('fields', 'delete'), 'Deleted the field'],
    [has('deleted_at') && field, 'Put back the field'],
    [has('name') && field, 'Renamed the field'],
    [field, 'Changed the field'],
    [spaced(rows), 'Changed the space between items of'],
    [isFirstPlace(lastPlace(rows)) && sizeWords(rows) === 'Resized' && lastPlace(rows), 'Placed'],
    [isSize(rows) && lastPlace(rows), isSize(rows) && sizeWords(rows)],
    [isMapMove(rows) && lastPlace(rows), 'Moved'],
    regrouped(rows),
    // A line that is cut in two is one that changed and one that is new.
    [find('ink_strokes', 'batch') && line, 'Rubbed out ink on'],
    [find('ink_strokes', 'batch'), 'Drew on'],
    [made && find('placements', 'delete') && made, 'Grouped items as'],
    [made, 'Added'],
    [data, data && dataWords([data])],
    [find('placements', 'insert') && find('placements', 'delete'), 'Moved'],
    [isOrder(rows) && lastPlace(rows), 'Moved'],
    [find('placements', 'insert'), 'Added'],
    [find('placements', 'delete'), 'Took out'],
    [isInk(db, node) && isFrontChange(rows) && node, 'Changed what is in front on'],
    [isInk(db, node) && !find('ink_strokes', 'delete') && isPenChange(rows) && node, 'Changed a drawing on'],
    // What it is on can change with that.
    [isInk(db, node) && find('ink_strokes', 'delete'), 'Rubbed out ink on'],
    [isInk(db, node) && line && isRubbedOut(line) && line, 'Rubbed out ink on'],
    [!node && !line && framed(db, rows), 'Changed the frames of a drawing on'],
    [tidied(db, rows), wentBack(tidied(db, rows)) ? 'Brought back the first drawing on' : 'Tidied a drawing on'],
    [isInk(db, node) && line, 'Moved a drawing on'],
    [has('kind') && node, became(node, 'kind') === 'section' ? 'Made a group of' : 'Made a note of'],
    [has('representations') && node, 'Replaced the file of'],
    [has('title') && node, 'Renamed'],
    [has('default_layout') && node, 'Changed the layout of'],
    [has('lifecycle_status') && node, became(node, 'lifecycle_status') === 'archived' ? 'Archived' : 'Brought back'],
    [has('bin_state', 'persistence') && node, became(node, 'bin_state') === 'binned' ? 'Closed' : 'Kept'],
    [node, 'Changed'],
    [has('x', 'y', 'order_idx', 'col', 'tab_order') && lastPlace(rows), 'Moved'],
    [has('frozen_snapshot_id') && place, 'Changed the version shown of'],
    [place, 'Resized'],
    [find('ink_strokes', 'delete'), 'Rubbed out ink on'],
    [line, line && isRubbedOut(line) ? 'Rubbed out ink on' : 'Changed a drawing on'],
    [find('edges', 'insert'), 'Linked'],
    [find('edges', 'delete'), 'Removed a link from'],
    [find('spans', 'insert'), 'Highlighted'],
    [find('spans', 'update'), 'Changed a highlight in'],
    [find('spans', 'delete'), 'Removed a highlight from'],
  ].find(([row]) => row);
  if (known) return [known[1], known[0]];
  const [row] = rows;
  const effect = rows.find((r) => isTimeline(db, r));
  if (effect) return timelineWords(db, rows, effect);
  return [plainWords(rows, (id) => readRow(db, 'view_overrides', id)), row];
}

/** A row that is gone, from the entry that took it off. An entry that only changed it has the changed fields alone. */
function wasRow(db, row) {
  const taken = db.prepare(
    "SELECT * FROM revisions WHERE table_name = ? AND record_id = ? AND op = 'delete' ORDER BY rev_id DESC LIMIT 1",
  );
  const whole = row.op === 'update' ? taken.get(row.table_name, row.record_id) : row;
  return whole && (diffOf(whole)?.[0]?.before || JSON.parse(whole.diff_json));
}

/** The note that a row belongs to. A drawing is named after what it is drawn on. */
function nodeOf(db, row) {
  if (row.table_name === 'nodes') return drawnOn(db, readRow(db, 'nodes', row.record_id));
  if (row.op === 'batch') return drawnOn(db, readRow(db, 'nodes', row.record_id));
  // A field is on no note of its own, and it is named by its own name.
  if (row.table_name === 'fields') {
    const field = readRow(db, 'fields', row.record_id);
    return field && { ...field, title: field.name };
  }
  const kept = readRow(db, row.table_name, row.record_id) || wasRow(db, row);
  // An effect is on an item, and the change is named after the note that has the timeline.
  if (row.table_name === 'timeline_cues') {
    return readRow(db, 'nodes', readRow(db, 'timeline_tracks', kept?.track_id)?.container_id);
  }
  return drawnOn(db, readRow(db, 'nodes', kept?.[TABLES[row.table_name].node]));
}

function drawnOn(db, node) {
  if (node?.kind !== 'ink') return node;
  // After a move there are two, and the one that is there now counts.
  const all = db.prepare(
    "SELECT to_id FROM edges WHERE from_id = ? AND kind = 'annotates' ORDER BY deleted_at IS NOT NULL, deleted_at DESC LIMIT 1",
  );
  const edge = all.get(node.id);
  return (edge && readRow(db, 'nodes', edge.to_id)) || node;
}

/**
 * Whether an item of a map only stayed where it showed. The first change of a map gives every item a place, and an item
 * that gets larger moves the ones below it. The user asked for neither.
 */
function madeWay(row, last, verb) {
  if (row === last || row.table_name !== 'placements' || row.op !== 'update') return false;
  if (isFirstPlace(row)) return true;
  const changed = diffOf(row).filter((d) => !STAMPS.has(d.path) && d.before !== d.after);
  const isPlace = changed.every(({ path }) => path === '/x' || path === '/y');
  return isPlace && (verb !== 'Moved' || changed.every((d) => d.before === null));
}

/** The data tables that an entry changed. One that was made in it is named as what was made. */
const tablesOf = (rows) => {
  const made = new Set(rows.filter((r) => r.table_name === 'nodes' && r.op === 'insert').map((r) => r.record_id));
  return rows.filter((r) => isDataEntry(r) && !made.has(r.record_id) && saysSomething(r));
};

/** Says what a change was, such as `Moved "Gate"`. */
export function describeEntry(db, rows) {
  if (rows[0]?.table_name === 'exports') return { label: 'Saved a copy of everything', node: null };
  if (isSettings(rows[0])) return { label: settingsLabel(rows), node: null };
  const tables = tablesOf(rows);
  if (tables.length > 1) return { label: dataWords(tables), node: nodeOf(db, tables[0]) };
  const [verb, row] = wordsFor(db, rows);
  const node = nodeOf(db, row);
  const isMain = (r) => r.table_name === row.table_name && r.op === row.op && !madeWay(r, row, verb);
  const main = new Set(rows.filter(isMain).map((r) => r.record_id));
  // How many made room for it is not worth saying.
  const isOne =
    isDataEntry(row) ||
    ['ink_strokes', 'spans', 'timeline_cues'].includes(row.table_name) ||
    (verb === 'Moved' && isOrder(rows));
  const others = row.op && !isOne && main.size > 1 ? ` and ${main.size - 1} more` : '';
  const title = (text) => `"${text || 'Untitled'}"`;
  // Both names, so that it still reads right after it was undone and the note has its first name again.
  const name = verb.startsWith('Renamed') && diffOf(row)?.find((d) => ['/title', '/name'].includes(d.path));
  const what = name ? `${title(name.before)} to ${title(name.after)}` : title(node?.title);
  // An item that is only put somewhere was there before, so the change says where it went.
  const into = verb === 'Added' && row.table_name === 'placements' && readRow(db, 'placements', row.record_id);
  const place = into && readRow(db, 'nodes', into.parent_id);
  return { label: `${verb} ${what}${others}${place ? ` to ${title(place.title)}` : ''}`, node };
}

/** Whether a change was last undone or done again. */
export const lastMark = (db, step) =>
  db
    .prepare(`SELECT * FROM revisions WHERE table_name = '${STEPS}' AND record_id = ? ORDER BY rev_id DESC`)
    .all(step)
    .map(readSteps)
    .find((mark) => mark.kind !== 'skip') || null;

export const wasUndone = (db, step) => lastMark(db, step)?.kind === 'undo';

/** Where Undo's reach starts. Anything older is left as it is. */
export const reachOf = (db) => (db.prepare('SELECT MAX(rev_id) AS last FROM revisions').get().last ?? 0) - UNDO_REACH;

const kept = new WeakMap();

/**
 * The log as far back as Undo reaches, oldest first, without what each change says. Rows are only ever added, so they
 * are read once and then only the new ones. One that has been removed since is noticed when its entry is read.
 */
function recentRows(db) {
  const from = reachOf(db);
  let rows = kept.get(db) ?? [];
  if (rows.length > 0 && rows.at(-1).rev_id > from + UNDO_REACH) rows = [];
  const added = db
    .prepare(
      `SELECT rev_id, tx_id, table_name, record_id, recorded_at, actor_kind, actor_id,
              CASE WHEN table_name = '${STEPS}' THEN diff_json END AS diff_json
       FROM revisions WHERE rev_id > ? AND tx_id NOT LIKE '${LINKED}%' AND NOT ${isPartOfRow('tx_id')} AND table_name NOT IN ('clashes', 'reviews', 'challenges', 'exports', 'workflow', 'settings')
         AND NOT (table_name = 'datasets' AND op = 'batch' AND COALESCE(json_extract(diff_json, '$.still'), 0) = 1)
       ORDER BY rev_id ASC`,
    )
    .all(Math.max(from, rows.at(-1)?.rev_id ?? 0));
  const all = [...rows, ...added];
  rows = all.length > UNDO_REACH ? all.filter((r) => r.rev_id > from) : all;
  kept.set(db, rows);
  return rows;
}

/**
 * What one device can undo and redo, oldest first. A step holds the entries that are in force: its own, or the ones
 * that redoing it wrote. A change that was undone on another device, or by the user for an assistant, is not here.
 */
export function stacksOf(db, { actorKind, actorId }) {
  const undo = new Map();
  const redo = new Map();
  const mine = new Set();
  const rows = recentRows(db);
  const part = partsOf(rows);
  for (const row of rows) {
    const own = row.actor_kind === actorKind && row.actor_id === actorId;
    if (row.table_name !== STEPS) {
      if (!own || part.has(row.tx_id)) continue;
      mine.add(row.tx_id);
      // Last in the list, because that is where its newest row is.
      undo.delete(row.tx_id);
      undo.set(row.tx_id, [row.tx_id]);
      redo.clear();
      continue;
    }
    const { kind, entries } = readSteps(row);
    const target = row.record_id;
    if (kind === 'skip' && !own) continue;
    undo.delete(target);
    redo.delete(target);
    if (kind === 'undo' && own) redo.set(target, entries);
    if (kind === 'redo' && (own || (actorKind === 'human' && mine.has(target)))) undo.set(target, entries);
  }
  return { undo: [...undo].map(asStep), redo: [...redo].map(asStep) };
}

/** The entries that an undo or a redo wrote. They belong to that step, so they are not steps of their own. */
const partsOf = (rows) => new Set(rows.filter((r) => r.table_name === STEPS).flatMap((r) => readSteps(r).entries));

const asStep = ([step, entries]) => ({ step, entries });

/** The latest changes by anyone, newest first, and whether each has been undone. */
export function recentEntries(db) {
  const found = new Map();
  const undone = new Set();
  const rows = recentRows(db).filter((r) => ['human', 'ai'].includes(r.actor_kind));
  const part = partsOf(rows);
  for (const row of rows) {
    if (row.table_name === STEPS) {
      const { kind } = readSteps(row);
      if (kind === 'undo') undone.add(row.record_id);
      if (kind === 'redo') undone.delete(row.record_id);
      continue;
    }
    const { recorded_at: at, actor_kind: by, actor_id: from } = row;
    found.delete(row.tx_id);
    found.set(row.tx_id, { step: row.tx_id, at, by, from });
  }
  const list = [...found.values()].filter((one) => !part.has(one.step));
  return list.reverse().map((one) => ({ ...one, undone: undone.has(one.step) }));
}
