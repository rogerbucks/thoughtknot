// The links between steps in research (#3573, docs/design/research-steps.md): what supports a statement, what contradicts
// it, and what rests on what. They are links like any other, with the reason in `why`. One that the user stands behind has
// `research` in its properties, and research-guard.mjs keeps that, and then the whole link, to the user.
import { joinedTo } from './core-repo-groups.mjs';
import { updateEdge } from './core-repo-crud.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { isByMe, needMe } from './research-guard.mjs';
import { hasMarks } from './research-challenge-guard.mjs';
import { challengesOf } from './research-challenges.mjs';
import { LEVELS, confidenceOf, sureOf } from './research-confidence.mjs';
import { earlierOf, isMyLink } from './research-mine.mjs';
import { recheckIn } from './research-recheck.mjs';
import { SUGGESTED, readSuggestion } from './research-shape.mjs';
import { hasSteps, needSteps, stepOf } from './research-steps.mjs';
import { Refusal } from './schema.mjs';

/** From the evidence to the statement, and from what rests on something to that. */
export const LINKS = Object.freeze(['supports', 'contradicts', 'rests_on']);
const OF_THESE = `kind IN (${LINKS.map((kind) => `'${kind}'`).join(', ')}) AND deleted_at IS NULL`;
const MOST_LETTERS = 4000;
const propsOf = (edge) => JSON.parse(edge.properties_json || '{}');

/** Each link of a note of these kinds, as the other note has it: for and against it, and what rests on what. */
export function linksOf({ db }, id) {
  const rows = db.prepare(
    `SELECT * FROM edges WHERE (from_id = ? OR to_id = ?) AND ${OF_THESE} ORDER BY created_at, rowid`,
  );
  const read = db.prepare('SELECT id, title, kind FROM nodes WHERE id = ? AND deleted_at IS NULL');
  return rows.all(id, id).flatMap((edge) => {
    const isFrom = edge.from_id === id;
    const other = read.get(isFrom ? edge.to_id : edge.from_id);
    if (!other) return [];
    const { why } = propsOf(edge);
    return [
      {
        ...{ id: edge.id, rev: edge.rev, kind: edge.kind, isFrom, note: other },
        ...{ why: typeof why === 'string' ? why : '', isMine: isMyLink(db, edge) },
      },
    ];
  });
}

const isThere = (db, id) => (db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id) ? id : null);

const isFor = (one) => one.isMine && !one.isFrom && one.kind !== 'rests_on';

/**
 * What the screen shows of a note. Only what the user stands behind counts as evidence. `also` has what private notes say
 * of it, for the user's own screen (research-private.mjs). Nothing here is stored.
 */
export function readResearch(studioDb, id, also = null) {
  const { db } = studioDb;
  const node = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
  // A warning shows also with the steps off.
  const own = challengesOf(db, id).map((one) => ({ ...one, from: isThere(db, one.from) }));
  const all = [...own, ...(also?.challenges ?? [])];
  const recheck = recheckIn(db, also?.recheck)(id);
  const marks = { challenges: all, recheck };
  const isOn = also?.isOn ?? hasSteps(studioDb);
  if (!isOn && !all.length && !recheck.length) return { isOn: false };
  const read = db.prepare('SELECT * FROM nodes WHERE id = ?');
  const strength = ({ note }) => LEVELS.indexOf(sureOf(read.get(note.id), (one) => stepOf(studioDb, one)));
  // What is best founded comes first, so the strongest evidence against the note is not at the end of a list.
  const links = linksOf(studioDb, id).sort((a, b) => strength(b) - strength(a));
  const shownLinks = [...links, ...(also?.links ?? [])];
  const step = stepOf(studioDb, node, { hasEvidence: shownLinks.some(isFor) });
  const shown = { isOn, canChange: isByMe(), rev: node.rev, step, links: shownLinks, ...marks };
  // A suggestion shows only where it can be taken over, and with the steps on.
  if (isOn && shown.canChange) shown.suggested = readSuggestion(JSON.parse(node.content_json || '{}')[SUGGESTED]);
  if (!step) return shown;
  const open = all.filter((one) => one.state === 'open');
  const confidence = confidenceOf(db, node, shownLinks, (one) => stepOf(studioDb, one), open);
  return { ...shown, confidence, earlier: earlierOf(db, node) };
}

/** Whether `to` rests on `from` already, with others in between or not. A suggestion doesn't count until the user agrees. */
function wouldLoop(db, from, to) {
  const next = db.prepare(`SELECT * FROM edges WHERE from_id = ? AND kind = 'rests_on' AND deleted_at IS NULL`);
  const seen = new Set([to]);
  for (const id of seen) {
    if (id === from) return true;
    for (const edge of next.all(id)) if (isMyLink(db, edge)) seen.add(edge.to_id);
  }
  return false;
}

function needNoLoop(db, { kind, from, to }) {
  if (kind === 'rests_on' && wouldLoop(db, from, to)) {
    throw new Refusal('schema', 'That note rests on this one already, so this one can’t rest on it.');
  }
}

function needWhy(why) {
  if (typeof why !== 'string' || !why.trim()) throw new Refusal('schema', 'Say why.');
  if (why.length > MOST_LETTERS) throw new Refusal('schema', `The reason can hold ${MOST_LETTERS} characters.`);
  return why.trim();
}

/**
 * Stands behind a link that is there, such as one that an assistant made, with this reason or with the one it has. A
 * warning shows also with the steps off, and so does what answers it.
 */
export function standBehind(repo, { id, rev, why }, ctx = {}) {
  needMe();
  if (!hasMarks(repo.studioDb.db)) needSteps(repo.studioDb);
  return repo.studioDb.writeImmediate((db) => {
    const edge = db.prepare(`SELECT * FROM edges WHERE id = ? AND ${OF_THESE}`).get(id);
    if (!edge) throw new Refusal('not_found', 'That link is no longer there.');
    needNoLoop(db, { kind: edge.kind, from: edge.from_id, to: edge.to_id });
    const props = propsOf(edge);
    const next = { ...props, why: needWhy(why ?? props.why), research: { at: nowUtcZ() } };
    const { studioDb } = joinedTo(repo, db);
    return updateEdge(studioDb, id, rev, { properties_json: next }, { ...ctx, isRevStated: true });
  }).result;
}

/** Joins two notes, with the reason. */
export function joinSteps(repo, { kind, from, to, why }, ctx = {}) {
  needMe();
  needSteps(repo.studioDb);
  if (!LINKS.includes(kind)) throw new Refusal('schema', `A link must be one of: ${LINKS.join(', ')}.`);
  const reason = needWhy(why);
  if (from === to) throw new Refusal('schema', 'A note can’t be evidence for itself, or rest on itself.');
  return repo.studioDb.writeImmediate((db) => {
    needNoLoop(db, { kind, from, to });
    const joined = joinedTo(repo, db);
    const old = db.prepare(`SELECT * FROM edges WHERE from_id = ? AND to_id = ? AND kind = ? AND ${OF_THESE}`);
    const edge = old.get(from, to, kind);
    if (edge) return standBehind(joined, { id: edge.id, rev: edge.rev, why: reason }, ctx);
    const properties_json = { why: reason, research: { at: nowUtcZ() } };
    return joined.createEdge({ from_id: from, to_id: to, kind, properties_json }, ctx);
  }).result;
}
