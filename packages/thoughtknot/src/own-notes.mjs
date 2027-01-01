// Whether only the user wrote a note, so that it does not wait in Review (#3753). The change log knows. It is said when
// notes are listed and never stored, so no writer can say it of itself.
import { isPlainObject } from './schema.mjs';
import { WRITTEN_BY_USER } from './who-writes.mjs';

/** Whether only the user wrote this one record. One from an older vault came without a log, so nothing tells who did. */
const ownRow = (id) => `EXISTS (SELECT 1 FROM revisions r
    WHERE r.table_name = 'nodes' AND r.record_id = ${id} AND r.op = 'insert' AND ${WRITTEN_BY_USER})
  AND NOT EXISTS (SELECT 1 FROM revisions r
    WHERE r.table_name = 'nodes' AND r.record_id = ${id} AND NOT ${WRITTEN_BY_USER})`;
export const OWN_NOTE = `, ${ownRow('nodes.id')} AS is_own_note`;

/**
 * Whether all that is or was in a note is the user's too. Each line is a record of its own, and an assistant that adds,
 * changes, moves or removes one leaves nothing on the note itself.
 */
export function ownInside(db) {
  let inside = null;
  const movedOut = new Set();
  const lookUp = () => {
    inside = new Map();
    for (const p of db.prepare('SELECT id, parent_id, child_id FROM placements').iterate()) {
      if (!inside.has(p.parent_id)) inside.set(p.parent_id, []);
      inside.get(p.parent_id).push(p);
    }
    // A line that was moved to another note is no longer found by its place. The log still has where it was.
    const moves = db.prepare(`SELECT r.diff_json FROM revisions r WHERE r.table_name = 'placements' AND r.op = 'update'
      AND instr(r.diff_json, '"/parent_id"') > 0 AND NOT ${WRITTEN_BY_USER}`);
    for (const { diff_json } of moves.iterate())
      for (const { path, before } of JSON.parse(diff_json)) if (path === '/parent_id') movedOut.add(before);
  };
  const isPlacedByUser = db
    .prepare(
      `SELECT NOT EXISTS (SELECT 1 FROM revisions r
         WHERE r.table_name = 'placements' AND r.record_id = ? AND NOT ${WRITTEN_BY_USER})`,
    )
    .pluck();
  const isUsers = db.prepare(`SELECT ${ownRow('nodes.id')} FROM nodes WHERE id = ?`).pluck();
  return function isOwnInside(noteId) {
    if (!inside) lookUp();
    const seen = new Set([noteId]);
    for (const id of seen) {
      if (movedOut.has(id)) return false;
      for (const p of inside.get(id) ?? []) {
        if (!isPlacedByUser.get(p.id)) return false;
        if (!seen.has(p.child_id) && !isUsers.get(p.child_id)) return false;
        seen.add(p.child_id);
      }
    }
    return true;
  };
}

/** Words that the user took over from a signal, a link or a picture were not written by them. */
const TAKEN_OVER = ['copied_from', 'promoted_from_relation', 'ocr_model'];
export function asOwn(row, given, isOwnInside) {
  const record = unsaid(given);
  const isOwn = row.is_own_note === 1 && !TAKEN_OVER.some((key) => record.properties?.[key]) && isOwnInside(row.id);
  return isOwn ? { ...record, is_own_note: true } : record;
}

/** A record without what only the list may say. */
export function unsaid(record) {
  if (!isPlainObject(record) || !('is_own_note' in record || 'seen_by_user' in record)) return record;
  const { is_own_note: _said, seen_by_user: _seen, ...rest } = record;
  return rest;
}

/** An assistant's answer without what only the user's own screen may say, wherever a record is in it. */
export function withoutListMarks(value) {
  if (Array.isArray(value)) return value.map(withoutListMarks);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(Object.entries(unsaid(value)).map(([key, one]) => [key, withoutListMarks(one)]));
}
