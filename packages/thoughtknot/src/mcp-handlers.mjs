#!/usr/bin/env node
// Zero-dependency stdio MCP server + MCP App UI for ThoughtKnot.
// Security invariant: STRICTLY bound to zone = "research" (Tier 2).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppSettingsStore, buildAppSettingsStatus } from './app-settings.mjs';
import { OmlxClient } from './omlx-client.mjs';
import { isPlainObject } from './schema.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import {
  hasExplicitSqlCipherConfig,
  normalizeMissionRecord,
  redactSqlCipherError,
  resolveConfiguredSqlCipherAdapter,
} from './sqlcipher-adapter.mjs';
import { VaultStore } from './vault-store.mjs';
import {
  APP_URI,
  SERVER_INFO,
  buildMcpAppHtml,
  expandHome,
  loadUserConfig,
  loadUserStudioConfig,
  readKeychainSecret,
  resolveDefaultVaultRoot,
} from './mcp-html.mjs';
import { dispatchToolCall } from './mcp-tool-dispatch.mjs';
import { filterToolsForScope, resolveMcpScope, verifyExpectedVaultId } from './mcp-scope.mjs';
import { THOUGHTKNOT_TOOLS, ZONE } from './mcp-tools-schema.mjs';
import { computeMissionDerived } from './mission-derived.mjs';
import { inspectSetupState } from './setup-repair.mjs';
import { deriveCollectionLists } from './type-registry.mjs';
import { WATCHER_TEMPLATES } from './watcher-config.mjs';

export { APP_URI, SERVER_INFO, buildMcpAppHtml, expandHome, loadUserConfig, loadUserStudioConfig };

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

async function loadSqlCipherStores(sqlcipherAdapter) {
  const missionStores = {};
  for (const st of deriveCollectionLists().LIVE_MISSION_STORES) {
    const rows = await sqlcipherAdapter.list({ zone: ZONE, store: st });
    missionStores[st] = rows.map((r) => normalizeMissionRecord(r, st));
  }
  const backupStatus = await sqlcipherAdapter.backupStatus().catch(() => null);
  const derived =
    typeof sqlcipherAdapter.derived === 'function'
      ? await sqlcipherAdapter.derived(missionStores).catch(() => null)
      : computeMissionDerived(missionStores);
  return { missionStores, backupStatus, derived };
}

async function resolveLiveMissionState(sqlcipherAdapter, fallbackMissionAdapter, sqlcipherConfigured) {
  let live = null;
  let sqlcipherError = null;
  if (sqlcipherAdapter) {
    try {
      live = await loadSqlCipherStores(sqlcipherAdapter);
    } catch (err) {
      sqlcipherError = redactSqlCipherError(err, sqlcipherAdapter);
    }
  }
  if (!live && fallbackMissionAdapter) {
    try {
      live = await loadSqlCipherStores(fallbackMissionAdapter);
      if (live) sqlcipherError = null;
    } catch (err) {
      sqlcipherError = sqlcipherError || redactSqlCipherError(err, fallbackMissionAdapter);
    }
  } else if (!sqlcipherAdapter && sqlcipherConfigured) {
    sqlcipherError = 'SQLCipher is configured but credentials/token could not be loaded.';
  }
  return {
    missionStores: live?.missionStores || {},
    backupStatus: live?.backupStatus || null,
    derived: live?.derived || null,
    sqlcipherConnected: Boolean(live),
    sqlcipherError,
  };
}

async function collectStudioSnapshot(
  store,
  sqlcipherAdapter,
  appSettings,
  ensureStarterTopic,
  requestedTopic = null,
  fallbackMissionAdapter = null,
  getSetupStatus = null,
  sqlcipherConfigured = false,
) {
  const setupStatus = typeof getSetupStatus === 'function' ? getSetupStatus() : { needsSetup: false, issues: [] };
  let topics = store.list(ZONE, 'topics');
  if (topics.length === 0 && !setupStatus.needsSetup) topics = [ensureStarterTopic('workspace-main')];
  const activeTopic =
    requestedTopic && topics.some((t) => t.id === requestedTopic) ? requestedTopic : topics[0]?.id || 'workspace-main';
  const items = store.list(ZONE, 'items');
  const relations = store.list(ZONE, 'relations');
  const boardels = store.list(ZONE, 'boardels');
  const { missionStores, backupStatus, derived, sqlcipherConnected, sqlcipherError } = await resolveLiveMissionState(
    sqlcipherAdapter,
    fallbackMissionAdapter,
    sqlcipherConfigured,
  );
  const readLocal = !sqlcipherConnected && !sqlcipherConfigured;
  if (!sqlcipherConnected) {
    for (const ls of deriveCollectionLists().LIVE_MISSION_STORES) {
      missionStores[ls] = readLocal ? store.list(ZONE, ls) : [];
    }
  }
  const pick = (n) => (Array.isArray(missionStores[n]) ? missionStores[n] : []);
  const mCols = Object.fromEntries(['goals', 'outcomes', 'now', 'risks', 'issues'].map((c) => [c, pick(c)]));
  const sKeys =
    'questions,sources,comments,feeds,files,decisions,pages,containers,sections,placements,livelists,layouts';
  const sCols = Object.fromEntries(sKeys.split(',').map((c) => [c, store.list(ZONE, c)]));
  const pagePresets = store.list(ZONE, 'page_presets');
  const watchers = store.list(ZONE, 'recipes').filter((r) => r && r.kind === 'watcher');
  const journal =
    typeof store.listRecent === 'function'
      ? store.listRecent(ZONE, 'journal', 60)
      : store
          .list(ZONE, 'journal')
          .slice()
          .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
          .slice(0, 60);
  const appSettingsStatus = buildAppSettingsStatus(appSettings);
  const base = { topics, items, relations, boardels, ...mCols, ...sCols, watchers, journal };
  const skipCounts = new Set(['decisions', 'pages', 'containers', 'sections']);
  const counts = Object.fromEntries(
    Object.entries(base)
      .filter(([k]) => !skipCounts.has(k))
      .map(([k, v]) => [k, v.length]),
  );
  return {
    zone: ZONE,
    activeTopic,
    setupStatus,
    sqlcipherConfigured,
    sqlcipherConnected,
    sqlcipherError,
    backupStatus,
    appSettingsStatus,
    derived,
    missionStores,
    pagePresets,
    watcherTemplates: WATCHER_TEMPLATES,
    ...base,
    counts,
  };
}

async function handleMcpRequest(msg, ctx, loadBridgeJs) {
  if (!isPlainObject(msg)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  const method = msg.method || '';
  const id = msg.id;
  const params = isPlainObject(msg.params) ? msg.params : {};
  if (method === 'notifications/initialized' || id === undefined || id === null) return null;
  if (method === 'initialize') {
    const capabilities = { tools: { listChanged: true }, ...(ctx.scope?.isExternal ? {} : { resources: {} }) };
    return {
      jsonrpc: '2.0',
      id,
      result: { protocolVersion: params.protocolVersion || '2024-11-05', capabilities, serverInfo: SERVER_INFO },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (ctx.scope?.isExternal && (method === 'resources/list' || method === 'resources/read')) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: 'Resources are not available in external-research profile.' },
    };
  }
  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: APP_URI,
            name: 'ThoughtKnot (Research · Tier 2)',
            description: 'Interactive drawing-first ThoughtKnot canvas for Tier 2 research.',
            mimeType: 'text/html;profile=mcp-app',
          },
        ],
      },
    };
  }
  if (method === 'resources/read') {
    if (params.uri !== APP_URI) {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource URI: ${String(params.uri)}` } };
    }
    return {
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri: APP_URI,
            mimeType: 'text/html;profile=mcp-app',
            text: buildMcpAppHtml({ mcpBridgeJs: loadBridgeJs() }),
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: filterToolsForScope(THOUGHTKNOT_TOOLS, ctx.scope) } };
  }
  if (method === 'tools/call') {
    return dispatchToolCall(id, params.name, isPlainObject(params.arguments) ? params.arguments : {}, ctx);
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function createStudioMcpHandler({
  vaultRoot,
  store: injectedStore = null,
  coordinator: injectedCoordinator = null,
  researchKeyProvider = null,
  researchKeyHex = null,
  mcpBridgeJsPath,
  configPath,
  settingsStore = null,
  getSetupStatus: injectedGetSetupStatus = null,
  omlx = new OmlxClient(),
  sqlcipher = null,
  fetchImpl = globalThis.fetch,
  scope = null,
  auditWriter = null,
} = {}) {
  const activeScope = scope || resolveMcpScope({ profile: 'trusted' });
  const isExt = activeScope.isExternal;
  const userCfg = isExt ? {} : loadUserStudioConfig(configPath);
  const appSettings = isExt
    ? null
    : settingsStore ||
      (configPath ? new AppSettingsStore({ configDir: path.dirname(expandHome(configPath)) }) : new AppSettingsStore());
  const resolvedVaultRoot =
    activeScope.vaultRoot ||
    vaultRoot ||
    (process.env.THOUGHTKNOT_VAULT_ROOT ? expandHome(process.env.THOUGHTKNOT_VAULT_ROOT) : '') ||
    userCfg.vaultRoot ||
    resolveDefaultVaultRoot();
  const vaultExistedBeforeBoot = fs.existsSync(path.resolve(resolvedVaultRoot));
  const getSetupStatus =
    injectedGetSetupStatus ||
    (isExt
      ? () => ({ needsSetup: false, issues: [] })
      : () =>
          inspectSetupState({
            vaultRoot: resolvedVaultRoot,
            configDir: appSettings.configDir,
            vaultExistedBeforeBoot,
          }));
  const resolvedBridgeJsPath = isExt
    ? ''
    : mcpBridgeJsPath !== undefined
      ? mcpBridgeJsPath
      : (process.env.THOUGHTKNOT_MCP_BRIDGE_JS ? expandHome(process.env.THOUGHTKNOT_MCP_BRIDGE_JS) : '') ||
        userCfg.mcpBridgeJsPath ||
        '';
  const coordEnv = isExt ? { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' } : process.env;
  const ownCoordinator = injectedCoordinator
    ? null
    : new StudioSqliteCoordinator({
        vaultRoot: resolvedVaultRoot,
        ownerRole: 'mcp',
        keyProvider: researchKeyProvider,
        keyHex: researchKeyHex,
        env: coordEnv,
        readOnly: activeScope.readOnly,
        disableMission: isExt,
      });
  const activeCoordinator = injectedCoordinator || ownCoordinator;
  try {
    verifyExpectedVaultId({ scope: activeScope, coordinator: activeCoordinator, vaultRoot: resolvedVaultRoot });
  } catch (err) {
    ownCoordinator?.close();
    throw err;
  }
  const explicitSqlite = Boolean(researchKeyProvider || researchKeyHex || injectedCoordinator);
  const httpSqlCipher =
    !isExt && !sqlcipher && !explicitSqlite
      ? resolveConfiguredSqlCipherAdapter({ userCfg, appSettings, readKeychainSecret, fetchImpl })
      : null;
  const store =
    injectedStore ||
    (activeCoordinator?.researchDb && !httpSqlCipher
      ? new SqliteVaultStore(resolvedVaultRoot, {
          coordinator: activeCoordinator,
          autoLockMs: 0,
          disablePrivate: isExt,
        })
      : new VaultStore(resolvedVaultRoot, { autoLockMs: 0, disablePrivate: isExt, readOnly: activeScope.readOnly }));
  const unsubSync =
    ownCoordinator && !store.isSqliteBacked && !activeScope.readOnly
      ? store.onChange((evt) => {
          if (evt.zone === ZONE) ownCoordinator.mirrorVaultChange(evt, store);
        })
      : null;
  const sqliteMission = isExt ? null : activeCoordinator?.missionAdapter || null;
  const sqlcipherAdapter = isExt ? null : sqlcipher || httpSqlCipher || sqliteMission || null;
  const fallbackMissionAdapter = !isExt && httpSqlCipher && sqliteMission ? sqliteMission : null;
  const sqlcipherConfigured = isExt
    ? false
    : Boolean(sqlcipher || httpSqlCipher || sqliteMission || hasExplicitSqlCipherConfig({ userCfg, appSettings }));

  const ensureStarterTopic = (topicId = 'workspace-main') => {
    const existing = store.get(ZONE, 'topics', topicId);
    if (existing || activeScope.readOnly) return existing || null;
    const rec = {
      id: topicId,
      name: topicId === 'workspace-main' ? 'General' : topicId,
      role: 'container',
      default_layout: 'spatial',
      rev: 1,
    };
    store.save({ zone: ZONE, collection: 'topics', id: topicId, record: rec, source: 'mcp' });
    return rec;
  };
  const recordJournal = ({ collection, recordId, action, before, after, summary }) => {
    if (activeScope.readOnly) return null;
    const jid = makeId('ver');
    const entry = {
      id: jid,
      ts: new Date().toISOString(),
      collection,
      recordId,
      action,
      summary: summary || `${action} ${collection}/${recordId}`,
      before: before || null,
      after: after || null,
    };
    try {
      store.save({ zone: ZONE, collection: 'journal', id: jid, record: entry, source: 'mcp_app' });
    } catch {
      /* ignore */
    }
    return entry;
  };
  const collectSnapshot = (requestedTopic = null) =>
    collectStudioSnapshot(
      store,
      sqlcipherAdapter,
      appSettings,
      ensureStarterTopic,
      requestedTopic,
      fallbackMissionAdapter,
      getSetupStatus,
      sqlcipherConfigured,
    );
  const loadBridgeJs = () =>
    resolvedBridgeJsPath && fs.existsSync(resolvedBridgeJsPath) ? fs.readFileSync(resolvedBridgeJsPath, 'utf8') : '';
  const ctx = {
    store,
    coordinator: activeCoordinator,
    omlx,
    sqlcipherAdapter,
    sqlcipherConfigured,
    appSettings,
    fetchImpl,
    scope: activeScope,
    auditWriter,
    makeId,
    ensureStarterTopic,
    recordJournal,
    collectSnapshot,
  };
  const handleRequest = (msg) => handleMcpRequest(msg, ctx, loadBridgeJs);
  const close = () => {
    unsubSync?.();
    ownCoordinator?.close();
    if (!injectedStore) store.close();
  };

  return { store, coordinator: activeCoordinator, handleRequest, close };
}
