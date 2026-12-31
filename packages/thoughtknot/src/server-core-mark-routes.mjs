// HTTP routes for highlights on words (#3377), and for the spots that links point to (#3506).
import { listMarks, saveMarks } from './core-repo-marks.mjs';
import { makeSpot, readSpot } from './core-repo-spots.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCoreMarkRoutes({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  if (rest === '/spots' || rest.startsWith('/spots/')) {
    return handleSpots({ req, res, method, rest, studioDb, repo, actorCtxFrom });
  }
  if (rest !== '/marks') return false;
  if (method === 'GET') {
    const isUser = actorCtxFrom(req).actorKind === 'human';
    return (void sendJson(res, 200, listMarks(studioDb, { isUser })), true);
  }
  if (method !== 'POST') return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (void sendJson(res, 200, saveMarks(repo, body, actorCtxFrom(req, body))), true);
}

async function handleSpots({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  const id = rest.slice('/spots/'.length);
  if (method === 'GET' && id) {
    const spot = readSpot(studioDb, decodeURIComponent(id), { isUser: actorCtxFrom(req).actorKind === 'human' });
    if (!spot) throw new Refusal('not_found', 'This link points to something that is not there.');
    return (void sendJson(res, 200, spot), true);
  }
  if (method !== 'POST' || id) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (void sendJson(res, 200, makeSpot(repo, body, actorCtxFrom(req, body))), true);
}
