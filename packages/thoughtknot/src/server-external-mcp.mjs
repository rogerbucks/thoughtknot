// Scoped Streamable HTTP /mcp/external endpoint and host-only token routes (#3289).
// Security invariants:
// - Never exposes Tier 1 private/ even when unlocked on the host server.
// - Never sets cookies, never touches sessions, never sends CORS headers.
// - Per-token cached handlers never close the server's shared store or coordinator.

import { decodeRouteParam } from './core-security.mjs';
import { isTrustedHttpsRequest } from './http-guards.mjs';
import { createStudioMcpHandler } from './mcp-handlers.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export const EXTERNAL_MCP_PATH = '/mcp/external';
export const EXTERNAL_MCP_MAX_BODY_BYTES = 512 * 1024;
export const EXTERNAL_MCP_MAX_BATCH = 20;
const MAX_CACHED_HANDLERS = 64;

function assertResearchZone(zone) {
  if (zone !== 'research') {
    throw new Refusal('forbidden', 'External MCP access is strictly limited to Tier 2 research/.');
  }
}

function assertWritable(scope) {
  if (scope?.readOnly) {
    throw new Refusal('forbidden', 'External MCP token is read-only.');
  }
}

function denyPrivateAccess() {
  throw new Refusal('forbidden', 'Private vault access is forbidden on /mcp/external.');
}

/** Wraps the live coordinator without exposing Tier 1 private/ or Mission adapters. */
export function createScopedCoordinatorView(coordinator, scope) {
  if (!coordinator) return null;
  return Object.freeze({
    researchDb: coordinator.researchDb || null,
    researchRepo: scope?.readOnly ? null : coordinator.researchRepo || null,
    privateDb: null,
    privateRepo: null,
    missionAdapter: null,
    openPrivate: denyPrivateAccess,
    lockPrivate: denyPrivateAccess,
    mirrorVaultChange: () => {},
    startDataVersionPolling: () => {},
    close: () => {},
  });
}

/** Wraps the live VaultStore/SqliteVaultStore strictly to zone="research" and scope readOnly. */
export function createScopedStoreView(store, scope) {
  const scopedCoordinator = createScopedCoordinatorView(store?.coordinator || null, scope);
  return Object.freeze({
    vaultRoot: store?.vaultRoot || '',
    researchRoot: store?.researchRoot || '',
    isSqliteBacked: Boolean(store?.isSqliteBacked),
    disablePrivate: true,
    readOnly: Boolean(scope?.readOnly),
    keyRing: null,
    coordinator: scopedCoordinator,
    zoneDir(zone) {
      assertResearchZone(zone);
      return store.zoneDir('research');
    },
    get(zone, collection, id) {
      assertResearchZone(zone);
      return store.get('research', collection, id);
    },
    list(zone, collection, filter = null) {
      assertResearchZone(zone);
      return store.list('research', collection, filter);
    },
    listRecent(zone, collection, limit = 60) {
      assertResearchZone(zone);
      if (typeof store.listRecent === 'function') return store.listRecent('research', collection, limit);
      return store
        .list('research', collection)
        .slice()
        .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
        .slice(0, limit);
    },
    search(zone, rawQuery, opts = {}) {
      assertResearchZone(zone);
      return store.search('research', rawQuery, opts);
    },
    summary(zone) {
      assertResearchZone(zone);
      return store.summary('research');
    },
    save(params) {
      assertResearchZone(params?.zone);
      assertWritable(scope);
      return store.save({ ...params, zone: 'research' });
    },
    delete(zone, collection, id) {
      assertResearchZone(zone);
      assertWritable(scope);
      return store.delete('research', collection, id, { actorKind: 'ai' });
    },
    remove(zone, collection, id, ...rest) {
      assertResearchZone(zone);
      assertWritable(scope);
      if (typeof store.remove !== 'function') throw new Refusal('unavailable', 'Store does not support remove.');
      return store.remove('research', collection, id, ...rest);
    },
    patch(zone, collection, id, ...rest) {
      assertResearchZone(zone);
      assertWritable(scope);
      if (typeof store.patch !== 'function') throw new Refusal('unavailable', 'Store does not support patch.');
      return store.patch('research', collection, id, ...rest);
    },
    rebuildIndex(zone) {
      assertResearchZone(zone);
      assertWritable(scope);
      return store.rebuildIndex('research');
    },
    onChange() {
      return () => {};
    },
    listPendingConfirms: denyPrivateAccess,
    resolveConfirm: denyPrivateAccess,
    lockPrivate: denyPrivateAccess,
    close() {
      // Never close the server's shared store.
    },
  });
}

function isSameOrigin(origin, req) {
  let parsed;
  try {
    parsed = new URL(String(origin));
  } catch {
    return false;
  }
  const expectedProto = isTrustedHttpsRequest(req) ? 'https:' : 'http:';
  const reqHost = String(req.headers.host || '').toLowerCase();
  return parsed.protocol === expectedProto && Boolean(reqHost) && parsed.host.toLowerCase() === reqHost;
}

function extractBearerToken(req) {
  const raw = req.headers.authorization;
  if (typeof raw !== 'string') return '';
  const m = /^Bearer\s+(\S+)$/i.exec(raw.trim());
  return m ? m[1] : '';
}

async function readBoundedBody(req, maxBytes) {
  const contentLength = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413, body: { code: 'oversized', error: 'Request body exceeds 512 KB limit.' } };
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      return { ok: false, status: 413, body: { code: 'oversized', error: 'Request body exceeds 512 KB limit.' } };
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    return {
      ok: false,
      status: 400,
      body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: empty request body.' } },
    };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return {
      ok: false,
      status: 400,
      body: { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: body must be valid JSON.' } },
    };
  }
}

function getOrCreateScopedHandler(cache, auth, { vaultRoot, store, coordinator, auditWriter, problems }) {
  const tokenId = auth.record.id;
  const fingerprint = JSON.stringify({ h: auth.tokenHash, s: auth.record.scopeConfig });
  const existing = cache.get(tokenId);
  if (existing && existing.fingerprint === fingerprint) return existing.handler;
  if (existing) {
    try {
      existing.handler.close();
    } catch {
      /* ignore */
    }
    cache.delete(tokenId);
  }
  while (cache.size >= MAX_CACHED_HANDLERS) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const evicted = cache.get(oldestKey);
    cache.delete(oldestKey);
    try {
      evicted?.handler?.close();
    } catch {
      /* ignore */
    }
  }
  const scopedStore = createScopedStoreView(store, auth.scope);
  const scopedCoordinator = scopedStore.coordinator || createScopedCoordinatorView(coordinator, auth.scope);
  const handler = createStudioMcpHandler({
    vaultRoot,
    store: scopedStore,
    coordinator: scopedCoordinator,
    scope: auth.scope,
    auditWriter: auditWriter || null,
    problems,
  });
  cache.set(tokenId, { fingerprint, handler });
  return handler;
}

export function clearExternalMcpHandlerCache(cache, tokenId = null) {
  if (!cache) return;
  if (tokenId !== null) {
    const entry = cache.get(tokenId);
    if (!entry) return;
    cache.delete(tokenId);
    try {
      entry.handler.close();
    } catch {
      /* ignore */
    }
    return;
  }
  for (const entry of cache.values()) {
    try {
      entry.handler.close();
    } catch {
      /* ignore */
    }
  }
  cache.clear();
}

function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  });
  res.end();
}

function refuseToken(res) {
  const error = 'Valid Bearer token required.';
  sendJson(res, 401, { code: 'unauthorized', error }, { 'www-authenticate': 'Bearer' });
  return true;
}

function authenticateExternalRequest(req, res, externalTokens) {
  const remoteIp = String(req?.socket?.remoteAddress || 'local');
  const failRate = externalTokens.checkAuthFailureRate(remoteIp);
  if (!failRate.allowed) {
    sendJson(
      res,
      429,
      { code: 'rate_limited', error: 'Too many authentication failures.' },
      { 'retry-after': String(failRate.retryAfterSec) },
    );
    return null;
  }
  const rawToken = extractBearerToken(req);
  const auth = rawToken ? externalTokens.verifyToken(rawToken) : null;
  if (!auth) {
    externalTokens.recordAuthFailure(remoteIp);
    return void refuseToken(res);
  }
  const reqRate = externalTokens.consumeRequestRate(auth.record.id);
  if (!reqRate.allowed) {
    sendJson(
      res,
      429,
      { code: 'rate_limited', error: 'Rate limit exceeded.' },
      { 'retry-after': String(reqRate.retryAfterSec) },
    );
    return null;
  }
  return auth;
}

/** Handles /mcp/external Streamable HTTP endpoint (wired BEFORE requireSession). */
export async function handleExternalMcpRoute(ctx) {
  const { req, res, method, pathname, externalTokens, externalMcpHandlers, vaultRoot, store, coordinator } = ctx;
  if (pathname !== EXTERNAL_MCP_PATH) return false;
  if (!externalTokens) throw new Refusal('unavailable', 'External MCP token store is not configured.');
  if (req.headers.origin && !isSameOrigin(req.headers.origin, req)) {
    sendJson(res, 403, { code: 'auth', error: 'Cross-origin request to /mcp/external refused.' });
    return true;
  }
  if (method !== 'POST' && method !== 'DELETE') {
    sendJson(res, 405, { code: 'method_not_allowed', error: 'Method not allowed.' }, { allow: 'POST, DELETE' });
    return true;
  }
  const auth = authenticateExternalRequest(req, res, externalTokens);
  if (!auth) return true;
  if (method === 'DELETE') {
    sendEmpty(res, 204);
    return true;
  }
  // Asked again after each wait, so a token that was taken back stops at once, also halfway through a batch.
  const parsed = await readBoundedBody(req, EXTERNAL_MCP_MAX_BODY_BYTES);
  if (!externalTokens.isGood(auth)) return refuseToken(res);
  if (!parsed.ok) {
    sendJson(res, parsed.status, parsed.body);
    return true;
  }
  const handler = getOrCreateScopedHandler(externalMcpHandlers, auth, {
    vaultRoot,
    store,
    coordinator,
    auditWriter: ctx.externalAuditWriter || null,
    problems: ctx.problems,
  });
  const payload = parsed.value;
  if (Array.isArray(payload)) {
    if (payload.length === 0 || payload.length > EXTERNAL_MCP_MAX_BATCH) {
      sendJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: `Batch must contain 1 to ${EXTERNAL_MCP_MAX_BATCH} requests.` },
      });
      return true;
    }
    const responses = [];
    for (const msg of payload) {
      if (!externalTokens.isGood(auth)) return refuseToken(res);
      const resp = await handler.handleRequest(msg);
      if (resp !== null && resp !== undefined) responses.push(resp);
    }
    if (responses.length === 0) sendEmpty(res, 202);
    else sendJson(res, 200, responses);
    return true;
  }
  if (!isPlainObject(payload)) {
    sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } });
    return true;
  }
  const resp = await handler.handleRequest(payload);
  if (resp === null || resp === undefined) sendEmpty(res, 202);
  else sendJson(res, 200, resp);
  return true;
}

/** Handles host-only /api/host/external-tokens* routes (wired AFTER requireSession). */
export async function handleExternalTokenHostRoutes(ctx) {
  const { req, res, method, pathname, externalTokens, externalMcpHandlers } = ctx;
  if (!pathname.startsWith('/api/host/external-tokens')) return false;
  if (!externalTokens) throw new Refusal('unavailable', 'External MCP token store is not configured.');
  if (method === 'GET' && pathname === '/api/host/external-tokens') {
    sendJson(res, 200, { tokens: externalTokens.listTokens() });
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/external-tokens') {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Token payload must be a JSON object.');
    const minted = externalTokens.mintToken(body);
    sendJson(res, 201, minted);
    return true;
  }
  const revokeMatch = /^\/api\/host\/external-tokens\/([^/]+)\/revoke$/.exec(pathname);
  if (method === 'POST' && revokeMatch) {
    const id = decodeRouteParam(revokeMatch[1]);
    const record = externalTokens.revokeToken(id);
    clearExternalMcpHandlerCache(externalMcpHandlers, id);
    sendJson(res, 200, { ok: true, record });
    return true;
  }
  const deleteMatch = /^\/api\/host\/external-tokens\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && deleteMatch) {
    const id = decodeRouteParam(deleteMatch[1]);
    const record = externalTokens.revokeToken(id);
    clearExternalMcpHandlerCache(externalMcpHandlers, id);
    sendJson(res, 200, { ok: true, record });
    return true;
  }
  return false;
}
