// Comments on a note, or on some of its words (#3453). A comment is a record of the type the app had already, kept in
// the same vault as what it is on, so it is never less private. It is beside the note and never in it: nothing here
// changes the words, the version or the check of the note.
import crypto from 'node:crypto';
import { commentsOn } from './core-repo-bin-versions.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { placeRecord, quoteOf } from './core-repo-places.mjs';
import { isBesideAssistant, isBySignedIn } from './who-writes.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const ID = /^[\w-]{8,80}$/;
const MAX_LETTERS = 10_000;
const NOT_ON = new Set(['ink', 'comments', 'journal']);
const LIVE = `SELECT c.* FROM nodes c JOIN nodes n ON n.id = json_extract(c.content_json, '$.itemId')
  WHERE c.kind = 'comments' AND c.deleted_at IS NULL AND n.deleted_at IS NULL AND n.kind <> 'comments'`;

const contentOf = (row) => JSON.parse(row.content_json || '{}');
const isOpen = ({ status }) => !['resolved', 'dismissed', 'archived'].includes(status);

const MADE_BY = "SELECT actor_id FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND op = 'insert' LIMIT 1";
const makerOf = (db, row) => db.prepare(MADE_BY).pluck().get(row.id);
/**
 * Who wrote it. What comes from the app inside an assistant can be the user's or the assistant's, so it says so. The log
 * knows. The comment itself says it too, and counts only where the log was tidied, because anyone can write that.
 */
function byWhom(db, row, { from }) {
  const maker = makerOf(db, row);
  if (isBySignedIn(maker)) return 'you';
  if (maker === undefined ? from === 'window' : isByAppWindow(maker)) return 'window';
  return row.created_by_kind === 'human' ? 'you' : 'assistant';
}

function shown(studioDb, isUser, row) {
  const content = contentOf(row);
  return {
    id: row.id,
    node_id: content.itemId,
    body: String(content.body ?? ''),
    by: byWhom(studioDb.db, row, content),
    is_open: isOpen(content),
    is_to_do: content.is_to_do === true,
    reply_to: content.reply_to ?? null,
    quote: content.reply_to ? null : quoteOf(studioDb, row.id, { isUser }),
    at: row.created_at,
    rev: row.rev,
  };
}

/** `isUser` is false for an assistant, which gets no words that were taken out of the note. */
export const listComments = (studioDb, { isUser = false } = {}) => ({
  comments: studioDb.db
    .prepare(`${LIVE} ORDER BY c.created_at, c.rowid`)
    .all()
    .map((row) => shown(studioDb, isUser, row)),
});

function readBody(body) {
  const words = typeof body === 'string' ? body.trim() : '';
  if (!words) throw new Refusal('schema', 'A comment needs words.');
  if (words.length > MAX_LETTERS) throw new Refusal('schema', `A comment can hold ${MAX_LETTERS} characters.`);
  return words;
}

const liveComment = (db, id) => db.prepare(`${LIVE} AND c.id = ?`).get(id);

const isUser = ({ actorKind, actorId }) => ['human', 'system'].includes(actorKind) || isBySignedIn(actorId);
const showsAsYou = (db, row) => row.kind === 'comments' && byWhom(db, row, contentOf(row)) === 'you';
/** For an assistant, one that the window saved with the rights of the user counts as well. */
const isTheUsers = (db, row) => (row.kind === 'comments' && row.created_by_kind === 'human') || showsAsYou(db, row);
const withoutState = (raw) => {
  const { status: _status, is_to_do: _isToDo, rev: _rev, ...rest } = JSON.parse(raw || '{}');
  return JSON.stringify(rest);
};

/**
 * Refuses an assistant that changes what the user wrote in a comment, whichever way it asks, also through the window
 * beside it. It can resolve one, open it again and make it a to-do.
 */
export function keepComment(db, existing, updates, ctx) {
  const isKept = isUser(ctx) ? isBesideAssistant() && showsAsYou(db, existing) : isTheUsers(db, existing);
  if (!isKept) return;
  const isChanged = Object.entries(updates).some(([name, value]) => {
    if (name === 'status') return false;
    if (name === 'content_json') return withoutState(value) !== withoutState(existing.content_json);
    return value !== existing[name];
  });
  if (isChanged) throw new Refusal('forbidden', 'Only you can change the words of your own comment.');
}

/** An assistant can't delete the user's comment, nor its own once the user has replied, because the reply goes along. */
export function keepFromBin(db, row, ctx) {
  if (row?.kind !== 'comments') return;
  if (isUser(ctx)) return;
  if (isTheUsers(db, row)) throw new Refusal('forbidden', 'Only you can delete your own comment.');
  if (commentsOn(db, row).some((reply) => isTheUsers(db, reply))) {
    throw new Refusal('forbidden', 'You replied to this comment, so only you can delete it.');
  }
}

/** Adds a comment, or a reply to one. An assistant may too, and it is marked as theirs. */
export function addComment(repo, input, rawCtx) {
  const { id = crypto.randomUUID(), node_id: nodeId, reply_to: replyTo = null, place = null } = input;
  if (!ID.test(String(id))) throw new Refusal('schema', 'A comment needs an id.');
  const body = readBody(input.body);
  if (place !== null && !isPlainObject(place)) throw new Refusal('schema', 'place must be an object.');
  const ctx = { ...rawCtx, now: rawCtx.now || nowUtcZ(), txId: rawCtx.txId || crypto.randomUUID() };
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const show = (one) => shown(joined.studioDb, ctx.actorKind === 'human', one);
    const node = joined.getNode(String(nodeId));
    if (!node || NOT_ON.has(node.kind)) throw new Refusal('not_found', 'What this comment is on is no longer there.');
    // Asked for again, because the answer to the first time got lost.
    const old = liveComment(db, id);
    if (old && contentOf(old).body === body && contentOf(old).itemId === node.id) return show(old);
    const first = replyTo === null ? null : liveComment(db, String(replyTo));
    if (replyTo !== null && (!first || contentOf(first).itemId !== node.id || contentOf(first).reply_to)) {
      throw new Refusal('not_found', 'The comment that this answers is no longer there.');
    }
    const content = {
      id,
      itemId: node.id,
      kind: 'comment',
      status: 'open',
      body,
      ...(node.topic ? { topic: node.topic } : {}),
      ...(input.is_to_do === true && !first ? { is_to_do: true } : {}),
      ...(first ? { reply_to: first.id } : {}),
      ...(isByAppWindow(ctx.actorId) ? { from: 'window' } : {}),
    };
    const row = joined.createNode(
      {
        id,
        role: 'element',
        kind: 'comments',
        title: body.split('\n')[0].slice(0, 80),
        topic: node.topic,
        content_json: content,
        properties_json: { _legacy_collection: 'comments', _legacy_id: id },
      },
      ctx,
    );
    if (place && !first) placeRecord(joined, node, { place, of: { comment: id } }, ctx);
    return show(row);
  }).result;
}

/** Resolves a comment, opens it again, makes it a to-do or changes its words. Only the user changes the user's words. */
export function changeComment(repo, id, { body, is_open: open, is_to_do: isToDo, expected_rev: rev }, ctx) {
  return repo.studioDb.writeImmediate((db) => {
    const row = liveComment(db, id);
    if (!row) throw new Refusal('not_found', 'That comment is no longer there.');
    if (rev !== undefined && rev !== row.rev) throw new Refusal('conflict', 'That comment was changed since.');
    const content = contentOf(row);
    if (content.reply_to && (open !== undefined || isToDo !== undefined)) {
      throw new Refusal('schema', 'A reply is resolved with the comment that it answers.');
    }
    const next = { ...content };
    if (body !== undefined) next.body = readBody(body);
    if (open !== undefined) next.status = open ? 'open' : 'resolved';
    if (isToDo !== undefined) next.is_to_do = isToDo === true;
    const patch = { content_json: next };
    if (body !== undefined) patch.title = next.body.split('\n')[0].slice(0, 80);
    const joined = joinedTo(repo, db);
    return shown(joined.studioDb, ctx.actorKind === 'human', joined.updateNode(row.id, row.rev, patch, ctx));
  }).result;
}

/** Puts a comment in the Bin, with the replies to it. Only the user can. */
export function removeComment(repo, id, ctx) {
  assertActorAllowed(ctx.actorKind, { privileged: true });
  if (!liveComment(repo.studioDb.db, id)) throw new Refusal('not_found', 'That comment is no longer there.');
  return repo.softDeleteNode(id, ctx);
}

/** The comments that are something to do, by the note they are on. */
export function toDoComments(db) {
  const found = new Map();
  for (const row of db.prepare(`${LIVE} AND json_extract(c.content_json, '$.is_to_do') = 1`).iterate()) {
    const content = contentOf(row);
    if (!isOpen(content)) continue;
    found.set(content.itemId, [...(found.get(content.itemId) ?? []), { comment: row.id, words: content.body }]);
  }
  return found;
}
