// HTTP routes for the tick box (#3352). An assistant is refused on all of them, reading included.
import { checkItems, listChecksOf, restoreChecks, uncheckItems } from './core-repo-checks.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export async function handleCoreCheckRoutes({ req, res, method, rest, url, studioDb, actorCtxFrom }) {
  if (rest !== '/checks' && !rest.startsWith('/checks/')) return false;
  assertActorAllowed(req._trustedActorKind || 'human', { privileged: true });
  if (method === 'GET' && rest === '/checks') {
    const noteId = url.searchParams.get('note_id');
    if (!noteId) throw new Refusal('schema', 'note_id is required.');
    return (void sendJson(res, 200, { ids: listChecksOf(studioDb, noteId) }), true);
  }
  if (method !== 'POST') return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const ctx = actorCtxFrom(req, body);
  const input = { noteId: body.note_id, items: body.items, ids: body.ids ?? null, entry: body.entry };
  const act = { '/checks': checkItems, '/checks/off': uncheckItems, '/checks/restore': restoreChecks }[rest];
  if (!act) return false;
  return (void sendJson(res, 200, act(studioDb, input, ctx)), true);
}
