// HTTP routes for the bin (#3359). An assistant is refused on all of them, so it never learns what the bin holds.
import { listBin, listNotInAnyNote } from './core-repo-bin-lists.mjs';
import { putBackNode } from './core-repo-bin.mjs';
import { Refusal } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export async function handleCoreBinRoutes({ req, res, method, rest, url, studioDb, actorCtxFrom }) {
  if (rest !== '/bin' && !rest.startsWith('/bin/')) return false;
  assertActorAllowed(req._trustedActorKind || 'human', { privileged: true });
  const limit = url.searchParams.get('limit');
  if (method === 'GET' && rest === '/bin') return (void sendJson(res, 200, listBin(studioDb, { limit })), true);
  if (method === 'GET' && rest === '/bin/not-in-any-note') {
    return (void sendJson(res, 200, listNotInAnyNote(studioDb, { limit })), true);
  }
  if (method === 'POST' && rest === '/bin/put-back') {
    const body = await readJsonBody(req);
    if (typeof body?.id !== 'string' || !body.id) throw new Refusal('schema', 'id is required.');
    return (void sendJson(res, 200, putBackNode(studioDb, body.id, actorCtxFrom(req, body))), true);
  }
  return false;
}
