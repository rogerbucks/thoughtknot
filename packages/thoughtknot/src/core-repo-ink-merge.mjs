// Merging shapes (#3495). The lines that go in are taken off as the eraser does it, and what was made from them comes in
// their place, in one step that Undo takes back. The screen works out the shapes. Here they only get the look, the place
// and the parts on the timeline of the line that they are like.
import crypto from 'node:crypto';
import { framesOn } from './core-repo-ink-frames.mjs';
import { frontsOf } from './core-repo-ink-fronts.mjs';
import { penOf } from '../web/ink-pens.js';
import { Refusal, isPlainObject } from './schema.mjs';

/** What the id of a merged line starts with. Undo knows such a change by it. */
export const MERGED = 'merged-';
const MOST_MADE = 200;

/**
 * Reads what was made, before its lines go. Each of `merge` has the line that it is `like`, one of those without `parts`
 * left, its `path` with `ref_w` and `ref_h`, and a `pen` when that is another one. One with a `place` becomes a drawing
 * of its own, and the first one never does. Gives null for any other change.
 */
export function readMerge(db, joined, drawing, { merge, lines }, { boundsOf, measureOf }) {
  if (merge === undefined) return null;
  const isMade = (one, i) =>
    isPlainObject(one) &&
    lines.some(({ id, parts }) => id === one.like && parts?.length === 0) &&
    (one.place === undefined || (i > 0 && isPlainObject(one.place)));
  if (!Array.isArray(merge) || merge.length === 0 || merge.length > MOST_MADE || !merge.every(isMade)) {
    throw new Refusal('schema', `merge must have 1 to ${MOST_MADE} shapes, each like a line that goes.`);
  }
  if (framesOn(db, drawing).size > 0) {
    throw new Refusal('conflict', 'This drawing has frames, so its shapes can’t be merged.');
  }
  const node = joined.getNode(drawing);
  const read = db.prepare('SELECT * FROM ink_strokes WHERE stroke_id = ? AND ink_node_id = ? AND deleted_at IS NULL');
  return merge.map(({ like, path, ref_w, ref_h, pen, place }) => {
    const line = read.get(like, drawing);
    if (!line) throw new Refusal('conflict', 'This drawing was changed since.');
    const { rev: _rev, created_at: _at, deleted_at: _gone, ...same } = line;
    const row = { ...same, ...boundsOf(path), ...measureOf({ ref_w, ref_h }), stroke_id: `${MERGED}${crypto.randomUUID()}` }; // prettier-ignore
    return { like, row, place, pen: pen ?? penOf(node.properties_json, like), front: frontsOf(node, [like])[like] };
  });
}

/** Puts them in the drawing. `made`, `pens` and `fronts` are what is kept for the lines of this change, and get these too. */
export function addMerged(joined, ctx, all, { made, pens, fronts }) {
  joined.createInkStrokes(all.map(({ row }) => row), ctx); // prettier-ignore
  for (const { like, row, pen, front } of all) {
    made[like] = [...(made[like] ?? []), row.stroke_id];
    pens[row.stroke_id] = pen;
    if (front !== undefined) fronts[row.stroke_id] = front;
  }
}

/** The row that says that shapes were merged, if there is one among these. */
export const mergedIn = (rows) =>
  rows.find(({ table_name: table, op, diff_json: diff }) => table === 'ink_strokes' && op === 'batch' && diff.includes(`"${MERGED}`)); // prettier-ignore
