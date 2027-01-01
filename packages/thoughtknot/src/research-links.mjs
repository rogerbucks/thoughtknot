// The links between steps in research (#3573, docs/design/research-steps.md): what supports a statement, what contradicts
// it, and what rests on what. They are links like any other, with the reason in `why`. One that the user stands behind has
// `research` in its properties, and research-guard.mjs keeps that, and then the whole link, to the user.
import { joinedTo } from './core-repo-groups.mjs';
import { updateEdge } from './core-repo-crud.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import { isByMe, needMe } from './research-guard.mjs';
import { confidenceOf } from './research-confidence.mjs';
import { earlierOf, isMyLink } from './research-mine.mjs';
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

const isFor = (one) => one.isMine && !one.isFrom && one.kind !== 'rests_on';

/** What the screen shows of a note. Only what the user stands behind counts as evidence. */
export function readResearch(studioDb, id) {
  const node = studioDb.db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
  if (!hasSteps(studioDb)) return { isOn: false };
  const links = linksOf(studioDb, id);
  const step = stepOf(studioDb, node, { hasEvidence: links.some(isFor) });
  const all = { isOn: true, canChange: isByMe(), rev: node.rev, step, links };
  if (!step) return all;
  const confidence = confidenceOf(studioDb.db, node, links, (one) => stepOf(studioDb, one));
  return { ...all, confidence, earlier: earlierOf(studioDb.db, node) };
}

/** Whether `to` rests on `from` already, with others in between or not. */
function wouldLoop(db, from, to) {
  const next = db
    .prepare(`SELECT to_id FROM edges WHERE from_id = ? AND kind = 'rests_on' AND deleted_at IS NULL`)
    .pluck();
  const seen = new Set([to]);
  for (const id of seen) {
    if (id === from) return true;
    for (const one of next.all(id)) seen.add(one);
  }
  return false;
}

function needWhy(why) {
  if (typeof why !== 'string' || !why.trim()) throw new Refusal('schema', 'Say why.');
  if (why.length > MOST_LETTERS) throw new Refusal('schema', `The reason can hold ${MOST_LETTERS} characters.`);
  return why.trim();
}

/** Stands behind a link that is there, such as one that an assistant made, with this reason or with the one it has. */
export function standBehind(repo, { id, rev, why }, ctx = {}) {
  needMe();
  needSteps(repo.studioDb);
  const edge = repo.studioDb.db.prepare(`SELECT * FROM edges WHERE id = ? AND ${OF_THESE}`).get(id);
  if (!edge) throw new Refusal('not_found', 'That link is no longer there.');
  const props = propsOf(edge);
  const next = { ...props, why: needWhy(why ?? props.why), research: { at: nowUtcZ() } };
  return updateEdge(repo.studioDb, id, rev, { properties_json: next }, { ...ctx, isRevStated: true });
}

/** Joins two notes, with the reason. */
export function joinSteps(repo, { kind, from, to, why }, ctx = {}) {
  needMe();
  needSteps(repo.studioDb);
  if (!LINKS.includes(kind)) throw new Refusal('schema', `A link must be one of: ${LINKS.join(', ')}.`);
  const reason = needWhy(why);
  if (from === to) throw new Refusal('schema', 'A note can’t be evidence for itself, or rest on itself.');
  return repo.studioDb.writeImmediate((db) => {
    if (kind === 'rests_on' && wouldLoop(db, from, to)) {
      throw new Refusal('schema', 'That note rests on this one already, so this one can’t rest on it.');
    }
    const joined = joinedTo(repo, db);
    const old = db.prepare(`SELECT * FROM edges WHERE from_id = ? AND to_id = ? AND kind = ? AND ${OF_THESE}`);
    const edge = old.get(from, to, kind);
    if (edge) return standBehind(joined, { id: edge.id, rev: edge.rev, why: reason }, ctx);
    const properties_json = { why: reason, research: { at: nowUtcZ() } };
    return joined.createEdge({ from_id: from, to_id: to, kind, properties_json }, ctx);
  }).result;
}
