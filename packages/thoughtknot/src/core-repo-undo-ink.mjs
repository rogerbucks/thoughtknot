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

/**
 * A line that was cut has parts, named after it. When one of them was cut again since, the line can't be whole again
 * first, or the newer parts would lie on top of it.
 */
export function needsNoLaterCut(db, revision, made) {
  const lines = new Set(made.filter((id) => id.includes('~')).map((id) => id.split('~')[0]));
  if (lines.size === 0) return;
  const later = db
    .prepare(
      `SELECT diff_json FROM revisions WHERE table_name = 'ink_strokes' AND op = 'batch' AND record_id = ? AND rev_id > ?`,
    )
    .all(revision.record_id, revision.rev_id)
    .flatMap((r) => JSON.parse(r.diff_json).stroke_ids);
  const line = db.prepare('SELECT 1 FROM ink_strokes WHERE stroke_id = ? AND deleted_at IS NULL');
  const isLive = (id) => Boolean(line.get(id));
  if (later.some((id) => lines.has(id.split('~')[0]) && isLive(id))) {
    throw new CannotUndo('This line was cut again since. Undo that first.');
  }
}

/** The points of a line and how far they reach. They only mean something together. */
export const PATH = ['path_json', 'min_x', 'min_y', 'max_x', 'max_y'];

/** Takes the points of a line back as one thing, and asks one question about them if it was moved again since. */
export function takeBackPath(row, diff, clashes) {
  const path = diff.filter((d) => PATH.includes(d.path.slice(1)));
  if (path.length === 0) return {};
  const isSame = (name, value) => sameColumn(name, value, row[name]);
  if (path.every((d) => isSame(d.path.slice(1), d.before))) return {};
  const wasMoved = !path.every((d) => isSame(d.path.slice(1), d.after));
  if (wasMoved) clashes.push({ path: 'line', was: 'Where it was', now: 'Moved again since' });
  // How far the earlier points reach is not in this change when only some of it was different, so it is worked out.
  const points = path.find((d) => d.path === '/path_json')?.before ?? row.path_json;
  const [xs, ys] = [0, 1].map((n) => JSON.parse(points).map((at) => at[n]));
  const [least, most] = [Math.min, Math.max].map((fn) => (list) => list.reduce((a, b) => fn(a, b)));
  return { path_json: points, min_x: least(xs), min_y: least(ys), max_x: most(xs), max_y: most(ys) };
}
