// HTTP routes for highlights on words (#3377).
import { listMarks, saveMarks } from './core-repo-marks.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCoreMarkRoutes({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  if (rest !== '/marks') return false;
  if (method === 'GET') {
    const isUser = actorCtxFrom(req).actorKind === 'human';
    return (void sendJson(res, 200, { marks: listMarks(studioDb, { isUser }) }), true);
  }
  if (method !== 'POST') return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (void sendJson(res, 200, saveMarks(repo, body, actorCtxFrom(req, body))), true);
}
