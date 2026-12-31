// HTTP routes for fields and their values (#3346). An assistant can list fields, make one and set values, and only the
// user can rename, change or delete one.
import { mergeFields, tryMerge } from './core-repo-field-merge.mjs';
import { setFieldValues } from './core-repo-field-values.mjs';
import { changeField, createField, deleteField, listFields, putBackField, tryKind } from './core-repo-fields.mjs';
import { makeTable } from './core-repo-tables.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

async function readBody(req) {
  const body = await readJsonBody(req);
  if (!isPlainObject(body)) throw new Refusal('schema', 'The request must be a JSON object.');
  return body;
}

export async function handleCoreFieldRoutes({ req, res, method, rest, url, studioDb, repo, actorCtxFrom }) {
  if (rest === '/tables' && method === 'POST') {
    const body = await readBody(req);
    return (void sendJson(res, 201, makeTable(repo, body, actorCtxFrom(req, body))), true);
  }
  if (rest !== '/fields' && !rest.startsWith('/fields/')) return false;
  const send = (body, status = 200) => (void sendJson(res, status, body), true);
  if (rest === '/fields' && method === 'GET') {
    const deleted = req._trustedActorKind !== 'ai' && url.searchParams.get('deleted') === 'true';
    return send({ fields: listFields(studioDb.db, { deleted }) });
  }
  if (rest === '/fields' && method === 'POST') {
    const body = await readBody(req);
    return send({ field: createField(studioDb, body, actorCtxFrom(req, body)) }, 201);
  }
  if (rest === '/fields/values' && method === 'POST') {
    const body = await readBody(req);
    return send(setFieldValues(repo, body, actorCtxFrom(req, body)));
  }
  const [, rawId, tail] = /^\/fields\/([^/]+)(\/try|\/put-back|\/merge)?$/.exec(rest) ?? [];
  if (!rawId) return false;
  const id = decodeRouteParam(rawId);
  if (tail === '/put-back' && method === 'POST') return send({ field: putBackField(studioDb, id, actorCtxFrom(req)) });
  if (tail === '/try' && method === 'GET') {
    const { kind, currency } = Object.fromEntries(url.searchParams);
    return send(tryKind(studioDb.db, id, { kind, currency }));
  }
  if (tail === '/merge' && method === 'GET') {
    // What this says of notes is for the user who is about to merge.
    if (req._trustedActorKind === 'ai') throw new Refusal('forbidden', 'Only the user can merge fields.');
    return send(tryMerge(studioDb.db, id, { from: url.searchParams.get('from') }));
  }
  if (tail === '/merge' && method === 'POST') {
    const body = await readBody(req);
    return send(mergeFields(studioDb, id, body, actorCtxFrom(req, body)));
  }
  if (tail) return false;
  if (method === 'PATCH') {
    const body = await readBody(req);
    const { expected_rev: rev, patch } = body;
    if (!Number.isInteger(rev) || rev < 0) throw new Refusal('precondition', 'expected_rev is required.');
    return send({ field: changeField(studioDb, id, rev, patch, actorCtxFrom(req, body)) });
  }
  if (method === 'DELETE') return send(deleteField(studioDb, id, actorCtxFrom(req)));
  return false;
}
