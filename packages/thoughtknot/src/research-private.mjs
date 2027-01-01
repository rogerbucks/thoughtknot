// What private notes say of a research note (#3573, docs/design/research-steps.md, "Private notes"). All of it is saved in the
// private vault, on a stand-in for the research note: the links, the challenges, their answers, and a result that the user
// gives for a private reason. The research note and its vault are only read here. Only the signed-in browser gets any of it.
import { createExternalRefStub } from './core-repo-slice5.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { logChallenge, speaksAgainst } from './research-challenge-guard.mjs';
import { answerAll, answerChallenge, challengesOf, decisionsOn, entriesOf, openOn } from './research-challenges.mjs';
import { sureOf } from './research-confidence.mjs';
import { needMe } from './research-guard.mjs';
import { joinSteps, linksOf, readResearch, standBehind } from './research-links.mjs';
import { listRecheck, needSeen, readWhy, recheckIn } from './research-recheck.mjs';
import { hasSteps, needSteps, setResearch, setSteps, stepOf } from './research-steps.mjs';
import { Refusal } from './schema.mjs';

const KINDS = ['contradicts', 'supports'];
const FAILED = new Set(['refuted', 'inconclusive', 'withdrawn']);
const live = (db, id) => db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
const IS_STAND_IN = `kind = 'external_ref' AND deleted_at IS NULL
  AND json_extract(properties_json, '$.research_stand_in') = 1`;
const TARGET = "json_extract(content_json, '$.target_node_id')";

const standInOf = (db, id) =>
  db.prepare(`SELECT * FROM nodes WHERE ${IS_STAND_IN} AND ${TARGET} = ? ORDER BY created_at, rowid LIMIT 1`).get(id);

/** The id of the research note that this private one stands for, or null. */
export const targetOf = (node) => JSON.parse(node?.content_json || '{}').target_node_id ?? null;

/** The private vault has the steps when Research has them. */
export function followSteps({ research, privateRepo }) {
  const isOn = hasSteps(research);
  if (hasSteps(privateRepo.studioDb) !== isOn) setSteps(privateRepo.studioDb, isOn);
}

/** The statement and the decisions of a research note, which its stand-in can't know. */
const aboutNote = (research, id) => {
  const { title: statement, rev } = live(research.db, id) ?? {};
  return { statement, rev, decisions: decisionsOn(research.db, id) };
};

function needNote(research, id) {
  const node = live(research.db, String(id));
  if (!node) throw new Refusal('not_found', 'That note is no longer in Research.');
  return node;
}

/** Runs `fn` on the stand-in of a research note, in the private vault. It is made when there is none, and has its title. */
function onStandIn({ research, privateRepo }, id, ctx, fn) {
  const node = needNote(research, id);
  return privateRepo.studioDb.writeImmediate((db) => {
    const repo = joinedTo(privateRepo, db);
    let own = standInOf(db, node.id);
    own ??= createExternalRefStub(
      repo.studioDb,
      repo,
      {
        ...{
          target_node_id: node.id,
          snapshot_hash: sha256Canonical([node.title, node.content_json]),
          title: node.title,
        },
        properties_json: { research_stand_in: true },
      },
      ctx,
    );
    if (own.title !== node.title)
      own = repo.updateNode(own.id, own.rev, { title: node.title }, { ...ctx, isRevStated: true });
    return fn({ db, repo, own, node, about: aboutNote(research, node.id) });
  }).result;
}

/** A private note speaks for or against a research note. */
export function joinPrivately(both, { from, about: id, kind, why }, ctx = {}) {
  needMe();
  needSteps(both.research);
  if (!KINDS.includes(kind)) throw new Refusal('schema', `A private link must be one of: ${KINDS.join(', ')}.`);
  if (!live(both.privateRepo.studioDb.db, String(from)))
    throw new Refusal('not_found', 'That note is no longer in Private.');
  return onStandIn(both, id, ctx, ({ db, repo, own, node }) => {
    const edge = joinSteps(repo, { kind, from, to: own.id, why }, ctx);
    openForRefuted(db, edge, node);
    return edge;
  });
}

/** Evidence for a research note that was refuted speaks against that. The stand-in doesn't know of it. */
function openForRefuted(db, { id, kind: link, from_id: from, to_id: note, properties_json: props }, about) {
  if (link !== 'supports' || !speaksAgainst(link, about.content_json)) return;
  const says = { link, from, source: live(db, from).title, statement: about.title, why: JSON.parse(props).why };
  logChallenge(db, { kind: 'open', note, id, ...says });
}

/** Stands behind a link in Private. A new reason opens again what was answered. */
export function standBehindPrivately(both, given, ctx = {}) {
  needMe();
  return both.privateRepo.studioDb.writeImmediate((db) => {
    const whyOf = (edge) => JSON.parse(edge?.properties_json || '{}').why;
    const repo = joinedTo(both.privateRepo, db);
    const old = db.prepare('SELECT * FROM edges WHERE id = ?').get(String(given.id));
    const before = whyOf(old);
    // The stand-in has the title of now before anything is logged under it.
    const own = old && live(db, old.to_id);
    const title = own && live(both.research.db, targetOf(own))?.title;
    if (title && title !== own.title) repo.updateNode(own.id, own.rev, { title }, { ...ctx, isRevStated: true });
    const edge = standBehind(repo, given, ctx);
    const about = live(both.research.db, targetOf(live(db, edge.to_id)));
    if (about && before !== whyOf(edge)) openForRefuted(db, edge, about);
    return edge;
  }).result;
}

/** The user's answer to what a private note says. It stays in the private vault. */
export function answerPrivately(both, { note, ...given }) {
  needMe();
  const own = standInOf(both.privateRepo.studioDb.db, String(note));
  if (!own) throw new Refusal('not_found', 'That is no longer there.');
  return answerChallenge(both.privateRepo, { ...given, note: own.id }, { about: aboutNote(both.research, note) });
}

/**
 * What the user makes of a research note for a private reason: its result, or how likely it is. `rev` is the version of the
 * note that they saw, and `seen` the newest entry of each private challenge that they saw.
 */
export function settlePrivately(both, { note, rev, seen, change }, ctx = {}) {
  needMe();
  needSteps(both.research);
  const step = stepOf(both.research, needNote(both.research, note))?.step;
  if (!step) throw new Refusal('schema', 'That note is no step in research.');
  const { result, likelihood } = change ?? {};
  const given = Object.fromEntries(Object.entries({ result, likelihood }).filter(([, one]) => one !== undefined));
  return onStandIn(both, note, ctx, ({ db, repo, own, about }) => {
    const isNew = openOn(db, own.id, about).some((one) => !seen?.includes?.(one.rev));
    if (rev !== about.rev || (result?.why && isNew))
      throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
    const saved = setResearch(repo, { id: own.id, rev: own.rev, change: { step, ...given } }, ctx);
    if (result?.why) answerAll(db, own.id, result, about);
    return saved;
  });
}

/** Keeps a research note as it is, where a private note is why it should be looked at again. */
export function keepPrivately(both, { note, why, causes }, ctx = {}) {
  needMe();
  const reason = readWhy(why);
  return onStandIn(both, note, ctx, ({ db, own }) => {
    const all = recheckIn(both.research.db, recheckOf(both))(String(note));
    const now = needSeen(
      all.filter((one) => one.isPrivate),
      causes,
    );
    logChallenge(db, { kind: 'recheck', note: own.id, why: reason, causes: now });
    return { kept: now.length };
  });
}

/** What the user made of a research note for a private reason, when that still says what the note says. */
function privateStep(both, own, title) {
  const step = own && stepOf(both.privateRepo.studioDb, own);
  if (!step) return null;
  const isOfNow = (one) => (one ? { ...one, isOfNow: one.isOfNow && own.title === title } : one);
  return { ...step, result: isOfNow(step.result), likelihood: isOfNow(step.likelihood) };
}

/** What private notes add to what should be looked at again. */
function recheckOf(both) {
  const { db } = both.privateRepo.studioDb;
  const troubles = new Map();
  const standIns = db.prepare(`SELECT * FROM nodes WHERE ${IS_STAND_IN}`).all();
  for (const own of standIns) {
    const id = targetOf(own);
    const node = live(both.research.db, id);
    if (!node) continue;
    const of = (why, version) => ({
      id,
      title: node.title,
      why,
      version: `private ${why} ${version}`,
      isPrivate: true,
    });
    const { result } = privateStep(both, own, node.title) ?? {};
    const open = challengesOf(db, own.id, aboutNote(both.research, id)).filter((one) => one.state === 'open');
    if (result?.isOfNow && FAILED.has(result.is)) troubles.set(id, of(result.is, result.at));
    else if (open.length > 0) troubles.set(id, of('challenged', open.map((one) => one.rev).join(' ')));
    else if (result && !result.isOfNow) troubles.set(id, of('changed', node.title));
  }
  const kept = (id) => {
    const own = standIns.find((one) => targetOf(one) === id);
    if (!own) return [];
    return entriesOf(db, own.id).flatMap((one) => (one.kind === 'recheck' && one.isMe ? one.causes : []));
  };
  return { troubles, kept };
}

/** A research note with what private notes say of it laid over it. */
export function readWithPrivate(both, id) {
  needMe();
  const node = needNote(both.research, id);
  const { studioDb } = both.privateRepo;
  const own = standInOf(studioDb.db, node.id);
  const stepIn = (one) => stepOf(studioDb, one);
  const mark = (one) => ({ ...one, isPrivate: true, sure: sureOf(live(studioDb.db, one.note.id), stepIn) });
  const challenges = own ? challengesOf(studioDb.db, own.id, aboutNote(both.research, node.id)) : [];
  const found = readResearch(both.research, node.id, {
    links: own ? linksOf(studioDb, own.id).map(mark) : [],
    challenges: challenges.map((one) => ({
      ...one,
      isPrivate: true,
      from: live(studioDb.db, one.from) ? one.from : null,
    })),
    recheck: recheckOf(both),
  });
  return { ...found, privateStep: privateStep(both, own, node.title) };
}

/** A private note, with where the research notes are that it speaks about. */
export function readPrivate(both, id) {
  const { studioDb } = both.privateRepo;
  const found = readResearch(studioDb, id, { isOn: hasSteps(both.research) });
  if (!found.links) return found;
  const standIn = studioDb.db.prepare(`SELECT * FROM nodes WHERE id = ? AND ${IS_STAND_IN}`);
  const links = found.links.map((link) => {
    const target = targetOf(standIn.get(link.note.id));
    if (target === null) return link;
    const node = live(both.research.db, target);
    const note = { ...link.note, title: node?.title ?? link.note.title };
    return { ...link, note, about: { id: target, isGone: !node } };
  });
  return { ...found, links };
}

/** What the cards in the review of Private need to know of Research. */
export const aboutResearch = (both) => ({
  of(id) {
    const own = both.privateRepo.studioDb.db.prepare(`SELECT * FROM nodes WHERE id = ? AND ${IS_STAND_IN}`).get(id);
    if (!own) return null;
    const target = targetOf(own);
    const node = live(both.research.db, target);
    return {
      id: target,
      isGone: !node,
      title: node?.title ?? own.title,
      now: node && aboutNote(both.research, target),
    };
  },
  /** The research notes to look at again because of a private one. */
  recheck: () =>
    listRecheck(both.research.db, recheckOf(both)).flatMap(({ note, causes }) => {
      const mine = causes.filter((one) => one.isPrivate);
      return mine.length > 0 ? [{ note: { ...note, about: { id: note.id, isGone: false } }, causes: mine }] : [];
    }),
});
