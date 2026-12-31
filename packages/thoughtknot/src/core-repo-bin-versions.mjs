// The app keeps a full copy of an item for each version of it, in entries of kind `journal` (#3359). They hold the item's
// words, so they go to the bin with the item and come back with it. That keeps every reader away from them at once.

/** The ids and collections that a version of this item can be kept under. */
export function namesOf(node) {
  const props = JSON.parse(node.properties_json || '{}');
  const ids = [...new Set([node.id, props._legacy_id].filter(Boolean).map(String))];
  // An assistant that proposes a note that holds others records it under this name, whatever kind it is.
  const holder = node.role === 'container' && 'containers';
  const kinds = [props._legacy_collection, props._mission_store, node.kind, holder];
  const names = [...new Set(kinds.filter(Boolean).map(String))];
  return { ids, names };
}

/** The live version entries of one item. A `journal` entry names its item by the id the app uses, and by its collection. */
export function versionsOf(db, node) {
  if (node.kind === 'journal') return [];
  const { ids, names } = namesOf(node);
  const oneOf = (list) => list.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT * FROM nodes WHERE kind = 'journal' AND deleted_at IS NULL
         AND json_extract(content_json, '$.recordId') IN (${oneOf(ids)})
         AND json_extract(content_json, '$.collection') IN (${oneOf(names)})`,
    )
    .all(...ids, ...names);
}

/** The live comments on an item, and the replies to a comment (#3453). They go with it, and come back with it. */
export function commentsOn(db, node) {
  const { ids } = namesOf(node);
  const some = ids.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT * FROM nodes WHERE kind = 'comments' AND deleted_at IS NULL AND id <> ?
         AND (json_extract(content_json, '$.itemId') IN (${some}) OR json_extract(content_json, '$.reply_to') IN (${some}))`,
    )
    .all(node.id, ...ids, ...ids);
}

/** The same for many items: reads the live version entries once, and returns a look-up. */
export function versionFinder(db) {
  const byItem = new Map();
  const all = db.prepare("SELECT * FROM nodes WHERE kind = 'journal' AND deleted_at IS NULL");
  for (const entry of all.iterate()) {
    const { recordId, collection } = JSON.parse(entry.content_json);
    const key = `${collection}/${recordId}`;
    byItem.set(key, [...(byItem.get(key) ?? []), entry]);
  }
  return (node) => {
    if (node.kind === 'journal') return [];
    const { ids, names } = namesOf(node);
    return ids.flatMap((id) => names.flatMap((name) => byItem.get(`${name}/${id}`) ?? []));
  };
}
