// HTTP routes for titled groups (#3366).
import { convertGroup, groupItems } from './core-repo-groups.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCoreGroupRoutes({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  if (method !== 'POST' || (rest !== '/groups' && rest !== '/groups/convert')) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const ctx = actorCtxFrom(req, body);
  if (rest === '/groups') return (void sendJson(res, 201, groupItems(repo, body, ctx)), true);
  return (void sendJson(res, 200, { node: convertGroup(studioDb, body, ctx) }), true);
}
