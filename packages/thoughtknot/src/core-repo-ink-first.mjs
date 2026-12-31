// Keeps the first version of each line that is tidied, beside its drawing (#3400). It is in a row of its own, because the
// properties of a drawing are read by the search, and thousands of numbers would fill that. No database update.
import { firstNow, pointsOf, readFirsts } from '../web/ink-first.js';
import { createViewOverrideRecord } from './core-repo-entities.mjs';
import { softDeleteViewOverride, updateViewOverride } from './core-repo-crud.mjs';

/** Whose rows these are. Lists leave them out unless they are asked for. */
export const DRAWING_OWNER = 'app:drawing';

const lineOf = (row) => ({ points: pointsOf(row), width: row.width });

/** Everything else that is in the row, such as from a newer app, stays. */
function othersIn(row) {
  try {
    const { lines: _lines, ...others } = JSON.parse(row?.deltas_json || '{}');
    return others;
  } catch {
    return {};
  }
}

/**
 * What was `tidied` keeps its first version, and what was put `back` or `cut` lets go of it: those are `gone`. `was` has the lines as they
 * were before this change, by id.
 */
export function keepFirsts(joined, db, drawing, { was, tidied, gone }, ctx) {
  const row = db
    .prepare('SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND deleted_at IS NULL')
    .get(drawing, DRAWING_OWNER);
  if (tidied.length === 0 && (!row || gone.length === 0)) return;
  const firsts = readFirsts(row);
  let isSame = tidied.length === 0;
  for (const id of gone) if (firsts.delete(id)) isSame = false;
  const read = db.prepare('SELECT * FROM ink_strokes WHERE stroke_id = ?');
  for (const id of tidied) {
    const before = lineOf(was.get(id));
    const had = firsts.get(id);
    const fits = had && had.tidied.points.length === before.points.length;
    firsts.set(id, { first: fits ? firstNow(had, before) : before, tidied: lineOf(read.get(id)) });
  }
  if (isSame) return;
  const others = othersIn(row);
  if (row && firsts.size === 0 && Object.keys(others).every((key) => key === 'v')) {
    softDeleteViewOverride(joined.studioDb, row.id, ctx);
    return;
  }
  const deltas_json = JSON.stringify({ ...others, v: 1, lines: Object.fromEntries(firsts) });
  if (row) updateViewOverride(joined.studioDb, row.id, row.rev, { deltas_json }, ctx);
  else
    createViewOverrideRecord(
      joined.studioDb,
      { target_container_id: drawing, owner_id: DRAWING_OWNER, persistence: 'saved', deltas_json },
      joined._ctx(ctx),
      { isWithInk: true },
    );
}
