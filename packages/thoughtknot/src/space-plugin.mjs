// The Antigravity plugin, when there is a list of workspaces (#3553). Each message goes through the same door as those of
// other assistants (space-router.mjs). Without a list the plugin works as before, on the one folder with notes.
// It opens a workspace only for reading and saving notes: it never makes one, updates its format or writes the list.
import { AppSettingsStore } from './app-settings.mjs';
import { isWindowPass } from './app-window.mjs';
import { createStudioMcpHandler } from './mcp-handlers.mjs';
import { Refusal } from './schema.mjs';
import { noteAsk } from './space-asks.mjs';
import { toolsForNew } from './space-bundle.mjs';
import { findConnection, spacesFor } from './space-access.mjs';
import { CODE_KEY, realPlace } from './space-files.mjs';
import { hasListOrTraces, isInList, isThere, listPath } from './space-traces.mjs';
import { appPlaces, readPluginSecret, requireAppKey } from './space-keys.mjs';
import { SpaceListReader } from './space-list-reader.mjs';
import { checkListNumber, rootOf } from './space-list.mjs';
import { createSpaceRouter } from './space-router.mjs';
import { settingsOfSpace } from './space-settings.mjs';
import { openSpace, readSpaceNames } from './spaces.mjs';
import { StudioSqliteCoordinator, resolveOptionalResearchKeyProvider } from './sqlite-mission-adapter.mjs';

const CLOSE_AFTER_MS = 10 * 60 * 1000;
const LOOK_EVERY_MS = 1000;

/** The workspaces that the plugin has open, and the door to them. */
class PluginDoor {
  constructor(app, options) {
    this.app = app;
    this.options = options;
    this.scope = options.scope ?? null;
    // A start with --vault or the environment setting can only narrow what the connection was given.
    this.named = this.scope?.vaultRoot || options.vaultRoot || null;
    this.closeAfterMs = options.closeAfterMs ?? CLOSE_AFTER_MS;
    this.open = new Map();
    this.hello = null;
    this.reader = new SpaceListReader(app, (list) => {
      for (const { space } of this.open.values()) checkListNumber(list, space.db, { mayNote: false });
    });
    this.names = { number: null, all: new Map() };
    this.router = createSpaceRouter({
      readList: () => this.reader.read(),
      find: (list, secret) => this.find(list, secret),
      nameOf: (entry) => this.nameOf(entry),
      run: (entry, fn) => this.run(entry, fn),
      onAsk: (ask) => noteAsk(app.configDir, ask),
    });
    this.given = this.whatIsGiven();
    this.timer = setInterval(() => this.lookSafely(), options.lookEveryMs ?? LOOK_EVERY_MS);
    this.timer.unref();
  }

  /** A plugin from the install shows the secret that the app put in place. When that is gone, it is nobody. */
  secret() {
    return this.scope?.isPlugin ? (readPluginSecret(this.app.configDir) ?? '') : null;
  }

  find(list, secret) {
    const one = findConnection(list, secret);
    if (!one || !this.named) return one;
    const named = realPlace(this.named);
    const isNamed = (code) => {
      const entry = list.spaces.find((space) => space.code === code);
      return Boolean(entry) && realPlace(rootOf(entry, this.app.spacesRoot)) === named;
    };
    return { ...one, spaces: one.spaces.filter(isNamed), hasOthers: spacesFor(list, one).length > 1 };
  }

  nameOf({ code }) {
    const list = this.reader.read();
    if (this.names.number !== list.number) {
      const appKey = requireAppKey(this.app.keyStore, list.appKeyId);
      try {
        this.names = { number: list.number, all: readSpaceNames(list, appKey) };
      } finally {
        appKey.fill(0);
      }
    }
    return this.names.all.get(code) ?? 'A workspace without a name';
  }

  openOne(entry) {
    const { app, options, scope } = this;
    const { researchKeyProvider: keyProvider = null, researchKeyHex: keyHex = null, ...rest } = options;
    const isExternal = Boolean(scope?.isExternal);
    const readonly = Boolean(scope?.readOnly);
    const root = rootOf(entry, app.spacesRoot);
    let firstKeys = null;
    if (entry.first) {
      const env = isExternal ? { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' } : process.env;
      firstKeys = resolveOptionalResearchKeyProvider({ keyProvider, keyHex, vaultRoot: root, env });
      if (!firstKeys) throw new Refusal('unavailable', 'There is no key for the first workspace.');
    }
    const space = openSpace({ ...app, firstKeys, code: entry.code, readonly });
    try {
      const coordinator = new StudioSqliteCoordinator({
        vaultRoot: root,
        ownerRole: 'mcp',
        keyProvider: { openDb: () => space.db },
        readOnly: readonly,
        disableMission: isExternal,
      });
      // The pass of the window is in the settings folder, so it has to be the one that the door looks in.
      const settings = new AppSettingsStore({ configDir: app.configDir });
      const own = entry.first
        ? { settingsStore: settings }
        : {
            pageBase: `/s/${entry.code}`,
            settingsStore: settingsOfSpace(settings, this.app, entry.code),
            getSetupStatus: () => ({ needsSetup: false, issues: [] }),
          };
      const ownScope = scope && { ...scope, vaultRoot: null };
      const handler = createStudioMcpHandler({ ...rest, ...own, scope: ownScope, vaultRoot: root, coordinator });
      const tools = entry.first ? handler : toolsForNew(handler);
      return { space, handler, tools, restores: entry.restores, isGreeted: false, running: 0, usedAt: Date.now() };
    } catch (err) {
      space.close();
      throw err;
    }
  }

  async run(entry, fn) {
    let one = this.open.get(entry.code);
    if (one && one.restores !== entry.restores) {
      this.drop(entry.code, one);
      one = null;
    }
    if (!one) {
      one = this.openOne(entry);
      this.open.set(entry.code, one);
    }
    one.running += 1;
    try {
      // An assistant says who it is only once, and this workspace may have been opened after that.
      if (this.hello && !one.isGreeted) await one.handler.handleRequest(this.hello);
      one.isGreeted = true;
      return await fn(one.tools);
    } finally {
      one.running -= 1;
      one.usedAt = Date.now();
      if (one.isLeaving && one.running === 0) this.shut(one);
    }
  }

  shut(one) {
    try {
      one.handler.close();
    } finally {
      one.space.close();
    }
  }

  /** Nobody new gets this one. A message that is being answered finishes first. */
  drop(code, one) {
    this.open.delete(code);
    one.isLeaving = true;
    if (one.running === 0) this.shut(one);
  }

  /** What decides which tools the assistant sees. */
  whatIsGiven() {
    try {
      const list = this.reader.read();
      const one = this.find(list, this.secret());
      return JSON.stringify(one && [one.level, one.jobs, spacesFor(list, one).map(({ code, jobs }) => [code, jobs])]);
    } catch (err) {
      if (err instanceof Refusal) return null;
      throw err;
    }
  }

  /** Lets go of what isn't used, and at once of what another program wants to update, restore or archive. */
  look() {
    let list = null;
    try {
      list = this.reader.read();
    } catch (err) {
      // Without a good list nothing stays open. The next message gets the answer. A fault that passes closes nothing.
      if (err instanceof Refusal && err.code !== 'needs_repair') return;
    }
    for (const [code, one] of this.open) {
      const entry = list?.spaces.find((space) => space.code === code);
      const isOld = one.running === 0 && Date.now() - one.usedAt >= this.closeAfterMs;
      if (isOld || entry?.state !== 'ready' || entry.restores !== one.restores) this.drop(code, one);
    }
    const given = this.whatIsGiven();
    if (given === this.given) return;
    this.given = given;
    if (this.hello) this.options.onToolsChanged?.();
  }

  /** A fault here must not stop the plugin. The next message meets it too, and gets the answer. */
  lookSafely() {
    try {
      this.look();
    } catch (err) {
      this.options.problems?.record('looking after the workspaces', err);
    }
  }

  async handleRequest(msg) {
    if (msg?.method === 'initialize') this.hello = msg;
    const isWindow = ({ window_pass: pass }) => !this.scope?.isExternal && isWindowPass(this.app.configDir, pass);
    return this.router(msg, { secret: this.secret(), isWindow });
  }

  close() {
    clearInterval(this.timer);
    for (const [code, one] of this.open) this.drop(code, one);
  }
}

/** The developer copy never works on notes that are in a list, because it has no door that asks who may read them. */
function createDevHandler(app, options) {
  const root = options.scope?.vaultRoot || options.vaultRoot;
  const refuse = () => {
    throw new Refusal(
      'forbidden',
      'These notes belong to a workspace. Start the developer copy on a folder of its own.',
    );
  };
  if (root && isInList(app, root)) refuse();
  const made = createStudioMcpHandler(options);
  const db = made.coordinator?.researchDb;
  if (db?.isOpen() && db.meta()[CODE_KEY]) {
    made.close();
    refuse();
  }
  return made;
}

/** What the plugin starts. `app` says where the list is, for the tests. */
export function createPluginHandler({ app = appPlaces(), ...options } = {}) {
  // The developer copy has its own folder for everything, and no list.
  if (options.devMode || options.scope?.devMode) return createDevHandler(app, options);
  let door = null;
  let timer = null;
  let plain = null;
  let hello = null;
  let running = 0;
  const closePlain = () => {
    if (running > 0) return;
    plain?.close();
    plain = null;
  };
  /** Asked for each message, because the web app can make the list while the plugin runs. It never goes back. */
  const current = () => {
    if (door) return door;
    // What is left of a list is as good as a list here: the door then says that it needs repair.
    if (!hasListOrTraces(app)) {
      plain ??= createStudioMcpHandler(options);
      const db = plain.coordinator?.researchDb;
      // Notes that were in a list need it. Without it nobody knows who may read them.
      if (!db?.isOpen() || !db.meta()[CODE_KEY]) return plain;
    }
    clearInterval(timer);
    door = new PluginDoor(app, options);
    door.hello = hello;
    closePlain();
    // It may have been given more than the first workspace before the plugin noticed the list.
    if (hello) options.onToolsChanged?.();
    return door;
  };
  // An assistant that is waiting for the user sends nothing, and still has to hear that its tools changed.
  const lookForList = () => {
    try {
      if (isThere(listPath(app.configDir))) current();
    } catch {
      // The next message gets the answer.
    }
  };
  // First, because a start that fails must leave nothing running.
  current();
  if (!door) {
    timer = setInterval(lookForList, options.lookEveryMs ?? LOOK_EVERY_MS);
    timer.unref();
  }
  return {
    async handleRequest(msg) {
      if (msg?.method === 'initialize') hello = msg;
      const now = current();
      if (now === door) return door.handleRequest(msg);
      running += 1;
      try {
        return await now.handleRequest(msg);
      } finally {
        running -= 1;
        if (door) closePlain();
      }
    },
    close() {
      clearInterval(timer);
      door?.close();
      plain?.close();
    },
  };
}
