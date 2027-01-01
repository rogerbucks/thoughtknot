// HTTP routes for the steps in research (#3573). An assistant can't ask for them. Only the signed-in browser can change
// anything here, and each function sees to that itself.
import { answerChallenge } from './research-challenges.mjs';
import { joinSteps, readResearch, standBehind } from './research-links.mjs';
import { keepAsItIs } from './research-recheck.mjs';
import { revise, settle } from './research-settle.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

const CHANGES = {
  '/research/links': joinSteps,
  '/research/links/keep': standBehind,
  '/research/step': settle,
  '/research/revise': revise,
  '/research/answer': answerChallenge,
  '/research/recheck': keepAsItIs,
};

export async function handleCoreResearchRoutes({ req, res, method, rest, url, studioDb, repo, actorCtxFrom }) {
  if (method === 'GET' && rest === '/research') {
    return (void sendJson(res, 200, readResearch(studioDb, url.searchParams.get('note') ?? '')), true);
  }
  if (method !== 'POST' || !Object.hasOwn(CHANGES, rest)) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (void sendJson(res, 200, { saved: CHANGES[rest](repo, body, actorCtxFrom(req, body)) }), true);
}
