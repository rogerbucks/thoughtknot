// What the user typed in a window that has no storage of its own, such as the app in Antigravity, and has not saved yet
// (#3497). It waits in the research vault, so closing the window does not lose it. It is not a note: no screen, search or
// assistant sees it, and an export leaves it out (src/exit-hatch.mjs).
import { LOOK_KEY } from './kept-look.mjs';
import { Refusal } from './schema.mjs';
import { CODE_KEY, COPIED, LIST_SEEN_KEY, PRIVATE_NAME_KEY } from './space-files.mjs';
import { TYPING_KEY } from './typing-key.mjs';
import { LAST_VIEWS } from './user-views.mjs';

const START = 'draft/';
const OLD_MS = 30 * 24 * 60 * 60 * 1000;
const MOST = 200;
const LONGEST = 512 * 1024;
/** A window that is typing says so every 30 seconds, or once a minute when it is behind another one. */
const HELD_MS = 150_000;

const isDraftKey = (key) => key.startsWith(START);
/** What the user is typing, how the app looks, and which workspace this is. An export leaves it out, and an import keeps what is there. */
export const isOfThisCopy = (key) =>
  [TYPING_KEY, CODE_KEY, PRIVATE_NAME_KEY, LIST_SEEN_KEY, LOOK_KEY, LAST_VIEWS].includes(key) ||
  key.startsWith(COPIED) ||
  isDraftKey(key);

const keyOf = (id) => {
  if (typeof id !== 'string' || !/^[^\p{Cc}]{1,300}$/u.test(id)) throw new Refusal('schema', 'A draft needs a name.');
  return START + id;
};

const rows = (db) =>
  db.prepare('SELECT key, value FROM vault_meta WHERE key >= ? AND key < ?').all(START, `${START.slice(0, -1)}0`);

/** `held_by` is the window that is still typing in it. */
export function listDrafts(db, now = Date.now()) {
  return rows(db)
    .map(({ key, value }) => ({ id: key.slice(START.length), ...JSON.parse(value) }))
    .filter((one) => now - one.at <= OLD_MS)
    .map(({ id, data, by, seen }) => ({ id, data, held_by: by && now - seen < HELD_MS ? by : null }));
}

const windowOf = (by) => {
  if (by !== undefined && !(typeof by === 'string' && /^[a-z0-9]{1,40}$/.test(by)))
    throw new Refusal('schema', 'That is not a window.');
  return by;
};

/** The window `by` is still typing in it, or not any more. */
export function holdDraft(db, id, by, isHeld, now = Date.now()) {
  const key = keyOf(id);
  const row = db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(key);
  const one = row ? JSON.parse(row.value) : null;
  if (!one || !windowOf(by) || one.by !== by) return;
  const next = JSON.stringify({ ...one, seen: isHeld ? now : 0 });
  db.prepare('UPDATE vault_meta SET value = ? WHERE key = ?').run(next, key);
}

/** The window `by` goes on with what another one left. Says whether it may: not while the other is still open. */
export function takeDraft(db, id, by, now = Date.now()) {
  const key = keyOf(id);
  const row = db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(key);
  const one = row ? JSON.parse(row.value) : null;
  if (!one || !windowOf(by) || (one.by && one.by !== by && now - one.seen < HELD_MS)) return false;
  const next = JSON.stringify({ ...one, by, seen: now });
  return db.prepare('UPDATE vault_meta SET value = ? WHERE key = ?').run(next, key).changes === 1;
}

export function putDraft(db, id, data, { by, now = Date.now() } = {}) {
  const key = keyOf(id);
  const value = JSON.stringify({ at: now, data: data ?? null, ...(windowOf(by) && { by, seen: now }) });
  if (value.length > LONGEST) throw new Refusal('schema', 'This is too long to keep.');
  const others = rows(db).filter((row) => row.key !== key);
  const drop = db.prepare('DELETE FROM vault_meta WHERE key = ?');
  const isOld = (row) => now - JSON.parse(row.value).at > OLD_MS;
  for (const row of others.filter(isOld)) drop.run(row.key);
  if (others.filter((row) => !isOld(row)).length >= MOST) throw new Refusal('schema', 'Too much is waiting already.');
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function dropDraft(db, id) {
  db.prepare('DELETE FROM vault_meta WHERE key = ?').run(keyOf(id));
}
