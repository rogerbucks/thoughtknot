// The notes that the user worked on last, for the Dashboard (#3754). A line of a note is an item of its own, and can have
// lines of its own, so a change to any of them, or taking one away, is a change to the note that they are all in.

const AREAS = new Set(['topics', 'grouping']);
const WORDS = new Set(['note', 'text', 'items']);
/** What can be a note of its own. A titled group is only ever a part, and a topic is where notes are. */
const canBeNote = ({ role, kind }) =>
  role === 'container' ? kind !== 'section' : role === 'element' && WORDS.has(kind);

/** Gives the notes that something is in at the end, also when it is in several. One that is in no other is itself. */
function climber(db) {
  const read = db.prepare(
    `SELECT id, title, role, COALESCE(json_extract(properties_json, '$._legacy_collection'), kind) AS kind
     FROM nodes WHERE id = ? AND deleted_at IS NULL`,
  );
  const above = db.prepare('SELECT parent_id FROM placements WHERE child_id = ? AND deleted_at IS NULL').pluck();
  const known = new Map();
  return function notesOf(id) {
    if (known.has(id)) return known.get(id);
    // Two notes can be in each other. The second time round there is nothing more to find.
    known.set(id, []);
    const node = read.get(id);
    if (!node || AREAS.has(node.kind)) return [];
    const found = [...new Set(above.all(id).flatMap(notesOf))];
    if (found.length === 0 && canBeNote(node)) found.push(node);
    known.set(id, found);
    return found;
  };
}

/** Their ids and titles, and when they changed, newest first. */
export function latestNotes(db, limit) {
  const notesOf = climber(db);
  const changes = db.prepare(
    `SELECT id, updated_at AS at FROM nodes WHERE deleted_at IS NULL
     UNION ALL SELECT parent_id, deleted_at FROM placements WHERE deleted_at IS NOT NULL
     ORDER BY at DESC`,
  );
  const latest = new Map();
  for (const { id, at } of changes.iterate()) {
    for (const note of notesOf(id))
      if (!latest.has(note.id)) latest.set(note.id, { id: note.id, title: note.title, changed_at: at });
    if (latest.size >= limit) break;
  }
  return [...latest.values()].slice(0, limit);
}
