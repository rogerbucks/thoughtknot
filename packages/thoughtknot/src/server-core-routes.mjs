// Stage 2 Core HTTP endpoints (/api/core/:zone/*) behind session + CSRF + Origin guards (#3115 Slice 4).
// Enforces strict actor_kind = 'human' vs AI write gates and CAS rev optimistic concurrency.

import crypto from 'node:crypto';
import { wasUndone } from './core-repo-steps.mjs';
import {
  listEdges,
  listInkStrokes,
  listPlacements,
  softDeleteEdge,
  softDeleteInkStroke,
  softDeletePlacement,
  softDeleteViewOverride,
  updateEdge,
  updateInkStroke,
  updatePlacement,
  updateViewOverride,
} from './core-repo-crud.mjs';
import { placeItem } from './core-repo-move.mjs';
import { withFingerprint } from './core-repo-checks.mjs';
import { decodeRouteParam } from './core-security.mjs';
import { freezeContainerSnapshot, getSnapshot, listSnapshots, withoutBinned } from './core-repo-snapshots.mjs';
import { closeEphemeralSurface, sweepEphemeralSurfaces } from './ephemeral-surfaces.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { MORE_ROUTES, READS } from './server-core-more-routes.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { broadcasterTo } from './space-bundle.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { listViewOverrides } from './user-views.mjs';

function resolveZoneCore(coordinator, zone) {
  if (!coordinator) throw new Refusal('unavailable', 'SQLite3MC Core coordinator is not configured on this host.');
  if (zone === 'private') {
    if (!coordinator.privateDb || !coordinator.privateRepo) {
      throw new Refusal('locked', 'Private Tier 1 vault is locked. Unlock Private Vault in the host bar.');
    }
    return { studioDb: coordinator.privateDb, repo: coordinator.privateRepo };
  }
  if (!coordinator.researchDb || !coordinator.researchRepo) {
    throw new Refusal('unavailable', 'Research Tier 2 SQLite3MC database is not open.');
  }
  return { studioDb: coordinator.researchDb, repo: coordinator.researchRepo };
}

/** The entry that this request's changes go in. One request is one entry, and several that make one action share it. */
function entryFor(req, isAi) {
  if (!req._step) return crypto.randomUUID();
  const entry = `${isAi ? 'ai-step' : 'step'}/${req._step}`;
  // A change that arrives after its action was undone is one of its own, or nothing could undo it.
  return req._isUndone?.(entry) ? crypto.randomUUID() : entry;
}

/** Who makes a change, and when. The server says so itself: the history never takes its time, name or source from a page. */
function actorCtxFrom(req, body = {}) {
  const actorKind = req._trustedActorKind || 'human';
  assertActorAllowed(actorKind);
  const isAi = actorKind === 'ai';
  return {
    actorKind,
    // The device is part of the name, so Undo steps back through the changes made on this one.
    actorId: [isAi ? req._aiName || 'mcp' : actorKind, req._device].filter(Boolean).join('/'),
    txId: entryFor(req, isAi),
    source: isAi ? 'mcp_core' : 'http_core',
    confirmDigest: isAi ? null : (body.confirm_digest ?? null),
  };
}

const isAiRequest = (req) => req._trustedActorKind === 'ai';

function requireExpectedRev(body) {
  const rev = Number(body.expected_rev);
  if (!Number.isInteger(rev) || rev < 1) {
    throw new Refusal('precondition', 'expected_rev (positive integer) is required for CAS updates.');
  }
  return rev;
}

/** For a change to one record that the caller gave the version of. The change log keeps that version. */
const ctxWithRev = (req, body) => ({ ...actorCtxFrom(req, body), isRevStated: true });

async function handleNodeRoutes({ req, res, method, rest, url, repo }) {
  if (method === 'POST' && rest === '/nodes/query') {
    const body = await readJsonBody(req);
    const grammar = body.grammar || body.query_grammar || 'guard_v1';
    const rows = repo.queryNodes(body.query, grammar, {
      allowedTrust: Array.isArray(body.allowed_trust) ? body.allowed_trust : undefined,
      maxLimit: body.max_limit,
    });
    return (void sendJson(res, 200, { grammar, count: rows.length, nodes: rows }), true);
  }
  if (method === 'GET' && rest === '/nodes') {
    const fields = ['topic', 'role', 'kind', 'context_id', 'lifecycle_status', 'persistence', 'bin_state'];
    const where = fields.map((f) => ({ field: f, op: '=', value: url.searchParams.get(f) })).filter((w) => w.value);
    const limit = Math.min(Math.max(1, Number(url.searchParams.get('limit') || 200)), 1000);
    const after = url.searchParams.get('after');
    const rows = repo.queryNodes({ where, limit }, 'guard_v1', { maxLimit: 1000, after });
    const nodes = url.searchParams.get('fingerprints') === 'true' ? rows.map(withFingerprint) : rows;
    return (void sendJson(res, 200, { count: nodes.length, nodes }), true);
  }
  if (rest === '/nodes' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Node payload must be a JSON object.');
    return (void sendJson(res, 201, { node: repo.createNode(body, actorCtxFrom(req, body)) }), true);
  }
  const m = /^\/nodes\/([^/]+)$/.exec(rest);
  if (!m) return false;
  const id = decodeRouteParam(m[1]);
  if (method === 'GET') {
    const includeDeleted = req._trustedActorKind !== 'ai' && url.searchParams.get('include_deleted') === 'true';
    const node = repo.getNode(id, { includeDeleted });
    if (!node) throw new Refusal('not_found', `Node not found: ${id}`);
    return (void sendJson(res, 200, { node }), true);
  }
  if (method === 'PATCH') {
    const body = await readJsonBody(req);
    const patch = isPlainObject(body.patch) ? body.patch : {};
    return (
      void sendJson(res, 200, { node: repo.updateNode(id, requireExpectedRev(body), patch, ctxWithRev(req, body)) }),
      true
    );
  }
  if (method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    const ctx = actorCtxFrom(req, body);
    const out =
      url.searchParams.get('purge') === 'true' || body.purge === true
        ? repo.purgeRecord({ tableName: 'nodes', recordId: id, ...ctx })
        : repo.softDeleteNode(id, ctx);
    return (void sendJson(res, 200, out), true);
  }
  return false;
}

async function handleEntityCrud({ req, res, method, rest, url, studioDb, repo }) {
  if (rest === '/placements' && method === 'GET') {
    const placements = listPlacements(studioDb, {
      parentId: url.searchParams.get('parent_id'),
      childId: url.searchParams.get('child_id'),
      limit: url.searchParams.get('limit'),
      after: url.searchParams.get('after'),
    });
    return (void sendJson(res, 200, { count: placements.length, placements }), true);
  }
  if (rest === '/placements' && method === 'POST') {
    const body = await readJsonBody(req);
    return (void sendJson(res, 201, { placement: placeItem(repo, body, actorCtxFrom(req, body)) }), true);
  }
  const pm = /^\/placements\/([^/]+)$/.exec(rest);
  if (pm && method === 'PATCH') {
    const body = await readJsonBody(req);
    return (
      void sendJson(res, 200, {
        placement: updatePlacement(
          studioDb,
          decodeRouteParam(pm[1]),
          requireExpectedRev(body),
          isPlainObject(body.patch) ? body.patch : {},
          ctxWithRev(req, body),
        ),
      }),
      true
    );
  }
  if (pm && method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    return (
      void sendJson(res, 200, softDeletePlacement(studioDb, decodeRouteParam(pm[1]), actorCtxFrom(req, body))),
      true
    );
  }
  if (rest === '/edges' && method === 'GET') {
    const edges = listEdges(studioDb, {
      fromId: url.searchParams.get('from_id'),
      toId: url.searchParams.get('to_id'),
      kind: url.searchParams.get('kind'),
      limit: url.searchParams.get('limit'),
      after: url.searchParams.get('after'),
    });
    return (void sendJson(res, 200, { count: edges.length, edges }), true);
  }
  if (rest === '/edges' && method === 'POST') {
    const body = await readJsonBody(req);
    return (void sendJson(res, 201, { edge: repo.createEdge(body, actorCtxFrom(req, body)) }), true);
  }
  const em = /^\/edges\/([^/]+)$/.exec(rest);
  if (em && method === 'PATCH') {
    const body = await readJsonBody(req);
    return (
      void sendJson(res, 200, {
        edge: updateEdge(
          studioDb,
          decodeRouteParam(em[1]),
          requireExpectedRev(body),
          isPlainObject(body.patch) ? body.patch : {},
          ctxWithRev(req, body),
        ),
      }),
      true
    );
  }
  if (em && method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    return (void sendJson(res, 200, softDeleteEdge(studioDb, decodeRouteParam(em[1]), actorCtxFrom(req, body))), true);
  }
  return false;
}

async function handleOverrideRoutes({ req, res, method, rest, url, studioDb, repo }) {
  if (rest === '/view-overrides' && method === 'GET') {
    const asked = Object.fromEntries(url.searchParams);
    const { target_container_id: targetContainerId, owner_id: ownerId, named, limit, offset } = asked;
    const view_overrides = listViewOverrides(studioDb, { targetContainerId, ownerId, named, limit, offset });
    return (void sendJson(res, 200, { count: view_overrides.length, view_overrides }), true);
  }
  if (rest === '/view-overrides' && method === 'POST') {
    const body = await readJsonBody(req);
    return (void sendJson(res, 201, { view_override: repo.createViewOverride(body, actorCtxFrom(req, body)) }), true);
  }
  const vm = /^\/view-overrides\/([^/]+)$/.exec(rest);
  if (vm && method === 'PATCH') {
    const body = await readJsonBody(req);
    return (
      void sendJson(res, 200, {
        view_override: updateViewOverride(
          studioDb,
          decodeRouteParam(vm[1]),
          requireExpectedRev(body),
          isPlainObject(body.patch) ? body.patch : {},
          ctxWithRev(req, body),
        ),
      }),
      true
    );
  }
  if (vm && method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    return (
      void sendJson(res, 200, softDeleteViewOverride(studioDb, decodeRouteParam(vm[1]), actorCtxFrom(req, body))),
      true
    );
  }
  return false;
}

async function handleInkAndSnapshotRoutes({ req, res, method, rest, url, studioDb, repo }) {
  if (rest === '/ink-strokes' && method === 'GET') {
    const ink_strokes = listInkStrokes(studioDb, {
      inkNodeId: url.searchParams.get('ink_node_id'),
      page: url.searchParams.get('page'),
      limit: url.searchParams.get('limit'),
      offset: url.searchParams.get('offset'),
    });
    return (void sendJson(res, 200, { count: ink_strokes.length, ink_strokes }), true);
  }
  if (rest === '/ink-strokes' && method === 'POST') {
    const body = await readJsonBody(req);
    return (
      void sendJson(res, 201, {
        stroke_ids: repo.createInkStrokes(Array.isArray(body.strokes) ? body.strokes : [body], actorCtxFrom(req, body)),
      }),
      true
    );
  }
  const im = /^\/ink-strokes\/([^/]+)$/.exec(rest);
  if (im && method === 'PATCH') {
    const body = await readJsonBody(req);
    return (
      void sendJson(res, 200, {
        ink_stroke: updateInkStroke(
          studioDb,
          decodeRouteParam(im[1]),
          requireExpectedRev(body),
          isPlainObject(body.patch) ? body.patch : {},
          ctxWithRev(req, body),
        ),
      }),
      true
    );
  }
  if (im && method === 'DELETE') {
    const body = await readJsonBody(req).catch(() => ({}));
    return (
      void sendJson(res, 200, softDeleteInkStroke(studioDb, decodeRouteParam(im[1]), actorCtxFrom(req, body))),
      true
    );
  }
  if (rest === '/snapshots' && method === 'GET') {
    const snapshots = listSnapshots(studioDb, {
      rootNodeId: url.searchParams.get('root_node_id'),
      limit: url.searchParams.get('limit'),
    });
    const shown = isAiRequest(req) ? snapshots.map((s) => withoutBinned(studioDb, s)) : snapshots;
    return (void sendJson(res, 200, { count: shown.length, snapshots: shown }), true);
  }
  if (rest === '/snapshots' && method === 'POST') {
    const body = await readJsonBody(req);
    const ctx = actorCtxFrom(req, body);
    if (body.freeze === true || !body.payload) {
      const out = freezeContainerSnapshot(
        studioDb,
        {
          rootNodeId: body.root_node_id || body.rootNodeId,
          placementId: body.placement_id || body.placementId || null,
          expectedPlacementRev: body.expected_placement_rev ?? body.expectedPlacementRev ?? null,
          updatePlacementFn: updatePlacement,
        },
        ctx,
      );
      return (void sendJson(res, 201, out), true);
    }
    const snapshot = repo.createSnapshot(
      {
        id: body.id,
        rootNodeId: body.root_node_id || body.rootNodeId,
        payload: body.payload,
        blobIds: Array.isArray(body.blob_ids) ? body.blob_ids : [],
      },
      ctx,
    );
    return (void sendJson(res, 201, { snapshot }), true);
  }
  const sm = /^\/snapshots\/([^/]+)$/.exec(rest);
  if (sm && method === 'GET') {
    const found = getSnapshot(studioDb, decodeRouteParam(sm[1]));
    const snapshot = isAiRequest(req) ? withoutBinned(studioDb, found) : found;
    if (!snapshot) throw new Refusal('not_found', `Snapshot not found: ${sm[1]}`);
    return (void sendJson(res, 200, { snapshot }), true);
  }
  return false;
}

async function handleSurfaceRoutes({ req, res, method, rest, studioDb, repo }) {
  if (method === 'POST' && rest === '/surfaces/close') {
    const body = await readJsonBody(req);
    const surface = closeEphemeralSurface(studioDb, {
      table: body.table || 'nodes',
      id: body.id,
      ttlDays: req._trustedActorKind === 'ai' ? undefined : body.ttl_days,
      ...actorCtxFrom(req, body),
    });
    return (void sendJson(res, 200, { surface }), true);
  }
  if (method === 'POST' && rest === '/surfaces/promote') {
    const body = await readJsonBody(req);
    const ctx = ctxWithRev(req, body);
    assertActorAllowed(ctx.actorKind, { privileged: true });
    const rev = requireExpectedRev(body);
    const patch = { persistence: 'saved', bin_state: 'open', closed_at: null, expires_at: null };
    const surface =
      (body.table || 'nodes') === 'view_overrides'
        ? updateViewOverride(studioDb, body.id, rev, patch, ctx)
        : repo.updateNode(body.id, rev, patch, ctx);
    return (void sendJson(res, 200, { surface }), true);
  }
  if (method === 'POST' && rest === '/surfaces/prune') {
    const { now, actorId, source } = actorCtxFrom(req, await readJsonBody(req).catch(() => ({})));
    return (void sendJson(res, 200, sweepEphemeralSurfaces(studioDb, { now, actorId, source })), true);
  }
  return false;
}

const ROUTE_HANDLERS = [
  handleNodeRoutes,
  handleEntityCrud,
  handleOverrideRoutes,
  handleInkAndSnapshotRoutes,
  handleSurfaceRoutes,
  ...MORE_ROUTES,
];

export async function handleCoreRoutes(ctx) {
  const { req, res, method, pathname, url, coordinator, store, sessions } = ctx;
  const m = /^\/api\/core\/(research|private)(\/.*)$/.exec(pathname);
  if (!m) return false;
  const { studioDb, repo } = resolveZoneCore(coordinator, m[1]);
  const named = (key) =>
    /^[a-z0-9-]{8,64}$/i.test(url.searchParams.get(key) || '') ? url.searchParams.get(key) : null;
  const isUndone = (entry) => method !== 'GET' && wasUndone(studioDb.db, entry);
  Object.assign(req, { _device: named('by'), _step: named('step'), _isUndone: isUndone });
  if (m[1] === 'private' && method !== 'GET' && !READS.has(m[2])) store?.keyRing?.requireKey(); // Only a change keeps Private open.
  // In a workspace, `sess` is a copy with a token of its own.
  const about = { appSettings: ctx.appSettings, coordinator, sessions, sess: ctx.signIn ?? ctx.sess };
  const vault = { store, zone: m[1], studioDb, repo, actorCtxFrom, requireExpectedRev, ...about };
  const isWatched = method !== 'GET' && ctx.sseClients?.size > 0;
  const before = isWatched ? studioDb.changeSeq() : 0;
  for (const fn of ROUTE_HANDLERS) {
    if (!(await fn({ req, res, method, rest: m[2], url, ...vault }))) continue;
    // The other windows and devices look whether what they show has changed. It says which vault, and nothing of what it was.
    if (isWatched && studioDb.isOpen() && studioDb.changeSeq() !== before)
      broadcasterTo(ctx.sseClients)({ type: 'notes_changed', zone: m[1], by: req._device });
    return true;
  }
  return false;
}
