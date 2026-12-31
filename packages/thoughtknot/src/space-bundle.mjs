// One open workspace of the web app (#3553): its own store, database, tools and live updates. No handler that gets these
// parts is told of another workspace. space-bundles.mjs keeps them.
import fs from 'node:fs';
import { createStudioMcpHandler } from './mcp-handlers.mjs';
import { wirePrivateSqliteLifecycle } from './private-lifecycle.mjs';
import { Refusal } from './schema.mjs';
import { checkPrivateCopy } from './space-backup.mjs';
import { CODE_KEY, needsRepair, spacePaths } from './space-files.mjs';
import { settingsOfSpace } from './space-settings.mjs';
import { writeCode } from './spaces.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';

const CHECK_COPY_AFTER_MS = 2000;

const tools = (words) => new Set(words.split(' ').map((word) => `thoughtknot_${word}`));
export const NEW_SPACE_TOOLS = tools(
  'app_delete app_language app_restore app_save app_snapshot capture_reference cite_reference compose_page core_query core_request get get_derived ' +
    'link list list_action list_types make_table propose_container propose_note propose_page propose_placements ' +
    'propose_record change_fastmail_key list_watchers run_watcher save_watcher search test_connection workback_plan workback_propose_steps',
).add('open_thoughtknot');
/** These use the first workspace's files or backups, or belong to the whole app. */
export const NOT_IN_NEW_SPACES = tools(
  'backup_now backup_status draft_mission intake_run problem propose_connector search_lists',
);

export function broadcasterTo(clients) {
  return (evt) => {
    const payload = `data: ${JSON.stringify(evt)}\n\n`;
    for (const res of clients) {
      // One that was ended a moment ago is still in the list. Writing to it would stop the whole app.
      if (res.writableEnded || res.destroyed) clients.delete(res);
      else res.write(payload);
    }
  };
}

/** Does each step, also after one that failed. `onFault` hears of those. */
export function inTurn(onFault, steps) {
  for (const step of steps) {
    try {
      step();
    } catch (err) {
      onFault(err);
    }
  }
}

export function endAll(clients) {
  for (const client of clients) client.end();
  clients.clear();
}

/**
 * Private notes are open in one workspace at a time (`lockOthers`). Their database is only made together with their key,
 * and has the workspace's code in it like the research one.
 */
function wirePrivate(space, store, coordinator, { lockOthers, onReady }) {
  const dbPath = spacePaths(space.root).private;
  let isThere = false;
  wirePrivateSqliteLifecycle(store, coordinator, {
    onOpening({ isNew }) {
      isThere = fs.existsSync(dbPath);
      if (!isThere && !isNew) throw needsRepair('private', 'The private notes of this workspace are missing.');
      lockOthers(store);
    },
    onOpened() {
      const { privateDb } = coordinator;
      const code = privateDb.meta()[CODE_KEY];
      if (code === space.code) return void onReady();
      const isEmpty = !privateDb.db.prepare('SELECT 1 FROM nodes LIMIT 1').get();
      if (code || (isThere && !isEmpty)) {
        throw needsRepair('private', 'These are the private notes of another workspace.');
      }
      writeCode(privateDb, space.code);
    },
  });
}

/** The backup job can't open private notes, so their newest copy is tried soon after they are unlocked. */
function makeCopyCheck({ code }, store, { configDir, problems }) {
  let timer = null;
  const run = () => {
    try {
      checkPrivateCopy({ configDir, code, keyRing: store.keyRing });
    } catch (err) {
      problems?.record('checking a backup', err);
    }
  };
  return {
    start() {
      clearTimeout(timer);
      timer = setTimeout(run, CHECK_COPY_AFTER_MS);
      timer.unref();
    },
    stop: () => clearTimeout(timer),
  };
}

/** The tools of a new workspace, without those that have no part there yet. */
export const toolsForNew = (rpc) => ({
  canLeaveOut: rpc.canLeaveOut,
  handleRequest(msg, options) {
    if (msg?.method === 'tools/call' && !NEW_SPACE_TOOLS.has(msg.params?.name)) {
      throw new Refusal('unavailable', 'This does not work in a new workspace yet.');
    }
    return rpc.handleRequest(msg, options);
  },
});

/** Everything that one new workspace needs, made from its open database. `close` throws all of it away. */
export function makeBundle(space, shared) {
  const { app, appSettings, omlx, problems, fetchImpl, dbPollMs, autoLockMs, lockOthers } = shared;
  // The database is open already and was checked, so no key is handed on.
  const keyProvider = { openDb: () => space.db };
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: space.root, keyProvider });
  const hasPrivate = space.entry.holds.includes('private');
  const store = new SqliteVaultStore(space.root, { coordinator, autoLockMs, disablePrivate: !hasPrivate });
  const copyCheck = makeCopyCheck(space, store, shared);
  if (hasPrivate) wirePrivate(space, store, coordinator, { lockOthers, onReady: copyCheck.start });
  const getSetupStatus = () => ({ needsSetup: false, issues: [] });
  const pageBase = `/s/${space.code}`;
  const settingsStore = settingsOfSpace(appSettings, app, space.code);
  const forTools = { pageBase, problems, omlx, settingsStore, fetchImpl };
  const rpc = createStudioMcpHandler({ ...forTools, vaultRoot: space.root, store, coordinator, getSetupStatus });
  const studioRpc = toolsForNew(rpc);
  const sseClients = new Set();
  const broadcast = broadcasterTo(sseClients);
  const unsubscribe = store.onChange(broadcast);
  coordinator.startDataVersionPolling({ intervalMs: dbPollMs, onExternalChange: broadcast });
  return {
    // Only these go to a handler. The rest of the app's parts that a new workspace may not use are taken away.
    parts: {
      vaultRoot: space.root,
      store,
      coordinator,
      studioRpc,
      appSettings: settingsStore,
      sseClients,
      getSetupStatus,
      sqlcipherAdapter: null,
      externalTokens: null,
      externalMcpHandlers: null,
      checkApp: null,
    },
    restores: space.entry.restores,
    running: 0,
    usedAt: Date.now(),
    close() {
      const onFault = (err) => shared.problems?.record('closing a workspace', err);
      inTurn(onFault, [
        () => copyCheck.stop(),
        () => endAll(sseClients),
        () => unsubscribe(),
        () => coordinator.stopDataVersionPolling(),
        () => store.lockPrivate(),
        () => rpc.close(),
        () => store.close(),
        () => space.close(),
      ]);
    },
  };
}
