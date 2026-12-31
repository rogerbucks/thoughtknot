// Scoped Streamable HTTP /mcp/external endpoint and host-only token routes (#3289).
// Security invariants:
// - Never exposes Tier 1 private/ even when unlocked on the host server.
// - Never sets cookies, never touches sessions, never sends CORS headers.
// - Per-token cached handlers never close the server's shared store or coordinator.

import { decodeRouteParam } from './core-security.mjs';
import { callerOf, clearExternalMcpHandlerCache } from './external-callers.mjs';
import { isTrustedHttpsRequest } from './http-guards.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';

export const EXTERNAL_MCP_PATH = '/mcp/external';
export const EXTERNAL_MCP_MAX_BODY_BYTES = 512 * 1024;
export const EXTERNAL_MCP_MAX_BATCH = 20;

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

function authenticateExternalRequest(ctx) {
  const { req, res, externalTokens } = ctx;
  const remoteIp = String(req?.socket?.remoteAddress || 'local');
  const refuseRate = (error, retryAfterSec) =>
    void sendJson(res, 429, { code: 'rate_limited', error }, { 'retry-after': String(retryAfterSec) });
  const failRate = externalTokens.checkAuthFailureRate(remoteIp);
  if (!failRate.allowed) return refuseRate('Too many authentication failures.', failRate.retryAfterSec);
  const rawToken = extractBearerToken(req);
  const caller = rawToken ? callerOf(ctx, rawToken) : null;
  if (!caller) {
    externalTokens.recordAuthFailure(remoteIp);
    return void refuseToken(res);
  }
  const reqRate = externalTokens.consumeRequestRate(caller.id);
  if (!reqRate.allowed) return refuseRate('Rate limit exceeded.', reqRate.retryAfterSec);
  return caller;
}

/** Handles /mcp/external Streamable HTTP endpoint (wired BEFORE requireSession). */
export async function handleExternalMcpRoute(ctx) {
  const { req, res, method, pathname, externalTokens } = ctx;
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
  const caller = authenticateExternalRequest(ctx);
  if (!caller) return true;
  if (method === 'DELETE') {
    sendEmpty(res, 204);
    return true;
  }
  // Asked again after each wait, so a token that was taken back stops at once, also halfway through a batch.
  const parsed = await readBoundedBody(req, EXTERNAL_MCP_MAX_BODY_BYTES);
  if (!caller.isGood()) return refuseToken(res);
  if (!parsed.ok) {
    sendJson(res, parsed.status, parsed.body);
    return true;
  }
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
      if (!caller.isGood()) return refuseToken(res);
      const resp = await caller.handleRequest(msg);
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
  const resp = await caller.handleRequest(payload);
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
    // With workspaces a new one gets one of them, and the screen for that asks who the user is.
    if (ctx.spaces) throw new Refusal('precondition', 'Make a new outside assistant in the window Workspaces.');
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
