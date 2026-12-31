// The settings of a note itself, such as its sort and its zoom (#3447). A note has one row of them. Two windows can each
// make the first setting, and then both are kept in that row.
import { computeFieldDiffs } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';

/** Whose options of a note the app keeps, as in `web/note-options.js`. */
export const NOTE_OPTIONS = 'app:options';

/** The row that a note has already. An older app could make two, and the screen goes by the latest. */
const optionsRow = (db, noteId) =>
  db
    .prepare(
      `SELECT * FROM view_overrides WHERE target_container_id = ? AND owner_id = ? AND deleted_at IS NULL
       ORDER BY updated_at DESC, id ASC LIMIT 1`,
    )
    .get(noteId, NOTE_OPTIONS);

/** Adds settings to the row of a note, inside an open transaction. What it has under another name stays. */
function addOptions(db, ctx, row, more) {
  const added = typeof more === 'string' ? JSON.parse(more) : more;
  const deltas = JSON.stringify({ ...JSON.parse(row.deltas_json || '{}'), ...added });
  db.prepare('UPDATE view_overrides SET deltas_json = ?, updated_at = ?, rev = rev + 1 WHERE id = ?').run(
    deltas,
    ctx.now,
    row.id,
  );
  const after = db.prepare('SELECT * FROM view_overrides WHERE id = ?').get(row.id);
  logRevision(db, {
    ...{ txId: ctx.txId, tableName: 'view_overrides', recordId: row.id, recordRev: after.rev, op: 'update' },
    ...{ recordedAt: ctx.now, source: ctx.source, actorKind: ctx.actorKind, actorId: ctx.actorId },
    diff: computeFieldDiffs(row, after, ['deltas_json']),
  });
  return after;
}

/**
 * The row of a note with these new options in it, or null when it has none yet. Only for the user, who can have made the
 * first setting in another window meanwhile. An assistant is told to change the row that is there.
 */
export function joinOptions(db, ctx, { target_container_id: noteId, owner_id: owner, deltas_json: deltas }) {
  if (owner !== NOTE_OPTIONS || ctx.actorKind !== 'human') return null;
  const row = optionsRow(db, noteId);
  return row ? addOptions(db, ctx, row, deltas) : null;
}
