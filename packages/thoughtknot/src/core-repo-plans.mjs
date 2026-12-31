// "Plan this" (#3452): a to-do in the words of a note gets a Now record, for its due date and priority. The two are one
// thing, so they are always both done or both not. This follows a change of either, in the same entry of the log.
import crypto from 'node:crypto';
import { joinedTo } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { notesOfPlan, placeRecord, plansIn } from './core-repo-places.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { openTexts, toDosIn } from './to-do-checks.mjs';

/** A record that was dropped, such as a dismissed one, is not done, so its to-do stays open. */
const DONE = new Set(['done', 'complete', 'completed', 'closed', 'resolved', 'shipped']);

const contentOf = (row) => {
  const content = JSON.parse(row.content_json || '{}');
  return isPlainObject(content) ? content : {};
};
/** Null for one that was put away, which says nothing about its to-do. */
const isDoneBy = (value) => {
  const name = String(value ?? '').toLowerCase();
  return name === 'archived' ? null : DONE.has(name);
};
/** A card that was moved on the board has its column too, and the board goes by that. */
const statesOf = ({ status, kanban_lane: lane }) => (lane ? [status, lane] : [status]);

/** What a change of the record says about its to-do: by its status if that changed, and else by its column. */
function saidBy(before, after) {
  const [was, is] = [before, after].map(contentOf);
  if (was.status !== is.status) return isDoneBy(is.status);
  return was.kanban_lane !== is.kanban_lane && is.kanban_lane ? isDoneBy(is.kanban_lane) : null;
}
const isNow = ({ kind, properties_json: props }) =>
  kind === 'now' || JSON.parse(props || '{}')._legacy_collection === 'now';

/** Every to-do of a note, with the part of the note it is in. */
const toDosOf = (node, privacyTier) =>
  openTexts(node, privacyTier).flatMap(([part, text]) => toDosIn(text).map((one) => ({ ...one, part })));

const toDoAt = (all, place) =>
  place && all.find((one) => one.part === place.part && place.start < one.end && place.end > one.start);

/** The same to-do in a newer version of the note: where it was, or else the only one with those words. */
function sameToDo(was, all) {
  const its = all.filter((one) => one.words === was.words);
  return its.find((one) => one.part === was.part && one.at === was.at) ?? (its.length === 1 ? its[0] : null);
}

/** The records that are being told of a tick right now. They have nothing to tell the note in return. */
const told = new Set();

/** The user ticked, or took the tick off, in the note. */
function tellRecords(joined, db, { before, after }, ctx) {
  const { privacyTier } = joined.studioDb;
  const plans = plansIn(db, before, privacyTier);
  if (plans.length === 0) return;
  const [old, now] = [before, after].map((node) => toDosOf(node, privacyTier));
  for (const { id, place } of plans) {
    const was = toDoAt(old, place);
    const is = was && sameToDo(was, now);
    const record = is && is.isDone !== was.isDone ? joined.getNode(id) : null;
    if (!record) continue;
    const content = contentOf(record);
    const states = statesOf(content).map(isDoneBy);
    if (states.includes(null) || states.every((isDone) => isDone === is.isDone)) continue;
    const next = { ...content, status: is.isDone ? 'done' : 'open' };
    if (content.kanban_lane) next.kanban_lane = is.isDone ? 'done' : 'ready';
    told.add(id);
    try {
      joined.updateNode(id, record.rev, { content_json: next }, ctx);
    } finally {
      told.delete(id);
    }
  }
}

/** The record was finished or opened again. An assistant can't do that for a to-do in a checked note. */
function tellNotes(joined, db, { record, isDone }, ctx) {
  const { privacyTier } = joined.studioDb;
  for (const { node_id: nodeId } of notesOfPlan(db, record.id)) {
    const note = joined.getNode(nodeId);
    if (!note) continue;
    const { place } = plansIn(db, note, privacyTier).find((one) => one.id === record.id) ?? {};
    const toDo = toDoAt(toDosOf(note, privacyTier), place);
    if (!toDo || toDo.isDone === isDone) continue;
    const letter = toDo.isDone ? ' ' : 'x';
    joined.updateNode(nodeId, note.rev, { content_json: withLetter(contentOf(note), toDo, letter) }, ctx);
  }
}

/** The content with one letter changed. A field that holds the same words as that part goes along with it. */
function withLetter(content, { part, at }, letter) {
  const [, n] = /^b(\d+)$/.exec(part) ?? [];
  const was = n === undefined ? content[part] : content.blocks[n].text;
  const clean = was.replace(/\r\n?/g, '\n');
  const now = clean.slice(0, at) + letter + clean.slice(at + 1);
  const next = { ...content };
  for (const name of ['note', 'text', 'summary', 'body']) if (next[name] === was) next[name] = now;
  if (n !== undefined)
    next.blocks = content.blocks.map((block, i) => (i === Number(n) ? { ...block, text: now } : block));
  return next;
}

/** Keeps a to-do and its record the same after one of them changed. Runs inside the change itself. */
export function followPlans(repo, db, { before, after }, given) {
  if (before.content_json === after.content_json) return;
  // Whoever made the change said which version of this one it started from, and nothing about the other one.
  const ctx = { ...given, isRevStated: false };
  const joined = joinedTo(repo, db);
  if (isNow(after)) {
    const isDone = told.has(after.id) ? null : saidBy(before, after);
    if (isDone !== null) tellNotes(joined, db, { record: after, isDone }, ctx);
  } else tellRecords(joined, db, { before, after }, ctx);
}

/** Makes a Now record of a to-do, and links the two. The words of the note stay as they are. */
export function planToDo(repo, { node_id: nodeId, expected_rev: rev, part, at, words }, rawCtx) {
  assertActorAllowed(rawCtx.actorKind, { privileged: true });
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ(), txId: rawCtx.txId || crypto.randomUUID() };
  const { privacyTier } = repo.studioDb;
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const node = joined.getNode(String(nodeId));
    if (!node) throw new Refusal('not_found', 'That note is no longer there.');
    if (node.rev !== rev) throw new Refusal('conflict', `Revision mismatch on nodes/${nodeId}.`);
    const toDo = toDosOf(node, privacyTier).find((one) => one.part === part && one.at === at);
    if (!toDo?.words || toDo.words !== words)
      throw new Refusal('conflict', 'The words of the note have changed since.');
    const isLinked = ({ id, place }) => joined.getNode(id) && toDoAt([toDo], place);
    if (plansIn(db, node, privacyTier).some(isLinked)) throw new Refusal('conflict', 'This is in Now already.');
    const id = `now-${crypto.randomUUID()}`;
    const title = toDo.words.slice(0, 200);
    const status = toDo.isDone ? 'done' : 'open';
    const record = joined.createNode(
      {
        id,
        role: 'element',
        kind: 'now',
        title,
        topic: node.topic,
        content_json: { id, title, status, ...(node.topic ? { topic: node.topic } : {}), rev: 1 },
        properties_json: { _legacy_collection: 'now', _mission_store: 'now', _legacy_id: id },
      },
      ctx,
    );
    const [, text] = openTexts(node, privacyTier).find(([name]) => name === part);
    const clean = text.replace(/\r\n?/g, '\n');
    const place = { part, start: toDo.start, end: toDo.end, words: clean.slice(toDo.start, toDo.end) };
    placeRecord(joined, node, { place, of: { plan: id } }, ctx);
    return { id: record.id, node_id: node.id };
  }).result;
}
