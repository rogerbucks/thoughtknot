// HTTP routes for the review (#3457) and the history (#3509). They are for the user only. What waits, and what the user
// decided about it, is nothing that an assistant may read.
import { dataOfStep } from './core-data-history.mjs';
import { listHistory } from './core-repo-history.mjs';
import { finishNotes, keepChanges, listReview, openAgain, useOther } from './core-repo-review.mjs';
import { researchOf } from './server-core-research-routes.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { putSettingBack } from './settings-save.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export async function handleCoreReviewRoutes({
  req,
  res,
  method,
  rest,
  url,
  repo,
  studioDb,
  appSettings,
  actorCtxFrom,
  zone,
  coordinator,
}) {
  if (rest !== '/history' && !rest.startsWith('/history/') && rest !== '/review' && !rest.startsWith('/review/'))
    return false;
  assertActorAllowed(actorCtxFrom(req).actorKind, { privileged: true });
  if (method === 'GET' && rest === '/review')
    return (void sendJson(res, 200, listReview(studioDb, researchOf({ zone, coordinator }))), true);
  if (method === 'GET' && rest === '/history/tables')
    return (void sendJson(res, 200, dataOfStep(studioDb, url.searchParams.get('step'))), true);
  if (method === 'GET' && rest === '/history') {
    const given = (key) => url.searchParams.get(key) || null;
    const before = given('before');
    const filter = { note: given('note'), words: given('words') ?? '', by: given('who'), kind: given('kind') };
    return (void sendJson(res, 200, listHistory(studioDb, { ...filter, before: before && Number(before) })), true);
  }
  const act = {
    '/review/keep': (body, ctx) => keepChanges(studioDb, body, ctx),
    '/review/finish': (_body, ctx) => finishNotes(studioDb, ctx),
    '/review/open': (body, ctx) => openAgain(studioDb, body, ctx),
    '/history/setting': (body) => putSettingBack({ studioDb, appSettings }, body),
    '/review/other': (body, ctx) => useOther(repo, body, ctx),
  }[rest];
  if (method !== 'POST' || !act) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return (void sendJson(res, 200, act(body, actorCtxFrom(req, body))), true);
}
