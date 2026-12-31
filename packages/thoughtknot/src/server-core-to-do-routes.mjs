// HTTP routes for the to-dos in the words of notes (#3452).
import { planToDo } from './core-repo-plans.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { listToDos } from './to-do-checks.mjs';

export async function handleCoreToDoRoutes({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  if (rest === '/to-dos/plan' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
    return (void sendJson(res, 201, planToDo(repo, body, actorCtxFrom(req, body))), true);
  }
  if (rest !== '/to-dos' || method !== 'GET') return false;
  return (void sendJson(res, 200, listToDos(studioDb)), true);
}
