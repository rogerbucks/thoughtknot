// What the user makes of a step, with what follows from it (#3573): a thesis that they hold gets a baseline, and one that
// takes the place of an earlier one withdraws that.
import { checkAgain } from './core-repo-checks.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { writersOfReasons } from './core-repo-reasons.mjs';
import { reasonsIn } from './reasons.mjs';
import { isMarkedPrivate } from './marked-private.mjs';
import { answerAll } from './research-challenges.mjs';
import { needMe } from './research-guard.mjs';
import { joinSteps, linksOf } from './research-links.mjs';
import { isMyLink } from './research-mine.mjs';
import { needSteps, setResearch, stepOf } from './research-steps.mjs';
import { Refusal } from './schema.mjs';

/** From a new draft of a thesis to the one that it is made from. */
export const REVISES = 'revises';

/** Withdraws the held thesis that this one was made from. The reason names the new one. */
function withdrawEarlier(repo, db, node, ctx) {
  const rows = db.prepare('SELECT * FROM edges WHERE from_id = ? AND kind = ? AND deleted_at IS NULL');
  for (const edge of rows.all(node.id, REVISES).filter((one) => isMyLink(db, one))) {
    const old = repo.getNode(edge.to_id);
    if (!old || stepOf(repo.studioDb, old)?.state !== 'held') continue;
    const why = `Revised: [${node.title.replace(/[[\]\\\n]/g, ' ')}](tk:note/${node.id})`;
    setResearch(repo, { id: old.id, rev: old.rev, change: { result: { is: 'withdrawn', why } } }, ctx);
  }
}

/**
 * Changes the step of a note, or what the user says of it. A reason that the user only took over from a suggestion answers
 * no challenge: they did not write it, and one may be newer than it.
 */
export function settle(repo, { id, rev, change }, ctx = {}, { isSuggested = false } = {}) {
  needMe();
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const node = setResearch(joined, { id, rev, change }, ctx);
    if (change.result?.why && !isSuggested) answerAll(db, id, change.result);
    if (stepOf(joined.studioDb, node)?.state !== 'held' || !change.result) return node;
    // One Undo takes back both.
    checkAgain(db, id, ctx, ctx.txId ? { entry: ctx.txId } : {});
    withdrawEarlier(joined, db, node, ctx);
    return joined.getNode(id);
  }).result;
}

/** Where a note can keep its words, with what is among them. */
const WORDS = ['text', 'note', 'body', 'summary', 'blocks'];

/** The reasons that the user wrote. In a new note, one by an assistant would pass for theirs, so it stays where it is. */
function myReasons(db, node) {
  const writers = writersOfReasons(db, node);
  const mine = Object.entries(reasonsIn(node.content_json)).filter(([id]) => writers[id]?.by === 'me');
  return mine.length > 0 ? { reasons: Object.fromEntries(mine) } : {};
}

/** The new draft starts with the evidence that the user stands behind, for and against, and with what the thesis rests on. */
function takeEvidence(repo, db, { from, to }, ctx) {
  for (const { kind, isFrom, note, why, isMine } of linksOf(repo.studioDb, from)) {
    if (!isMine || isFrom !== (kind === 'rests_on')) continue;
    joinSteps(repo, { kind, why, from: isFrom ? to : note.id, to: isFrom ? note.id : to }, ctx);
  }
}

const PLACE = ['x', 'y', 'w', 'h', 'col', 'order_idx', 'col_span', 'row_span', 'tab_order', 'frozen_snapshot_id'];
/**
 * What the user put in the older one is in the new draft too, in the same places. An item can be in several notes. One that
 * an assistant put there would pass for the user's own choice, so it stays where it is.
 */
function takeItems(repo, db, { from, to }, ctx) {
  const rows = db.prepare(
    `SELECT p.* FROM placements p JOIN nodes n ON n.id = p.child_id AND n.deleted_at IS NULL
     WHERE p.parent_id = ? AND p.deleted_at IS NULL AND p.created_by_kind <> 'ai' ORDER BY p.order_idx, p.rowid`,
  );
  for (const row of rows.all(from)) {
    const place = Object.fromEntries(PLACE.map((name) => [name, row[name]]));
    const properties_json = JSON.parse(row.properties_json || '{}');
    repo.createPlacement({ ...place, properties_json, parent_id: to, child_id: row.child_id }, ctx);
  }
}

/** The draft that the user started from this thesis and did not hold yet. */
function draftOf(repo, db, id) {
  const rows = db.prepare('SELECT * FROM edges WHERE to_id = ? AND kind = ? AND deleted_at IS NULL');
  const made = rows.all(id, REVISES).filter((one) => isMyLink(db, one));
  return made
    .map((one) => repo.getNode(one.from_id))
    .find((one) => one && stepOf(repo.studioDb, one)?.state === 'draft');
}

/**
 * Starts a new draft of a thesis, or gives the one that was started. The one it is made from stays held until the new one
 * is.
 */
export function revise(repo, { id }, ctx = {}) {
  needMe();
  needSteps(repo.studioDb);
  return repo.studioDb.writeImmediate((db) => {
    const joined = joinedTo(repo, db);
    const old = joined.getNode(id);
    if (!old) throw new Refusal('not_found', `Node not found: ${id}`);
    if (stepOf(joined.studioDb, old)?.state !== 'held')
      throw new Refusal('schema', 'Only a thesis that you hold is revised.');
    const begun = draftOf(joined, db, id);
    if (begun) return begun;
    // The new note would lose the mark, and with it what keeps the words from assistants.
    if (isMarkedPrivate(old.content_json) || isMarkedPrivate(old.properties_json))
      throw new Refusal(
        'forbidden',
        'This note is marked private. Move it to Private, or take the mark off, to revise it.',
      );
    const content = JSON.parse(old.content_json || '{}');
    const words = Object.fromEntries(WORDS.filter((name) => content[name] !== undefined).map((n) => [n, content[n]]));
    const reasons = myReasons(db, old);
    const { role, kind, topic, title, default_layout } = old;
    const made = joined.createNode(
      {
        role,
        kind,
        topic,
        title,
        default_layout,
        content_json: { ...words, ...reasons, research: { step: 'thesis' } },
      },
      ctx,
    );
    const properties_json = { why: 'A newer version of this thesis.', research: { at: nowUtcZ() } };
    joined.createEdge({ from_id: made.id, to_id: id, kind: REVISES, properties_json }, ctx);
    takeItems(joined, db, { from: id, to: made.id }, ctx);
    takeEvidence(joined, db, { from: id, to: made.id }, ctx);
    return made;
  }).result;
}
