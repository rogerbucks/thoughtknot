// Stage 3 Core HTTP routes for Search & Filter (#3118) and Research Groupings (#3119).

import { softDeletePlacement } from './core-repo-crud.mjs';
import {
  addGroupingMembers,
  annotateResearchGrouping,
  createResearchGrouping,
  getResearchGroupingDetail,
  listResearchGroupings,
  removeGroupingMember,
  saveResearchGrouping,
  searchCoreNodes,
} from './core-repo-search-groupings.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

function parseSearchQueryParams(url) {
  const sp = url.searchParams;
  const focusTopic = sp.get('focus_topic');
  const focusContext = sp.get('focus_context_id');
  const focusKind = sp.get('focus_kind');
  const focusTags = sp.get('focus_tags');
  const focusHops = sp.get('focus_hops');
  const hasFocus = Boolean(focusTopic || focusContext || focusKind || focusTags);
  return {
    q: sp.get('q') || '',
    case_sensitive: sp.get('case_sensitive') === 'true' || sp.get('case_sensitive') === '1',
    kinds: sp.get('kinds') || sp.get('kind') || '',
    role: sp.get('role') || null,
    topic: sp.get('topic') || null,
    context_id: sp.get('context_id') || null,
    trust_status: sp.get('trust_status') || null,
    lifecycle_status: sp.get('lifecycle_status') || null,
    tags: sp.get('tags') || '',
    fields: sp.get('fields') || '',
    grouping_id: sp.get('grouping_id') || null,
    pieces: sp.get('pieces'),
    limit: sp.get('limit'),
    focus_filter: hasFocus
      ? {
          topic: focusTopic || null,
          context_id: focusContext || null,
          kind: focusKind || null,
          tags: focusTags ? focusTags.split(',').filter(Boolean) : [],
          hops: focusHops ? Number(focusHops) : 0,
        }
      : null,
  };
}

async function handleSearchRoutes({ req, res, method, rest, url, studioDb }) {
  if (rest !== '/search') return false;
  if (method === 'GET') {
    const out = searchCoreNodes(studioDb, parseSearchQueryParams(url));
    return (void sendJson(res, 200, out), true);
  }
  if (method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Search payload must be a JSON object.');
    const out = searchCoreNodes(studioDb, body);
    return (void sendJson(res, 200, out), true);
  }
  return false;
}

async function handleGroupingRoutes({ req, res, method, rest, url, studioDb, repo, actorCtxFrom }) {
  if (rest === '/groupings' && method === 'GET') {
    const groupings = listResearchGroupings(studioDb, {
      persistence: url.searchParams.get('persistence'),
      limit: url.searchParams.get('limit'),
    });
    return (void sendJson(res, 200, { count: groupings.length, groupings }), true);
  }
  if (rest === '/groupings' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Grouping payload must be a JSON object.');
    const out = createResearchGrouping(studioDb, repo, body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, out), true);
  }

  const gm = /^\/groupings\/([^/]+)$/.exec(rest);
  if (gm && method === 'GET') {
    const detail = getResearchGroupingDetail(studioDb, decodeRouteParam(gm[1]));
    return (void sendJson(res, 200, detail), true);
  }

  const gMem = /^\/groupings\/([^/]+)\/members$/.exec(rest);
  if (gMem && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Members payload must be a JSON object.');
    const rawIds = body.member_ids !== undefined ? body.member_ids : body.node_id;
    const out = addGroupingMembers(studioDb, repo, decodeRouteParam(gMem[1]), rawIds, actorCtxFrom(req, body));
    return (void sendJson(res, 200, out), true);
  }

  const gMemDel = /^\/groupings\/([^/]+)\/members\/([^/]+)$/.exec(rest);
  if (gMemDel && method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    const out = removeGroupingMember(
      studioDb,
      softDeletePlacement,
      decodeRouteParam(gMemDel[1]),
      decodeRouteParam(gMemDel[2]),
      actorCtxFrom(req, body),
    );
    return (void sendJson(res, 200, out), true);
  }

  const gSave = /^\/groupings\/([^/]+)\/save$/.exec(rest);
  if (gSave && method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const grouping = saveResearchGrouping(
      studioDb,
      repo,
      decodeRouteParam(gSave[1]),
      { title: body.title, expectedRev: body.expected_rev },
      actorCtxFrom(req, body),
    );
    return (void sendJson(res, 200, { grouping }), true);
  }

  const gAnn = /^\/groupings\/([^/]+)\/annotations$/.exec(rest);
  if (gAnn && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Annotation payload must be a JSON object.');
    const out = annotateResearchGrouping(studioDb, repo, decodeRouteParam(gAnn[1]), body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, out), true);
  }

  return false;
}

export async function handleCoreSearchAndGroupingRoutes(sub) {
  return (await handleSearchRoutes(sub)) || (await handleGroupingRoutes(sub));
}
