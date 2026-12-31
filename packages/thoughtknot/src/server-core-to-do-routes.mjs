// HTTP routes for the to-dos in the words of notes (#3452).
import { sendJson } from './server-static.mjs';
import { listToDos } from './to-do-checks.mjs';

export async function handleCoreToDoRoutes({ res, method, rest, studioDb }) {
  if (rest !== '/to-dos' || method !== 'GET') return false;
  return (void sendJson(res, 200, listToDos(studioDb)), true);
}
