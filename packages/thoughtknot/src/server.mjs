#!/usr/bin/env node
// Hardened zero-dependency ThoughtKnot HTTP + SSE bridge server.
// Security invariants:
// - Never injects secrets into HTML.
// - All /api/* endpoints (except minimal /api/health & /api/auth/login) require an HttpOnly
//   SameSite=Strict session cookie; mutating calls also enforce Origin/Host + CSRF token.
// - Host Confirm requires an explicit record digest match so stale/silent promotions fail.
// - Tier 1 search index stays strictly in RAM (:memory:); SIGTERM/SIGINT lock & clear keys.

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './app-settings.mjs';
import { translateSqliteConstraintError } from './core-constraints.mjs';
import { ExternalMcpTokenStore } from './external-mcp-tokens.mjs';
import { createStudioMcpHandler } from './mcp-handlers.mjs';
import { getRuntimeInfo, readKeychainSecret, resolveConfigDir, resolveDefaultVaultRoot } from './mcp-html.mjs';
import { clearExternalMcpHandlerCache } from './external-callers.mjs';
import { handleExternalMcpRoute, handleExternalTokenHostRoutes } from './server-external-mcp.mjs';
import { handleSetupRoutes, inspectSetupState } from './setup-repair.mjs';
import { createLoginRateLimiter, isTrustedHttpsRequest } from './http-guards.mjs';
import { OmlxClient } from './omlx-client.mjs';
import { PasskeyAuthService } from './passkey-auth.mjs';
import { createAppCheck } from './app-check.mjs';
import { wirePrivateSqliteLifecycle } from './private-lifecycle.mjs';
import { createProblemLog } from './problem-log.mjs';
import { answerFault, handleProblemRoutes } from './problem-routes.mjs';
import { Refusal } from './schema.mjs';
import { asOwner } from './who-writes.mjs';
import { handleCoreRoutes } from './server-core-routes.mjs';
import {
  SESSION_COOKIE,
  handleAiRoutes,
  handleHostRoutes,
  handlePublicAuthRoutes,
  handleSqlCipherRoutes,
  handleZoneAndRpcRoutes,
  parseCookies,
  timingSafeEqualStr,
} from './server-routes.mjs';
import { sendJson, serveStaticOrStudio, statusForRefusal } from './server-static.mjs';
import { markOfToken } from './space-access.mjs';
import { csrfFor, readSpaceAddress, routeInSpace } from './server-spaces.mjs';
import { broadcasterTo } from './space-bundle.mjs';
import { ClosedSpaces, SpaceBundles } from './space-bundles.mjs';
import { SPACES_ON } from './space-files.mjs';
import { appPlaces } from './space-keys.mjs';
import { handleSpaceScreens } from './space-screens.mjs';
import { hasListOrTraces } from './space-traces.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { resolveConfiguredSqlCipherAdapter } from './sqlcipher-adapter.mjs';
import { loadTlsOptions } from './tls-setup.mjs';
import { VaultStore } from './vault-store.mjs';
import { keepFeedsFresh } from './feed-refresh.mjs';
import { keepReminding } from './reminder-notices.mjs';
import { handleWatcherRoutes, startWatcherScheduler } from './watcher-daemon.mjs';

function isAllowedHostHeader(hostHeader) {
  if (!hostHeader) return false;
  const host = String(hostHeader)
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (host.endsWith('.ts.net')) return true;
  const m = /^100\.(\d+)\.\d+\.\d+$/.exec(host);
  return Boolean(m && Number(m[1]) >= 64 && Number(m[1]) <= 127);
}

function checkOriginAndHost(req, method) {
  if (!isAllowedHostHeader(req.headers.host)) throw new Refusal('auth', 'Disallowed Host header.');
  if (method === 'GET' || method === 'HEAD') return;
  const origin = req.headers.origin;
  if (!origin) return;
  let originHost;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    throw new Refusal('auth', 'Malformed Origin header.');
  }
  if (originHost !== String(req.headers.host || '').toLowerCase()) {
    throw new Refusal('auth', 'Cross-origin mutating request refused.');
  }
}

function requireSession(req, method, sessions, spaceCode) {
  const sid = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  const sess = sid ? sessions.get(sid) : null;
  if (!sess || sess.expiresAt <= Date.now()) {
    if (sid) sessions.delete(sid);
    throw new Refusal('auth', 'Session sign-in required.');
  }
  if (method !== 'GET' && method !== 'HEAD') {
    if (!timingSafeEqualStr(String(req.headers['x-thoughtknot-csrf'] || ''), csrfFor(sess, spaceCode))) {
      throw new Refusal('auth', 'Missing or invalid CSRF token.');
    }
  }
  return sess;
}

const routeSignedIn = asOwner(async (ctx) => {
  if (await handleProblemRoutes(ctx)) return;
  if (await handleSpaceScreens(ctx)) return;
  if (await handleHostRoutes(ctx)) return;
  if (await handleExternalTokenHostRoutes(ctx)) return;
  if (await handleSetupRoutes(ctx)) return;
  if (await handleCoreRoutes(ctx)) return;
  if (await handleZoneAndRpcRoutes(ctx)) return;
  if (await handleWatcherRoutes(ctx)) return;
  if (await handleSqlCipherRoutes(ctx)) return;
  if (await handleAiRoutes(ctx)) return;
  sendJson(ctx.res, 404, { error: 'Unknown API route.' });
});

async function dispatchRequest(req, res, deps) {
  const method = (req.method || 'GET').toUpperCase();
  const isHttps = isTrustedHttpsRequest(req);
  let isSignedIn = false;
  if (isHttps) res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
  try {
    checkOriginAndHost(req, method);
    let url;
    try {
      url = new URL(req.url || '/', `${isHttps ? 'https' : 'http'}://${req.headers.host || 'localhost'}`);
    } catch {
      throw new Refusal('schema', 'Malformed request URL or Host header.');
    }
    const space = deps.spaces ? readSpaceAddress(deps.spaces, { method, url, res }) : null;
    if (res.writableEnded) return;
    const pathname = url.pathname;
    if (serveStaticOrStudio(method, pathname, res)) return;
    const ctx = { req, res, method, pathname, url, ...deps };
    if (!space && (await handlePublicAuthRoutes(ctx))) return;
    if (!space && (await handleExternalMcpRoute(ctx))) return;
    ctx.sess = requireSession(req, method, deps.sessions, space?.code);
    isSignedIn = true;
    await (deps.spaces ? routeInSpace(ctx, space, routeSignedIn) : routeSignedIn(ctx));
  } catch (err) {
    const mapped = err instanceof Refusal ? err : translateSqliteConstraintError(err);
    if (mapped) {
      sendJson(res, statusForRefusal(mapped.code), { code: mapped.code, error: mapped.message });
      return;
    }
    answerFault({ req, res, method, err, isSignedIn, problems: deps.problems });
  }
}

const serverRuntime = () => getRuntimeInfo({ devMode: process.env.THOUGHTKNOT_DEV === '1' });

/** For the first list of workspaces. With a damaged file no token works, and the app still starts. */
function tokensBefore(externalTokens) {
  try {
    return externalTokens.allGood().map(markOfToken);
  } catch (err) {
    if (err instanceof Refusal) return [];
    throw err;
  }
}

function createServerStores({
  resolvedVaultRoot,
  researchKeyProvider,
  researchKeyHex,
  sqlcipher,
  appSettings,
  autoLockMs,
  fetchImpl,
  privateHooks,
}) {
  const coordinator = new StudioSqliteCoordinator({
    vaultRoot: resolvedVaultRoot,
    ownerRole: 'server',
    keyProvider: researchKeyProvider,
    keyHex: researchKeyHex,
  });
  const explicitSqlite = Boolean(researchKeyProvider || researchKeyHex);
  const httpSqlCipher =
    !sqlcipher && !explicitSqlite
      ? resolveConfiguredSqlCipherAdapter({ appSettings, readKeychainSecret, fetchImpl })
      : null;
  const store =
    coordinator.researchDb && !httpSqlCipher
      ? new SqliteVaultStore(resolvedVaultRoot, { coordinator, autoLockMs })
      : new VaultStore(resolvedVaultRoot, { autoLockMs, keepIndexOpen: true });
  wirePrivateSqliteLifecycle(store, coordinator, privateHooks);
  return { coordinator, store, sqlcipherAdapter: sqlcipher || httpSqlCipher || coordinator.missionAdapter || null };
}

export function createStudioServer({
  vaultRoot = resolveDefaultVaultRoot(),
  accessSecret = process.env.THOUGHTKNOT_SESSION_SECRET || crypto.randomBytes(24).toString('hex'),
  omlx = new OmlxClient(),
  sqlcipher = null,
  researchKeyProvider = null,
  researchKeyHex = null,
  dbPollMs = 500,
  settingsStore = null,
  configDir = resolveConfigDir(),
  tls = null,
  tlsCertPath = '',
  tlsKeyPath = '',
  autoLockMs = Number(process.env.THOUGHTKNOT_AUTO_LOCK_MS || 30 * 60 * 1000),
  startWatchers = false,
  watcherPollMs = 60_000,
  fetchImpl = globalThis.fetch,
  spaces: spacesAt = SPACES_ON ? appPlaces({ configDir }) : null,
} = {}) {
  const resolvedVaultRoot = path.resolve(vaultRoot);
  const vaultExistedBeforeBoot = fs.existsSync(resolvedVaultRoot);
  const appSettings = settingsStore || new AppSettingsStore({ configDir });
  const externalTokens = new ExternalMcpTokenStore({ configDir: appSettings.configDir });
  const externalMcpHandlers = new Map();
  const passkeyAuth = new PasskeyAuthService({ configDir: appSettings.configDir });
  const getSetupStatus = () =>
    inspectSetupState({ vaultRoot: resolvedVaultRoot, configDir: appSettings.configDir, vaultExistedBeforeBoot });
  const tlsOpts = loadTlsOptions({ tls, tlsCertPath, tlsKeyPath, settingsStore: appSettings });
  const { coordinator, store, sqlcipherAdapter } = createServerStores({
    resolvedVaultRoot,
    researchKeyProvider,
    researchKeyHex,
    sqlcipher,
    appSettings,
    autoLockMs,
    fetchImpl,
    privateHooks: {
      onOpening: () => deps.spaces?.lockOthers(store),
      onOpened: () => deps.spaces?.checkFirstPrivate(),
    },
  });
  const runtime = serverRuntime();
  const problems = createProblemLog({ configDir: appSettings.configDir, runtime });
  const checkApp = createAppCheck({ vaultRoot: resolvedVaultRoot, coordinator, store, problems, runtime });
  const studioRpc = createStudioMcpHandler({
    problems,
    vaultRoot: resolvedVaultRoot,
    store,
    omlx,
    sqlcipher: sqlcipherAdapter,
    coordinator,
    settingsStore: appSettings,
    getSetupStatus,
    fetchImpl,
  });
  const sseClients = new Set();
  const sessions = new Map();
  const loginLimiter = createLoginRateLimiter();
  const broadcastSse = broadcasterTo(sseClients);

  const unsubscribe = store.onChange((evt) => {
    coordinator.mirrorVaultChange(evt, store);
    broadcastSse(evt);
  });
  coordinator.startDataVersionPolling({ intervalMs: dbPollMs, onExternalChange: broadcastSse });

  const deps = {
    vaultRoot: resolvedVaultRoot,
    configDir: appSettings.configDir,
    getSetupStatus,
    store,
    coordinator,
    accessSecret,
    omlx,
    sqlcipherAdapter,
    appSettings,
    problems,
    checkApp,
    externalTokens,
    externalMcpHandlers,
    passkeyAuth,
    studioRpc,
    sseClients,
    sessions,
    loginLimiter,
    fetchImpl,
  };
  // Workspaces need the encrypted database. They stay off in the app until step 9 of docs/design/workspaces.md.
  if (spacesAt && !coordinator.researchDb && hasListOrTraces({ ...spacesAt, configDir: appSettings.configDir })) {
    deps.spaces = new ClosedSpaces();
  } else if (spacesAt && coordinator.researchDb) {
    const app = { ...spacesAt, configDir: appSettings.configDir, tokensBefore: () => tokensBefore(externalTokens) };
    const first = { vaultRoot: resolvedVaultRoot, store, coordinator, sseClients };
    deps.spaces = new SpaceBundles({
      app,
      first,
      shared: { appSettings, omlx, problems, fetchImpl, dbPollMs, autoLockMs },
    });
  }
  const watcherScheduler = startWatchers
    ? startWatcherScheduler({
        store,
        zone: 'research',
        pollMs: watcherPollMs,
        omlxClient: omlx,
        settingsStore: appSettings,
        fetchImpl,
        problems,
      })
    : null;
  const handler = (req, res) => dispatchRequest(req, res, deps);
  const server = tlsOpts
    ? https.createServer({ cert: tlsOpts.cert, key: tlsOpts.key, minVersion: 'TLSv1.2' }, handler)
    : http.createServer(handler);
  const protocol = tlsOpts ? 'https' : 'http';
  wireServerClose(server, {
    sseClients,
    watcherScheduler,
    unsubscribe,
    store,
    coordinator,
    sessions,
    externalMcpHandlers,
    spaces: deps.spaces,
  });
  return {
    server,
    store,
    coordinator,
    spaces: deps.spaces ?? null,
    appSettings,
    problems,
    externalTokens,
    accessSecret,
    protocol,
    tlsEnabled: Boolean(tlsOpts),
  };
}

function wireServerClose(
  server,
  { sseClients, watcherScheduler, unsubscribe, store, coordinator, sessions, externalMcpHandlers, spaces },
) {
  const closeSseClients = () => {
    for (const client of sseClients) client.end();
    sseClients.clear();
    spaces?.endLiveUpdates();
  };
  const origClose = server.close.bind(server);
  server.close = (cb) => {
    closeSseClients();
    server.closeAllConnections?.();
    return origClose(cb);
  };
  server.on('close', () => {
    watcherScheduler?.stop();
    unsubscribe();
    clearExternalMcpHandlerCache(externalMcpHandlers);
    spaces?.close();
    store.lockPrivate();
    coordinator.close();
    store.close();
    sessions.clear();
    closeSseClients();
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.THOUGHTKNOT_PORT || '8787');
  const host = process.env.THOUGHTKNOT_BIND_HOST || '127.0.0.1';
  const vaultRoot = resolveDefaultVaultRoot(os.homedir());
  const accessSecret = process.env.THOUGHTKNOT_SESSION_SECRET || undefined;
  // First, so that a start that fails is noted too.
  createProblemLog({ configDir: resolveConfigDir(), runtime: serverRuntime() }).watchProcess();
  const { server, store, coordinator, spaces, protocol } = createStudioServer({ vaultRoot, accessSecret });

  const stopFeeds = keepFeedsFresh(store, { isOn: () => spaces?.isFirstOn() ?? true });
  server.on('close', keepReminding(coordinator, { spaces }));
  const shutdown = () => {
    stopFeeds();
    store.lockPrivate();
    server.close(() => process.exit(0));
  };
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, shutdown);

  server.listen(port, host, () => {
    console.log(`ThoughtKnot listening on ${protocol}://${host}:${port} (vault: ${vaultRoot})`);
    if (!accessSecret)
      console.log('One-time session access code generated (set THOUGHTKNOT_SESSION_SECRET to configure).');
  });
}
