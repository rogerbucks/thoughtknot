// Modular API route handlers for ThoughtKnot HTTP + SSE bridge server.
import { applyBackupImport } from './backup-import.mjs';
import { testConnection } from './connection-test.mjs';
import { decodeRouteParam } from './core-security.mjs';
import {
  SESSION_COOKIE,
  isTrustedHttpsRequest,
  issueSessionCookie,
  parseCookies,
  timingSafeEqualStr,
} from './http-guards.mjs';
import { runIntake } from './intake.mjs';
import { withStyleNote } from './language-settings.mjs';
import { getRuntimeInfo } from './mcp-html.mjs';
import { handleHostPasskeyRoutes, handlePublicPasskeyRoutes } from './passkey-auth.mjs';
import { captureReference, citeReference } from './references.mjs';
import { Refusal, isPlainObject, tierForZone } from './schema.mjs';
import { saveAppSettings, saveLanguage } from './settings-save.mjs';
import { handlePrivateVaultRoutes } from './server-private-routes.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { LOST_MS } from './space-save-first.mjs';

export { SESSION_COOKIE, issueSessionCookie, parseCookies, timingSafeEqualStr };

export async function handlePublicAuthRoutes(ctx) {
  const { req, res, method, pathname, accessSecret, sessions, loginLimiter, store } = ctx;
  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true });
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/login') {
    loginLimiter?.check(req);
    const body = await readJsonBody(req);
    if (!timingSafeEqualStr(body.secret, accessSecret)) {
      loginLimiter?.recordFailure(req);
      throw new Refusal('auth', 'Invalid ThoughtKnot access code.');
    }
    loginLimiter?.recordSuccess(req);
    issueSessionCookie(req, res, sessions);
    return true;
  }
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const cookies = parseCookies(req.headers.cookie);
    // Only a signed-in person can lock the vault this way; a stranger's logout request changes nothing.
    const live = sessions.get(cookies[SESSION_COOKIE])?.live;
    if (sessions.delete(cookies[SESSION_COOKIE])) {
      for (const stream of live ?? []) stream.end();
      store.lockPrivate();
      ctx.spaces?.lockOthers(store);
    }
    const isHttps = isTrustedHttpsRequest(req);
    const secureAttr = isHttps ? '; Secure' : '';
    sendJson(
      res,
      200,
      { authenticated: false },
      { 'set-cookie': `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureAttr}` },
    );
    return true;
  }
  return handlePublicPasskeyRoutes({ ...ctx, issueSession: issueSessionCookie });
}

async function handleHostSettingsRoutes(ctx) {
  const { req, res, method, pathname, appSettings } = ctx;
  if (method === 'GET' && pathname === '/api/host/settings') {
    if (!appSettings) throw new Refusal('unavailable', 'App settings store is not configured.');
    const isHttps = isTrustedHttpsRequest(req);
    sendJson(res, 200, { ...appSettings.getPublicSnapshot(), tlsEnabled: isHttps });
    return true;
  }
  if (method === 'PUT' && pathname === '/api/host/settings') {
    if (!appSettings) throw new Refusal('unavailable', 'App settings store is not configured.');
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Settings payload must be a JSON object.');
    const isHttps = isTrustedHttpsRequest(req);
    const answer = saveAppSettings(ctx.coordinator?.researchDb, appSettings, body);
    sendJson(res, 200, { ...answer, tlsEnabled: isHttps });
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/language') {
    if (!appSettings) throw new Refusal('unavailable', 'App settings store is not configured.');
    const body = await readJsonBody(req);
    sendJson(res, 200, saveLanguage(ctx.coordinator?.researchDb, appSettings, body));
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/settings/test-connection') {
    if (!appSettings) throw new Refusal('unavailable', 'App settings store is not configured.');
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Connection test payload must be a JSON object.');
    const abortCtrl = new AbortController();
    if (typeof res.on === 'function') {
      res.on('close', () => {
        if (!res.writableEnded) abortCtrl.abort();
      });
    }
    const result = await testConnection({
      connector: String(body.connector || ''),
      url: typeof body.url === 'string' ? body.url.trim() : undefined,
      mailbox: typeof body.mailbox === 'string' ? body.mailbox.trim() : undefined,
      token: typeof body.token === 'string' ? body.token.trim() : undefined,
      useSavedSecret: body.useSavedSecret !== false,
      startupWaitMs: body.startupWaitMs !== undefined ? Number(body.startupWaitMs) : undefined,
      appSettings,
      fetchImpl: ctx.fetchImpl,
      signal: abortCtrl.signal,
      allowOverrides: true,
    });
    if (!res.writableEnded) sendJson(res, 200, result);
    return true;
  }
  return false;
}

export async function handleHostRoutes(ctx) {
  const { req, res, method, pathname, url, sess, store, sqlcipherAdapter, sseClients, getSetupStatus } = ctx;
  if (await handleHostPasskeyRoutes(ctx)) return true;
  if (await handleHostSettingsRoutes(ctx)) return true;
  if (method === 'GET' && pathname === '/api/status') {
    const isHttps = isTrustedHttpsRequest(req);
    sendJson(res, 200, {
      ok: true,
      ...(ctx.space ? { space: ctx.space } : {}),
      csrf: sess.csrf,
      tlsEnabled: isHttps,
      runtime: getRuntimeInfo({ devMode: process.env.THOUGHTKNOT_DEV === '1', hotReload: false }),
      sqlcipherConfigured: Boolean(sqlcipherAdapter),
      setupStatus: typeof getSetupStatus === 'function' ? getSetupStatus() : { needsSetup: false, issues: [] },
      privateVault: store.keyRing?.status() ?? { initialised: false, unlocked: false, isOff: true },
      research: store.summary('research'),
      private: store.summary('private'),
      pendingConfirms: store.listPendingConfirms().length,
    });
    return true;
  }
  if (method === 'GET' && pathname === '/api/events') {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);
    // A window says who it is, so that the answer of one never counts for another (space-save-first.mjs).
    res.windowName = (url.searchParams.get('by') ?? '').slice(0, 64);
    sseClients.add(res);
    // For a moment it is known which window went away. It is not gone when it comes back.
    sseClients.left ??= new Map();
    sseClients.left.delete(res.windowName);
    // Live updates end with the sign-in that they came with.
    sess.live.add(res);
    const over = setTimeout(() => res.end(), sess.expiresAt - Date.now());
    over.unref();
    req.on('close', () => {
      clearTimeout(over);
      sess.live.delete(res);
      sseClients.delete(res);
      for (const [name, at] of sseClients.left) if (Date.now() - at >= LOST_MS) sseClients.left.delete(name);
      if (res.windowName) sseClients.left.set(res.windowName, Date.now());
    });
    return true;
  }
  if (await handlePrivateVaultRoutes({ req, res, method, pathname, store })) return true;
  if (method === 'GET' && pathname === '/api/host/confirms') {
    sendJson(res, 200, { pending: store.listPendingConfirms() });
    return true;
  }
  const confirmMatch = /^\/api\/host\/confirms\/([^/]+)$/.exec(pathname);
  if (method === 'POST' && confirmMatch) {
    const body = await readJsonBody(req);
    if (body.action === 'confirm' && typeof body.digest !== 'string') {
      throw new Refusal('schema', 'Confirming an official record requires its proposedDigest.');
    }
    const result = store.resolveConfirm(decodeRouteParam(confirmMatch[1]), body.action, {
      expectedDigest: body.action === 'confirm' ? body.digest : null,
    });
    sendJson(res, 200, result);
    return true;
  }
  if (method === 'POST' && pathname === '/api/host/import') {
    const body = await readJsonBody(req);
    const result = applyBackupImport(store, body.backup, {
      zone: body.zone || 'research',
      dryRun: Boolean(body.dryRun),
    });
    sendJson(res, 200, result);
    return true;
  }
  return false;
}

export async function handleZoneAndRpcRoutes({ req, res, method, pathname, url, store, omlx, studioRpc }) {
  const searchMatch = /^\/api\/zones\/(research|private)\/search$/.exec(pathname);
  if (method === 'GET' && searchMatch) {
    const zone = searchMatch[1];
    const q = url.searchParams.get('q') || '';
    const results = store.search(zone, q, {
      collection: url.searchParams.get('collection') || null,
      goalId: url.searchParams.get('goal') || null,
      limit: Number(url.searchParams.get('limit') || 25),
    });
    sendJson(res, 200, { zone, query: q, results });
    return true;
  }
  const rebuildMatch = /^\/api\/zones\/(research|private)\/rebuild-index$/.exec(pathname);
  if (method === 'POST' && rebuildMatch) {
    sendJson(res, 200, store.rebuildIndex(rebuildMatch[1]));
    return true;
  }
  const intakeRunMatch = /^\/api\/zones\/(research|private)\/intake\/run$/.exec(pathname);
  if (method === 'POST' && intakeRunMatch) {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Request body must be a JSON object.');
    const result = await runIntake(store, {
      zone: intakeRunMatch[1],
      collection: body.collection || 'items',
      topic: body.topic || 'inbox',
      goalIds: Array.isArray(body.goalIds) ? body.goalIds : [],
      ocrMode: body.ocrMode || 'none',
      omlxClient: omlx,
    });
    sendJson(res, 200, result);
    return true;
  }
  const refCaptureMatch = /^\/api\/zones\/(research|private)\/references\/capture$/.exec(pathname);
  if (method === 'POST' && refCaptureMatch) {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Request body must be a JSON object.');
    const result = captureReference(store, { ...body, zone: refCaptureMatch[1], source: 'http_reference_capture' });
    sendJson(res, result.status === 'captured' ? 201 : 200, result);
    return true;
  }
  const refCiteMatch = /^\/api\/zones\/(research|private)\/references\/cite$/.exec(pathname);
  if (method === 'POST' && refCiteMatch) {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Request body must be a JSON object.');
    const result = citeReference(store, { ...body, zone: refCiteMatch[1], source: 'http_reference_cite' });
    sendJson(res, 200, result);
    return true;
  }
  const listMatch = /^\/api\/zones\/(research|private)\/collections\/([^/]+)$/.exec(pathname);
  if (method === 'GET' && listMatch) {
    const [, zone, collection] = listMatch;
    const fField = url.searchParams.get('field');
    const filter = fField ? { field: fField, value: url.searchParams.get('value') } : null;
    sendJson(res, 200, { zone, collection, records: store.list(zone, collection, filter) });
    return true;
  }
  const recMatch = /^\/api\/zones\/(research|private)\/collections\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (recMatch) {
    const [, zone, collection, rawId] = recMatch;
    const id = decodeRouteParam(rawId);
    if (method === 'GET') {
      const rec = store.get(zone, collection, id);
      sendJson(res, rec ? 200 : 404, rec ? { zone, collection, id, record: rec } : { error: 'Record not found.' });
      return true;
    }
    if (method === 'PUT') {
      const result = store.save({ zone, collection, id, record: await readJsonBody(req), source: 'page' });
      sendJson(res, result.status === 'confirm_required' ? 202 : 200, result);
      return true;
    }
    if (method === 'DELETE') {
      sendJson(res, 200, store.delete(zone, collection, id));
      return true;
    }
  }
  if (method === 'POST' && pathname === '/api/thoughtknot/rpc') {
    const body = await readJsonBody(req);
    const params = { name: String(body.name || ''), arguments: isPlainObject(body.arguments) ? body.arguments : {} };
    const rpc = await studioRpc.handleRequest(
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params },
      { isSignedIn: true },
    );
    sendJson(res, rpc?.error ? 400 : 200, rpc?.error ? { error: rpc.error.message } : rpc?.result || {});
    return true;
  }
  return false;
}

export async function handleSqlCipherRoutes({ req, res, method, pathname, url, sqlcipherAdapter }) {
  if (!pathname.startsWith('/api/sqlcipher/')) return false;
  if (!sqlcipherAdapter)
    throw new Refusal('unavailable', 'SQLCipher daemon is not configured on this ThoughtKnot host.');
  if (method === 'GET' && pathname === '/api/sqlcipher/capabilities') {
    sendJson(res, 200, await sqlcipherAdapter.capabilities());
    return true;
  }
  if (method === 'GET' && pathname === '/api/sqlcipher/search') {
    const out = await sqlcipherAdapter.search({
      zone: 'research',
      query: url.searchParams.get('q') || '',
      store: url.searchParams.get('store') || undefined,
      limit: Number(url.searchParams.get('limit') || 50),
    });
    sendJson(res, 200, out);
    return true;
  }
  const scStore = /^\/api\/sqlcipher\/stores\/([^/]+)\/items$/.exec(pathname);
  if (scStore) {
    const storeName = decodeRouteParam(scStore[1]);
    if (method === 'GET') {
      sendJson(res, 200, {
        store: storeName,
        items: await sqlcipherAdapter.list({ zone: 'research', store: storeName }),
      });
      return true;
    }
    if (method === 'POST') {
      const body = await readJsonBody(req);
      const out = await sqlcipherAdapter.create({
        zone: 'research',
        store: storeName,
        payload: isPlainObject(body.payload) ? body.payload : body,
        reason: body.reason || '',
      });
      sendJson(res, 201, out);
      return true;
    }
  }
  const scItem = /^\/api\/sqlcipher\/stores\/([^/]+)\/items\/([^/]+)$/.exec(pathname);
  if (scItem) {
    const storeName = decodeRouteParam(scItem[1]);
    const itemId = decodeRouteParam(scItem[2]);
    if (method === 'GET') {
      sendJson(res, 200, { item: await sqlcipherAdapter.get({ zone: 'research', store: storeName, id: itemId }) });
      return true;
    }
    if (method === 'PATCH') {
      const body = await readJsonBody(req);
      const out = await sqlcipherAdapter.patch({
        zone: 'research',
        store: storeName,
        id: itemId,
        patch: body.patch || {},
        expectedEtag: body.expectedEtag || '',
        reason: body.reason || '',
      });
      sendJson(res, 200, out);
      return true;
    }
    if (method === 'DELETE') {
      const body = await readJsonBody(req);
      const out = await sqlcipherAdapter.remove({
        zone: 'research',
        store: storeName,
        id: itemId,
        expectedEtag: body.expectedEtag || url.searchParams.get('expectedEtag') || '',
        reason: body.reason || '',
      });
      sendJson(res, 200, out);
      return true;
    }
  }
  return false;
}

export async function handleAiRoutes({ req, res, method, pathname, url, omlx, appSettings }) {
  if (method === 'GET' && pathname === '/api/ai/models') {
    const models = await omlx.listModels({ privacyTier: tierForZone(url.searchParams.get('zone') || 'research') });
    sendJson(res, 200, { models });
    return true;
  }
  if (method === 'POST' && pathname === '/api/ai/ocr') {
    const body = await readJsonBody(req);
    const out = await omlx.ocrDrawing({
      imageDataUrl: body.imageDataUrl,
      hint: body.hint || '',
      model: body.model,
      privacyTier: tierForZone(body.zone),
    });
    sendJson(res, 200, out);
    return true;
  }
  if (method === 'POST' && pathname === '/api/ai/chat') {
    const body = await readJsonBody(req);
    const out = await omlx.chat({
      messages: withStyleNote(body.messages || [], appSettings),
      model: body.model,
      privacyTier: tierForZone(body.zone),
    });
    sendJson(res, 200, out);
    return true;
  }
  return false;
}
