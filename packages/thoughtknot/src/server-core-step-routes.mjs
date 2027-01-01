// HTTP routes for Undo and redo (#3359). An assistant's window can step back through its own changes only.
import { countReview } from './core-repo-review.mjs';
import { listChanges, readNext, redoStep, undoStep } from './core-repo-undo.mjs';
import { listSteps } from './core-repo-undo-list.mjs';
import { researchOf } from './server-core-research-routes.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export async function handleCoreStepRoutes({ req, res, method, rest, studioDb, actorCtxFrom, ...vault }) {
  if (rest !== '/steps' && !rest.startsWith('/steps/')) return false;
  if (method === 'GET' && rest === '/steps') {
    const ctx = actorCtxFrom(req);
    const waiting = ctx.actorKind === 'human' ? { waiting: countReview(studioDb, researchOf(vault)) } : {};
    return (void sendJson(res, 200, { ...readNext(studioDb, ctx), ...waiting }), true);
  }
  if (method === 'GET' && rest === '/steps/list') {
    return (void sendJson(res, 200, listSteps(studioDb, actorCtxFrom(req))), true);
  }
  if (method === 'GET' && rest === '/steps/changes') {
    const ctx = actorCtxFrom(req);
    assertActorAllowed(ctx.actorKind, { privileged: true });
    return (void sendJson(res, 200, listChanges(studioDb, ctx)), true);
  }
  const act = { '/steps/undo': undoStep, '/steps/redo': redoStep }[rest];
  if (method !== 'POST' || !act) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const input = { step: body.step, pick: body.pick ?? null, seen: body.seen ?? null };
  return (void sendJson(res, 200, act(studioDb, input, actorCtxFrom(req, body))), true);
}
