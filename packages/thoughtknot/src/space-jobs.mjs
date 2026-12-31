// What runs by itself in the workspaces beside the first one (#3553): their watchers in the watcher job, and their
// reminders while the web app runs. Each workspace is opened by itself, with its own settings, and closed again. One that is
// archived, shut for a restore or not updated yet is left alone.
import fs from 'node:fs';
import { createNotices } from './reminder-notices.mjs';
import { Refusal } from './schema.mjs';
import { CODE_KEY, needsRepair, spacePaths } from './space-files.mjs';
import { listFor, rootOf } from './space-list.mjs';
import { holdSpace } from './space-locks.mjs';
import { settingsOfSpace } from './space-settings.mjs';
import { openSpace } from './spaces.mjs';
import { StudioSqliteCoordinator } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';

/** Why a workspace was left alone, when that is no fault. Null for a fault. */
function whyLeftAlone(err) {
  if (err?.code === 'precondition') return 'it has to be opened in the browser first';
  return err?.code === 'unavailable' ? 'something else is using it' : null;
}

/** Runs `job` with the research notes of one workspace. Its private notes stay locked. */
async function inSpace(app, code, appSettings, job) {
  const space = openSpace({ ...app, code });
  let store = null;
  try {
    const coordinator = new StudioSqliteCoordinator({
      vaultRoot: space.root,
      keyProvider: { openDb: () => space.db },
    });
    store = new SqliteVaultStore(space.root, { coordinator, disablePrivate: true });
    return await job({ store, settingsStore: settingsOfSpace(appSettings, app, code) });
  } finally {
    store?.close();
    space.close();
  }
}

/**
 * For a job that has the folder of the first workspace. `isFirstOn` is false when that one is archived or shut. `hold`
 * keeps a restore away from it until the function that it returns is called.
 */
export function placeOfJob(app, firstRoot) {
  const first = () => listFor(app, firstRoot)?.spaces.find((entry) => entry.first) ?? null;
  return {
    isFirstOn: () => (first()?.state ?? 'ready') === 'ready',
    hold() {
      const entry = first();
      return entry ? holdSpace(app.configDir, entry.code) : () => {};
    },
    /** Notes that were in a list need it. Without it nobody knows whether they are archived. */
    check(db) {
      if (db?.isOpen() && db.meta()[CODE_KEY] && !first()) {
        throw needsRepair('list', 'The list of workspaces is missing.');
      }
    },
    async inOthers(options, run) {
      const list = listFor(app, firstRoot);
      return list ? runInOthers(app, list, options, run) : [];
    },
  };
}

/**
 * Runs what is due in every workspace but the first one. `run` gets the parts of one, and answers as runDueWatchers does. One that fails doesn't stop the others.
 * The answers have codes and no names, because a name can be private.
 */
async function runInOthers(app, list, { appSettings, problems = null }, run) {
  const results = [];
  for (const { code, first, state, holds } of list.spaces) {
    if (first || state !== 'ready' || !holds.includes('research')) continue;
    try {
      const { ran, errors, total_watchers: total } = await inSpace(app, code, appSettings, run);
      results.push({ code, ran, errors, total });
    } catch (err) {
      const skipped = whyLeftAlone(err);
      if (!skipped) problems?.record('running the watchers of a workspace', err);
      results.push({
        code,
        ran: 0,
        errors: skipped ? 0 : 1,
        total: 0,
        // It goes to a log file, so it says no more than the app would.
        ...(skipped ? { skipped } : { error: err instanceof Refusal ? err.message : 'It stopped with a fault.' }),
      });
    }
  }
  return results;
}

/** Opening one takes a moment, and the web app does nothing else meanwhile. */
const MOST_OPENED = 5;
const TRY_AGAIN_MS = 5 * 60 * 1000;

const markOf = (file) => {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.size}:${stat.mtimeNs}` : '';
};

/**
 * The reminders of every workspace but the first one, while the web app runs. `openParts` gives the parts of one that is
 * open now. A closed one is only opened again when its notes changed or its next reminder is due.
 */
export class SpaceReminders {
  constructor(app, { openParts, problems = null, options = {} }) {
    this.problems = problems;
    this.app = app;
    this.openParts = openParts;
    this.options = { ...options, hidesWords: true };
    this.seen = new Map();
  }

  _noticesOf(code) {
    let one = this.seen.get(code);
    if (!one) {
      // It stays when the workspace closes, because the times of its private reminders are only known from an unlock.
      const databases = { researchDb: null, privateDb: null };
      one = { databases, check: createNotices(databases, this.options), mark: '', nextAt: 0, notBefore: 0 };
      this.seen.set(code, one);
    }
    return one;
  }

  _run(one, { researchDb, privateDb = null }, now) {
    Object.assign(one.databases, { researchDb, privateDb });
    try {
      one.check(now);
      one.nextAt = one.check.nextAt(now);
    } finally {
      Object.assign(one.databases, { researchDb: null, privateDb: null });
    }
  }

  check(list, now = Date.now()) {
    let opened = 0;
    for (const entry of list.spaces) {
      const { code } = entry;
      if (entry.first || entry.state !== 'ready') continue;
      const one = this._noticesOf(code);
      try {
        const parts = this.openParts(code);
        if (parts) {
          this._run(one, parts.coordinator, now);
          continue;
        }
        if (now < one.notBefore || opened >= MOST_OPENED) continue;
        const { research } = spacePaths(rootOf(entry, this.app.spacesRoot));
        const mark = `${markOf(research)} ${markOf(`${research}-wal`)}`;
        if (one.mark === mark && now < one.nextAt) continue;
        opened += 1;
        const space = openSpace({ ...this.app, code });
        try {
          this._run(one, { researchDb: space.db }, now);
        } finally {
          space.close();
        }
        one.mark = `${markOf(research)} ${markOf(`${research}-wal`)}`;
      } catch (err) {
        // Busy, not updated yet or up for repair: the screen says so. Whatever it is, the others still get their turn.
        one.notBefore = now + TRY_AGAIN_MS;
        if (!(err instanceof Refusal)) this.problems?.record('looking for reminders in a workspace', err);
      }
    }
  }
}
