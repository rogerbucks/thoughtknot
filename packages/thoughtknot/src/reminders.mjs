// The user's reminders (#3498), kept in the vault that holds the note. A reminder holds no words of the note. It finds its
// to-do again each time, so words that were made private or deleted never show in one. Rules: docs/design/reminders.md.
import crypto from 'node:crypto';
import { isZone } from '../web/region.js';
import { FIRST_SETTINGS, isClock } from '../web/reminder-times.js';
import { toDoComments } from './core-repo-comments.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { openTexts, toDosIn } from './to-do-checks.mjs';

const START = 'reminder/';
const SETTINGS = 'reminder_settings';
const MOST = 500;
/** What is done or gone may come back for a month. After that, its reminder goes too. */
const OLD_MS = 30 * 24 * 60 * 60 * 1000;
const FARTHEST_MS = 10 * 366 * 24 * 60 * 60 * 1000;
const KINDS = new Set(['to-do', 'note', 'review']);

const seal = (words) => crypto.createHash('sha256').update(words).digest('hex');
const put = (db, key, value) =>
  db
    .prepare('INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
const drop = (db, id) => db.prepare('DELETE FROM vault_meta WHERE key = ?').run(START + id);
const stored = (db) =>
  db
    .prepare('SELECT value FROM vault_meta WHERE key >= ? AND key < ?')
    .all(START, `${START.slice(0, -1)}0`)
    .map((row) => JSON.parse(row.value));

export function readSettings(db) {
  const row = db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(SETTINGS);
  return { ...FIRST_SETTINGS, ...(row ? JSON.parse(row.value) : {}) };
}

export function saveSettings(db, change) {
  if (!isPlainObject(change)) throw new Refusal('schema', 'The settings must be a JSON object.');
  const next = readSettings(db);
  for (const [key, value] of Object.entries(change)) {
    const isRight = {
      boolean: () => typeof value === 'boolean',
      clock: () => isClock(value),
      zone: () => value === null || isZone(value),
    }[{ from: 'clock', to: 'clock', zone: 'zone' }[key] ?? 'boolean'];
    if (!Object.hasOwn(FIRST_SETTINGS, key) || !isRight()) throw new Refusal('schema', `This is not right: ${key}.`);
    next[key] = value;
  }
  if (next.from === next.to) throw new Refusal('schema', 'Quiet time needs a start and an end that differ.');
  put(db, SETTINGS, next);
  return next;
}

const liveNote = (db, id) =>
  db
    .prepare("SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL AND lifecycle_status IS NOT 'archived'")
    .get(id) ?? null;

const toDosOf = (note, privacyTier) =>
  openTexts(note, privacyTier).flatMap(([part, text]) => toDosIn(text).map((one) => ({ ...one, part })));

/** The to-do a reminder is about: where it was, or else the only one with those words. */
function findToDo(one, all) {
  const its = all.filter(({ words }) => seal(words) === one.seal);
  return its.find(({ part, at }) => part === one.part && at === one.at) ?? (its.length === 1 ? its[0] : null);
}

/** What the screen shows of a reminder, or null while there is nothing to remind of. */
function shown({ db, privacyTier }, one, comments) {
  const { id, due, kind } = one;
  if (kind === 'review') return { id, due, kind };
  const note = liveNote(db, one.node_id);
  if (!note) return null;
  const seen = { id, due, kind, node_id: note.id, title: note.title };
  if (one.comment) {
    const its = comments.get(note.id)?.find(({ comment }) => comment === one.comment);
    return its ? { ...seen, comment: its.comment, words: its.words } : null;
  }
  if (kind === 'note') return seen;
  const toDo = findToDo(one, toDosOf(note, privacyTier));
  if (!toDo) return seen;
  return toDo.isDone ? null : { ...seen, part: toDo.part, at: toDo.at, words: toDo.words };
}

export function listReminders(studioDb) {
  const all = stored(studioDb.db);
  const comments = all.some((one) => one.comment) ? toDoComments(studioDb.db) : new Map();
  return all
    .map((one) => shown(studioDb, one, comments))
    .filter(Boolean)
    .sort((a, b) => a.due - b.due);
}

function dueOf(due, now) {
  if (!Number.isSafeInteger(due) || due <= now || due > now + FARTHEST_MS)
    throw new Refusal('schema', 'Choose a time that is still to come.');
  return due;
}

/** What it is about. A to-do is named by its place and its words, so a screen that is behind can't pick another one. */
function targetOf({ db, privacyTier }, { kind, node_id: nodeId, comment, part, at, words }) {
  if (!KINDS.has(kind)) throw new Refusal('schema', 'A reminder is about a to-do, a note or the review inbox.');
  if (kind === 'review') {
    if (privacyTier === 'tier1_private') throw new Refusal('schema', 'The review inbox is in the research notes.');
    return { kind };
  }
  const note = liveNote(db, String(nodeId ?? ''));
  if (!note) throw new Refusal('not_found', 'This note is not there any more.');
  if (kind === 'note') return { kind, node_id: note.id };
  if (comment !== undefined) {
    if (
      !toDoComments(db)
        .get(note.id)
        ?.some((one) => one.comment === comment)
    )
      throw new Refusal('conflict', 'This comment is not a to-do any more.');
    return { kind, node_id: note.id, comment };
  }
  const toDo = toDosOf(note, privacyTier).find((one) => one.part === part && one.at === at && one.words === words);
  if (!toDo || toDo.isDone) throw new Refusal('conflict', 'The words of the note have changed since.');
  return { kind, node_id: note.id, part, at, seal: seal(toDo.words) };
}

/** Sets a reminder. The same thing has one at most, so a second one takes the place of the first. */
export function addReminder(studioDb, asked, now = Date.now()) {
  const { db } = studioDb;
  const target = targetOf(studioDb, asked);
  const due = dueOf(asked.due, now);
  const seen = new Set(listReminders(studioDb).map((one) => one.id));
  for (const one of stored(db)) if (!seen.has(one.id) && one.due < now - OLD_MS) drop(db, one.id);
  const all = stored(db);
  const same = listReminders(studioDb).find((one) =>
    ['kind', 'node_id', 'comment', 'part', 'at'].every((key) => one[key] === target[key]),
  );
  if (!same && all.length >= MOST) throw new Refusal('schema', 'There are too many reminders already.');
  const id = same?.id ?? crypto.randomUUID();
  put(db, START + id, { id, due, ...target });
  return { id, due };
}

const byId = (db, id) => {
  const one = stored(db).find((each) => each.id === id);
  if (!one) throw new Refusal('not_found', 'This reminder is not there any more.');
  return one;
};

export function moveReminder({ db }, { id, due }, now = Date.now()) {
  const { told: _told, ...one } = byId(db, id);
  put(db, START + id, { ...one, due: dueOf(due, now) });
}

export const dropReminder = ({ db }, id) => drop(db, byId(db, id).id);

/** Those that this computer has not shown a notice of. */
export function untold({ db }, reminders) {
  const told = new Map(stored(db).map((one) => [one.id, one.told]));
  return reminders.filter((one) => told.get(one.id) !== one.due);
}
export function markTold({ db }, reminders) {
  for (const { id, due } of reminders) put(db, START + id, { ...byId(db, id), told: due });
}
