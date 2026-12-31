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

/**
 * The live versions of an item and the comments on it. For many items that go together they are read once, and only the ids,
 * because one that goes can be on two of them.
 */
export function onItemFinder(db) {
  const versions = versionFinder(db);
  const comments = new Map();
  const all = db.prepare(
    `SELECT id, json_extract(content_json, '$.itemId') AS item, json_extract(content_json, '$.reply_to') AS answers
     FROM nodes WHERE kind = 'comments' AND deleted_at IS NULL`,
  );
  for (const { id, item, answers } of all.iterate()) {
    for (const one of new Set([item, answers])) {
      if (typeof one !== 'string') continue;
      if (!comments.has(one)) comments.set(one, []);
      comments.get(one).push(id);
    }
  }
  const live = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL');
  return (node) => {
    const said = namesOf(node).ids.flatMap((id) => comments.get(id) ?? []);
    const ids = new Set([...versions(node).map(({ id }) => id), ...said.filter((id) => id !== node.id)]);
    return [...ids].map((id) => live.get(id)).filter(Boolean);
  };
}

export const onItem = (db, node) => [...versionsOf(db, node), ...commentsOn(db, node)];

/** Drawings made on this note alone. One that is also on, or in, another note stays. */
export function drawingsOnlyOn(db, id) {
  return db
    .prepare(
      `SELECT DISTINCT n.* FROM edges e JOIN nodes n ON n.id = e.from_id
       WHERE e.to_id = ? AND e.kind = 'annotates' AND e.deleted_at IS NULL AND n.kind = 'ink' AND n.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM edges o WHERE o.from_id = n.id AND o.kind = 'annotates'
                         AND o.to_id <> e.to_id AND o.deleted_at IS NULL)
         AND NOT EXISTS (SELECT 1 FROM placements p WHERE p.child_id = n.id AND p.parent_id <> e.to_id
                         AND p.deleted_at IS NULL)`,
    )
    .all(id);
}
