// The open workspaces of the web app (#3553, docs/design/workspaces.md, "The wall"). Each is one bundle
// (space-bundle.mjs), and the code in the address picks it.
import fs from 'node:fs';
import { Refusal } from './schema.mjs';
import { endAll, inTurn, makeBundle } from './space-bundle.mjs';
import { assertWhole, checkSpace, updateSpace } from './space-care.mjs';
import { CODE_KEY, isSpaceCode, needsRepair } from './space-files.mjs';
import { SpaceReminders } from './space-jobs.mjs';
import { SpaceListReader } from './space-list-reader.mjs';
import { changeSpaceState, checkListNumber, findSpace, listPath, settleSpaceStates } from './space-list.mjs';
import { holdSpace, tryHold } from './space-locks.mjs';
import { clearHalfMadeSpaces, removeUnfinishedSpace } from './space-half-made.mjs';
import { faultOf } from './space-mend.mjs';
import { SaveFirst } from './space-save-first.mjs';
import { adoptFirstSpace, openSpace } from './spaces.mjs';

const CLOSE_AFTER_MS = 10 * 60 * 1000;
const LOOK_EVERY_MS = 1000;
const START_AGAIN_MS = 10_000;
/** Longer than any job waits for the others, so one that is only waiting is never taken for one that stopped. */
const SETTLE_AFTER_MS = 2 * 60 * 1000;

const noSpace = () => new Refusal('not_found', 'There is no workspace at this address.');

/** Opens, keeps and closes the bundles. `first` is what the server already has open for today's notes. */
export class SpaceBundles {
  constructor({ app, first, shared, closeAfterMs = CLOSE_AFTER_MS, lookEveryMs = LOOK_EVERY_MS }) {
    this.onFault = (err) => shared.problems?.record('looking after a workspace', err);
    this.app = { ...app, db: first.coordinator.researchDb, onFault: this.onFault };
    this.first = first;
    this.shared = { ...shared, app, configDir: app.configDir, lockOthers: (store) => this.lockOthers(store) };
    this.closeAfterMs = closeAfterMs;
    this.open = new Map();
    this.updates = new Map();
    this.isFirstShut = false;
    /** Since when each one says that something needs it alone. */
    this.busySince = new Map();
    this.reader = new SpaceListReader(this.app, (list) => checkListNumber(list, this.app.db, { mayNote: true }));
    this.reminders = new SpaceReminders(this.app, {
      openParts: (code) => this.open.get(code)?.parts,
      problems: shared.problems,
    });
    this.saveFirst = new SaveFirst(() => this._allParts().filter(({ store }) => store.keyRing?.isUnlocked()));
    this._tryStart();
    this._timer = setInterval(() => this._lookSafely(), lookEveryMs);
    this._timer.unref();
  }

  /** With a problem the app still starts. Every request for notes then says what is wrong. */
  _tryStart() {
    this.fault = null;
    this._triedAt = Date.now();
    try {
      this._start();
    } catch (err) {
      const isKnown = err instanceof Refusal;
      if (!isKnown) this.shared.problems?.record('starting the workspaces', err);
      this.fault = isKnown
        ? err
        : new Refusal('unavailable', 'The workspaces could not be opened. Try again in a moment.');
    }
    this._listMark = this._markOfList();
  }

  /** After the user mended the list or put the app key back. */
  startAgain() {
    for (const [code, bundle] of this.open) this._drop(code, bundle);
    this._releaseFirst?.();
    this._releaseFirst = null;
    this.reader.seen = null;
    this._tryStart();
  }

  /** Is another one when the list was put back or mended. */
  _markOfList() {
    const stat = fs.statSync(listPath(this.app.configDir), { bigint: true, throwIfNoEntry: false });
    return stat ? `${stat.ino}:${stat.size}:${stat.mtimeNs}` : '';
  }

  _start() {
    const { app, first } = this;
    adoptFirstSpace({ ...app, vaultRoot: first.vaultRoot, db: first.coordinator.researchDb });
    clearHalfMadeSpaces(app, { onFault: this.onFault });
    settleSpaceStates(app, { onFault: this.onFault });
    this.firstCode = this.list().spaces.find((s) => s.first).code;
    this._releaseFirst = holdSpace(app.configDir, this.firstCode);
  }

  /** The list as it is now. */
  list() {
    return this.reader.read();
  }

  /**
   * Runs one request in its workspace. Whether the user may have it is checked before anything is opened. Only the
   * signed-in browser `mayUpdate` one with an older format.
   */
  async run(code, fn, { mayUpdate = false } = {}) {
    if (this.fault) throw this.fault;
    if (!isSpaceCode(code)) throw noSpace();
    if (mayUpdate) await this.updates.get(code);
    let entry = this._ready(code);
    if (entry.first) return fn(this.first, entry);
    let bundle;
    try {
      bundle = this._bundleOf(entry);
    } catch (err) {
      if (!mayUpdate || err?.code !== 'precondition') throw err;
      await this._update(code);
      entry = this._ready(code);
      bundle = this._bundleOf(entry);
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

  _ready(code) {
    const entry = findSpace(this.list(), code);
    if (entry.state !== 'ready') throw new Refusal('unavailable', "This workspace can't be opened now.");
    return entry;
  }

  _bundleOf(entry) {
    const { code } = entry;
    const open = this.open.get(code);
    if (open && open.restores === entry.restores) return open;
    if (open) this._drop(code, open);
    const space = openSpace({ ...this.app, code, mayNote: true });
    try {
      const bundle = makeBundle(space, this.shared);
      this.open.set(code, bundle);
      return bundle;
    } catch (err) {
      space.close();
      throw err;
    }
  }

  /** Several requests of one page wait for the same update. */
  _update(code) {
    const running = this.updates.get(code);
    if (running) return running;
    const update = updateSpace(this.app, code).finally(() => this.updates.delete(code));
    this.updates.set(code, update);
    return update;
  }

  /** Whether the first workspace is in use, so not archived or shut. */
  isFirstOn() {
    try {
      return !this.fault && findSpace(this.list(), this.firstCode).state === 'ready';
    } catch (err) {
      // It is asked by jobs that run by themselves. What is wrong with the list is said where the user is.
      if (err instanceof Refusal) return false;
      throw err;
    }
  }

  /** Tells the user on this Mac what is due in the other workspaces. */
  remind() {
    if (faultOf(this) === null) this.reminders.check(this.list());
  }

  /** Private notes with the code of another workspace came here by a mixed-up copy. Those from before have no code. */
  checkFirstPrivate() {
    const code = this.first.coordinator.privateDb.meta()[CODE_KEY];
    if (code && code !== this.firstCode) {
      throw needsRepair('private', 'These are the private notes of another workspace.');
    }
  }

  _allParts() {
    return [this.first, ...[...this.open.values()].map((bundle) => bundle.parts)];
  }

  /** Whose private notes are open: one at most, except for a moment. */
  openPrivateCodes() {
    const isOpen = ({ store }) => store.keyRing?.isUnlocked();
    const others = [...this.open].filter(([, bundle]) => isOpen(bundle.parts)).map(([code]) => code);
    return isOpen(this.first) ? [this.firstCode, ...others] : others;
  }

  /** Locks the private notes of every workspace but the one with this store. */
  lockOthers(store) {
    for (const { store: other } of this._allParts()) {
      if (other !== store && other.keyRing?.isUnlocked()) other.lockPrivate();
    }
  }

  /** Archived or shut: no window keeps getting its news, and its private notes are locked. */
  _shutFirst(list) {
    const isShut = list?.spaces.find((entry) => entry.first)?.state !== 'ready';
    if (isShut && !this.isFirstShut) {
      endAll(this.first.sseClients);
      if (this.first.store.keyRing?.isUnlocked()) this.first.store.lockPrivate();
    }
    this.isFirstShut = isShut;
  }

  /** Nobody new gets this bundle. A request that is running finishes first. */
  _drop(code, bundle) {
    this.open.delete(code);
    bundle.leaving = true;
    // Whatever fails, the rest is still let go, or nothing could have this workspace alone until the app starts again.
    inTurn(this.onFault, [
      () => bundle.parts.store.lockPrivate(),
      () => endAll(bundle.parts.sseClients),
      () => bundle.running === 0 && bundle.close(),
    ]);
  }

  /** Lets go of what isn't used, and at once of what another program wants to update, restore or archive. */
  look() {
    // What was only busy at the start, or a Keychain that was locked, can be over by now.
    const isPassing = this.fault && this.fault.code !== 'needs_repair';
    const isMended = this.fault && !isPassing && this._markOfList() !== this._listMark;
    if (isMended || (isPassing && Date.now() - this._triedAt >= START_AGAIN_MS)) this._tryStart();
    if (this.fault) return;
    let list = null;
    try {
      list = this.list();
    } catch (err) {
      // Without a good list nothing stays open, and the next request says why. A fault that passes, such as a Keychain that
      // is busy, closes nothing: words that are typed now would be lost. Requests are refused until it is over.
      if (err instanceof Refusal && err.code !== 'needs_repair') return;
    }
    if (list && !this._releaseFirst) this._releaseFirst = tryHold(this.app.configDir, this.firstCode);
    this._shutFirst(list);
    if (list) this._settle(list);
    for (const [code, bundle] of this.open) {
      const entry = list?.spaces.find((s) => s.code === code);
      const { sseClients, store } = bundle.parts;
      const isIdle = bundle.running === 0 && sseClients.size === 0 && !store.keyRing?.isUnlocked();
      const isOld = isIdle && Date.now() - bundle.usedAt >= this.closeAfterMs;
      if (isOld || entry?.state !== 'ready' || entry.restores !== bundle.restores) this._drop(code, bundle);
    }
  }

  /** A program that stopped half way in an update or a restore leaves a workspace shut. After a while it opens again. */
  _settle(list) {
    const now = Date.now();
    const busy = list.spaces.filter(({ state }) => ['updating', 'restoring'].includes(state)).map(({ code }) => code);
    for (const code of this.busySince.keys()) if (!busy.includes(code)) this.busySince.delete(code);
    for (const code of busy) if (!this.busySince.has(code)) this.busySince.set(code, now);
    const isDue = (code) => now - this.busySince.get(code) >= SETTLE_AFTER_MS;
    const due = busy.filter(isDue);
    if (due.length === 0) return;
    // Whether or not it worked, the next try is a while later.
    for (const code of due) this.busySince.delete(code);
    // This server holds the first one itself. No other job can have it meanwhile, so letting go for a moment is safe.
    const isFirstDue = due.includes(this.firstCode);
    if (isFirstDue) {
      this._releaseFirst?.();
      this._releaseFirst = null;
    }
    try {
      settleSpaceStates(this.app, { onFault: this.onFault, isDue: (code) => due.includes(code) });
    } finally {
      // If something has it just now, `look` takes it a moment later.
      if (isFirstDue) this._releaseFirst = tryHold(this.app.configDir, this.firstCode);
    }
  }

  /** Never throws: what went wrong while making it is what the user hears. */
  removeUnfinished(code) {
    try {
      const open = this.open.get(code);
      const db = open?.parts.coordinator.privateDb?.db;
      const isEmpty = Boolean(db) && !db.prepare('SELECT 1 FROM nodes LIMIT 1').get();
      if (open) this._drop(code, open);
      removeUnfinishedSpace(this.app, code, { isEmpty });
    } catch (err) {
      this.onFault(err);
    }
  }

  /** Looks whether one that is up for repair is well again. The first one is open here, so it is looked at as it is. */
  async check(code) {
    if (code !== this.firstCode) return checkSpace(this.app, code);
    assertWhole(this.first.coordinator.researchDb);
    return changeSpaceState(this.app, code, { from: 'repair', to: 'ready' });
  }

  _lookSafely() {
    try {
      this.look();
    } catch (err) {
      this.shared.problems?.record('looking after the workspaces', err);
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
 * In place of the bundles when there is a list of workspaces and the notes of the first one are not open, such as while
 * the Keychain is locked. Without a list to ask, nobody gets any notes.
 */
export class ClosedSpaces {
  fault = new Refusal(
    'unavailable',
    'Your notes could not be opened, so no workspace is. Unlock your Mac and start the app again.',
  );
  run = async () => this.list();
  list() {
    throw this.fault;
  }
  isFirstOn = () => false;
  remind() {}
  lockOthers() {}
  checkFirstPrivate() {}
  endLiveUpdates() {}
  close() {}
}
