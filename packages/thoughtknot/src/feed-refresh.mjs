#!/usr/bin/env node
// Keeps the linked public lists up to date (#3342). A list is only fetched once a person has turned it on in the app.
// The first download is large, so the app starts this file as its own program and stays free to use meanwhile.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CVE_SOURCE, refreshCveFeed } from './cve-feed.mjs';
import { isFeedFileDamaged, withFeedFile } from './feed-file.mjs';
import { archiveUnusedKevReferences } from './feed-references.mjs';
import { countFeedRecords, getFeedState, holdFeed, releaseFeed, setFeedState } from './feed-store.mjs';
import { KEV_SOURCE, refreshKevFeed } from './kev-feed.mjs';
import { Refusal } from './schema.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';

const HOUR_MS = 3_600_000;
const RETRY_MS = HOUR_MS;
/** After this long without success, an update may need the whole list again, so it is tried less often. */
const LONG_OUTAGE_MS = 7 * 24 * HOUR_MS;
const CHECK_MS = 10 * 60_000;
/** How long a queued refresh may wait before the app says that it did not start. */
const START_LIMIT_MS = 3 * 60_000;

/** Every list the app knows. A new source is one more entry here. */
export const FEEDS = Object.freeze([
  {
    source: KEV_SOURCE,
    label: 'Known exploited (CISA KEV)',
    everyMs: 24 * HOUR_MS,
    refresh: async (db, opts) => refreshKevFeed(db, opts),
  },
  { source: CVE_SOURCE, label: 'All CVEs', everyMs: 24 * HOUR_MS, refresh: refreshCveFeed },
]);

function isDue(state, feed, nowMs) {
  if (!state.enabled) return false;
  const okAt = Date.parse(state.last_ok_at) || 0;
  const triedAt = Date.parse(state.last_try_at) || 0;
  if (state.status === 'queued') return true;
  // The first download is large. If it failed, a person decides whether to try again.
  if (!okAt) return false;
  const retryMs = nowMs - okAt > LONG_OUTAGE_MS ? feed.everyMs : RETRY_MS;
  return nowMs - okAt >= feed.everyMs && nowMs - triedAt >= retryMs;
}

async function refreshOne(db, feed, { fetchImpl, now, problems }) {
  if (!holdFeed(db, feed.source, { nowMs: now() })) return { source: feed.source, status: 'busy' };
  const startedIso = new Date(now()).toISOString();
  setFeedState(db, feed.source, { status: 'running', progress: 'Starting', error: '', last_try_at: startedIso });
  try {
    const counts = await feed.refresh(db, {
      fetchImpl,
      nowIso: startedIso,
      onProgress: (progress) => {
        setFeedState(db, feed.source, { progress });
        holdFeed(db, feed.source, { nowMs: now(), renew: true });
      },
    });
    setFeedState(db, feed.source, { status: 'ok', progress: '', last_ok_at: new Date(now()).toISOString() });
    return { source: feed.source, status: 'ok', counts };
  } catch (err) {
    if (isFeedFileDamaged(err)) throw err;
    problems?.record('updating a public list', err);
    const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    setFeedState(db, feed.source, { status: 'error', progress: '', error });
    return { source: feed.source, status: 'error', error };
  } finally {
    releaseFeed(db, feed.source);
  }
}

/** Refreshes each list that is turned on and due. One list that fails does not stop the others. */
export async function refreshDueFeeds(
  store,
  { fetchImpl = globalThis.fetch, now = Date.now, feeds = FEEDS, problems = null } = {},
) {
  const results = await withFeedFile(store, async (db) => {
    const done = [];
    if (!db || db.readonly) return done;
    for (const feed of feeds) {
      if (isDue(getFeedState(db, feed.source), feed, now()))
        done.push(await refreshOne(db, feed, { fetchImpl, now, problems }));
    }
    return done;
  });
  // The list now holds what the old alerts said, so the ones nothing uses can leave References.
  const kev = results.find((r) => r.source === KEV_SOURCE && r.status === 'ok');
  if (kev) kev.archived = archiveUnusedKevReferences(store);
  return results;
}

/** Turns every list on and marks it to be fetched at the next chance. */
export function queueFeeds(store, { feeds = FEEDS } = {}) {
  return withFeedFile(
    store,
    (db) => {
      if (!db || db.readonly)
        throw new Refusal('precondition', 'Lists need an encrypted research vault you can write to.');
      for (const { source } of feeds) {
        const busy = getFeedState(db, source).lease_until > new Date().toISOString();
        setFeedState(db, source, {
          enabled: true,
          ...(busy ? {} : { status: 'queued', progress: 'Waiting to start', last_try_at: new Date().toISOString() }),
        });
      }
    },
    { create: true },
  );
}

export function describeFeeds(store, { feeds = FEEDS } = {}) {
  return withFeedFile(store, (db) => {
    const anyRunning = db && feeds.some((f) => getFeedState(db, f.source).lease_until > new Date().toISOString());
    return feeds.map(({ source, label }) => {
      if (!db)
        return { source, label, enabled: false, status: 'idle', progress: '', error: '', last_ok_at: '', count: 0 };
      const state = getFeedState(db, source);
      const { enabled, status, progress, last_ok_at: lastOkAt } = state;
      // A program that stopped half-way leaves "running" behind. Its hold has run out, so do not claim it still runs.
      const stopped = status === 'running' && state.lease_until < new Date().toISOString();
      const waited = Date.now() - Date.parse(state.last_try_at || 0);
      const neverStarted = status === 'queued' && !anyRunning && waited > START_LIMIT_MS;
      const error = stopped
        ? 'It stopped before it finished.'
        : neverStarted
          ? 'It has not started yet. Try again, or restart ThoughtKnot.'
          : state.error;
      return {
        source,
        label,
        enabled,
        status: stopped || neverStarted ? 'error' : status,
        progress: stopped || neverStarted ? '' : progress,
        error,
        last_ok_at: lastOkAt,
        count: countFeedRecords(db, source),
      };
    });
  });
}

/** Starts this file as its own program, so a long download never holds up the app. */
export function startFeedRefresh(vaultRoot, { spawnImpl = spawn } = {}) {
  const child = spawnImpl(process.execPath, [fileURLToPath(import.meta.url), '--vault', path.resolve(vaultRoot)], {
    detached: true,
    stdio: 'ignore',
  });
  child.on?.('error', () => {});
  child.unref?.();
}

const lastStarts = new Map();

/** For a running app: starts a refresh as its own program when a list needs one. */
export function startRefreshWhenDue(store, { start = startFeedRefresh, now = Date.now, feeds = FEEDS } = {}) {
  const due = withFeedFile(store, (db) => {
    if (!db || db.readonly) return false;
    const nowIso = new Date(now()).toISOString();
    return feeds.some((feed) => {
      const state = getFeedState(db, feed.source);
      // The button that queued it also started a program, so give that one time to begin.
      const justQueued = state.status === 'queued' && now() - Date.parse(state.last_try_at || 0) < 60_000;
      return !justQueued && !(state.lease_until > nowIso) && isDue(state, feed, now());
    });
  });
  if (!due) return false;
  const { vaultRoot } = store.coordinator;
  if (now() - (lastStarts.get(vaultRoot) || 0) < CHECK_MS / 2) return false;
  lastStarts.set(vaultRoot, now());
  start(vaultRoot);
  return true;
}

/** Checks now and then while a server runs. Returns a function that stops it. */
export function keepFeedsFresh(store, { everyMs = CHECK_MS, isOn = () => true, ...opts } = {}) {
  const timer = setInterval(() => {
    try {
      if (isOn()) startRefreshWhenDue(store, opts);
    } catch (err) {
      console.error(`[lists] ${err.message}`);
    }
  }, everyMs);
  timer.unref();
  return () => clearInterval(timer);
}

async function main(argv) {
  const at = argv.indexOf('--vault');
  const vaultRoot = at >= 0 ? argv[at + 1] : '';
  if (!vaultRoot || !hasLocalResearchSqlite(vaultRoot)) {
    console.error('Usage: node src/feed-refresh.mjs --vault <folder that holds research.sqlite>');
    return 2;
  }
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'feeds', disableMission: true });
  try {
    const results = await refreshDueFeeds(new SqliteVaultStore(vaultRoot, { coordinator, disablePrivate: true }));
    console.log(JSON.stringify(results));
    return results.some((r) => r.status === 'error') ? 1 : 0;
  } finally {
    coordinator.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
