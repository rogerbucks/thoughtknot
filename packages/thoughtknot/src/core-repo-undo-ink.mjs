/** What Undo has to know about drawings: their lines, the parts of a line that was cut, and the words they are on. */

import { LINK_FIELD, ROW_LINK } from '../web/row-links.js';
import { DRAWING_OWNER } from './core-constraints.mjs';
import { sameColumn } from './checked-records.mjs';

/** Stops the undoing, and everything it did so far is taken back. The message is shown to the user. */
export class CannotUndo extends Error {}

/** Whether a row only keeps the place of a link (#3506). The user put nothing on the note with it. */
export const isSpot = (row) => Boolean(JSON.parse(row?.locator_json || '{}').spot);

/** The drawing that a row in `spans` belongs to, or nothing when it is a highlight. */
export const drawingOf = (row) => JSON.parse(row?.locator_json || '{}').ink?.drawing;

/** A drawing is on one place in a note. */
export function needsOnePlace(db, row) {
  const drawing = drawingOf(row);
  const other = db.prepare(`SELECT 1 FROM spans WHERE deleted_at IS NULL AND json_valid(locator_json)
    AND json_extract(locator_json, '$.ink.drawing') = ?`);
  if (drawing && other.get(drawing)) throw new CannotUndo('This drawing is on other words now.');
}

/**
 * A drawing that was moved again since would be in both places. One that was on two notes all along still can be, and so
 * can the link that this same change made, because Undo takes that away.
 */
export function needsNoLaterMove(db, { from_id: drawing, id }, entry, undoing) {
  const other = db.prepare(`SELECT 1 FROM edges e JOIN nodes n ON n.id = e.from_id
    WHERE e.from_id = ? AND e.id <> ? AND e.kind = 'annotates' AND n.kind = 'ink' AND e.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM revisions WHERE table_name = 'edges' AND record_id = e.id AND tx_id = ?)
      AND EXISTS (SELECT 1 FROM revisions WHERE table_name = 'edges' AND record_id = e.id AND rev_id > ?
        AND tx_id <> ? AND (op = 'insert' OR instr(diff_json, '"/deleted_at"') > 0))`);
  if (other.get(drawing, id, entry.tx_id, entry.rev_id, undoing)) {
    throw new CannotUndo('This drawing was moved again since. Undo that first.');
  }
}

const lineOf = (id) => id.split('~')[0];
const LOG = "SELECT rev_id, tx_id, op, record_id, diff_json FROM revisions WHERE table_name = 'ink_strokes'";
const listOf = (revision) => [JSON.parse(revision.diff_json)].flat();

/** When a part of a line came and went, and from which lines it was cut. */
function pastOf(db, { id }) {
  // The drawing that it was made in can be another one than it is in now.
  const log = db.prepare(`${LOG} AND (record_id = ? OR (op = 'batch' AND instr(diff_json, ?) > 0)) ORDER BY rev_id`);
  const events = [];
  let from = [];
  for (const revision of log.all(id, JSON.stringify(id))) {
    if (revision.op === 'batch') {
      if (!JSON.parse(revision.diff_json).stroke_ids.includes(id)) continue;
      events.push({ at: revision.rev_id, isThere: true });
      const cuts = db.prepare(`${LOG} AND op = 'update' AND tx_id = ?`).all(revision.tx_id);
      from = cuts.filter((cut) => listOf(cut).some((d) => d.path === '/path_json')).map((cut) => cut.record_id);
    } else {
      const gone = listOf(revision).find((d) => d.path === '/deleted_at');
      if (gone) events.push({ at: revision.rev_id, isThere: gone.after === null });
    }
  }
  return {
    from: from.filter((one) => lineOf(one) === lineOf(id)),
    wasThere: (at) => events.findLast((one) => one.at <= at)?.isThere,
  };
}

/**
 * A line that was cut has parts, named after it. It can't get back the points it had before a cut while a part from
 * that cut is there, or the part would lie on top of it. A part that was there at the time, or that comes from another
 * part, is no problem.
 */
function needsNoLaterCut(db, { tx_id: tx, record_id: record }) {
  // Also those that are in another drawing now, because what is there would be there twice.
  const line = lineOf(record);
  const parts = db
    .prepare('SELECT stroke_id AS id FROM ink_strokes WHERE deleted_at IS NULL AND stroke_id > ? AND stroke_id < ?')
    .all(`${line}~`, `${line}~~`)
    .filter(({ id }) => id !== record);
  if (parts.length === 0) return;
  const past = new Map();
  const read = (id) => {
    if (!past.has(id)) past.set(id, pastOf(db, { id }));
    return past.get(id);
  };
  const isFrom = (id, seen = new Set()) =>
    !seen.has(id) && read(id).from.some((one) => one === record || isFrom(one, seen.add(id)));
  const { first, last } = db
    .prepare('SELECT MIN(rev_id) AS first, MAX(rev_id) AS last FROM revisions WHERE tx_id = ?')
    .get(tx);
  const isLater = ({ id }) => !read(id).wasThere(first - 1) && !read(id).wasThere(last) && isFrom(id);
  if (parts.some(isLater)) throw new CannotUndo('This line was cut again since. Undo that first.');
}

/** The size of what a line is drawn on. Its points are a part of that. */
const MEASURE = ['ref_w', 'ref_h'];
/** The points of a line and how far they reach. They only mean something together. */
export const PATH = ['path_json', 'min_x', 'min_y', 'max_x', 'max_y', ...MEASURE];

/** Takes the points of a line back as one thing, and asks one question about them if it was moved again since. */
export function takeBackPath(db, revision, row, diff, clashes) {
  const path = diff.filter((d) => PATH.includes(d.path.slice(1)));
  if (path.length === 0) return {};
  const isSame = (name, value) => sameColumn(name, value, row[name]);
  if (path.every((d) => isSame(d.path.slice(1), d.before))) return {};
  needsNoLaterCut(db, revision);
  const wasMoved = !path.every((d) => isSame(d.path.slice(1), d.after));
  if (wasMoved) clashes.push({ path: 'line', was: 'Where it was', now: 'Moved again since' });
  // How far the earlier points reach is not in this change when only some of it was different, so it is worked out.
  const points = path.find((d) => d.path === '/path_json')?.before ?? row.path_json;
  const [xs, ys] = [0, 1].map((n) => JSON.parse(points).map((at) => at[n]));
  const [least, most] = [Math.min, Math.max].map((fn) => (list) => list.reduce((a, b) => fn(a, b)));
  const measure = MEASURE.map((name) => [name, path.find((d) => d.path === `/${name}`)]).filter(([, d]) => d);
  return {
    ...Object.fromEntries(measure.map(([name, d]) => [name, d.before])),
    path_json: points,
    min_x: least(xs),
    min_y: least(ys),
    max_x: most(xs),
    max_y: most(ys),
  };
}

const isEffect = ({ table_name: table, op }) => table === 'timeline_cues' && op === 'update';
/** The rows of a change, the last one first. An effect needs its line in the drawing that it names, so lines come first. */
export function linesFirst(revisions) {
  const rows = [...revisions].reverse();
  return [...rows.filter((r) => !isEffect(r)), ...rows.filter(isEffect)];
}

/** The rows of lines, and of their effects, that were given to a drawing which the same change made. */
export function givenTo(db, made, rows) {
  const line = db.prepare('SELECT ink_node_id AS drawing FROM ink_strokes WHERE stroke_id = ?');
  const effect = db.prepare('SELECT target_node_id AS drawing FROM timeline_cues WHERE id = ?');
  const on = { ink_strokes: line, timeline_cues: effect };
  return rows.filter(
    ({ table_name: table, record_id: id, op }) => op === 'update' && made.has(on[table]?.get(id)?.drawing),
  );
}

/** What a row is to the user, for saying what was added to an item. The app adds the altitude links by itself. */
export function addedAs(table, row, id) {
  // Those to a table are counted with what else came to point to it.
  if (row.kind === LINK_FIELD || (row.kind === ROW_LINK && row.to_id === id)) return null;
  if (row.owner_id === DRAWING_OWNER) return null;
  // The link to a drawing says that there is one, and the words it is on are a part of it.
  if (row.kind === 'at_altitude' || (table === 'spans' && drawingOf(row))) return null;
  if (table === 'nodes') return 'a comment';
  if (table === 'edges') return row.kind === 'annotates' ? 'a drawing' : 'a link';
  if (table === 'placements') return row.parent_id === id ? 'an item inside it' : 'a place in another note';
  return { spans: 'a highlight', view_overrides: 'a saved view', ink_strokes: 'a line' }[table] ?? 'a timeline';
}

/** Stops an assistant from taking back what someone else has changed since. */
export function refuseOthers(db, ctx, table, id, after) {
  if (ctx.actorKind === 'human') return;
  const byOthers = db.prepare(
    `SELECT 1 FROM revisions WHERE table_name = ? AND record_id = ? AND rev_id > ?
      AND NOT (actor_kind = ? AND actor_id IS ?) LIMIT 1`,
  );
  if (byOthers.get(table, id, after, ctx.actorKind, ctx.actorId)) {
    throw new CannotUndo('Someone else has changed it since.');
  }
}
