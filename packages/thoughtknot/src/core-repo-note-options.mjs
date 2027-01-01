// The settings of a note itself, such as its sort and its zoom (#3447). A note has one row of them. Two windows can each
// make the first setting, and then both are kept in that row.
import { assertCanHoldView } from './core-constraints.mjs';
import { computeFieldDiffs } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { isUserView, onlyOneOf } from './user-views.mjs';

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

const isGroup = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Settings that are kept by name, such as a zoom for each kind of screen, are put together. A list is replaced. */
const joined = (had, more) =>
  Object.fromEntries(
    Object.entries({ ...had, ...more }).map(([key, value]) => [
      key,
      isGroup(had[key]) && isGroup(more[key]) ? { ...had[key], ...more[key] } : value,
    ]),
  );

function readDeltas(raw) {
  try {
    const deltas = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (isGroup(deltas)) return deltas;
  } catch {
    // Said below.
  }
  throw new Refusal('schema', 'deltas_json is not valid.');
}

/** Adds settings to the row of a note, inside an open transaction. What it has under another name stays. */
function addOptions(db, ctx, row, more, name) {
  const next = {
    name: name ?? row.name,
    deltas_json: JSON.stringify(joined(JSON.parse(row.deltas_json || '{}'), readDeltas(more))),
    // An assistant can have made it for a while only. What the user sets stays.
    ...{ persistence: 'saved', bin_state: 'open', closed_at: null, expires_at: null },
  };
  db.prepare(
    `UPDATE view_overrides SET name = @name, deltas_json = @deltas_json, persistence = @persistence, bin_state = @bin_state,
       closed_at = @closed_at, expires_at = @expires_at, updated_at = @now, rev = rev + 1 WHERE id = @id`,
  ).run({ ...next, now: ctx.now, id: row.id });
  const after = db.prepare('SELECT * FROM view_overrides WHERE id = ?').get(row.id);
  logRevision(db, {
    ...{ txId: ctx.txId, tableName: 'view_overrides', recordId: row.id, recordRev: after.rev, op: 'update' },
    ...{ recordedAt: ctx.now, source: ctx.source, actorKind: ctx.actorKind, actorId: ctx.actorId },
    diff: computeFieldDiffs(row, after, Object.keys(next)),
  });
  return after;
}

/**
 * The row of a note with these new options in it, or null when it has none yet. Only for the user, who can have made the
 * first setting in another window meanwhile. An assistant is told to change the row that is there.
 */
export function joinOptions(db, ctx, { target_container_id: noteId, deltas_json: deltas, name }, owner) {
  const given = isUserView(owner) ? readDeltas(deltas) : null;
  const own = () => (owner === NOTE_OPTIONS ? optionsRow(db, noteId) : onlyOneOf(db, noteId, owner, given));
  const row = ctx.actorKind === 'human' ? own() : null;
  // The name of a first tab is the user's. The options of a note have none that anyone sees.
  if (row) return addOptions(db, ctx, row, deltas, owner === NOTE_OPTIONS ? undefined : name);
  assertCanHoldView(db, noteId, owner, given);
  return null;
}
