// The app keeps a full copy of an item for each version of it, in entries of kind `journal` (#3359). They hold the item's
// words, so they go to the bin with the item and come back with it. That keeps every reader away from them at once.

/** The live version entries of one item. A `journal` entry names its item by the id the app uses, and by its collection. */
export function versionsOf(db, node) {
  if (node.kind === 'journal') return [];
  const props = JSON.parse(node.properties_json || '{}');
  const ids = [...new Set([node.id, props._legacy_id].filter(Boolean).map(String))];
  const names = [...new Set([props._legacy_collection, props._mission_store, node.kind].filter(Boolean).map(String))];
  const oneOf = (list) => list.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT * FROM nodes WHERE kind = 'journal' AND deleted_at IS NULL
         AND json_extract(content_json, '$.recordId') IN (${oneOf(ids)})
         AND json_extract(content_json, '$.collection') IN (${oneOf(names)})`,
    )
    .all(...ids, ...names);
}
