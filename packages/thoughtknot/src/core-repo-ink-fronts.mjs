// Keeps what is in front of what among drawings and their lines (#3401), with the drawing itself. See web/ink-order.js.
import { isDeepStrictEqual } from 'node:util';
import { byPlace, isPlace, placeOfDrawing, readFronts, withFronts } from '../web/ink-order.js';
import { diffOf } from './core-repo-undo-rows.mjs';
import { Refusal } from './schema.mjs';

const objectOf = (raw) => JSON.parse(raw || '{}');

/** Gives a drawing, or some of its lines, another place. Null brings back the one that it had by itself. */
export function keepFronts(joined, db, drawing, { front, fronts = {} }, ctx) {
  const all = [...(front === undefined ? [] : [front]), ...Object.values(fronts)];
  if (all.length === 0) return;
  if (!all.every((n) => n === null || isPlace(n))) throw new Refusal('schema', 'front must be a number, or null.');
  const node = joined.getNode(drawing);
  // Also the ones that were rubbed out, because Undo can bring those back.
  const read = db.prepare('SELECT stroke_id FROM ink_strokes WHERE ink_node_id = ?');
  const ids = read.all(drawing).map((line) => line.stroke_id);
  const was = objectOf(node.properties_json);
  const now = withFronts(was, ids, { front, fronts });
  if (!isDeepStrictEqual(was, now)) joined.updateNode(drawing, node.rev, { properties_json: now }, ctx);
}

/** The places that these lines were given in their drawing. */
export function frontsOf(node, ids) {
  const { fronts } = readFronts(node.properties_json);
  return Object.fromEntries(ids.filter((id) => fronts.has(id)).map((id) => [id, fronts.get(id)]));
}

const LIVE = 'SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC';
const LINK = `SELECT created_at FROM edges WHERE from_id = ? AND kind = 'annotates' AND deleted_at IS NULL
  ORDER BY created_at LIMIT 1`;

/** Where a drawing is between the others now. */
export const placeNow = (db, node) =>
  placeOfDrawing(node.properties_json, db.prepare(LINK).get(node.id)?.created_at ?? node.created_at);

/** The lines of these drawings from the back to the front, before they are joined. */
export function stackOf(db, joined, drawings) {
  const all = drawings.map((id) => joined.getNode(id)).filter(Boolean);
  return byPlace(all, (node) => placeNow(db, node)).flatMap((node) => {
    const { fronts } = readFronts(node.properties_json);
    const lines = db.prepare(LIVE).all(node.id);
    return byPlace(lines, (line) => fronts.get(line.stroke_id) ?? line.seq).map((line) => line.stroke_id);
  });
}

/** Joined lines look just as they did: what was in front still is. */
export function keepStack(joined, db, drawing, stack, ctx) {
  const lines = db.prepare(LIVE).all(drawing);
  const isSame = lines.every((line, i) => line.stroke_id === stack[i]);
  // From after the first number to the last one, so that a new line still comes on top.
  const [low, high] = [lines[0].seq - 1, lines.at(-1).seq];
  const places = stack.map((id, i) => [id, isSame ? null : low + ((high - low) * (i + 1)) / stack.length]);
  keepFronts(joined, db, drawing, { fronts: Object.fromEntries(places) }, ctx);
}

const frontIn = (raw) => {
  const { front, fronts } = objectOf(raw);
  return JSON.stringify([front, fronts]);
};
/** Whether only what is in front was changed. */
export const isFrontChange = (rows) =>
  !rows.some((r) => r.table_name === 'ink_strokes' && diffOf(r)?.some((d) => d.path !== '/rev')) &&
  rows.some(
    (r) =>
      r.table_name === 'nodes' &&
      r.op === 'update' &&
      diffOf(r).some((d) => d.path === '/properties_json' && frontIn(d.before) !== frontIn(d.after)),
  );
