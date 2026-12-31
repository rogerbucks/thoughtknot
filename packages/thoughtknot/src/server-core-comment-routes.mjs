// HTTP routes for comments on notes and their words (#3453).
import { addComment, changeComment, listComments, removeComment } from './core-repo-comments.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

const ONE = /^\/comments\/([\w-]{8,127})$/;

async function readObject(req) {
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return body;
}

export async function handleCoreCommentRoutes({ req, res, method, rest, studioDb, repo, actorCtxFrom }) {
  if (rest === '/comments' && method === 'GET') {
    const isUser = actorCtxFrom(req).actorKind === 'human';
    return (void sendJson(res, 200, listComments(studioDb, { isUser })), true);
  }
  if (rest === '/comments' && method === 'POST') {
    const body = await readObject(req);
    return (void sendJson(res, 201, { comment: addComment(repo, body, actorCtxFrom(req, body)) }), true);
  }
  const [, id] = ONE.exec(rest) ?? [];
  if (!id) return false;
  if (method === 'PATCH') {
    const body = await readObject(req);
    return (void sendJson(res, 200, { comment: changeComment(repo, id, body, actorCtxFrom(req, body)) }), true);
  }
  if (method === 'DELETE') return (void sendJson(res, 200, removeComment(repo, id, actorCtxFrom(req))), true);
  return false;
}
