// Keeps the first version of each line that is tidied, beside its drawing (#3400). Each is in a row of its own: the
// properties of a drawing are read by the search, and thousands of numbers would fill that, and one row for all lines
// would go into the change log as a whole each time that one line changes. No database update.
import { firstNow, pointsOf, readFirst } from '../web/ink-first.js';
import { DRAWING_OWNER } from './core-constraints.mjs';
import { createViewOverrideRecord } from './core-repo-entities.mjs';
import { softDeleteViewOverride, updateViewOverride } from './core-repo-crud.mjs';

const WITH_INK = { isWithInk: true };
/** A thousandth of a pixel is enough, and takes less than half the room. */
const lineOf = (row) => ({
  points: pointsOf(row).map((p) => p.map((n) => Math.round(n * 1000) / 1000)),
  width: row.width,
});

/** The row of a line. Its name is the id of the line. */
const rowOf = (db, drawing, line) =>
  db
    .prepare(
      'SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND name = ? AND deleted_at IS NULL',
    )
    .get(drawing, DRAWING_OWNER, line);

function write(joined, drawing, line, both, ctx) {
  const row = { target_container_id: drawing, owner_id: DRAWING_OWNER, name: line, persistence: 'saved' };
  const deltas_json = JSON.stringify({ v: 1, ...both });
  createViewOverrideRecord(joined.studioDb, { ...row, deltas_json }, joined._ctx(ctx), WITH_INK);
}

/**
 * What was `tidied` keeps its first version, and what was put `back` or `cut` lets go of it: those are `gone`. `was` has
 * the lines as they were before this change, by id.
 */
export function keepFirsts(joined, db, drawing, { was, tidied, gone }, ctx) {
  for (const id of gone) {
    const row = rowOf(db, drawing, id);
    if (row) softDeleteViewOverride(joined.studioDb, row.id, ctx, WITH_INK);
  }
  const read = db.prepare('SELECT * FROM ink_strokes WHERE stroke_id = ?');
  for (const id of tidied) {
    const before = lineOf(was.get(id));
    const row = rowOf(db, drawing, id);
    const had = readFirst(row);
    const fits = had && had.tidied.points.length === before.points.length;
    const both = { first: fits ? firstNow(had, before) : before, tidied: lineOf(read.get(id)) };
    if (!row) write(joined, drawing, id, both, ctx);
    else {
      const deltas_json = JSON.stringify({ v: 1, ...both });
      updateViewOverride(joined.studioDb, row.id, row.rev, { deltas_json }, ctx, WITH_INK);
    }
  }
}

/** Lines that go to another drawing take their first versions along. */
export function moveFirsts(joined, db, { from, to, ids }, ctx) {
  for (const id of ids) {
    const row = rowOf(db, from, id);
    const both = readFirst(row);
    if (!row) continue;
    softDeleteViewOverride(joined.studioDb, row.id, ctx, WITH_INK);
    if (both) write(joined, to, id, both, ctx);
  }
}
