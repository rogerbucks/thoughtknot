// Reads what holds each found item, for the one rule on what search lists (web/whats-listed.js, #3408).
import { PIECE_KINDS, holdersIn, sortOf } from '../web/whats-listed.js';

const MAX_DEPTH = 50;

/** SQL that is true for a row that may be a piece of a note. `sortOf` has the last word. */
export const maybePiece = (n = 'nodes') =>
  `(LOWER(${n}.kind) IN (${PIECE_KINDS.map((kind) => `'${kind}'`).join(',')})
    OR (LOWER(${n}.kind) = 'items' AND LOWER(json_extract(${n}.content_json, '$.kind')) = 'ink'))`;

/**
 * Finds what holds these nodes, up to the nearest notes. `visible` is SQL on `n` with its values: what it leaves out is
 * treated as if it were not there, so that an AI tool is never told about a note it can't see.
 */
export function readHolders(db, found, visible = { sql: '1', params: [] }) {
  const above = db.prepare(
    `SELECT h.child, n.* FROM (
       SELECT child_id AS child, parent_id AS holder FROM placements
       WHERE deleted_at IS NULL AND child_id IN (SELECT value FROM json_each(?))
       UNION
       SELECT from_id, to_id FROM edges
       WHERE deleted_at IS NULL AND kind = 'annotates' AND from_id IN (SELECT value FROM json_each(?))
       UNION
       SELECT id, json_extract(content_json, '$.itemId') FROM nodes
       WHERE kind = 'comments' AND id IN (SELECT value FROM json_each(?))
     ) h JOIN nodes n ON n.id = h.holder
     WHERE n.deleted_at IS NULL AND (${visible.sql})`,
  );
  const nodes = new Map();
  const placements = [];
  const read = new Set();
  let next = found.filter((n) => sortOf(n) !== 'note').map((n) => n.id);
  for (let depth = 0; next.length > 0 && depth < MAX_DEPTH; depth += 1) {
    const ids = JSON.stringify(next);
    for (const id of next) read.add(id);
    next = [];
    for (const { child, ...holder } of above.all(ids, ids, ids, ...visible.params)) {
      placements.push({ parent_id: holder.id, child_id: child });
      nodes.set(holder.id, holder);
      if (sortOf(holder) !== 'note' && !read.has(holder.id)) next.push(holder.id);
    }
    next = [...new Set(next)];
  }
  return holdersIn({ nodes: [...nodes.values()], placements });
}
