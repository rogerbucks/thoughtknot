// Stage 2/3 HTTP routes for System-wide Tags (#3116) and Focus Filter (#3117).

import {
  attachNodeTags,
  evaluateFocusFilterDb,
  getNodeTags,
  listAllTags,
  removeNodeTag,
} from './core-repo-tags-focus.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { handleCoreStage4Routes } from './server-core-stage4-routes.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export async function handleCoreTagsAndFocusRoutes(sub) {
  const { req, res, method, rest, url, studioDb, actorCtxFrom } = sub;
  if (rest === '/tags' && method === 'GET') {
    const tags = listAllTags(studioDb, {
      q: url.searchParams.get('q') || '',
      limit: url.searchParams.get('limit'),
    });
    return (void sendJson(res, 200, { count: tags.length, tags }), true);
  }

  const nt = /^\/nodes\/([^/]+)\/tags$/.exec(rest);
  if (nt) {
    const nodeId = decodeRouteParam(nt[1]);
    if (method === 'GET') {
      const tags = getNodeTags(studioDb, nodeId);
      return (void sendJson(res, 200, { node_id: nodeId, count: tags.length, tags }), true);
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      if (!isPlainObject(body)) throw new Refusal('schema', 'Tag payload must be a JSON object.');
      const rawTags = body.tags !== undefined ? body.tags : body.tag;
      const out = attachNodeTags(studioDb, nodeId, rawTags, actorCtxFrom(req, body));
      return (void sendJson(res, 200, out), true);
    }
  }

  const ntd = /^\/nodes\/([^/]+)\/tags\/([^/]+)$/.exec(rest);
  if (ntd && method === 'DELETE') {
    const nodeId = decodeRouteParam(ntd[1]);
    const tag = decodeRouteParam(ntd[2]);
    const body = await readJsonBody(req).catch(() => ({}));
    const out = removeNodeTag(studioDb, nodeId, tag, actorCtxFrom(req, body));
    return (void sendJson(res, 200, out), true);
  }

  if (rest === '/focus-filter' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Focus Filter payload must be a JSON object.');
    const result = evaluateFocusFilterDb(studioDb, {
      topic: body.topic || null,
      context_id: body.context_id || null,
      kind: body.kind || null,
      tags: Array.isArray(body.tags) ? body.tags : [],
      hops: body.hops ?? 0,
      limit: body.limit,
    });
    return (void sendJson(res, 200, result), true);
  }

  return handleCoreStage4Routes(sub);
}
