// HTTP routes for titled groups (#3366), for moving items from one note to another (#3369), and for their order and size (#3398).
import { convertGroup, groupItems } from './core-repo-groups.mjs';
import { arrangeItems, moveItems, resizeItems } from './core-repo-move.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCoreGroupRoutes({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  const paths = ['/groups', '/groups/convert', '/groups/move', '/groups/order', '/groups/size'];
  if (method !== 'POST' || !paths.includes(rest)) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const ctx = actorCtxFrom(req, body);
  if (rest === '/groups') return (void sendJson(res, 201, groupItems(repo, body, ctx)), true);
  if (rest === '/groups/move') return (void sendJson(res, 200, moveItems(repo, body, ctx)), true);
  if (rest === '/groups/order') return (void sendJson(res, 200, arrangeItems(repo, body, ctx)), true);
  if (rest === '/groups/size') return (void sendJson(res, 200, resizeItems(repo, body, ctx)), true);
  return (void sendJson(res, 200, { node: convertGroup(studioDb, body, ctx) }), true);
}
