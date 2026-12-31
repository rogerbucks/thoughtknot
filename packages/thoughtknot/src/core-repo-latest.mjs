// The notes that the user worked on last, for the Dashboard (#3754). A line of a note is an item of its own, so a note
// counts as changed when an item in it did.

/** What the user made themselves: no topic, no titled group, and no item of another note. */
const IS_NOTE = `n.deleted_at IS NULL
  AND COALESCE(json_extract(n.properties_json, '$._legacy_collection'), n.kind) <> 'topics'
  AND ((n.role = 'container' AND n.kind NOT IN ('grouping', 'section', 'topics'))
    OR (n.role = 'element' AND n.kind = 'items')
    OR (n.role = 'element' AND n.kind = 'note'
      AND NOT EXISTS (SELECT 1 FROM placements p WHERE p.child_id = n.id AND p.deleted_at IS NULL)))`;
const ITEMS_CHANGED = `(SELECT MAX(c.updated_at) FROM placements p JOIN nodes c ON c.id = p.child_id
  WHERE p.parent_id = n.id AND p.deleted_at IS NULL AND c.deleted_at IS NULL)`;

/** Their ids and titles, newest first. */
export const latestNotes = (db, limit) =>
  db
    .prepare(
      `SELECT n.id, n.title, MAX(n.updated_at, COALESCE(${ITEMS_CHANGED}, '')) AS changed_at
       FROM nodes n WHERE ${IS_NOTE} ORDER BY changed_at DESC, n.id ASC LIMIT ?`,
    )
    .all(limit);
