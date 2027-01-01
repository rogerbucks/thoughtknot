// What waits for the user since the version of a note that they stand behind (#3457), one change at a time. A change is
// kept, or taken back with Undo. Once nothing in a note is left to decide, the note as it is now is what they stand
// behind. What was decided is written in the change log, so another device knows it too.
import crypto from 'node:crypto';
import { startsAs } from './baseline-places.mjs';
import { asWords } from './core-repo-change-values.mjs';
import { partsBetween, partsOfRows } from './core-repo-change-words.mjs';
import { withGoneFields } from './core-repo-change-looks.mjs';
import { checkAgain } from './core-repo-checks.mjs';
import { nowUtcZ, sha256Canonical } from './core-repo-helpers.mjs';
import { canTakeBack, describeEntry, rowsOfEntry, wasUndone } from './core-repo-steps.mjs';
import { readRow } from './core-repo-undo-rows.mjs';
import { undoStep } from './core-repo-undo.mjs';
import { logRevision } from './core-revisions.mjs';
import { evidenceOf } from './evidence.mjs';
import { writersOfReasons } from './core-repo-reasons.mjs';
import { reasonsIn } from './reasons.mjs';
import { researchCards } from './research-review.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

/** The entries of the log that say what the user decided about a change. */
export const REVIEWS = 'reviews';
const NOTE = 'note/';
const MOST = 50;
const MOST_AT_ONCE = 500;
/** Loading or undoing a folder is the user's own doing (#3589). */
const OTHERS = `r.actor_kind <> 'human' AND r.actor_id <> 'app-window' AND r.actor_id NOT LIKE 'app-window/%'
  AND NOT (r.actor_kind = 'importer' AND r.actor_id = 'folder-load')
  AND r.tx_id NOT LIKE 'undo/%' AND r.table_name NOT IN ('steps', 'clashes', 'reviews', 'challenges', 'exports', 'workflow', 'settings')`;
const OF_NOTE = `((r.table_name = 'nodes' AND r.record_id = @id)
  OR (r.table_name = 'placements' AND r.record_id IN (SELECT p.id FROM placements p WHERE p.parent_id = @id))
  OR (r.table_name = 'ink_strokes' AND (r.record_id = @id
    OR r.record_id IN (SELECT s.stroke_id FROM ink_strokes s WHERE s.ink_node_id = @id))))`;

/** Changes when anything is added to a change, so that a decision covers only what was on screen. */
const seenOf = (rows) => sha256Canonical(rows.map((r) => [r.rev_id, r.record_rev, r.diff_json]));

/** The notes with something waiting: from when, and which of the items in it changed. */
function waitingNotes(db) {
  const notes = new Map();
  const own = db.prepare(
    `SELECT b.* FROM baselines b JOIN nodes n ON n.id = b.node_id
     WHERE b.is_current = 1 AND b.waiting_since IS NOT NULL AND b.kind = 'user' ORDER BY b.waiting_since, b.rowid`,
  );
  for (const base of own.all()) notes.set(base.node_id, { id: base.node_id, base, items: [] });
  // An item without a tick of its own is part of what the user stood behind in the note that it is in.
  const inside = db.prepare(
    `SELECT h.node_id AS item, MIN(h.as_at_rev_id) AS since, b.node_id AS note FROM baselines h
       JOIN placements p ON p.child_id = h.node_id AND p.deleted_at IS NULL
       JOIN baselines b ON b.node_id = p.parent_id AND b.is_current = 1 AND b.kind = 'user'
     WHERE h.kind = 'hold' AND h.waiting_since IS NOT NULL AND h.as_at_rev_id >= COALESCE(b.ticked_rev_id, 0)
     GROUP BY h.node_id, b.node_id`,
  );
  for (const { item, since, note } of inside.all()) {
    if (!notes.has(note)) notes.set(note, { id: note, base: null, items: [] });
    notes.get(note).items.push({ id: item, since });
  }
  return [...notes.values()];
}

/** The names of the changes that others made to a note since then, oldest first. */
function changesOf(db, note) {
  const find = db.prepare(
    `SELECT r.tx_id, MIN(r.rev_id) AS first FROM revisions r WHERE r.rev_id > @since AND ${OTHERS} AND ${OF_NOTE}
     GROUP BY r.tx_id ORDER BY first`,
  );
  const own = note.base ? find.all({ id: note.id, since: note.base.as_at_rev_id }) : [];
  const items = note.items.flatMap(({ id, since }) => find.all({ id, since }));
  return [...own, ...items].map((one) => one.tx_id);
}

const lastDecision = (db, id) => {
  const last = db
    .prepare(
      `SELECT diff_json FROM revisions WHERE table_name = '${REVIEWS}' AND record_id = ? ORDER BY rev_id DESC LIMIT 1`,
    )
    .get(id);
  return last ? JSON.parse(last.diff_json) : null;
};

/** Whether the user decided this, as it is now. Undoing the tick or the change that came with it opens it again. */
function isDecided(db, id, seen) {
  const last = lastDecision(db, id);
  return last?.kind === 'keep' && last.seen === seen && !last.entries.some((entry) => wasUndone(db, entry));
}

const theNote = (db, id) => ({ id, title: readRow(db, 'nodes', id)?.title || 'Untitled' });
const who = (row) => ({ who: row.agent_name, why: row.why, job: row.job, at: row.recorded_at });

/** What matters most comes first: decisions, what is gone, then numbers. What only looks different comes last. */
function weigh(db, noteId, { parts }) {
  if (parts.length > 0 && parts.every((one) => one.isLook)) return 4;
  if (startsAs(readRow(db, 'nodes', noteId)) === 'frozen') return 0;
  if (parts.some((one) => one.was && !one.now)) return 1;
  const numbers = (text) => (text.match(/\d+/g) ?? []).join(' ');
  return parts.some((one) => numbers(one.was) !== numbers(one.now)) ? 2 : 3;
}

function changeCard(db, step, notes) {
  const rows = rowsOfEntry(db, step);
  const seen = seenOf(rows);
  const what = partsOfRows(db, rows);
  const [first] = notes;
  return {
    id: step,
    kind: 'change',
    seen,
    label: describeEntry(db, rows).label,
    ...who(rows.at(-1)),
    note: theNote(db, first),
    others: notes.slice(1).map((id) => theNote(db, id)),
    ...what,
    weight: Math.min(...notes.map((id) => weigh(db, id, what))),
    can_undo: canTakeBack(rows),
  };
}

const HERE = 'n.id = r.record_id AND n.deleted_at IS NULL';
function clashCards(db) {
  const rows = db
    .prepare(`SELECT r.* FROM revisions r JOIN nodes n ON ${HERE} WHERE r.table_name = 'clashes' ORDER BY r.rev_id`)
    .all();
  return rows.flatMap((row) => {
    const seen = seenOf([row]);
    if (isDecided(db, row.tx_id, seen)) return [];
    const { stands, other, base } = JSON.parse(row.diff_json);
    const note = theNote(db, row.record_id);
    const versions = { stands: asWords(stands), other: asWords(other), base: asWords(base) };
    return [
      { id: row.tx_id, kind: 'clash', seen, label: `Two versions in "${note.title}"`, ...who(row), note, versions },
    ];
  });
}

/** For a change that the log can't name, such as one by an older app: all of what differs, as one. */
function wholeCard(db, { id, base }) {
  const now = readRow(db, 'nodes', id);
  const seen = sha256Canonical([base?.id ?? null, now.rev, now.deleted_at]);
  const note = theNote(db, id);
  const parts = now.deleted_at
    ? [{ name: 'Whole note', was: note.title, now: '', isLook: false }]
    : partsBetween(db, base ? JSON.parse(base.node_json) : now, now).map((part) =>
        part.look?.kind === 'layout' ? withGoneFields(db, part, id, null) : part,
      );
  return {
    ...{ id: `${NOTE}${id}`, kind: 'note', seen, label: `"${note.title}" reads differently now`, note, parts, more: 0 },
    ...{ who: null, why: null, job: null, at: base?.waiting_since ?? now.updated_at, weight: 3, can_undo: false },
  };
}

/** Everything that waits, and for each note what is left to decide in it. Without the cards, it is only counted. */
function readWaiting(db, { isCount = false } = {}) {
  const byStep = new Map();
  const notes = new Map();
  const cards = [];
  for (const note of waitingNotes(db)) {
    const open = [];
    let decided = 0;
    for (const step of new Set(changesOf(db, note))) {
      if (wasUndone(db, step)) continue;
      if (isDecided(db, step, seenOf(rowsOfEntry(db, step)))) decided += 1;
      else open.push(step);
    }
    for (const step of open) byStep.set(step, [...(byStep.get(step) ?? []), note.id]);
    notes.set(note.id, { note, open: new Set(open), decided });
    // A note that the user let an assistant delete stays in the bin, with nothing left to decide.
    if (open.length > 0 || (decided > 0 && readRow(db, 'nodes', note.id).deleted_at)) continue;
    const card = wholeCard(db, note);
    notes.get(note.id).open.add(card.id);
    cards.push(card);
  }
  const clashes = clashCards(db).map((one) => ({ ...one, weight: 0.5 }));
  for (const card of clashes) notes.get(card.note.id)?.open.add(card.id);
  if (isCount) return clashes.length + byStep.size + cards.length;
  const changes = [...byStep].map(([step, ids]) => changeCard(db, step, ids));
  return { notes, cards: [...clashes, ...changes, ...cards] };
}

/** What waits for the user, the most important first. The order stays the same while nothing changes. */
export function listReview(studioDb, research = null) {
  const { db } = studioDb;
  const read = db.transaction(() => [...readWaiting(db).cards, ...researchCards(db, research)]);
  const all = read.deferred();
  const order = (a, b) => a.weight - b.weight || a.at.localeCompare(b.at) || a.id.localeCompare(b.id);
  const cards = all.sort(order).map(({ weight, ...card }) => ({ ...card, is_small: weight === 4 }));
  const sources = new Map();
  const changes = cards.slice(0, MOST).map((card) => {
    const node = readRow(db, 'nodes', card.note.id);
    const reasons = reasonsIn(node?.content_json);
    const known = { reasons, writers: writersOfReasons(db, node), evidence: evidenceOf(db, node, sources) };
    return { ...card, note: { ...card.note, ...known } };
  });
  return { count: cards.length, small: cards.filter((one) => one.is_small).length, changes };
}

export const countReview = ({ db }, research = null) =>
  db.transaction(() => readWaiting(db, { isCount: true }) + researchCards(db, research).length).deferred();

const isUser = (ctx) => ctx.actorKind === 'human';
function needUser(ctx) {
  if (!isUser(ctx)) throw new Refusal('forbidden', 'Only the user can decide what is kept.');
}
const ctxOf = ({ actorKind, actorId, source, txId }) => ({ actorKind, actorId, source, txId, now: nowUtcZ() });

function decide(db, ctx, id, decision) {
  logRevision(db, {
    ...{ txId: `review/${crypto.randomUUID()}`, recordRev: 1, tableName: REVIEWS, recordId: id, op: 'batch' },
    ...{ diff: { entries: [], ...decision }, recordedAt: ctx.now, source: ctx.source },
    ...{ actorKind: ctx.actorKind, actorId: ctx.actorId },
  });
}

function readGiven(changes) {
  const isGiven = (one) => isPlainObject(one) && typeof one.id === 'string' && typeof one.seen === 'string';
  if (!Array.isArray(changes) || !changes.every(isGiven))
    throw new Refusal('schema', 'Each change needs an id and seen.');
  if (changes.length > MOST_AT_ONCE) throw new Refusal('oversized', `At most ${MOST_AT_ONCE} changes at once.`);
  return changes;
}

/** Ticks the notes in which nothing is left to decide. Their baseline is then the note as it is now. */
function setFinished(db, ctx, notes, done) {
  const entries = [];
  const set = [];
  for (const [id, { open }] of notes) {
    if (![...open].every((one) => done.has(one)) || readRow(db, 'nodes', id).deleted_at) continue;
    entries.push(checkAgain(db, id, ctx));
    set.push(id);
  }
  return { entries, set };
}

/**
 * Keeps changes. When one of them grew since it was shown, nothing is kept and the user looks again. What someone else
 * added in the meantime is not in the list, so it stays open, and so does its note.
 */
export function keepChanges(studioDb, { changes }, rawCtx) {
  needUser(rawCtx);
  const ctx = ctxOf(rawCtx);
  const given = readGiven(changes);
  return studioDb.writeImmediate((db) => {
    const { notes, cards } = readWaiting(db);
    const byId = new Map(cards.map((one) => [one.id, one]));
    if (!given.every((one) => byId.get(one.id)?.seen === one.seen)) {
      throw new Refusal('conflict', 'This changed while you were reading it. Look again before you decide.');
    }
    const done = new Set(given.map((one) => one.id));
    const touched = [...notes].filter(([, { open }]) => [...open].some((one) => done.has(one)));
    const { entries, set } = setFinished(db, ctx, touched, done);
    for (const { id, seen } of given) {
      const mine = touched.flatMap(([note, { open }]) => (open.has(id) ? [entries[set.indexOf(note)]] : []));
      decide(db, ctx, id, { kind: 'keep', seen, entries: mine.filter(Boolean) });
    }
    return { kept: given.length, set, left: cards.length - given.length };
  }).result;
}

/** After a change was taken back: a note in which all the rest was kept has nothing left to decide. */
export function finishNotes(studioDb, rawCtx) {
  needUser(rawCtx);
  const ctx = ctxOf(rawCtx);
  return studioDb.writeImmediate((db) => {
    const { notes, cards } = readWaiting(db);
    // The rest of what differs was seen and kept, change by change.
    const kept = [...notes].filter(([id, one]) => one.decided > 0 && [...one.open].every((o) => o === `${NOTE}${id}`));
    const { set } = setFinished(db, ctx, kept, new Set(kept.map(([id]) => `${NOTE}${id}`)));
    return { set, left: cards.length - set.length };
  }).result;
}

/** Opens a decision again. The tick that came with it goes, so the user stands behind what they did before. */
export function openAgain(studioDb, { id }, rawCtx) {
  needUser(rawCtx);
  if (typeof id !== 'string') throw new Refusal('schema', 'id is required.');
  const last = lastDecision(studioDb.db, id);
  if (last?.kind !== 'keep') throw new Refusal('not_found', 'Nothing was decided about that.');
  for (const step of last.entries.filter((entry) => !wasUndone(studioDb.db, entry))) {
    const out = undoStep(studioDb, { step }, rawCtx);
    if (out.status !== 'done') throw new Refusal('conflict', out.why ?? 'It has changed since.');
  }
  studioDb.writeImmediate((db) => decide(db, ctxOf(rawCtx), id, { kind: 'open' }));
  return { opened: id };
}

/** The value at a path of a note, and how to put another one there. */
function putAt(node, path, { stands, other, at }) {
  const [column, ...keys] = path;
  const root = { value: column.endsWith('_json') ? JSON.parse(node[column] || '{}') : node[column] };
  let [holder, key] = [root, 'value'];
  for (const next of keys) {
    holder = holder[key];
    key = Array.isArray(holder) && typeof next === 'string' ? holder.findIndex((one) => one?.id === next) : next;
    if (holder === null || typeof holder !== 'object' || holder[key] === undefined) return null;
  }
  const now = holder[key];
  const isText = typeof now === 'string' && typeof stands === 'string' && at !== undefined;
  if (isText) {
    const lines = now.split(/(?<=\n)/);
    const start = lines.slice(0, at).join('').length;
    const from = now.startsWith(stands, start) ? start : now.indexOf(stands);
    if (!stands || from < 0) return null;
    const isLast = from + stands.length === now.length;
    const words = !isLast && stands.endsWith('\n') && !other.endsWith('\n') ? `${other}\n` : other;
    holder[key] = now.slice(0, from) + words + now.slice(from + stands.length);
  } else if (Array.isArray(now) && Array.isArray(stands) && at !== undefined) {
    if (JSON.stringify(now.slice(at, at + stands.length)) !== JSON.stringify(stands)) return null;
    holder[key] = [...now.slice(0, at), ...other, ...now.slice(at + stands.length)];
  } else {
    if (JSON.stringify(now) !== JSON.stringify(stands)) return null;
    if (other === null) delete holder[key];
    else holder[key] = other;
  }
  return root.value;
}

/** Puts the other version of a clash in the note, as the user's own change. The one that stood stays in the history. */
export function useOther(repo, { id, seen }, rawCtx) {
  needUser(rawCtx);
  const { studioDb } = repo;
  const card = clashCards(studioDb.db).find((one) => one.id === id);
  if (!card || card.seen !== seen) throw new Refusal('conflict', 'This changed while you were reading it. Look again.');
  const [row] = studioDb.db.prepare('SELECT * FROM revisions WHERE tx_id = ?').all(id);
  const clash = JSON.parse(row.diff_json);
  const node = repo.getNode(row.record_id);
  const patch = {};
  for (const path of clash.paths) {
    const value = putAt({ ...node, ...patch }, path, clash);
    if (value === null) {
      throw new Refusal('conflict', 'Those words have changed since. Open the note to put the other version in.');
    }
    patch[path[0]] = typeof value === 'string' ? value : JSON.stringify(value);
  }
  const txId = `step/${crypto.randomUUID()}`;
  repo.updateNode(node.id, node.rev, patch, { ...ctxOf(rawCtx), txId, isRevStated: true });
  studioDb.writeImmediate((db) => decide(db, ctxOf(rawCtx), id, { kind: 'keep', seen, entries: [txId] }));
  return { step: txId, note: card.note };
}
