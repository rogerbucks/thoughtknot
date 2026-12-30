// Undo and redo (#3359), built on the change log. The user steps back through their own changes on this device, and can
// take back any other change by name. An assistant's window can step back only through what that window did.
import crypto from 'node:crypto';
import { DELETED, PUT_BACK, hideNode, lastRevision, showNode } from './core-repo-bin.mjs';
import { nowUtcZ, sha256Canonical } from './core-repo-helpers.mjs';
import {
  STEPS,
  canTakeBack,
  describeEntry,
  noteOf,
  readSteps,
  recentEntries,
  rowsOfEntry,
  stacksOf,
} from './core-repo-steps.mjs';
import { CannotUndo, readRow, takeBackRows } from './core-repo-undo-rows.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';

const RECENT = 40;
const MAX_WORDS = 400;

/** Thrown to take everything back, once it is known what to say. */
class Stop extends Error {
  constructor(result) {
    super('stopped');
    this.result = result;
  }
}

const isUser = (ctx) => ctx.actorKind === 'human';

/** An assistant never sees the bin, so it cannot step through a deletion. */
const mayUse = (ctx, entries) => isUser(ctx) || !entries.some((e) => e.startsWith(DELETED) || e.startsWith(PUT_BACK));

/** Whether there is still something to take back. An item that was removed for good has left the log. */
function stands(db, ctx, { entries }) {
  if (entries.length === 0 || !mayUse(ctx, entries)) return false;
  return entries.some((entry) => {
    if (entry.startsWith(DELETED)) return Boolean(readRow(db, 'nodes', noteOf(entry))?.deleted_at);
    if (entry.startsWith(PUT_BACK)) return readRow(db, 'nodes', noteOf(entry))?.deleted_at === null;
    return canTakeBack(rowsOfEntry(db, entry));
  });
}

/** Names a change. An assistant is not told the name of an item that is in the bin. */
function nameStep(db, ctx, step, entries = []) {
  const own = rowsOfEntry(db, step);
  const rows = own.length > 0 || entries.length === 0 ? own : rowsOfEntry(db, entries[0]);
  if (rows.length === 0) return null;
  const { label, node } = describeEntry(db, rows);
  return isUser(ctx) || node?.deleted_at === null ? label : null;
}

function nextOf(db, ctx, list) {
  for (const { step, entries } of [...list].reverse()) {
    const label = stands(db, ctx, { entries }) && nameStep(db, ctx, step, entries);
    if (label) return { step, label };
  }
  return null;
}

/** The next change to undo and to redo on this device. */
export function readNext(studioDb, ctx) {
  const { undo, redo } = stacksOf(studioDb.db, ctx);
  return { undo: nextOf(studioDb.db, ctx, undo), redo: nextOf(studioDb.db, ctx, redo) };
}

/** The latest changes by the user, on any device, and by assistants. Each can be undone on its own. */
export function listChanges(studioDb, ctx) {
  const { db } = studioDb;
  const changes = [];
  for (const one of recentEntries(db)) {
    if (changes.length >= RECENT) break;
    const rows = rowsOfEntry(db, one.step);
    if (!canTakeBack(rows)) continue;
    const { label, node } = describeEntry(db, rows);
    // The app's own notes about versions are not something the user did.
    if (!node || node.kind === 'journal') continue;
    const by = one.by === 'ai' ? 'ai' : one.from === ctx.actorId ? 'here' : 'elsewhere';
    const can = one.undone || stands(db, ctx, { entries: inForce(db, one.step) });
    changes.push({ step: one.step, label, at: one.at, by, undone: one.undone, can });
  }
  return { count: changes.length, changes };
}

const lastMark = (db, step) =>
  db
    .prepare(`SELECT * FROM revisions WHERE table_name = '${STEPS}' AND record_id = ? ORDER BY rev_id DESC`)
    .all(step)
    .map(readSteps)
    .find((mark) => mark.kind !== 'skip') || null;

/** The entries of a change that are in force now, or none when it is undone. */
function inForce(db, step) {
  const mark = lastMark(db, step);
  if (!mark) return [step];
  return mark.kind === 'redo' ? mark.entries : [];
}

/** Writes which change was undone. It sits in the log with the change, so it is still known after a restart. */
function mark(db, ctx, step, kind, entries) {
  logRevision(db, {
    txId: ctx.entry,
    recordRev: 1,
    tableName: STEPS,
    recordId: step,
    op: 'batch',
    diff: { kind, entries },
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
  });
}

function takeBackEntry(db, ctx, entry, out) {
  if (entry.startsWith(DELETED)) {
    const id = noteOf(entry);
    const node = readRow(db, 'nodes', id);
    if (!node) throw new CannotUndo('It was removed for good.');
    if (node.deleted_at === null) throw new CannotUndo('It is already back.');
    if (lastRevision(db, 'nodes', id)?.tx_id !== entry) throw new CannotUndo('It was deleted again since.');
    const back = showNode(db, id, ctx);
    out.waiting += back.waiting;
    out.stayed += new Set(back.stayed).size;
    return [back.entry];
  }
  if (entry.startsWith(PUT_BACK)) {
    const node = readRow(db, 'nodes', noteOf(entry));
    if (!node || node.deleted_at !== null) throw new CannotUndo('It is already in the Bin.');
    return [hideNode(db, node, ctx).entry];
  }
  const rows = rowsOfEntry(db, entry);
  if (!canTakeBack(rows)) throw new CannotUndo('It was removed for good.');
  if (!isUser(ctx) && rows.some((r) => r.actor_kind !== 'ai' || r.actor_id !== ctx.actorId)) {
    throw new Refusal('forbidden', 'An assistant can only undo its own changes.');
  }
  return takeBackRows(db, ctx, rows, out);
}

const wordsOf = (block) => (typeof block === 'string' ? block : block?.text || block?.caption || block?.title || '');

/** A version of one part, short enough to compare. Of a list of blocks, only the words are shown. */
const short = (value) => {
  const plain = Array.isArray(value) ? value.map(wordsOf).filter(Boolean).join('\n') : value;
  const text = typeof plain === 'string' ? plain : JSON.stringify(plain);
  return text.length > MAX_WORDS ? `${text.slice(0, MAX_WORDS)}…` : text;
};

/** Both versions of each part that has changed since, for the user to choose from. */
function asChoice(clashes) {
  const seen = sha256Canonical(clashes.map(({ table, id, path, now }) => ({ table, id, path, now })));
  const parts = clashes.map(({ title, path, was, now }) => ({ title, part: path, was: short(was), now: short(now) }));
  return { status: 'changed', seen, parts };
}

function run(db, ctx, { step, kind, entries, pick, seen }) {
  const label = nameStep(db, ctx, step, entries) ?? 'A change';
  if (pick === 'now') {
    mark(db, ctx, step, 'skip', []);
    return { status: 'kept', label };
  }
  const out = { clashes: [], waiting: 0, stayed: 0, unchecked: 0 };
  const written = [...entries].reverse().flatMap((entry) => takeBackEntry(db, ctx, entry, out));
  if (out.clashes.length > 0) {
    const choice = asChoice(out.clashes);
    if (pick !== 'earlier' || seen !== choice.seen) throw new Stop({ ...choice, step, label });
  }
  mark(db, ctx, step, kind, written);
  const { waiting, stayed, unchecked } = out;
  return { status: 'done', step, label, waiting, stayed, unchecked };
}

/** Takes a change that cannot be undone off the list, so that the next Undo goes on to the one before. */
function letGo(studioDb, ctx, step, why) {
  return studioDb.writeImmediate((db) => {
    const label = nameStep(db, ctx, step) ?? 'A change';
    mark(db, ctx, step, 'skip', []);
    return { status: 'stuck', why: isUser(ctx) ? why : 'Something it needs is no longer there.', label };
  }).result;
}

function act(studioDb, kind, { step, pick = null, seen = null }, rawCtx) {
  if (typeof step !== 'string' || !step) throw new Refusal('schema', 'step is required.');
  if (pick !== null && !['earlier', 'now'].includes(pick))
    throw new Refusal('schema', 'pick is not one of the choices.');
  const { actorKind, actorId, source } = rawCtx;
  const ctx = { actorKind, actorId, source, now: nowUtcZ(), entry: `undo/${crypto.randomUUID()}` };
  try {
    return studioDb.writeImmediate((db) => {
      if (!isUser(ctx) && !stacksOf(db, ctx)[kind].some((one) => one.step === step && mayUse(ctx, one.entries))) {
        throw new Refusal('forbidden', 'An assistant can only undo its own changes.');
      }
      const last = lastMark(db, step);
      const undone = last?.kind === 'undo';
      if (undone !== (kind === 'redo')) {
        throw new Refusal('conflict', kind === 'undo' ? 'That is already undone.' : 'There is nothing to redo.');
      }
      const entries = undone ? last.entries : inForce(db, step);
      if (!last && rowsOfEntry(db, step).length === 0) {
        throw new Refusal('not_found', 'That change is no longer in the change log.');
      }
      return run(db, ctx, { step, kind, entries, pick, seen });
    }).result;
  } catch (err) {
    if (err instanceof Stop) return err.result;
    if (err instanceof CannotUndo) return letGo(studioDb, ctx, step, err.message);
    throw err;
  }
}

/** Takes one change back, or says what has changed since and leaves everything as it is. */
export const undoStep = (studioDb, input, ctx) => act(studioDb, 'undo', input, ctx);

/** Does a change again that was undone. */
export const redoStep = (studioDb, input, ctx) => act(studioDb, 'redo', input, ctx);
