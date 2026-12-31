// Stage 2 Core HTTP routes for Slice 5: timelines, timeline-cues, altitude bands, derived media, external_ref (#3115).

import {
  createAltitudeBand,
  createDerivedMediaNode,
  createExternalRefStub,
  linkNodeAltitude,
  listAltitudeBands,
  listDerivedMedia,
  listExternalRefs,
  resolveNodeAltitude,
} from './core-repo-slice5.mjs';
import { countWaiting } from './core-repo-timeline-cues.mjs';
import {
  changeTimelineCues,
  createTimelineCue,
  createTimelineTrack,
  deleteTimelineCue,
  getTimelineTrack,
  listTimelineCues,
  listTimelineTracks,
  softDeleteTimelineTrack,
  updateTimelineCue,
  updateTimelineTrack,
} from './core-repo-timelines.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { handleCoreBinRoutes } from './server-core-bin-routes.mjs';
import { handleCoreCheckRoutes } from './server-core-check-routes.mjs';
import { handleCoreSearchAndGroupingRoutes } from './server-core-search-routes.mjs';
import { handleCoreTagsAndFocusRoutes } from './server-core-tags-routes.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

async function handleTimelineRoutes({ req, res, method, rest, url, studioDb, actorCtxFrom, requireExpectedRev }) {
  if (rest === '/timelines' && method === 'GET') {
    const waiting = countWaiting(studioDb);
    const timelines = listTimelineTracks(studioDb, {
      containerId: url.searchParams.get('container_id'),
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset'),
    }).map((track) => ({ ...track, waiting: waiting.get(track.id) ?? 0 }));
    return (void sendJson(res, 200, { count: timelines.length, timelines }), true);
  }
  if (rest === '/timelines' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Timeline payload must be a JSON object.');
    const timeline = createTimelineTrack(studioDb, body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, { timeline }), true);
  }
  const tm = /^\/timelines\/([^/]+)$/.exec(rest);
  if (tm) {
    const id = decodeRouteParam(tm[1]);
    if (method === 'GET') {
      const timeline = getTimelineTrack(studioDb, id);
      if (!timeline) throw new Refusal('not_found', `Timeline track not found: ${id}`);
      const cues = listTimelineCues(studioDb, { trackId: id });
      return (void sendJson(res, 200, { timeline, cues }), true);
    }
    if (method === 'PATCH') {
      const body = await readJsonBody(req);
      const timeline = updateTimelineTrack(
        studioDb,
        id,
        requireExpectedRev(body),
        isPlainObject(body.patch) ? body.patch : {},
        actorCtxFrom(req, body),
      );
      return (void sendJson(res, 200, { timeline }), true);
    }
    if (method === 'DELETE') {
      const body = await readJsonBody(req).catch(() => ({}));
      return (void sendJson(res, 200, softDeleteTimelineTrack(studioDb, id, actorCtxFrom(req, body))), true);
    }
  }
  if (rest === '/timeline-cues' && method === 'GET') {
    const cues = listTimelineCues(studioDb, {
      trackId: url.searchParams.get('track_id'),
      targetNodeId: url.searchParams.get('target_node_id'),
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset'),
    });
    return (void sendJson(res, 200, { count: cues.length, cues }), true);
  }
  if (rest === '/timeline-cues' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Timeline cue payload must be a JSON object.');
    const cue = createTimelineCue(studioDb, body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, { cue }), true);
  }
  if (rest === '/timeline-cues/change' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Timeline cue payload must be a JSON object.');
    return (void sendJson(res, 200, changeTimelineCues(studioDb, body, actorCtxFrom(req, body))), true);
  }
  const cm = /^\/timeline-cues\/([^/]+)$/.exec(rest);
  if (cm && method === 'PATCH') {
    const body = await readJsonBody(req);
    const cue = updateTimelineCue(
      studioDb,
      decodeRouteParam(cm[1]),
      requireExpectedRev(body),
      isPlainObject(body.patch) ? body.patch : {},
      actorCtxFrom(req, body),
    );
    return (void sendJson(res, 200, { cue }), true);
  }
  if (cm && method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    return (
      void sendJson(res, 200, deleteTimelineCue(studioDb, decodeRouteParam(cm[1]), actorCtxFrom(req, body))),
      true
    );
  }
  return false;
}

async function handleAltitudeDerivedAndRefRoutes({ req, res, method, rest, url, studioDb, repo, actorCtxFrom }) {
  if (rest === '/altitude-bands' && method === 'GET') {
    const bands = listAltitudeBands(studioDb, {
      topic: url.searchParams.get('topic'),
      limit: url.searchParams.get('limit'),
    });
    return (void sendJson(res, 200, { count: bands.length, bands }), true);
  }
  if (rest === '/altitude-bands' && method === 'POST') {
    const body = await readJsonBody(req);
    const band = createAltitudeBand(repo, body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, { band }), true);
  }
  if (rest === '/altitude-bands/link' && method === 'POST') {
    const body = await readJsonBody(req);
    const out = linkNodeAltitude(
      studioDb,
      repo,
      { nodeId: body.node_id, bandId: body.band_id },
      actorCtxFrom(req, body),
    );
    return (void sendJson(res, 201, out), true);
  }
  const am = /^\/nodes\/([^/]+)\/altitude$/.exec(rest);
  if (am && method === 'GET') {
    const altitude = resolveNodeAltitude(studioDb, {
      nodeId: decodeRouteParam(am[1]),
      rootNodeId: url.searchParams.get('root_node_id'),
    });
    return (void sendJson(res, 200, { altitude }), true);
  }
  const dm = /^\/nodes\/([^/]+)\/derived$/.exec(rest);
  if (dm) {
    const sourceNodeId = decodeRouteParam(dm[1]);
    if (method === 'GET') {
      const derived = listDerivedMedia(studioDb, { sourceNodeId, limit: url.searchParams.get('limit') });
      return (void sendJson(res, 200, { count: derived.length, derived }), true);
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const out = createDerivedMediaNode(
        studioDb,
        repo,
        { ...body, source_node_id: sourceNodeId },
        actorCtxFrom(req, body),
      );
      return (void sendJson(res, 201, out), true);
    }
  }
  if (rest === '/external-refs' && method === 'GET') {
    const external_refs = listExternalRefs(studioDb, {
      topic: url.searchParams.get('topic'),
      limit: url.searchParams.get('limit'),
    });
    return (void sendJson(res, 200, { count: external_refs.length, external_refs }), true);
  }
  if (rest === '/external-refs' && method === 'POST') {
    const body = await readJsonBody(req);
    const external_ref = createExternalRefStub(studioDb, repo, body, actorCtxFrom(req, body));
    return (void sendJson(res, 201, { external_ref }), true);
  }
  return false;
}

export async function handleCoreSlice5Routes(sub) {
  return (
    (await handleTimelineRoutes(sub)) ||
    (await handleAltitudeDerivedAndRefRoutes(sub)) ||
    (await handleCoreCheckRoutes(sub)) ||
    (await handleCoreBinRoutes(sub)) ||
    (await handleCoreTagsAndFocusRoutes(sub)) ||
    (await handleCoreSearchAndGroupingRoutes(sub))
  );
}
