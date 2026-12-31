// The records that have a place in the words of a note: comments (#3453), and the Now records of to-dos (#3452). Each
// place is kept in the same way as a highlight.
import { createSpanRecord } from './core-repo-entities.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { LIVE_MARKS, change, findMark, markOf, partsOf, placeIn } from './core-repo-marks.mjs';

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

/**
 * After a tick, which moves no letter: every place in the note stays where it was, and what is kept of the words around
 * it is made new. If not, it could be lost at the next change, or be found at a to-do with the same words.
 */
export function keepPlaces(db, { before, after }, privacyTier, ctx) {
  const rows = db.prepare(`${LIVE_MARKS} AND node_id = ?`).all(after.id);
  if (rows.length === 0) return;
  const [was, now] = [before, after].map((node) => partsOf(node, privacyTier));
  for (const row of rows) {
    const mark = markOf(row);
    const place = findMark(mark, was);
    if (!place) continue;
    const words = now.get(place.part).slice(place.start, place.end);
    const locator = placeIn(now, { ...place, words, color: mark.color, box: mark.box }, mark);
    if (locator !== canonicalJson(JSON.parse(row.locator_json)))
      change(db, ctx, row, { locator_json: locator }, 'update');
  }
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
