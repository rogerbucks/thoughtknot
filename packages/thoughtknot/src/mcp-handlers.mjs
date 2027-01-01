#!/usr/bin/env node
// Zero-dependency stdio MCP server + MCP App UI for ThoughtKnot.
// Security invariant: STRICTLY bound to zone = "research" (Tier 2).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { COVERS, endWith } from './answer-lines.mjs';
import { AppSettingsStore } from './app-settings.mjs';
import { storeForAssistant } from './assistant-store.mjs';
import { isWindowPass, withWindowPass } from './app-window.mjs';
import { withoutListMarks } from './own-notes.mjs';
import { freshAnswers } from './core-repo-formulas.mjs';
import { hideEmbeds } from './embed-privacy.mjs';
import { hideDeletedFields } from './field-privacy.mjs';
import { CAN_LEAVE_OUT, answerWithout, isAboutTheApp, sayLeftOut, withoutCounts } from './leave-out.mjs';
import { isOnlyForUser, notForWindow, onlyForUser } from './only-for-user.mjs';
import { tellStyle } from './language-settings.mjs';
import { OmlxClient } from './omlx-client.mjs';
import { createAppCheck } from './app-check.mjs';
import { createProblemLog } from './problem-log.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { saySaved } from './mcp-say-saved.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { hasExplicitSqlCipherConfig, resolveConfiguredSqlCipherAdapter } from './sqlcipher-adapter.mjs';
import { VaultStore } from './vault-store.mjs';
import { askingWhy, takeStarts, takeWhy, whoWrites, writingAs } from './who-writes.mjs';
import {
  APP_URI,
  APP_ICONS,
  SERVER_INFO,
  buildMcpAppHtml,
  expandHome,
  getRuntimeInfo,
  loadUserConfig,
  loadUserStudioConfig,
  readKeychainSecret,
  resolveDefaultVaultRoot,
} from './mcp-html.mjs';
import { createActingOn } from './mcp-acting.mjs';
import { dispatchToolCall } from './mcp-tool-dispatch.mjs';
import { filterToolsForScope, resolveMcpScope, verifyExpectedVaultId } from './mcp-scope.mjs';
import { THOUGHTKNOT_TOOLS, ZONE } from './mcp-tools-schema.mjs';
import { inspectSetupState } from './setup-repair.mjs';

export { APP_URI, SERVER_INFO, buildMcpAppHtml, expandHome, loadUserConfig, loadUserStudioConfig };

function makeId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

async function handleMcpRequest(msg, ctx, loadBridgeJs, { isSignedIn, givenName }) {
  if (!isPlainObject(msg)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  const method = msg.method || '';
  const id = msg.id;
  const params = isPlainObject(msg.params) ? msg.params : {};
  if (method === 'notifications/initialized' || id === undefined || id === null) return null;
  if (method === 'initialize') {
    ctx.caller.name = params.clientInfo?.name;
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
            icons: APP_ICONS,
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
            text: withWindowPass(buildMcpAppHtml({ mcpBridgeJs: loadBridgeJs() }), ctx.appSettings.configDir),
            _meta: { ui: { prefersBorder: false } },
          },
        ],
      },
    };
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: askingWhy(filterToolsForScope(THOUGHTKNOT_TOOLS, ctx.scope)) } };
  }
  if (method === 'tools/call') {
    const { window_pass: pass, ...given } = isPlainObject(params.arguments) ? params.arguments : {};
    const { why, job, rest } = takeWhy(given);
    const { starts, rest: args } = takeStarts(params.name, rest);
    const isAppWindow = !ctx.scope?.isExternal && (isSignedIn || isWindowPass(ctx.appSettings?.configDir, pass));
    // The name that the user gave a connection comes before the one that the assistant gives itself.
    const name = givenName || ctx.scope?.clientId || ctx.caller.name;
    const leaveOut = (value) => hideEmbeds(value, ctx);
    const assistant = { kind: 'assistant', name, why, job, starts, leaveOut };
    const who = isAppWindow ? { kind: 'window', isSignedIn } : assistant;
    const answer = await writingAs(who, async () =>
      saySaved(
        await dispatchToolCall(id, params.name, args, { ...(isAppWindow ? ctx : ctx.forAssistant), isAppWindow }),
        whoWrites(),
      ),
    );
    return isAppWindow ? answer : tellStyle(withoutListMarks(leaveOut(answer)), ctx.appSettings);
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export { COVERS };

/** Only decides how a link starts, so settings that can't be read must not stop the plugin. */
function usesHttps(appSettings) {
  try {
    return Boolean(appSettings?.getSettings().tlsCertPath);
  } catch {
    return false;
  }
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
  devMode = false,
  hotReload = false,
  releaseDir = null,
  problems: injectedProblems = null,
  pageBase = '',
  clipboard = undefined,
} = {}) {
  const activeScope = scope || resolveMcpScope({ profile: 'trusted' });
  const isExt = activeScope.isExternal;
  const isDev = Boolean(devMode || activeScope.devMode);
  const isolateAmbient = isExt || isDev;
  const userCfg = isolateAmbient ? {} : loadUserStudioConfig(configPath);
  const resolvedVaultRoot =
    activeScope.vaultRoot ||
    vaultRoot ||
    (process.env.THOUGHTKNOT_VAULT_ROOT ? expandHome(process.env.THOUGHTKNOT_VAULT_ROOT) : '') ||
    (isDev ? path.join(os.tmpdir(), 'thoughtknot-dev-vault') : userCfg.vaultRoot || resolveDefaultVaultRoot());
  const appSettings = isExt
    ? null
    : settingsStore ||
      (configPath
        ? new AppSettingsStore({ configDir: path.dirname(expandHome(configPath)) })
        : isDev
          ? new AppSettingsStore({ configDir: path.join(path.resolve(resolvedVaultRoot), '.dev-config') })
          : new AppSettingsStore());
  const runtime = getRuntimeInfo({
    devMode: isDev,
    hotReload: Boolean(hotReload),
    releaseDir,
    https: usesHttps(appSettings),
  });
  // Links from a workspace that is not the first one have its code in the address (#3553).
  if (pageBase && runtime.appAddress) runtime.appAddress += pageBase;
  // An outside connection to the plugin has no settings folder, so it keeps no log either.
  const problems =
    injectedProblems ??
    (isExt ? null : createProblemLog({ part: 'plugin', configDir: appSettings.configDir, runtime }));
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
  const resolvedBridgeJsPath = isolateAmbient
    ? ''
    : mcpBridgeJsPath !== undefined
      ? mcpBridgeJsPath
      : (process.env.THOUGHTKNOT_MCP_BRIDGE_JS ? expandHome(process.env.THOUGHTKNOT_MCP_BRIDGE_JS) : '') ||
        userCfg.mcpBridgeJsPath ||
        '';
  const coordEnv = isolateAmbient ? { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' } : process.env;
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
    !isolateAmbient && !sqlcipher && !explicitSqlite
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

  const checkApp = isExt
    ? null
    : createAppCheck({
        vaultRoot: resolvedVaultRoot,
        coordinator: activeCoordinator,
        store,
        problems,
        runtime,
        part: 'plugin',
      });

  const actingOn = createActingOn({
    ...{ sqlcipherAdapter, fallbackMissionAdapter, sqlcipherConfigured, appSettings, getSetupStatus, runtime, makeId },
    isReadOnly: activeScope.readOnly,
  });
  const loadBridgeJs = () =>
    resolvedBridgeJsPath && fs.existsSync(resolvedBridgeJsPath) ? fs.readFileSync(resolvedBridgeJsPath, 'utf8') : '';
  const base = {
    coordinator: activeCoordinator,
    omlx,
    sqlcipherAdapter,
    sqlcipherConfigured,
    appSettings,
    appAddress: runtime.appAddress,
    fetchImpl,
    problems,
    checkApp,
    clipboard,
    scope: activeScope,
    auditWriter,
    makeId,
    caller: { name: null },
  };
  const ctx = {
    ...base,
    ...actingOn(store),
    forAssistant: { ...base, ...actingOn(storeForAssistant(store)) },
  };
  const canLeaveOut = store.isSqliteBacked ? CAN_LEAVE_OUT : [];
  const notForThem = (msg, isWindow) => {
    const db = activeCoordinator?.researchDb;
    if (!db?.isOpen()) return [];
    return isWindow ? notForWindow(db) : onlyForUser(db, msg.params?.arguments);
  };
  /** The same call with the tools on a connection that `leaveOut` isn't in. */
  const callWithout = (msg, { leaveOut, givenName, isWindow }) => {
    // This looks in the database only. Records that are kept in another place are read from there as always.
    const isAsAlways = isOnlyForUser(leaveOut);
    const adapterIn = (own) =>
      isAsAlways && sqlcipherAdapter !== sqliteMission ? sqlcipherAdapter : isExt ? null : own.missionAdapter;
    const storeIn = (own) => (isAsAlways && !store.isSqliteBacked ? store : own);
    return answerWithout({
      ...{ msg, leaveOut, studioDb: activeCoordinator.researchDb, vaultRoot: resolvedVaultRoot },
      isReadOnly: activeScope.readOnly,
      isWindow,
      call: async ({ store, coordinator }, { isReading, withView, again = msg }) => {
        const actingFor = (tools, isReading) =>
          actingOn(isWindow ? tools.store : storeForAssistant(storeIn(tools.store)), {
            adapter: adapterIn(tools.coordinator),
            isReading,
            leaveOut,
          });
        const own = { ...base, leaveOut, coordinator, sqlcipherAdapter: adapterIn(coordinator) };
        const forAssistant = { ...own, ...actingFor({ store, coordinator }, isReading) };
        // Some changes are answered with everything that is there now.
        if (withView)
          forAssistant.collectSnapshot = (topic) => withView((t) => actingFor(t, true).collectSnapshot(topic));
        return handleMcpRequest(again, { ...forAssistant, forAssistant }, loadBridgeJs, { givenName });
      },
      finish: (db, answer) => freshAnswers(db, hideDeletedFields(activeCoordinator.researchDb.db, answer)),
    });
  };
  /**
   * `isSignedIn` is for the local page, whose user has signed in, so it needs no pass. `leaveOut` names the kinds of work
   * that the AI may not see anything of (#3584). The app's own window beside that AI keeps its tools, without them too.
   */
  const handleRequest = async (msg, { isSignedIn = false, givenName = null, leaveOut = [] } = {}) => {
    const isCall = msg?.method === 'tools/call';
    const isWindow = isCall && !isExt && isWindowPass(appSettings.configDir, msg.params?.arguments?.window_pass);
    const isUser = isSignedIn || isWindow;
    if (isCall) {
      if (!leaveOut.every((job) => canLeaveOut.includes(job))) throw new Refusal('forbidden', 'This is not available.');
      const without = isSignedIn ? leaveOut : [...leaveOut, ...notForThem(msg, isWindow)];
      if (without.length > 0 && (!isWindow || !isAboutTheApp(msg.params.name))) {
        const answer = await callWithout(msg, { leaveOut: without, givenName, isWindow });
        return sayLeftOut(endWith(answer, COVERS), leaveOut);
      }
    }
    const answer = await handleMcpRequest(msg, ctx, loadBridgeJs, { isSignedIn, givenName });
    if (!isCall) return answer;
    const db = activeCoordinator?.researchDb;
    const fresh = db?.isOpen() ? freshAnswers(db.db, hideDeletedFields(db.db, answer)) : answer;
    // What an assistant gets looks the same whether or not there are data tables.
    return endWith(isUser ? fresh : withoutCounts(fresh), COVERS);
  };
  const close = () => {
    unsubSync?.();
    ownCoordinator?.close();
    if (!injectedStore) store.close();
  };

  return { store, coordinator: activeCoordinator, handleRequest, canLeaveOut, close };
}
