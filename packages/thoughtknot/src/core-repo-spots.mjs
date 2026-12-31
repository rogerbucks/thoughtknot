// Links to an exact spot in the words of a note (#3506). A paragraph has no id, so the place that a link points to is
// kept as a row in `spans`, the way a highlight is, under `spot`. The link holds the id of that row and nothing else.
//
// The row stays as it was made. Where the spot is now is found each time the link is opened, so no other part of the
// app has to keep it up to date, and an edit by anyone can't break it.
import crypto from 'node:crypto';
import { createSpanRecord } from './core-repo-entities.mjs';
import { canonicalJson, nowUtcZ } from './core-repo-helpers.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { findMark, partsOf, placeIn } from './core-repo-marks.mjs';
import { LINKED } from './core-repo-steps.mjs';
import { Refusal } from './schema.mjs';

const ID = /^[\w-]{8,80}$/;
const LIVE = `SELECT s.*, n.content_json FROM spans s JOIN nodes n ON n.id = s.node_id AND n.deleted_at IS NULL
  WHERE s.deleted_at IS NULL AND s.span_type = 'text_block_range' AND json_type(s.locator_json, '$.spot') = 'object'`;
/** How many letters next to the spot have to be the same to know where it was. */
const NEEDED = 8;
/** How much of its words a line has to share to be the same one, and how much more than any other line. */
const ALIKE = 0.5;
const CLEARLY = 0.15;
const FEWEST_WORDS = 4;

const spotOf = (row) => JSON.parse(row.locator_json).spot;
const splitter = new Intl.Segmenter(undefined, { granularity: 'word' });
const wordsOf = (text) =>
  [...splitter.segment(text)].filter((one) => one.isWordLike).map((one) => one.segment.toLowerCase());

function countOf(words) {
  const count = new Map();
  for (const word of words) count.set(word, (count.get(word) ?? 0) + 1);
  return count;
}

/** How much two lines have in common, from 0 to 1. */
function shared(was, now) {
  const left = countOf(was);
  let same = 0;
  for (const word of now) {
    if (!left.get(word)) continue;
    left.set(word, left.get(word) - 1);
    same += 1;
  }
  return (2 * same) / (was.length + now.length || 1);
}

/** Every line with words on it, with its place. */
function* linesOf(parts) {
  for (const [part, text] of parts) {
    let at = 0;
    for (const line of text.split('\n')) {
      const start = at + line.length - line.trimStart().length;
      if (line.trim()) yield { part, start, end: at + line.trimEnd().length, words: line.trim() };
      at += line.length + 1;
    }
  }
}

/** The line that has most of the words, also when it moved. Null when that is not certain. */
function findAlike({ words }, parts) {
  const was = wordsOf(words);
  if (was.length < FEWEST_WORDS) return null;
  const all = [...linesOf(parts)].map((one) => ({ ...one, score: shared(was, wordsOf(one.words)) }));
  const [best, next] = all.sort((a, b) => b.score - a.score);
  if (!best || best.score < ALIKE || (next && best.score - next.score < CLEARLY)) return null;
  return { part: best.part, start: best.start, end: best.end };
}

/** Where some words are when they are there once, trying fewer and fewer of them. `cut` takes the ones to keep. */
function findOnce(text, words, cut) {
  for (let n = words.length; n >= Math.min(NEEDED, words.length) && n > 0; n -= 1) {
    const some = cut(n);
    const at = text.indexOf(some);
    if (at >= 0) return text.indexOf(some, at + 1) < 0 ? { at, end: at + n } : null;
  }
  return null;
}

/** What is now between the words that were before the spot and those that were after it. */
function findBetween({ part, words, before, after }, parts) {
  const text = parts.get(part);
  if (text === undefined) return null;
  const left = before ? findOnce(text, before, (n) => before.slice(-n))?.end : 0;
  const right = after ? findOnce(text, after, (n) => after.slice(0, n))?.at : text.length;
  if (left === undefined && right === undefined) return null;
  const isPair = left !== undefined && right !== undefined && left <= right;
  const isNear = isPair && right - left <= words.length * 4 + 200;
  const now = isNear ? text.slice(left, right) : '';
  if (now.trim()) {
    const start = left + now.length - now.trimStart().length;
    return { state: 'changed', place: { part, start, end: left + now.trimEnd().length } };
  }
  // Nothing took its place, so the line next to it is shown.
  const at = left ?? right;
  const lines = [...linesOf(new Map([[part, text]]))];
  const line = lines.findLast((one) => one.start < at) ?? lines[0];
  return { state: 'gone', place: line ? { part, start: line.start, end: line.end } : null };
}

/** Where the spot is now, and whether its words are the same, `changed` or `gone`. */
export function findSpot(spot, parts) {
  const same = findMark(spot, parts);
  if (same) return { state: 'same', place: same };
  const alike = findAlike(spot, parts);
  if (alike) return { state: 'changed', place: alike };
  return findBetween(spot, parts) ?? { state: 'gone', place: null };
}

/** Whether a line shows something of another note. An assistant may not be told what that is, so it can't link to it. */
function isOnShown(text, start, end) {
  const next = text.indexOf('\n', end);
  return /tk:|\[Shown here: /i.test(text.slice(text.lastIndexOf('\n', start) + 1, next < 0 ? text.length : next));
}

/** Every place where an assistant's words are in a note. */
export function findWords(node, words, privacyTier) {
  const found = [];
  for (const [part, text] of partsOf(node, privacyTier)) {
    for (let start = text.indexOf(words); start >= 0 && found.length < 2; start = text.indexOf(words, start + 1)) {
      const end = start + words.length;
      if (!isOnShown(text, start, end)) found.push({ part, start, end });
    }
  }
  return found;
}

/** Whether a highlight, or a spot that has a link, is on a note. */
export const hasPlace = ({ db }, id, nodeId) =>
  Boolean(
    db
      .prepare(
        `SELECT 1 FROM spans WHERE span_id = ? AND node_id = ? AND deleted_at IS NULL
        AND (json_type(locator_json, '$.spot') = 'object' OR json_type(locator_json, '$.mark') = 'object')`,
      )
      .get(id, nodeId),
  );

/**
 * Keeps the place of some words and gives its code. The same words get the same code, so a link can be copied again.
 * An assistant may do this too: it changes nothing that the user sees, and says nothing that the note does not.
 */
export function makeSpot(repo, { node_id: nodeId, part, start, end, words, id }, rawCtx) {
  if (typeof nodeId !== 'string' || !nodeId) throw new Refusal('schema', 'node_id is required.');
  if (id !== undefined && !(typeof id === 'string' && ID.test(id))) throw new Refusal('schema', 'id is not valid.');
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ(), txId: `${LINKED}${crypto.randomUUID()}` };
  const { studioDb } = repo;
  return studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const node = joined.getNode(nodeId);
    if (!node || node.deleted_at) throw new Refusal('not_found', 'This note is not there.');
    const parts = partsOf(node, studioDb.privacyTier);
    if (ctx.actorKind !== 'human' && isOnShown(parts.get(String(part)) ?? '', Number(start), Number(end))) {
      throw new Refusal('conflict', 'These words are no longer in the note.');
    }
    const { ink, ...lines } = JSON.parse(placeIn(parts, { part, start, end, words }, { drawing: LINKED }));
    const { drawing: _, ...spot } = ink;
    const old = db
      .prepare(`${LIVE} AND s.node_id = ?`)
      .all(nodeId)
      .find((row) => {
        const now = findMark(spotOf(row), parts);
        return now?.part === spot.part && now.start === spot.start && now.end === spot.end;
      });
    if (old) return { id: old.span_id, node_id: nodeId };
    const row = {
      ...{ span_id: id ?? `spot-${crypto.randomUUID()}`, node_id: nodeId, span_type: 'text_block_range' },
      locator_json: canonicalJson({ ...lines, spot }),
    };
    createSpanRecord(joined.studioDb, row, ctx);
    return { id: row.span_id, node_id: nodeId };
  }).result;
}

/**
 * Where a link points to. `was` is what the words were when the link was made, for the user alone, and only when they
 * are not there any more. Null when there is no such spot, or its note is gone: one answer for both.
 */
export function readSpot({ db, privacyTier }, id, { isUser }) {
  const row = db.prepare(`${LIVE} AND s.span_id = ?`).get(id);
  if (!row) return null;
  const spot = spotOf(row);
  const parts = partsOf(row, privacyTier);
  const found = findSpot(spot, parts);
  // Words that went behind a lock are under it here too.
  const isLocked = [...parts.locked.values()].some((text) => text.includes(spot.words)) || parts.locked.has(spot.part);
  const isTold = isUser && found.state !== 'same' && !isLocked;
  return { id, node_id: row.node_id, ...found, ...(isTold ? { was: spot.words } : {}) };
}
