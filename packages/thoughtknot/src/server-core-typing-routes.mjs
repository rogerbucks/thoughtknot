// The HTTP route that gives the user's own window the key for typing that is not saved yet (#3497). Never an assistant.
import { sendJson } from './server-static.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { readTypingKey } from './typing-key.mjs';

export async function handleCoreTypingRoutes({ req, res, method, rest, studioDb, actorCtxFrom }) {
  if (method !== 'GET' || rest !== '/typing-key') return false;
  assertActorAllowed(actorCtxFrom(req).actorKind, { privileged: true });
  return (void sendJson(res, 200, { key: readTypingKey(studioDb.db) }), true);
}
