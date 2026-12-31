// HTTP routes for what a place shows of a note (#3457). They are for the user's own screens. An assistant reads the notes
// themselves, and never what the user stands behind, or when.
import { freezePlace, showPlaces } from './baseline-places.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCorePlaceRoutes({ req, res, method, rest, studioDb, actorCtxFrom }) {
  if (method !== 'POST' || !['/places/show', '/places/freeze'].includes(rest)) return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  const ctx = actorCtxFrom(req, body);
  if (ctx.actorKind !== 'human' && !isByAppWindow(ctx.actorId)) {
    throw new Refusal('forbidden', 'Only the user can see or freeze what a place shows.');
  }
  if (rest === '/places/show') return (void sendJson(res, 200, showPlaces(studioDb, body)), true);
  return (void sendJson(res, 201, freezePlace(studioDb, body.note, ctx)), true);
}
