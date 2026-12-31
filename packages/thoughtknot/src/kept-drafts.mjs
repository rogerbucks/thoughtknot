// What the user typed in a window that has no storage of its own, such as the app in Antigravity, and has not saved yet
// (#3497). It waits in the research vault, so closing the window does not lose it. It is not a note: no screen, search or
// assistant sees it, and an export leaves it out (src/exit-hatch.mjs).
import { Refusal } from './schema.mjs';

const START = 'draft/';
const OLD_MS = 30 * 24 * 60 * 60 * 1000;
const MOST = 200;
const LONGEST = 512 * 1024;

export const isDraftKey = (key) => key.startsWith(START);

const keyOf = (id) => {
  if (typeof id !== 'string' || !/^[^\p{Cc}]{1,300}$/u.test(id)) throw new Refusal('schema', 'A draft needs a name.');
  return START + id;
};

const rows = (db) =>
  db.prepare('SELECT key, value FROM vault_meta WHERE key >= ? AND key < ?').all(START, `${START.slice(0, -1)}0`);

export function listDrafts(db) {
  return rows(db).map(({ key, value }) => ({ id: key.slice(START.length), data: JSON.parse(value).data }));
}

export function putDraft(db, id, data, now = Date.now()) {
  const key = keyOf(id);
  const value = JSON.stringify({ at: now, data: data ?? null });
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
