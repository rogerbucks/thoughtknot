// Undo and redo (#3359), built on the change log. The user steps back through their own changes on this device, and can
// take back any other change by name. An assistant's window is offered only what that window did, and no assistant can
// take back a change by the user.
import crypto from 'node:crypto';
import { isGoing } from './core-data-empty.mjs';
import { DELETED, PUT_BACK, hideNode, isEntryOf, lastRevision, showNode } from './core-repo-bin.mjs';
import { nowUtcZ, sha256Canonical } from './core-repo-helpers.mjs';
import {
  STEPS,
  canTakeBack,
  describeEntry,
  lastMark,
  noteOf,
  reachOf,
  recentEntries,
  rowsOfEntry,
  stacksOf,
} from './core-repo-steps.mjs';
import { CannotUndo } from './core-repo-undo-ink.mjs';
import { placeToTell, toTell } from './leave-out-options.mjs';
import { askAboutLinks } from './core-data-undo-asks.mjs';
import { askBeforeHiding, readRow, takeBackRows } from './core-repo-undo-rows.mjs';
import { isByAppWindow, logRevision } from './core-revisions.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { undoing } from './who-writes.mjs';

const RECENT = 40;
/** Older changes than this many are not looked at for the list. */
const LOOK_AT = 400;
const MAX_WORDS = 400;

/** Thrown to take everything back, once it is known what to say. */
class Stop extends Error {
  constructor(result) {
    super('stopped');
    this.result = result;
  }
}

export const isUser = (ctx) => ctx.actorKind === 'human';

/** An assistant never sees the bin, so it cannot step through a deletion. */
const mayUse = (ctx, entries) => isUser(ctx) || !entries.some((e) => e.startsWith(DELETED) || e.startsWith(PUT_BACK));

/** Whether there is still something to take back. An item that was removed for good has left the log. */
export function stands(db, ctx, { entries }) {
  if (entries.length === 0 || !mayUse(ctx, entries)) return false;
  return entries.some((entry) => {
    if (entry.startsWith(DELETED)) return Boolean(readRow(db, 'nodes', noteOf(entry))?.deleted_at);
    if (entry.startsWith(PUT_BACK)) return readRow(db, 'nodes', noteOf(entry))?.deleted_at === null;
    return canTakeBack(rowsOfEntry(db, entry));
  });
}

/** Names a change. An assistant is not told the name of an item that is in the bin. */
export function nameStep(db, ctx, step, entries = []) {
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

/** The step that this request names, once it has changed something that can be undone. */
function madeBy(db, ctx) {
  if (!/^(?:ai-)?step\//.test(ctx.txId ?? '')) return null;
  return stands(db, ctx, { entries: inForce(db, ctx.txId) }) ? ctx.txId : null;
}

/** The next change to undo and to redo on this device, and what the action that is asking has made. */
export function readNext(studioDb, ctx) {
  const { db } = studioDb;
  const { undo, redo } = stacksOf(db, ctx);
  return { undo: nextOf(db, ctx, undo), redo: nextOf(db, ctx, redo), made: madeBy(db, ctx) };
}

/** The latest changes by the user, on any device, and by assistants. Each can be undone on its own. */
export function listChanges(studioDb, ctx) {
  const { db } = studioDb;
  const changes = [];
  for (const one of recentEntries(db).slice(0, LOOK_AT)) {
    if (changes.length >= RECENT) break;
    const rows = rowsOfEntry(db, one.step);
    if (!canTakeBack(rows)) continue;
    const { label, node } = describeEntry(db, rows);
    // The app's own notes about versions are not something the user did.
    if (!node || node.kind === 'journal') continue;
    const by = one.by === 'ai' && !isByAppWindow(one.from) ? 'ai' : one.from === ctx.actorId ? 'here' : 'elsewhere';
    const can = one.undone || stands(db, ctx, { entries: inForce(db, one.step) });
    changes.push({ step: one.step, label, at: one.at, by, undone: one.undone, can });
  }
  return { count: changes.length, changes };
}

/** The entries of a change that are in force now, or none when it is undone. */
function inForce(db, step) {
  const mark = lastMark(db, step);
  if (!mark) return [step];
  return mark.kind === 'redo' ? mark.entries : [];
}

/** Whether a deletion was written by undoing a Put back. Then the change before that one can still be undone. */
const isFromUndo = (db, entry) =>
  Boolean(
    db
      .prepare(`SELECT 1 FROM revisions WHERE table_name = '${STEPS}' AND instr(diff_json, ?) > 0`)
      .get(JSON.stringify(entry)),
  );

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
    if (!node || isGoing(db, id)) throw new CannotUndo('It was removed for good.');
    if (node.deleted_at === null) throw new CannotUndo('It is already back.');
    const last = lastRevision(db, 'nodes', id);
    if (last?.tx_id !== entry && !(isEntryOf(last, id) && isFromUndo(db, last.tx_id))) {
      throw new CannotUndo('It was deleted again since.');
    }
    const back = showNode(db, id, { ...ctx, undoes: entry });
    out.waiting += back.waiting;
    out.stayed += new Set(back.stayed).size;
    return [back.entry];
  }
  if (entry.startsWith(PUT_BACK)) {
    const node = readRow(db, 'nodes', noteOf(entry));
    if (!node || node.deleted_at !== null) throw new CannotUndo('It is already in the Bin.');
    askBeforeHiding(db, ctx, rowsOfEntry(db, entry), node, out);
    return [hideNode(db, node, { ...ctx, again: entry }).entry];
  }
  const rows = rowsOfEntry(db, entry);
  if (!canTakeBack(rows)) throw new CannotUndo('It was removed for good.');
  if (!isUser(ctx) && rows.some((r) => r.actor_kind !== 'ai' || r.actor_id !== ctx.actorId)) {
    throw new Refusal('forbidden', 'An assistant can only undo its own changes.');
  }
  return takeBackRows(db, ctx, rows, out);
}

const wordsOf = (block) => {
  if (!isPlainObject(block)) return String(block ?? '');
  const words = block.text || block.caption || block.title;
  if (words) return String(words);
  return Object.entries(block)
    .map(([k, v]) => `${k.replaceAll('_', ' ')}: ${isPlainObject(v) || Array.isArray(v) ? JSON.stringify(v) : v}`)
    .join(', ');
};
const plain = (value) => (Array.isArray(value) ? value.map(wordsOf).filter(Boolean).join('\n') : wordsOf(value));

/** Two versions of one part, short enough to compare. Long ones are cut to where they first differ. */
function sideBySide(was, now) {
  let [a, b] = [plain(was), plain(now)];
  // Blocks can have the same words and differ in something else.
  if (a === b) [a, b] = [was, now].map((v) => JSON.stringify(v ?? ''));
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  const from = at < MAX_WORDS / 2 ? 0 : at - 40;
  const cut = (text) => {
    const part = text.slice(from, from + MAX_WORDS);
    return `${from > 0 ? '…' : ''}${part}${text.length > from + MAX_WORDS ? '…' : ''}`;
  };
  return { was: cut(a), now: cut(b) };
}

/** Both versions of each part that has changed since, for the user to choose from. */
function asChoice(db, raw) {
  // Values can name what this caller may not know of.
  const clashes = raw.map((one) => {
    const path = placeToTell(db, one.path);
    const tell = (value) => (path === one.path ? toTell(db, value) : '');
    return { ...one, path, was: tell(one.was), now: tell(one.now) };
  });
  const seen = sha256Canonical(clashes.map(({ table, id, path, now }) => ({ table, id, path, now })));
  const parts = clashes.map(({ title, path, was, now }) => ({ title, part: path, ...sideBySide(was, now) }));
  return { status: 'changed', seen, parts };
}

/** What the vault's own rules refuse can't be undone either. The next Undo then goes on to the change before. */
function tryEntry(db, ctx, entry, out) {
  try {
    return takeBackEntry(db, ctx, entry, out);
  } catch (err) {
    const refused = (err instanceof Refusal && err.code !== 'forbidden') || /^SQLITE_CONSTRAINT/.test(err.code);
    throw refused ? new CannotUndo('It does not fit with what is there now.') : err;
  }
}

function run(db, ctx, { step, kind, entries, pick, seen }) {
  const label = nameStep(db, ctx, step, entries) ?? 'A change';
  if (pick === 'now') {
    mark(db, ctx, step, 'skip', []);
    return { status: 'kept', label };
  }
  const out = { clashes: [], hidden: [], waiting: 0, stayed: 0, unchecked: 0 };
  const written = [...entries].reverse().flatMap((entry) => tryEntry(db, ctx, entry, out));
  askAboutLinks(db, out);
  if (out.clashes.length > 0) {
    const choice = asChoice(db, out.clashes);
    if (pick !== 'earlier' || seen !== choice.seen) throw new Stop({ ...choice, step, label });
  }
  if (!written.some((entry) => rowsOfEntry(db, entry).length > 0)) {
    throw new CannotUndo(
      out.why ?? (out.unchecked > 0 ? 'It has changed since the check.' : 'It is already that way.'),
    );
  }
  mark(db, ctx, step, kind, written);
  const { waiting, stayed, unchecked, left = 0 } = out;
  // Only the user can bring something back from the bin, so an assistant's window is not offered that.
  return { status: 'done', step, label, waiting, stayed, unchecked, left_out: left, can_return: mayUse(ctx, written) };
}

/**
 * Says why a change cannot be undone. If it was next, it goes off the list, so that Undo goes on to the one before. One
 * picked from further back may only have to wait for a later change to be undone.
 */
function letGo(studioDb, ctx, { step, kind }, why) {
  return studioDb.writeImmediate((db) => {
    const label = nameStep(db, ctx, step) ?? 'A change';
    if (nextOf(db, ctx, stacksOf(db, ctx)[kind])?.step === step) mark(db, ctx, step, 'skip', []);
    return { status: 'stuck', why: isUser(ctx) ? why : 'Something it needs is no longer there.', label };
  }).result;
}

function act(studioDb, kind, { step, pick = null, seen = null }, rawCtx) {
  if (typeof step !== 'string' || !step) throw new Refusal('schema', 'step is required.');
  if (pick !== null && !['earlier', 'now'].includes(pick))
    throw new Refusal('schema', 'pick is not one of the choices.');
  const { actorKind, actorId, source } = rawCtx;
  const ctx = { kind, actorKind, actorId, source, now: nowUtcZ(), entry: `undo/${crypto.randomUUID()}` };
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
      const newest = rowsOfEntry(db, entries.at(-1) ?? step).at(-1);
      if (newest ? newest.rev_id <= reachOf(db) : !last) {
        throw new Refusal('not_found', 'That change is no longer in the change log.');
      }
      return undoing(kind, () => run(db, ctx, { step, kind, entries, pick, seen }));
    }).result;
  } catch (err) {
    if (err instanceof Stop) return err.result;
    if (err instanceof CannotUndo) return letGo(studioDb, ctx, { step, kind }, err.message);
    throw err;
  }
}

/** Takes one change back, or says what has changed since and leaves everything as it is. */
export const undoStep = (studioDb, input, ctx) => act(studioDb, 'undo', input, ctx);

/** Does a change again that was undone. */
export const redoStep = (studioDb, input, ctx) => act(studioDb, 'redo', input, ctx);
