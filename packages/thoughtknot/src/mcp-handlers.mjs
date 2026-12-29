#!/usr/bin/env node
// Zero-dependency stdio MCP server + MCP App UI for ThoughtKnot.
// Security invariant: STRICTLY bound to zone = "research" (Tier 2).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppSettingsStore } from './app-settings.mjs';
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
import { LIVE_MISSION_STORES, THOUGHTKNOT_TOOLS, ZONE } from './mcp-tools-schema.mjs';
import { inspectSetupState } from './setup-repair.mjs';
import { WATCHER_TEMPLATES } from './watcher-config.mjs';

export { APP_URI, SERVER_INFO, buildMcpAppHtml, expandHome, loadUserConfig, loadUserStudioConfig };

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

async function loadSqlCipherStores(sqlcipherAdapter) {
  const missionStores = {};
  for (const st of LIVE_MISSION_STORES) {
    const rows = await sqlcipherAdapter.list({ zone: ZONE, store: st });
    missionStores[st] = rows.map((r) => normalizeMissionRecord(r, st));
  }
  const backupStatus = await sqlcipherAdapter.backupStatus().catch(() => null);
  const derived =
    typeof sqlcipherAdapter.derived === 'function' ? await sqlcipherAdapter.derived().catch(() => null) : null;
  return { missionStores, backupStatus, derived };
}

function buildAppSettingsStatus(appSettings) {
  if (!appSettings) return null;
  try {
    const pub = appSettings.getPublicSnapshot();
    return {
      storage: pub.storage,
      locked: pub.locked,
      fastmailMailbox: pub.settings.fastmailMailbox,
      fastmailSessionUrl: pub.settings.fastmailSessionUrl,
      sqlcipherUrl: pub.settings.sqlcipherUrl,
      omlxUrl: pub.settings.omlxUrl,
      omlxStartupWaitSec: pub.settings.omlxStartupWaitSec,
      fastmailConfigured: Boolean(pub.secrets?.fastmailToken?.configured),
      sqlcipherConfigured: Boolean(pub.secrets?.sqlcipherToken?.configured),
      omlxConfigured: Boolean(pub.secrets?.omlxApiKey?.configured),
    };
  } catch {
    return null;
  }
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
  let goals = store.list(ZONE, 'goals');
  let outcomes = store.list(ZONE, 'outcomes');
  let now = store.list(ZONE, 'now');
  let risks = store.list(ZONE, 'risks');
  let issues = store.list(ZONE, 'issues');
  let missionStores = {};
  let sqlcipherConnected = false;
  let sqlcipherError = null;
  let backupStatus = null;
  let derived = null;

  if (sqlcipherAdapter || fallbackMissionAdapter) {
    let live = null;
    if (sqlcipherAdapter) {
      try {
        live = await loadSqlCipherStores(sqlcipherAdapter);
      } catch (err) {
        sqlcipherError = redactSqlCipherError(err, sqlcipherAdapter);
        live = null;
      }
    }
    if (!live && fallbackMissionAdapter) {
      try {
        live = await loadSqlCipherStores(fallbackMissionAdapter);
        if (live) sqlcipherError = null;
      } catch (err) {
        sqlcipherError = sqlcipherError || redactSqlCipherError(err, fallbackMissionAdapter);
        live = null;
      }
    }
    if (live) {
      missionStores = live.missionStores;
      backupStatus = live.backupStatus;
      derived = live.derived;
      goals = missionStores.goals || goals;
      outcomes = missionStores.outcomes || outcomes;
      now = missionStores.now || now;
      risks = missionStores.risks || risks;
      issues = missionStores.issues || issues;
      sqlcipherConnected = true;
    }
  } else if (sqlcipherConfigured) {
    sqlcipherError = 'SQLCipher is configured but credentials/token could not be loaded.';
  }
  const questions = store.list(ZONE, 'questions');
  const sources = store.list(ZONE, 'sources');
  const comments = store.list(ZONE, 'comments');
  const feeds = store.list(ZONE, 'feeds');
  const files = store.list(ZONE, 'files');
  const decisions = store.list(ZONE, 'decisions');
  for (const ls of ['schedule', 'recurring_items', 'contracts', 'people', 'situations']) {
    if (!Array.isArray(missionStores[ls]) || missionStores[ls].length === 0) missionStores[ls] = store.list(ZONE, ls);
  }
  const pagePresets = store.list(ZONE, 'page_presets');
  const watchers = store.list(ZONE, 'recipes').filter((r) => r && r.kind === 'watcher');
  const pages = store.list(ZONE, 'pages');
  const journal = store
    .list(ZONE, 'journal')
    .slice()
    .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
    .slice(0, 60);
  const appSettingsStatus = buildAppSettingsStatus(appSettings);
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
    topics,
    items,
    relations,
    boardels,
    goals,
    outcomes,
    now,
    risks,
    issues,
    questions,
    sources,
    comments,
    feeds,
    files,
    decisions,
    pagePresets,
    watchers,
    watcherTemplates: WATCHER_TEMPLATES,
    pages,
    journal,
    counts: {
      topics: topics.length,
      items: items.length,
      relations: relations.length,
      boardels: boardels.length,
      goals: goals.length,
      outcomes: outcomes.length,
      now: now.length,
      risks: risks.length,
      issues: issues.length,
      questions: questions.length,
      sources: sources.length,
      comments: comments.length,
      feeds: feeds.length,
      files: files.length,
      watchers: watchers.length,
      journal: journal.length,
    },
  };
}

async function handleMcpRequest(msg, ctx, loadBridgeJs) {
  if (!isPlainObject(msg)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  const method = msg.method || '';
  const id = msg.id;
  const params = isPlainObject(msg.params) ? msg.params : {};
  if (method === 'notifications/initialized' || id === undefined || id === null) return null;
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params.protocolVersion || '2024-11-05',
        capabilities: { tools: {}, resources: {} },
        serverInfo: SERVER_INFO,
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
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
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: THOUGHTKNOT_TOOLS } };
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
} = {}) {
  const userCfg = loadUserStudioConfig(configPath);
  const appSettings =
    settingsStore ||
    (configPath ? new AppSettingsStore({ configDir: path.dirname(expandHome(configPath)) }) : new AppSettingsStore());
  const resolvedVaultRoot =
    vaultRoot ||
    (process.env.THOUGHTKNOT_VAULT_ROOT ? expandHome(process.env.THOUGHTKNOT_VAULT_ROOT) : '') ||
    userCfg.vaultRoot ||
    resolveDefaultVaultRoot();
  const vaultExistedBeforeBoot = fs.existsSync(path.resolve(resolvedVaultRoot));
  const getSetupStatus =
    injectedGetSetupStatus ||
    (() =>
      inspectSetupState({ vaultRoot: resolvedVaultRoot, configDir: appSettings.configDir, vaultExistedBeforeBoot }));
  const resolvedBridgeJsPath =
    mcpBridgeJsPath !== undefined
      ? mcpBridgeJsPath
      : (process.env.THOUGHTKNOT_MCP_BRIDGE_JS ? expandHome(process.env.THOUGHTKNOT_MCP_BRIDGE_JS) : '') ||
        userCfg.mcpBridgeJsPath ||
        '';
  const ownCoordinator = injectedCoordinator
    ? null
    : new StudioSqliteCoordinator({
        vaultRoot: resolvedVaultRoot,
        ownerRole: 'mcp',
        keyProvider: researchKeyProvider,
        keyHex: researchKeyHex,
      });
  const activeCoordinator = injectedCoordinator || ownCoordinator;
  const explicitSqlite = Boolean(researchKeyProvider || researchKeyHex || injectedCoordinator);
  const httpSqlCipher =
    !sqlcipher && !explicitSqlite
      ? resolveConfiguredSqlCipherAdapter({ userCfg, appSettings, readKeychainSecret, fetchImpl })
      : null;
  const store =
    injectedStore ||
    (activeCoordinator?.researchDb && !httpSqlCipher
      ? new SqliteVaultStore(resolvedVaultRoot, { coordinator: activeCoordinator, autoLockMs: 0 })
      : new VaultStore(resolvedVaultRoot, { autoLockMs: 0 }));
  const unsubSync =
    ownCoordinator && !store.isSqliteBacked
      ? store.onChange((evt) => {
          if (evt.zone === ZONE) ownCoordinator.mirrorVaultChange(evt, store);
        })
      : null;
  const sqliteMission = activeCoordinator?.missionAdapter || null;
  const sqlcipherAdapter = sqlcipher || httpSqlCipher || sqliteMission || null;
  const fallbackMissionAdapter = httpSqlCipher && sqliteMission ? sqliteMission : null;
  const sqlcipherConfigured = Boolean(
    sqlcipher || httpSqlCipher || sqliteMission || hasExplicitSqlCipherConfig({ userCfg, appSettings }),
  );

  const ensureStarterTopic = (topicId = 'workspace-main') => {
    const existing = store.get(ZONE, 'topics', topicId);
    if (existing) return existing;
    const rec = { id: topicId, name: topicId === 'workspace-main' ? 'General' : topicId, rev: 1 };
    store.save({ zone: ZONE, collection: 'topics', id: topicId, record: rec, source: 'mcp' });
    return rec;
  };
  const recordJournal = ({ collection, recordId, action, before, after, summary }) => {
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
