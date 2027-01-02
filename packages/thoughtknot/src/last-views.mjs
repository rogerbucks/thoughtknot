// Which view of each note the user had open last (#3851), so that it opens there again on every device. It is no change of
// the note: it is not in the history, Undo passes it by, and an export leaves it out. No assistant gets it.
import { LAST_VIEWS } from './user-views.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const MOST = 2000;

export function readLastViews(db) {
  const row = db.prepare('SELECT value FROM vault_meta WHERE key = ?').get(LAST_VIEWS);
  const kept = row ? JSON.parse(row.value) : null;
  return isPlainObject(kept) ? kept : {};
}

/** `view` is null for the first tab, and that is not kept. */
export function keepLastView(db, note, view) {
  if (!isSafeId(note) || (view !== null && !isSafeId(view))) throw new Refusal('schema', 'That is not a view.');
  const { [note]: was = null, ...others } = readLastViews(db);
  if (was === view) return;
  const isThere = db.prepare('SELECT 1 FROM nodes WHERE id = ?');
  // A note that was removed for good leaves nothing here. The one that was opened last is last in the list.
  const left = Object.entries(others).filter(([id]) => isThere.get(id));
  const next = Object.fromEntries([...left, ...(view ? [[note, view]] : [])].slice(-MOST));
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(LAST_VIEWS, JSON.stringify(next));
}

export async function handleCoreLastViewRoutes({ req, res, method, rest, studioDb, actorCtxFrom }) {
  if (rest !== '/last-views' || !['GET', 'POST'].includes(method)) return false;
  assertActorAllowed(actorCtxFrom(req).actorKind, { privileged: true });
  if (method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
    studioDb.writeImmediate((db) => keepLastView(db, body.note, body.view ?? null));
  }
  return (void sendJson(res, 200, { last_views: readLastViews(studioDb.db) }), true);
}
