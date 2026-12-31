// The wall between workspaces in the web app (#3553, docs/design/workspaces.md, "The wall"). Each open workspace is one
// bundle: its own store, database, tools and live updates. The code in the address picks the bundle, and no handler is
// ever told of another. Off unless createStudioServer is given `spaces`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createStudioMcpHandler } from './mcp-handlers.mjs';
import { wirePrivateSqliteLifecycle } from './private-lifecycle.mjs';
import { Refusal } from './schema.mjs';
import { checkPrivateCopy } from './space-backup.mjs';
import { CODE_KEY, isSpaceCode, needsRepair, spacePaths } from './space-files.mjs';
import { SpaceListReader } from './space-list-reader.mjs';
import { checkListNumber, findSpace, settleSpaceStates } from './space-list.mjs';
import { holdSpace } from './space-locks.mjs';
import { adoptFirstSpace, clearHalfMadeSpaces, openSpace, writeCode } from './spaces.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';

const CLOSE_AFTER_MS = 10 * 60 * 1000;
const LOOK_EVERY_MS = 1000;
const START_AGAIN_MS = 10_000;
const CHECK_COPY_AFTER_MS = 2000;

/** What belongs to a workspace, so it needs a code in its address. web/space-address.js has the same rule. */
export const SPACE_ROUTE =
  /^\/api\/(?:events$|core\/|zones\/|thoughtknot\/|sqlcipher\/|host\/(?:confirms|vault|import|setup)(?:\/|$))/;

/** What works in a new workspace so far. Private notes, files, watchers and backup follow in later steps. */
const NEW_SPACE_ROUTE =
  /^\/api\/(?:status$|events$|core\/research\/(?!(?:files|loads)(?:\/|$))|zones\/research\/(?:search|rebuild-index|references\/(?:capture|cite)|collections\/.+)$|thoughtknot\/rpc$|host\/confirms(?:\/|$))/;

/** And in one that also holds private notes. No tool reaches them, as in the first workspace. */
const NEW_SPACE_PRIVATE_ROUTE =
  /^\/api\/(?:core\/private\/(?!(?:files|loads)(?:\/|$))|zones\/private\/(?:search|rebuild-index|references\/(?:capture|cite)|collections\/.+)$|host\/vault\/(?:init|unlock|recover|lock)$)/;

const tools = (words) => new Set(words.split(' ').map((word) => `thoughtknot_${word}`));
export const NEW_SPACE_TOOLS = tools(
  'app_delete app_language app_restore app_save app_snapshot capture_reference cite_reference compose_page core_query core_request get get_derived ' +
    'link list list_action list_types make_table propose_container propose_note propose_page propose_placements ' +
    'propose_record search workback_plan workback_propose_steps',
).add('open_thoughtknot');
/** These use the first workspace's mail, files or backups, or belong to the whole app. */
export const NOT_IN_NEW_SPACES = tools(
  'backup_now backup_status change_fastmail_key draft_mission intake_run list_watchers ' +
    'problem propose_connector run_watcher save_watcher search_lists test_connection',
);

const noSpace = () => new Refusal('not_found', 'There is no workspace at this address.');

/** The two pages, and the other ways to write their addresses. */
const PAGES = Object.freeze({ '/': '/', '/index.html': '/', '/app': '/app', '/app/': '/app' });

/**
 * Takes /s/CODE off the address and returns the code, or null when there is none. A page without a code is the first
 * workspace's, because every link from before was made there, so the browser is sent on.
 */
export function readSpaceAddress(spaces, { method, url, res }) {
  const found = /^\/s\/([^/]*)(\/.*)?$/.exec(url.pathname);
  if (found) url.pathname = found[2] ?? '/';
  const isPage = Object.hasOwn(PAGES, url.pathname);
  if (isPage) url.pathname = PAGES[url.pathname];
  if (found) {
    if (!isPage && !url.pathname.startsWith('/api/')) throw new Refusal('not_found', 'Not found.');
    return { code: found[1] };
  }
  if (isPage && method === 'GET' && spaces.firstCode) {
    const location = `/s/${spaces.firstCode}${url.pathname}${url.search}`;
    res.writeHead(302, { location, 'cache-control': 'no-store' });
    res.end();
  }
  return null;
}

/** The page's token for one workspace. It is refused in every other one, so a mistake can't cross the wall. */
export function csrfFor(sess, code) {
  return code ? crypto.createHmac('sha256', sess.csrf).update(`space:${code}`).digest('hex') : sess.csrf;
}

export function broadcasterTo(clients) {
  return (evt) => {
    const payload = `data: ${JSON.stringify(evt)}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        clients.delete(res);
      }
    }
  };
}

function endAll(clients) {
  for (const client of clients) client.end();
  clients.clear();
}

const HIDDEN_SETTINGS = Object.freeze({
  fastmailSessionUrl: '',
  fastmailMailbox: '',
  sqlcipherUrl: '',
  vaultRoot: '',
  watcherAllowedEmails: [],
});
/** The app's settings without the mail, alerts and old database of the first workspace. None is set means none. */
export function settingsForNew(appSettings) {
  // A save from here would write those blanks over the first workspace's settings.
  const refuse = () => {
    throw new Refusal('unavailable', 'Settings are changed in the first workspace.');
  };
  return Object.assign(Object.create(appSettings), {
    getSettings: () => ({ ...appSettings.getSettings(), ...HIDDEN_SETTINGS }),
    updateSettings: refuse,
    applyUpdate: refuse,
    getSecret: (name) => (name === 'omlxApiKey' ? appSettings.getSecret(name) : ''),
    listSecretStatus() {
      const all = appSettings.listSecretStatus();
      return { ...all, secrets: { omlxApiKey: all.secrets?.omlxApiKey } };
    },
  });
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
function makeBundle(space, shared) {
  const { appSettings, omlx, problems, fetchImpl, dbPollMs, autoLockMs, lockOthers } = shared;
  // The database is open already and was checked, so no key is handed on.
  const keyProvider = { openDb: () => space.db };
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: space.root, keyProvider });
  const hasPrivate = space.entry.holds.includes('private');
  const store = new SqliteVaultStore(space.root, { coordinator, autoLockMs, disablePrivate: !hasPrivate });
  const copyCheck = makeCopyCheck(space, store, shared);
  if (hasPrivate) wirePrivate(space, store, coordinator, { lockOthers, onReady: copyCheck.start });
  const getSetupStatus = () => ({ needsSetup: false, issues: [] });
  const pageBase = `/s/${space.code}`;
  const forTools = { pageBase, problems, omlx, settingsStore: settingsForNew(appSettings), fetchImpl };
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
      sseClients,
      getSetupStatus,
      sqlcipherAdapter: null,
      externalTokens: null,
      externalMcpHandlers: null,
    },
    restores: space.entry.restores,
    running: 0,
    usedAt: Date.now(),
    close() {
      copyCheck.stop();
      endAll(sseClients);
      unsubscribe();
      coordinator.stopDataVersionPolling();
      store.lockPrivate();
      rpc.close();
      store.close();
      space.close();
    },
  };
}

/** Opens, keeps and closes the bundles. `first` is what the server already has open for today's notes. */
export class SpaceBundles {
  constructor({ app, first, shared, closeAfterMs = CLOSE_AFTER_MS, lookEveryMs = LOOK_EVERY_MS }) {
    this.app = { ...app, db: first.coordinator.researchDb };
    this.first = first;
    this.shared = { ...shared, configDir: app.configDir, lockOthers: (store) => this.lockOthers(store) };
    this.closeAfterMs = closeAfterMs;
    this.open = new Map();
    this.reader = new SpaceListReader(this.app, (list) => checkListNumber(list, this.app.db, { mayNote: true }));
    this._tryStart();
    this._timer = setInterval(() => this.look(), lookEveryMs);
    this._timer.unref();
  }

  /** With a problem the app still starts. Every request for notes then says what is wrong. */
  _tryStart() {
    this.fault = null;
    this._triedAt = Date.now();
    try {
      this._start();
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      this.fault = err;
    }
  }

  _start() {
    const { app, first } = this;
    adoptFirstSpace({ ...app, vaultRoot: first.vaultRoot, db: first.coordinator.researchDb });
    clearHalfMadeSpaces(app);
    settleSpaceStates(app);
    this.firstCode = this.list().spaces.find((s) => s.first).code;
    this._releaseFirst = holdSpace(app.configDir, this.firstCode);
  }

  /** The list as it is now. */
  list() {
    return this.reader.read();
  }

  /** Runs one request in its workspace. Whether the user may have it is checked before anything is opened. */
  async run(code, fn) {
    if (this.fault) throw this.fault;
    if (!isSpaceCode(code)) throw noSpace();
    const entry = findSpace(this.list(), code);
    if (entry.state !== 'ready') throw new Refusal('unavailable', "This workspace can't be opened now.");
    if (entry.first) return fn(this.first, entry);
    let bundle = this.open.get(code);
    if (bundle && bundle.restores !== entry.restores) {
      this._drop(code, bundle);
      bundle = null;
    }
    if (!bundle) {
      const space = openSpace({ ...this.app, code, mayUpdate: true });
      try {
        bundle = makeBundle(space, this.shared);
      } catch (err) {
        space.close();
        throw err;
      }
      this.open.set(code, bundle);
    }
    bundle.running += 1;
    try {
      return await fn(bundle.parts, entry);
    } finally {
      bundle.running -= 1;
      bundle.usedAt = Date.now();
      if (bundle.leaving && bundle.running === 0) bundle.close();
    }
  }

  /** Private notes with the code of another workspace came here by a mixed-up copy. Those from before have no code. */
  checkFirstPrivate() {
    const code = this.first.coordinator.privateDb.meta()[CODE_KEY];
    if (code && code !== this.firstCode) {
      throw needsRepair('private', 'These are the private notes of another workspace.');
    }
  }

  /** Locks the private notes of every workspace but the one with this store. */
  lockOthers(store) {
    for (const { store: other } of [this.first, ...[...this.open.values()].map((bundle) => bundle.parts)]) {
      if (other !== store && other.keyRing?.isUnlocked()) other.lockPrivate();
    }
  }

  /** Nobody new gets this bundle. A request that is running finishes first. */
  _drop(code, bundle) {
    this.open.delete(code);
    bundle.leaving = true;
    bundle.parts.store.lockPrivate();
    endAll(bundle.parts.sseClients);
    if (bundle.running === 0) bundle.close();
  }

  /** Lets go of what isn't used, and at once of what another program wants to update, restore or archive. */
  look() {
    // What was only busy at the start, or a Keychain that was locked, can be over by now.
    const isPassing = this.fault && this.fault.code !== 'needs_repair';
    if (isPassing && Date.now() - this._triedAt >= START_AGAIN_MS) this._tryStart();
    if (this.open.size === 0) return;
    let list = null;
    try {
      list = this.list();
    } catch {
      // Without a good list nothing stays open. The next request says why.
    }
    for (const [code, bundle] of this.open) {
      const entry = list?.spaces.find((s) => s.code === code);
      const { sseClients, store } = bundle.parts;
      const isIdle = bundle.running === 0 && sseClients.size === 0 && !store.keyRing?.isUnlocked();
      const isOld = isIdle && Date.now() - bundle.usedAt >= this.closeAfterMs;
      if (isOld || entry?.state !== 'ready' || entry.restores !== bundle.restores) this._drop(code, bundle);
    }
  }

  endLiveUpdates() {
    for (const bundle of this.open.values()) endAll(bundle.parts.sseClients);
  }

  close() {
    clearInterval(this._timer);
    for (const [code, bundle] of this.open) this._drop(code, bundle);
    this._releaseFirst?.();
  }
}

/**
 * Finds the workspace of a signed-in request and runs `route` with its parts. `space` is the answer of readSpaceAddress.
 * A request for notes that names no workspace is refused, so that an old page can't save in the wrong one.
 */
export async function routeInSpace(ctx, space, route) {
  const { spaces, pathname } = ctx;
  if (!space) {
    if (spaces.fault && SPACE_ROUTE.test(pathname)) throw spaces.fault;
    if (SPACE_ROUTE.test(pathname)) throw new Refusal('reload', 'Load this page again to go on.');
    return route(ctx);
  }
  const { code } = space;
  if (pathname !== '/api/status' && !SPACE_ROUTE.test(pathname)) throw new Refusal('not_found', 'Unknown API route.');
  return spaces.run(code, (parts, entry) => {
    const isFirst = code === spaces.firstCode;
    const isBuilt =
      NEW_SPACE_ROUTE.test(pathname) || (entry.holds.includes('private') && NEW_SPACE_PRIVATE_ROUTE.test(pathname));
    if (!isFirst && !isBuilt) {
      throw new Refusal('unavailable', 'This does not work in a new workspace yet.');
    }
    return route({
      ...ctx,
      ...parts,
      spaces: null,
      space: { isFirst },
      sess: { ...ctx.sess, csrf: csrfFor(ctx.sess, code) },
    });
  });
}
