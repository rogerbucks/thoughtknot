// Whether only the user wrote a note, so that it does not wait in Review (#3753). The change log knows. It is said when
// notes are listed and never stored, so no writer can say it of itself.
import { isPlainObject } from './schema.mjs';
import { WRITTEN_BY_USER } from './who-writes.mjs';

/** Whether only the user wrote a note. Like one made in Notes, it does not wait in Review (#3753).
 * One from an older vault came without a log, so nothing tells who wrote it. */
export const OWN_NOTE = `, EXISTS (SELECT 1 FROM revisions r
    WHERE r.table_name = 'nodes' AND r.record_id = nodes.id AND r.op = 'insert' AND ${WRITTEN_BY_USER})
  AND NOT EXISTS (SELECT 1 FROM revisions r
    WHERE r.table_name = 'nodes' AND r.record_id = nodes.id AND NOT ${WRITTEN_BY_USER}) AS is_own_note`;
/** Words that the user took over from a signal, a link or a picture were not written by them. */
const TAKEN_OVER = ['copied_from', 'promoted_from_relation', 'ocr_model'];
export function asOwn(row, given) {
  const record = unsaid(given);
  const isOwn = row.is_own_note === 1 && !TAKEN_OVER.some((key) => record.properties?.[key]);
  return isOwn ? { ...record, is_own_note: true } : record;
}

/** A record without what only the list may say. */
export function unsaid(record) {
  if (!isPlainObject(record) || !('is_own_note' in record)) return record;
  const { is_own_note: _said, ...rest } = record;
  return rest;
}
