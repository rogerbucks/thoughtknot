// HTTP routes for what a place shows of a note (#3457). They are for the user's own screens. An assistant reads the notes
// themselves, and never what the user stands behind, or when.
import { freezePlace, showPlaces } from './baseline-places.mjs';
import { evidenceIn } from './evidence.mjs';
import { changesSince, stayOn } from './place-changes.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

const ROUTES = ['/places/show', '/places/freeze', '/places/changes', '/places/stay', '/places/evidence'];

export async function handleCorePlaceRoutes({ req, res, method, rest, studioDb, actorCtxFrom }) {
  if (method !== 'POST' || !ROUTES.includes(rest)) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const ctx = actorCtxFrom(req, body);
  if (ctx.actorKind !== 'human' && !isByAppWindow(ctx.actorId)) {
    throw new Refusal('forbidden', 'Only the user can see or freeze what a place shows.');
  }
  if (rest === '/places/show') return (void sendJson(res, 200, showPlaces(studioDb, body)), true);
  if (rest === '/places/changes') return (void sendJson(res, 200, changesSince(studioDb, body)), true);
  if (rest === '/places/evidence') return (void sendJson(res, 200, evidenceIn(studioDb, body)), true);
  if (rest === '/places/stay') return (void sendJson(res, 201, stayOn(studioDb, body, ctx)), true);
  return (void sendJson(res, 201, freezePlace(studioDb, body, ctx)), true);
}
