// What changed in a note since a place was frozen on a dated copy of it (#3457): each change that matters, how many others
// there are, and what still waits for the user. Then the user updates the place, or stays, which is remembered.
import crypto from 'node:crypto';
import { STAY, copyOf, drawn, frozen, isGone, placesIn, rowOf, seenOf } from './baseline-places.mjs';
import { asWords, partsBetween, partsOfRows } from './core-repo-change-words.mjs';
import { listFields } from './core-repo-fields.mjs';
import { canonicalJson, nowUtcZ } from './core-repo-helpers.mjs';
import { writerOf } from './core-repo-history.mjs';
import { logRevision } from './core-revisions.mjs';
import { reasonsIn, withoutReasons } from './reasons.mjs';
import { Refusal, isSafeId } from './schema.mjs';

const MOST = 50;
const nameOf = (node) => node?.title || 'Untitled';
const bare = (node) => ({ ...node, content_json: withoutReasons(node.content_json) });
const isSaid = (one) => !one.isLook && Boolean(one.was || one.now);
const isSame = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/** The parts that say something else, and how many there are that only look different. */
function compare(was, now) {
  const parts = partsBetween(bare(was), bare(now));
  const said = parts.filter(isSaid);
  return { said, rest: parts.length - said.length };
}

/** Who last changed what a note says since then, and why. One that gives a reason comes first. A tick says nothing. */
function whyOf(db, id, { since, asAt }) {
  const rows = db
    .prepare(
      `SELECT * FROM revisions WHERE table_name = 'nodes' AND record_id = @id AND recorded_at >= @since
         AND (@asAt IS NULL OR rev_id <= @asAt) ORDER BY why IS NULL, rev_id DESC LIMIT ${MOST}`,
    )
    .all({ id, since, asAt: asAt ?? null });
  const row = rows.find((one) => partsOfRows(db, [one]).parts.some(isSaid));
  if (!row) return {};
  return { by: writerOf(row), who: row.agent_name, why: row.why, at: row.recorded_at };
}

/** The answers of formulas that no note holds, where they came out different. */
function answersBetween(db, id, copy, newest) {
  const [was, now] = [copy, newest].map((one) => one.answers?.[id] ?? {});
  return listFields(db)
    .filter(
      (field) => Object.hasOwn(was, field.id) && Object.hasOwn(now, field.id) && !isSame(was[field.id], now[field.id]),
    )
    .map((field) => ({ name: field.name, was: asWords(was[field.id]), now: asWords(now[field.id]), isLook: false }));
}

function between(db, copy, newest) {
  const [then, now] = [copy, newest].map((one) => new Map([one, ...one.items].map((it) => [it.node.id, it])));
  const changes = [];
  let rest = 0;
  const add = (it, state, parts) => {
    const { node, asAt } = it;
    const known = state === 'removed' ? {} : { reasons: reasonsIn(node.content_json) };
    const made = whyOf(db, node.id, { since: copy.frozenAt, asAt });
    changes.push({ id: node.id, title: nameOf(node), state, parts, ...known, ...made });
  };
  for (const [id, it] of now) {
    const was = then.get(id);
    if (!was) {
      add(it, 'added', []);
      continue;
    }
    const found = compare(was.node, it.node);
    const said = [...found.said, ...answersBetween(db, id, copy, newest)];
    if (said.length > 0) add(it, 'changed', said);
    rest += found.rest;
  }
  for (const [id, it] of then) if (!now.has(id)) add(it, 'removed', []);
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
      : compare(one.node, live).said;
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
  const newest = drawn(db, note);
  if (!copy || !newest || isGone(db, rowOf(db, note))) throw new Refusal('not_found', 'That dated copy is gone.');
  return { copy, newest };
}

export function changesSince(studioDb, given) {
  const { db } = studioDb;
  const read = db.transaction(() => {
    const { copy, newest } = readBoth(db, given);
    const { changes, rest } = between(db, copy, newest);
    return {
      ...{
        frozen_at: copy.frozenAt,
        seen: seenOf(newest),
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
    const copy = seen ? copyOf(db, { note, seen }, ctx).kept : null;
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
