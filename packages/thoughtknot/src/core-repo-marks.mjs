// Highlights on the words of a note (#3377). Each one is a row in `spans`, with its place in the text beside the line
// numbers that every row of this type has. Highlights that came with an imported source have no such place, and are left
// alone. The text itself holds no sign of a highlight.
//
// A drawing round some words keeps them the same way, under `ink` in the place of `mark` (#3382). It has no colour here,
// because its lines have their own, and `drawing` says which one it is. A comment on words does too, under `comment` (#3453),
// and so does the Now record of a to-do, under `plan` (#3452).
import crypto from 'node:crypto';
import { canonicalJson, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { softDeleteEdge, softDeleteInkStroke } from './core-repo-crud.mjs';
import { createSpanRecord } from './core-repo-entities.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { logRevision, mergeDiffLists } from './core-revisions.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export const MARK_COLORS = Object.freeze(['yellow', 'green', 'blue', 'pink', 'orange']);
const FIELDS = new Set(['note', 'text', 'summary', 'body']);
const WORD_BLOCKS = new Set(['rich_text', 'text']);
const PRIVATE = /^(?:tier1_private|private|tier1)$/i;
const MAX_CHANGES = 500;
const MAX_WORDS = 20_000;
/** How much of the text on each side is kept, for finding the words again after a change from outside. */
const AROUND = 48;
/** How many letters around the words have to be the same for a highlight to be found again. */
const NEEDED = 8;
const LIVE_MARKS = `SELECT * FROM spans WHERE deleted_at IS NULL AND span_type = 'text_block_range'
  AND (json_type(locator_json, '$.mark') = 'object' OR json_type(locator_json, '$.ink') = 'object'
    OR json_type(locator_json, '$.comment') = 'object' OR json_type(locator_json, '$.plan') = 'object')`;

const ID = /^[\w-]{8,80}$/;

const isCut = (text, at) => at > 0 && /[\uD800-\uDBFF]/.test(text[at - 1]) && /[\uDC00-\uDFFF]/.test(text[at] ?? '');

/** The words of each part of a note that can hold a highlight, with line endings as a text box has them. */
function partsOf(node, privacyTier) {
  const parts = new Map();
  parts.locked = new Map();
  let content;
  try {
    content = JSON.parse(node.content_json || '{}');
  } catch {
    return parts;
  }
  if (!isPlainObject(content)) return parts;
  const put = (part, text, to = parts) => typeof text === 'string' && to.set(part, text.replace(/\r\n?/g, '\n'));
  for (const part of FIELDS) put(part, content[part]);
  for (const [i, block] of (Array.isArray(content.blocks) ? content.blocks : []).entries()) {
    // In a research note, a block that is marked private shows a lock, and its words go nowhere else.
    const isLocked = privacyTier !== 'tier1_private' && PRIVATE.test(String(block?.privacy_tier || ''));
    if (WORD_BLOCKS.has(block?.type)) put(`b${i}`, block.text, isLocked ? parts.locked : parts);
  }
  return parts;
}

const isLetter = (letter) => /[\p{L}\p{N}]/u.test(letter ?? '');

/** How many letters next to a place are the same as they were, going away from it. */
function alike(was, now) {
  let n = 0;
  while (n < was.length && was[n] === now[n]) n += 1;
  return n;
}
const backwards = (text) => text.split('').reverse().join('');

/** Every place where the words of a highlight are, with how much of what was around them is still there. */
function placesOf(mark, part, text) {
  const { words, before, after } = mark;
  const found = [];
  for (let at = text.indexOf(words); at >= 0 && found.length < 1000; at = text.indexOf(words, at + 1)) {
    const end = at + words.length;
    // A word that is now a part of a longer one is another word.
    const isWhole = isLetter(text[at - 1]) === isLetter(before.at(-1)) && isLetter(text[end]) === isLetter(after[0]);
    if (!isWhole) continue;
    const left = alike(backwards(before), backwards(text.slice(Math.max(0, at - before.length), at)));
    const score = left + alike(after, text.slice(end, end + after.length));
    found.push({ part, start: at, end, score });
  }
  return found;
}

/**
 * Where a highlight is now. The text can have been changed by something that knows nothing of highlights, such as an
 * assistant or Undo. Then it is found again by its words and what is around them. Null when that is not certain,
 * because a highlight on the wrong words is worse than one that has to be placed by hand.
 */
function findMark(mark, parts) {
  const { part, start, end, words, before, after } = mark;
  const text = parts.get(part);
  const all = before.length + after.length;
  const isWhole = all === 0;
  const isThere = (at) =>
    text.slice(start - before.length, at) === `${before}${words}${after}` && (!isWhole || at === text.length);
  if (text !== undefined && start >= before.length && isThere(end + after.length)) return { part, start, end };
  const own = text === undefined ? [] : placesOf(mark, part, text);
  // Blocks can move. A field stays what it is, and others can hold the same words.
  const others = FIELDS.has(part) ? [] : [...parts].filter(([name]) => name !== part && !FIELDS.has(name));
  const found = [...own, ...others.flatMap(([name, other]) => placesOf(mark, name, other))];
  if (isWhole) {
    // It was on every word of its part, so only a part that has those words and no others is the same.
    const same = found.filter((one) => one.start === 0 && one.end === parts.get(one.part).length);
    return same.length === 1 ? { part: same[0].part, start: 0, end: same[0].end } : null;
  }
  const [best, next] = found.sort((a, b) => b.score - a.score);
  if (!best || best.score < Math.min(all, NEEDED) || !words) return null;
  const isClear = !next || next.score * 2 <= best.score || (best.score === all && next.score < all);
  return isClear ? { part: best.part, start: best.start, end: best.end } : null;
}

/** The box that the words had when a drawing was made, in the measure of its points: left, top, width and height. */
function boxOf(box) {
  if (box === undefined) return {};
  const isBox = Array.isArray(box) && box.length === 4 && box.every((n) => Number.isFinite(n) && Math.abs(n) <= 100);
  if (!isBox || box[2] <= 0 || box[3] <= 0) throw new Refusal('schema', 'box must be left, top, width and height.');
  return { box };
}

/**
 * Works out all that is kept of a place, from the text itself. `words` is what the user saw there. `of` names the
 * drawing or the comment that the place is for, and nothing for a highlight.
 */
function placeIn(parts, { part, start, end, words, color, box }, { drawing, comment, plan } = {}) {
  const text = parts.get(String(part));
  const kind = drawing ? 'ink' : comment ? 'comment' : plan ? 'plan' : 'mark';
  if (kind === 'mark' && !MARK_COLORS.includes(color))
    throw new Refusal('schema', `color must be one of ${MARK_COLORS.join(', ')}.`);
  if (text === undefined) throw new Refusal('conflict', 'These words are no longer in the note.');
  if (![start, end].every(Number.isInteger) || start < 0 || end <= start || end > text.length) {
    throw new Refusal('conflict', 'A highlight has to be on words that are in the note.');
  }
  if (end - start > MAX_WORDS) throw new Refusal('schema', `A highlight can hold ${MAX_WORDS} characters.`);
  if (isCut(text, start) || isCut(text, end))
    throw new Refusal('schema', 'A highlight can not end within a character.');
  const found = text.slice(start, end);
  if (!found.trim()) throw new Refusal('schema', 'A highlight has to be on words.');
  if (words !== found) throw new Refusal('conflict', 'The words of the note have changed since.');
  const from = Math.max(0, start - AROUND);
  const to = Math.min(text.length, end + AROUND);
  const lineAt = (at) => text.slice(0, at).split('\n').length;
  return canonicalJson({
    start_line: lineAt(start),
    end_line: lineAt(end),
    [kind]: {
      part: String(part),
      start,
      end,
      words: found,
      before: text.slice(isCut(text, from) ? from + 1 : from, start),
      after: text.slice(end, isCut(text, to) ? to - 1 : to),
      ...(drawing ? { drawing, ...boxOf(box) } : comment ? { comment } : plan ? { plan } : { color }),
    },
  });
}

/** What is kept of the words that a highlight, a drawing or a comment is on. */
const markOf = (row) => {
  const { mark, ink, comment, plan } = JSON.parse(row.locator_json);
  return mark ?? ink ?? comment ?? plan;
};

const isThere = (db, id) => Boolean(db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id));

/** Whether a drawing has lines. Its points are not read, because this runs while the user types. */
const hasLines = (db, id) =>
  Boolean(db.prepare('SELECT 1 FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL LIMIT 1').get(id));

/** Highlights, drawings and the places of comments are read together, and go to the screen apart. */
const apart = (db, all) => ({
  marks: all.filter((one) => !one.drawing && !one.comment && !one.plan),
  drawings: all.filter((one) => one.drawing && hasLines(db, one.drawing)),
  comments: all.filter((one) => one.comment && isThere(db, one.comment)),
  plans: all.filter((one) => one.plan && isThere(db, one.plan)),
});

/** Changes whenever the highlight does, so that a screen with an old copy can't write over a newer one. */
const seenOf = (row) => crypto.createHash('sha256').update(row.locator_json).digest('hex').slice(0, 16);

/**
 * What a screen needs. `place` is where the words are now, or null when the user has to say. Nothing at all when they
 * went behind a lock since, because the words that are kept with a highlight are under the same lock.
 */
function shown(row, parts) {
  const mark = markOf(row);
  const { words, color, drawing, comment, plan, box } = mark;
  const place = findMark(mark, parts);
  const { locked } = parts;
  if (!place && (locked.has(mark.part) || [...locked.values()].some((text) => text.includes(words)))) return [];
  const own = drawing ? { drawing, ...(box ? { box } : {}) } : comment ? { comment } : plan ? { plan } : { color };
  return [{ id: row.span_id, node_id: row.node_id, words, ...own, place, seen: seenOf(row) }];
}

/** `isUser` is false for an assistant, which gets only what is in the note now, and no words that were taken out. */
export function listMarks({ db, privacyTier }, { isUser }) {
  const notes = new Map();
  const read = db.prepare('SELECT content_json FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const marks = [];
  for (const row of db.prepare(`${LIVE_MARKS} ORDER BY rowid`).iterate()) {
    if (!notes.has(row.node_id)) notes.set(row.node_id, read.get(row.node_id));
    const node = notes.get(row.node_id);
    if (!node) continue;
    node.parts ??= partsOf(node, privacyTier);
    marks.push(...shown(row, node.parts));
  }
  if (isUser) return apart(db, marks);
  // That a drawing lost its words is said without them, or it would be taken for one that was never on words.
  const bare = ({ id, node_id, drawing, place }) => ({ id, node_id, drawing, place });
  return apart(
    db,
    marks.flatMap((mark) => (mark.place ? [mark] : mark.drawing ? [bare(mark)] : [])),
  );
}

function change(db, ctx, row, patch, op) {
  const next = { ...row, ...patch };
  const set = Object.keys(patch).map((c) => `${c} = @${c}`);
  db.prepare(`UPDATE spans SET ${set.join(', ')} WHERE span_id = @span_id`).run({ ...patch, span_id: row.span_id });
  const diff = computeFieldDiffs(row, next, Object.keys(patch));
  // One spell of typing saves many times, and moves every highlight after it each time. That is one row in the log for
  // each of them, or the log would fill up and Undo would not reach as far back.
  const last = db
    .prepare("SELECT * FROM revisions WHERE table_name = 'spans' AND record_id = ? ORDER BY rev_id DESC LIMIT 1")
    .get(row.span_id);
  if (op === 'update' && last?.op === 'update' && last.tx_id === ctx.txId) {
    const both = canonicalJson(mergeDiffLists(JSON.parse(last.diff_json), diff));
    db.prepare('UPDATE revisions SET diff_json = ?, recorded_at = ? WHERE rev_id = ?').run(both, ctx.now, last.rev_id);
    return;
  }
  logRevision(db, {
    txId: ctx.txId,
    recordRev: 1,
    tableName: 'spans',
    recordId: row.span_id,
    op,
    diff,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
  });
}

function readChanges(body) {
  const lists = ['add', 'change', 'remove'].map((name) => body[name] ?? []);
  if (!lists.every(Array.isArray) || lists.flat().length > MAX_CHANGES) {
    throw new Refusal('schema', `add, change and remove must be lists, of ${MAX_CHANGES} highlights at most.`);
  }
  const [add, moved, remove] = lists;
  if (!lists.flat().every((one) => isPlainObject(one) && typeof one.id === 'string' && ID.test(one.id))) {
    throw new Refusal('schema', 'Each highlight must be an object with an id.');
  }
  if (new Set(lists.flat().map(({ id }) => id)).size !== lists.flat().length) {
    throw new Refusal('schema', 'Each highlight can be added, changed or removed once.');
  }
  return { add, moved, remove };
}

/** A drawing goes with its words. One that is on, or in, another note as well only leaves this one. */
function takeOff(studioDb, ctx, drawing, nodeId) {
  const { db } = studioDb;
  const on = db
    .prepare("SELECT id, to_id FROM edges WHERE from_id = ? AND kind = 'annotates' AND deleted_at IS NULL")
    .all(drawing);
  const isIn = db.prepare('SELECT 1 FROM placements WHERE child_id = ? AND parent_id <> ? AND deleted_at IS NULL');
  if (isIn.get(drawing, nodeId) || on.some((edge) => edge.to_id !== nodeId)) {
    for (const edge of on.filter((one) => one.to_id === nodeId)) softDeleteEdge(studioDb, edge.id, ctx);
    return;
  }
  const lines = db.prepare('SELECT stroke_id AS id FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL');
  for (const { id } of lines.all(drawing)) softDeleteInkStroke(studioDb, id, ctx);
}

const PLACES_OF = `${LIVE_MARKS} AND json_extract(locator_json, '$.ink.drawing') = ?`;

/** Ends the place of a drawing on words, so that it can be somewhere else. With `noteId`, only one that is on that note. */
export function endPlaces(db, ctx, drawing, noteId = null) {
  const all = db.prepare(PLACES_OF).all(drawing);
  for (const row of all.filter((one) => !noteId || one.node_id === noteId))
    change(db, ctx, row, { deleted_at: ctx.now }, 'delete');
}

/** A drawing can be put on words of the note that it is on, and on one place in it. */
function needsDrawing(db, { id, drawing }, nodeId) {
  const isOn =
    db.prepare(`SELECT 1 FROM edges e JOIN nodes n ON n.id = e.from_id AND n.kind = 'ink' AND n.deleted_at IS NULL
    WHERE e.from_id = ? AND e.to_id = ? AND e.kind = 'annotates' AND e.deleted_at IS NULL`);
  if (typeof drawing !== 'string' || !isOn.get(drawing, nodeId)) {
    throw new Refusal('conflict', 'This drawing is not on the note.');
  }
  const taken = db.prepare(`${PLACES_OF} AND span_id <> ?`);
  if (taken.get(drawing, id)) throw new Refusal('conflict', 'This drawing is on some words already.');
}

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

/**
 * Adds, changes and removes the highlights of one note, together with new words for it if there are any. All of it is
 * saved, or none, as one entry in the change log. Highlights alone leave the note's version and its check as they are.
 */
export function saveMarks(repo, body, rawCtx) {
  const { node_id: nodeId, expected_rev: rev, content_json: content } = body;
  if (typeof nodeId !== 'string' || !Number.isInteger(rev)) {
    throw new Refusal('schema', 'node_id and expected_rev are required.');
  }
  // What the user has marked is for the user to change.
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const { add, moved, remove } = readChanges(body);
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ(), txId: rawCtx.txId || crypto.randomUUID() };
  const { privacyTier } = repo.studioDb;
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    let node = joined.getNode(nodeId);
    if (!node) throw new Refusal('not_found', `Node not found: ${nodeId}`);
    if (node.rev !== rev) throw new Refusal('conflict', `Revision mismatch on nodes/${nodeId}.`);
    if (content !== undefined) node = joined.updateNode(nodeId, rev, { content_json: content }, ctx);
    const parts = partsOf(node, privacyTier);
    const rowOf = ({ id, seen }) => {
      const row = db.prepare(`${LIVE_MARKS} AND span_id = ? AND node_id = ?`).get(id, nodeId);
      if (!row) throw new Refusal('conflict', 'A highlight was removed since.');
      if (seenOf(row) !== seen) throw new Refusal('conflict', 'A highlight was changed since.');
      return row;
    };
    for (const one of remove) {
      const row = rowOf(one);
      const { drawing } = markOf(row);
      if (drawing) takeOff(joined.studioDb, ctx, drawing, nodeId);
      change(db, ctx, row, { deleted_at: ctx.now }, 'delete');
    }
    for (const one of moved) {
      const row = rowOf(one);
      const { color, drawing, comment, plan, box } = markOf(row);
      const locator = placeIn(parts, { ...one, color: one.color ?? color, box }, { drawing, comment, plan });
      if (locator !== canonicalJson(JSON.parse(row.locator_json))) {
        change(db, ctx, row, { locator_json: locator }, 'update');
      }
    }
    for (const one of add) {
      if (one.drawing) needsDrawing(db, one, nodeId);
      const locator = placeIn(parts, one, { drawing: one.drawing });
      const old = db.prepare('SELECT * FROM spans WHERE span_id = ?').get(one.id);
      // Asked for again, because the answer to the first time got lost.
      if (old && !old.deleted_at && old.node_id === nodeId && old.locator_json === locator) continue;
      if (old) throw new Refusal('conflict', 'There is a highlight with this id already.');
      const row = { span_id: one.id, node_id: nodeId, span_type: 'text_block_range', locator_json: locator };
      createSpanRecord(joined.studioDb, row, ctx);
    }
    const rows = db.prepare(`${LIVE_MARKS} AND node_id = ? ORDER BY rowid`).all(nodeId);
    return {
      node,
      ...apart(
        db,
        rows.flatMap((row) => shown(row, parts)),
      ),
    };
  }).result;
}
