// How the app looks, as the user chose it in a window that has no storage of its own, such as the app in Antigravity
// (#3595). It waits in the research vault, so that the window looks the same the next time it opens. It is no note: no
// assistant sees it, and an export leaves it out (src/exit-hatch.mjs).
import { Refusal, isPlainObject } from './schema.mjs';

export const LOOK_KEY = 'look';
const MOST = 100;
const isChoice = (value) =>
  value === null ||
  typeof value === 'boolean' ||
  Number.isFinite(value) ||
  (typeof value === 'string' && value.length <= 200);

export function readLook(db) {
  const kept = db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(LOOK_KEY)?.value;
  return kept ? JSON.parse(kept) : null;
}

export function keepLook(db, look) {
  const all = isPlainObject(look) ? Object.entries(look) : null;
  if (!all || all.length > MOST || !all.every(([name, value]) => /^[a-zA-Z]{1,40}$/.test(name) && isChoice(value)))
    throw new Refusal('schema', 'These are not display choices.');
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(LOOK_KEY, JSON.stringify(look));
}
