// The notes that the user worked on last, for the Dashboard (#3754). A line of a note is an item of its own, and can have
// lines of its own, so a change to any of them, or taking one away, is a change to the note that they are all in.

const AREAS = new Set(['topic', 'topics', 'grouping']);
/** Other lists keep records in the same table, such as missions, and those are not notes. */
const NOTES = new Set(['note', 'items', 'text', 'page', 'pages', 'container', 'containers', 'row_note']);
const WORDS = new Set(['note', 'text', 'items']);
/** What can be a note of its own. A titled group is only ever a part, and a topic is where notes are. */
const canBeNote = ({ role, kind }) => (role === 'container' ? NOTES.has(kind) : role === 'element' && WORDS.has(kind));

/** Gives the notes that something is in at the end, also when it is in several. One that is in no other is itself. */
function climber(db) {
  const read = db.prepare(
    `SELECT id, title, role, COALESCE(json_extract(properties_json, '$._legacy_collection'), kind) AS kind,
       json_type(properties_json, '$.loaded') IS NOT NULL AS is_loaded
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
    // A loaded folder holds notes, as a folder does. What came from one file is a note of its own.
    const found = node.is_loaded && canBeNote(node) ? [] : [...new Set(above.all(id).flatMap(notesOf))];
    if (found.length === 0 && canBeNote(node)) found.push(node);
    known.set(id, found);
    return found;
  };
}

/** Their ids and titles, and when they changed, newest first. */
export function latestNotes(db, limit) {
  const notesOf = climber(db);
  // When something was put in a note, or moved in it, is only in the change log.
  const changes = db.prepare(
    `SELECT id, updated_at AS at FROM nodes WHERE deleted_at IS NULL
     UNION ALL SELECT p.parent_id, COALESCE(p.deleted_at, (SELECT r.recorded_at FROM revisions r
       WHERE r.table_name = 'placements' AND r.record_id = p.id ORDER BY r.rev_id DESC LIMIT 1)) FROM placements p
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
