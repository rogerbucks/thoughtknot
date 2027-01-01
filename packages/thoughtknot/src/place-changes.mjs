// What changed in a note since a place was frozen on a dated copy of it (#3457): each change that matters, how many others
// there are, and what still waits for the user. Then the user updates the place, or stays, which is remembered.
import crypto from 'node:crypto';
import {
  STAY,
  copyOf,
  drawn,
  frozen,
  isGone,
  looksTheSame,
  placesIn,
  rowOf,
  saysTheSame,
  seenOf,
  withStrokes,
} from './baseline-places.mjs';
import { changesInData } from './core-data-copies.mjs';
import { answerPart } from './core-repo-change-fields.mjs';
import { partsBetween, partsOfRows } from './core-repo-change-words.mjs';
import { evidenceOf } from './evidence.mjs';
import { listFields } from './core-repo-fields.mjs';
import { canonicalJson, nowUtcZ } from './core-repo-helpers.mjs';
import { writerOf } from './core-repo-history.mjs';
import { writersOfReasons } from './core-repo-reasons.mjs';
import { logRevision } from './core-revisions.mjs';
import { reasonsIn, withoutReasons } from './reasons.mjs';
import { Refusal, isSafeId } from './schema.mjs';

const MOST = 50;
const nameOf = (node) => node?.title || 'Untitled';
const bare = (node) => ({ ...node, content_json: withoutReasons(node.content_json) });
const isSaid = (one) => !one.isLook && Boolean(one.was || one.now || one.file);
const isSame = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** The parts that say something else, and how many there are that only look different. */
function compare(db, was, now) {
  const parts = partsBetween(db, bare(was), bare(now));
  const said = parts.filter(isSaid);
  return { said, rest: parts.length - said.length };
}

/** The newest change since the copy that did this, and who made it and why. A tick says nothing. */
function whyOf(db, { table, id, rev = 0, asAt = null }, fits) {
  const row = db
    .prepare(
      `SELECT * FROM revisions WHERE table_name = @table AND record_id = @id AND record_rev > @rev
         AND (@asAt IS NULL OR rev_id <= @asAt) ORDER BY rev_id DESC LIMIT ${MOST}`,
    )
    .all({ table, id, rev, asAt })
    .find(fits);
  return row ? { by: writerOf(row), who: row.agent_name, why: row.why, at: row.recorded_at } : null;
}

/** Who changed what an item says, put it in, or took it out. */
function madeBy(db, state, { node, place, asAt }, was) {
  const isOp = (op) => (row) => row.op === op;
  const ofPlace = { table: 'placements', id: place?.id ?? '' };
  if (state === 'added') return whyOf(db, ofPlace, isOp('insert'));
  if (state === 'removed') {
    return whyOf(db, ofPlace, isOp('delete')) ?? whyOf(db, { table: 'nodes', id: node.id }, isOp('delete'));
  }
  const given = { table: 'nodes', id: node.id, rev: was.node.rev, asAt };
  return whyOf(db, given, (row) => partsOfRows(db, [row]).parts.some(isSaid));
}

/** The answers of formulas that no note holds, where they came out different. */
function answersBetween(db, id, copy, newest) {
  const [was, now] = [copy, newest].map((one) => one.answers?.[id] ?? {});
  return listFields(db)
    .filter(
      (field) => Object.hasOwn(was, field.id) && Object.hasOwn(now, field.id) && !isSame(was[field.id], now[field.id]),
    )
    .map((field) => answerPart(field, was[field.id], now[field.id]));
}

/** What is different in a data table, and who changed it last. */
function addData(studioDb, given, { copy, newest }, out) {
  if (!newest.data) return;
  const { db } = studioDb;
  const { parts, rest } = changesInData(studioDb, given.note, given.kept);
  const one = out.changes.find(({ id }) => id === newest.node.id);
  if (parts.length === 0) {
    // With nothing else, it is counted as one already.
    if (one) out.rest += rest;
    return;
  }
  const { node } = newest;
  const made = whyOf(
    db,
    { table: 'datasets', id: node.id },
    (row) => row.op === 'batch' && row.rev_id > copy.data.as_at,
  );
  if (one) {
    one.parts.push(...parts);
    if (made && made.at > (one.at ?? '')) Object.assign(one, made);
  } else out.changes.push({ id: node.id, title: nameOf(node), state: 'changed', parts, ...made });
  // Without any words of its own, the table was counted as one.
  out.rest = one ? out.rest + rest : rest;
}

function between(db, copy, newest) {
  const [then, now] = [copy, newest].map((one) => new Map([one, ...one.items].map((it) => [it.node.id, it])));
  const changes = [];
  const sources = new Map();
  let rest = 0;
  const add = (it, state, parts, was = null) => {
    const { node } = it;
    const known =
      state === 'removed'
        ? {}
        : {
            reasons: reasonsIn(node.content_json),
            writers: writersOfReasons(db, node),
            evidence: evidenceOf(db, node, sources),
          };
    const made = madeBy(db, state, it, was);
    changes.push({ id: node.id, title: nameOf(node), state, parts, ...known, ...made });
  };
  for (const [id, it] of now) {
    const was = then.get(id);
    if (!was) {
      add(it, 'added', []);
      continue;
    }
    const found = compare(db, was.node, it.node);
    const said = [...found.said, ...answersBetween(db, id, copy, newest)];
    if (said.length > 0) add(it, 'changed', said, was);
    rest += found.rest + (looksTheSame(was, it) ? 0 : 1);
  }
  for (const [id, it] of then) if (!now.has(id)) add(it, 'removed', []);
  // Something that has no words of its own. The place still asks, so the choice has to be here.
  if (changes.length + rest === 0 && !saysTheSame(copy, newest)) rest = 1;
  return { changes, rest };
}

/** What an assistant changed that the user has not looked at. No place shows it, so it can't be chosen here. */
function waitingIn(db, newest) {
  const pieces = [{ ...newest, isWaiting: newest.isRootWaiting }, ...newest.items].filter((one) => one.isWaiting);
  return pieces.flatMap((one) => {
    const { id } = one.node;
    const live = rowOf(db, id);
    const parts = live.deleted_at
      ? [{ name: 'Whole note', was: nameOf(one.node), now: '' }]
      : compare(db, one.node, live).said;
    if (one.places && !live.deleted_at) {
      const had = new Set(one.places.map((place) => place.child_id));
      const fresh = placesIn(db, id).filter((place) => !had.has(place.child_id));
      parts.push(...fresh.map((place) => ({ name: 'Items', was: '', now: nameOf(rowOf(db, place.child_id)) })));
    }
    return [{ id, title: nameOf(one.node), parts }];
  });
}

function readBoth(db, { note, kept }) {
  if (!isSafeId(note) || !isSafeId(kept)) throw new Refusal('schema', 'A note and its dated copy are required.');
  const copy = frozen(db, note, kept);
  const live = drawn(db, note);
  const newest = live && withStrokes(db, live);
  if (!copy || !newest || isGone(db, rowOf(db, note))) throw new Refusal('not_found', 'That dated copy is gone.');
  return { copy, newest };
}

export function changesSince(studioDb, given) {
  const { db } = studioDb;
  const read = db.transaction(() => {
    const { copy, newest } = readBoth(db, given);
    const found = between(db, copy, newest);
    addData(studioDb, given, { copy, newest }, found);
    const { changes, rest } = found;
    return {
      ...{
        frozen_at: copy.frozenAt,
        seen: seenOf(db, newest),
        count: changes.length,
        changes: changes.slice(0, MOST),
        rest,
      },
      waiting: waitingIn(db, newest),
    };
  });
  return read.deferred();
}

/** Stays on the dated copy, until there is another change. `seen` is what was on the screen, or null to ask again. */
export function stayOn(studioDb, { note, kept, seen = null }, ctx) {
  return studioDb.writeImmediate((db) => {
    readBoth(db, { note, kept });
    const copy = seen ? copyOf(db, { note, seen }, ctx, { isMark: true }).kept : null;
    logRevision(db, {
      ...{
        txId: `review/${crypto.randomUUID()}`,
        recordRev: 1,
        tableName: 'reviews',
        recordId: `${STAY}${kept}`,
        op: 'batch',
      },
      ...{ diff: { entries: [], kind: 'stay', seen_copy: copy }, recordedAt: nowUtcZ(), source: ctx.source },
      ...{ actorKind: ctx.actorKind, actorId: ctx.actorId },
    });
    return { stays: Boolean(copy) };
  }).result;
}
