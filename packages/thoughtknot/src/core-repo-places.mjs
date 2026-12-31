// The records that have a place in the words of a note: comments (#3453), and the Now records of to-dos (#3452). Each
// place is kept in the same way as a highlight.
import { createSpanRecord } from './core-repo-entities.mjs';
import { LIVE_MARKS, findMark, markOf, partsOf, placeIn } from './core-repo-marks.mjs';

/**
 * The words that a comment is on, also when they are gone from the note. They are read from its place each time and are
 * not kept in the comment, so they are never seen where the words themselves are not: behind a lock, by nobody, and
 * after they were taken out, only by the user.
 */
export function quoteOf({ db, privacyTier }, id, { isUser }) {
  const row = db
    .prepare('SELECT s.*, n.content_json FROM spans s JOIN nodes n ON n.id = s.node_id WHERE s.span_id = ?')
    .get(`on-${id}`);
  if (!row) return null;
  const mark = markOf(row);
  const parts = partsOf(row, privacyTier);
  if (!row.deleted_at && findMark(mark, parts)) return mark.words;
  return isUser && parts.locked.size === 0 ? mark.words : null;
}

/** Keeps the words that a new comment, or the Now record of a to-do, is on. `of` names that record. */
export function placeRecord(joined, node, { place, of }, ctx) {
  const locator = placeIn(partsOf(node, joined.studioDb.privacyTier), place, of);
  const [id] = Object.values(of);
  const row = { span_id: `on-${id}`, node_id: node.id, span_type: 'text_block_range', locator_json: locator };
  createSpanRecord(joined.studioDb, row, ctx);
}

/** The to-dos of a note that have a Now record, with where each one is in the words of the note. */
export function plansIn(db, node, privacyTier) {
  const rows = db
    .prepare(`${LIVE_MARKS} AND node_id = ? AND json_type(locator_json, '$.plan') = 'object'`)
    .all(node.id);
  if (rows.length === 0) return [];
  const parts = partsOf(node, privacyTier);
  return rows.map((row) => ({ id: markOf(row).plan, place: findMark(markOf(row), parts) }));
}

/** The notes that hold the to-do of this Now record. */
export const notesOfPlan = (db, id) =>
  db
    .prepare(`SELECT DISTINCT node_id FROM (${LIVE_MARKS}) WHERE json_extract(locator_json, '$.plan.plan') = ?`)
    .all(id);
