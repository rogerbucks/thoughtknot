/** What Undo has to know about drawings: their lines, the parts of a line that was cut, and the words they are on. */

import { sameColumn } from './checked-records.mjs';

/** Stops the undoing, and everything it did so far is taken back. The message is shown to the user. */
export class CannotUndo extends Error {}

/** The drawing that a row in `spans` belongs to, or nothing when it is a highlight. */
export const drawingOf = (row) => JSON.parse(row?.locator_json || '{}').ink?.drawing;

/** A drawing is on one place in a note. */
export function needsOnePlace(db, row) {
  const drawing = drawingOf(row);
  const other = db.prepare(`SELECT 1 FROM spans WHERE deleted_at IS NULL AND json_valid(locator_json)
    AND json_extract(locator_json, '$.ink.drawing') = ?`);
  if (drawing && other.get(drawing)) throw new CannotUndo('This drawing is on other words now.');
}

const lineOf = (id) => id.split('~')[0];

/**
 * A line that was cut has parts, named after it. When it was cut again since, the line can't be whole again first, or
 * the newer parts would lie on top of it. `ids` are the lines that would change.
 */
export function needsNoLaterCut(db, { rev_id: at, tx_id: tx, record_id: record }, ids) {
  const lines = new Set(ids.map(lineOf));
  const live = db
    .prepare(
      `SELECT stroke_id AS id, ink_node_id AS drawing FROM ink_strokes WHERE deleted_at IS NULL AND ink_node_id =
         (SELECT ink_node_id FROM ink_strokes WHERE stroke_id = ?)`,
    )
    .all(ids[0])
    .filter(({ id }) => id.includes('~') && lines.has(lineOf(id)));
  // A part is there since it was made, or since Undo brought it back.
  const since = db.prepare(`SELECT 1 FROM revisions WHERE table_name = 'ink_strokes' AND rev_id > ? AND tx_id <> ? AND (
      (op = 'batch' AND record_id = ? AND EXISTS (SELECT 1 FROM json_each(diff_json, '$.stroke_ids') WHERE value = ?))
      OR (record_id = ? AND EXISTS (SELECT 1 FROM json_each(diff_json) d WHERE d.type = 'object'
        AND json_extract(d.value, '$.path') = '/deleted_at' AND json_extract(d.value, '$.after') IS NULL)))`);
  const isLater = ({ id, drawing }) => id !== record && since.get(at, tx, drawing, id, id);
  if (live.some(isLater)) throw new CannotUndo('This line was cut again since. Undo that first.');
}

/** The points of a line and how far they reach. They only mean something together. */
export const PATH = ['path_json', 'min_x', 'min_y', 'max_x', 'max_y'];

/** Takes the points of a line back as one thing, and asks one question about them if it was moved again since. */
export function takeBackPath(db, revision, row, diff, clashes) {
  const path = diff.filter((d) => PATH.includes(d.path.slice(1)));
  if (path.length === 0) return {};
  const isSame = (name, value) => sameColumn(name, value, row[name]);
  if (path.every((d) => isSame(d.path.slice(1), d.before))) return {};
  needsNoLaterCut(db, revision, [row.stroke_id]);
  const wasMoved = !path.every((d) => isSame(d.path.slice(1), d.after));
  if (wasMoved) clashes.push({ path: 'line', was: 'Where it was', now: 'Moved again since' });
  // How far the earlier points reach is not in this change when only some of it was different, so it is worked out.
  const points = path.find((d) => d.path === '/path_json')?.before ?? row.path_json;
  const [xs, ys] = [0, 1].map((n) => JSON.parse(points).map((at) => at[n]));
  const [least, most] = [Math.min, Math.max].map((fn) => (list) => list.reduce((a, b) => fn(a, b)));
  return { path_json: points, min_x: least(xs), min_y: least(ys), max_x: most(xs), max_y: most(ys) };
}
