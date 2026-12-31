// The HTTP routes for typing that is not saved yet (#3497): the key that a browser keeps it locked with, and a place for
// it when the window has no storage of its own, and for how the app looks there (#3595). Only for the user's own windows. Never for an assistant.
import { isByAppWindow } from './core-revisions.mjs';
import { dropDraft, holdDraft, listDrafts, putDraft, takeDraft } from './kept-drafts.mjs';
import { keepLook, readLook } from './kept-look.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { readTypingKey } from './typing-key.mjs';

export async function handleCoreTypingRoutes({ req, res, method, rest, store, zone, studioDb, actorCtxFrom }) {
  if (method === 'GET' && rest === '/typing-key') {
    assertActorAllowed(actorCtxFrom(req).actorKind, { privileged: true });
    // The user is typing or recording, so Private stays open for as long as after any other work in it.
    if (zone === 'private') store?.keyRing?.requireKey();
    return (void sendJson(res, 200, { key: readTypingKey(studioDb.db) }), true);
  }
  const isLook = rest === '/look';
  if (!isLook && rest !== '/drafts') return false;
  const { actorKind, actorId } = actorCtxFrom(req);
  if (!isByAppWindow(actorId)) assertActorAllowed(actorKind, { privileged: true });
  if (method === 'GET' && isLook) return (void sendJson(res, 200, { look: readLook(studioDb.db) }), true);
  if (method === 'GET') return (void sendJson(res, 200, { drafts: listDrafts(studioDb.db) }), true);
  if (method !== 'POST') return false;
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  if (isLook) return (keepLook(studioDb.db, body.look), void sendJson(res, 200, { ok: true }), true);
  if (body.take === true) {
    return (void sendJson(res, 200, { ok: takeDraft(studioDb.db, body.id, body.by) }), true);
  }
  if (body.drop === true) dropDraft(studioDb.db, body.id);
  else if (typeof body.hold === 'boolean') holdDraft(studioDb.db, body.id, body.by, body.hold);
  else putDraft(studioDb.db, body.id, body.data, { by: body.by });
  return (void sendJson(res, 200, { ok: true }), true);
}
