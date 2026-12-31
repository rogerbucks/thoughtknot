#!/usr/bin/env node
// Standalone Watchers CLI, overlap-safe background scheduler, HTTP route handler, and macOS LaunchAgent generator.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './app-settings.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { refreshDueFeeds } from './feed-refresh.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { noteJobFailure, openJobLog } from './job-problems.mjs';
import { OmlxClient } from './omlx-client.mjs';
import { Refusal, isPlainObject, tierForZone } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { openCommandStore } from './command-store.mjs';
import { placeOfJob } from './space-jobs.mjs';
import { appPlaces } from './space-keys.mjs';
import { WATCHER_TEMPLATES, isWatcherDue } from './watcher-config.mjs';
import { listWatchers, runWatcher, saveWatcher } from './watcher-engine.mjs';
import { recordWatcherFailure } from './watcher-failure.mjs';
import { parseWatcherCliArgs, printReport } from './watcher-args.mjs';
import { buildLaunchdPlist } from './watcher-launchd.mjs';

export { buildLaunchdPlist };

export async function runDueWatchers(
  store,
  {
    zone = 'research',
    watcherId = null,
    force = false,
    nowIso = new Date().toISOString(),
    fetchImpl = globalThis.fetch,
    omlxClient = null,
    settingsStore = null,
    extraAssets = [],
    problems = null,
  } = {},
) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  const nowMs = Date.parse(nowIso) || Date.now();
  const all = listWatchers(store, zone);
  const targets = watcherId
    ? all.filter((w) => w.id === watcherId)
    : all.filter((w) => (force ? Boolean(w.enabled) : isWatcherDue(w, nowMs)));

  const results = [];
  let errors = 0;
  for (const w of targets) {
    try {
      const res = await runWatcher(store, {
        zone,
        watcherId: w.id,
        fetchImpl,
        omlxClient,
        settingsStore,
        extraAssets,
        nowIso,
      });
      results.push(res);
    } catch (err) {
      errors += 1;
      const msg = err instanceof Error ? err.message : String(err);
      recordWatcherFailure(store, { zone, watcher: w, nowIso, err, problems });
      results.push({ watcher_id: w.id, status: 'error', error: msg });
    }
  }
  return {
    zone,
    run_at: nowIso,
    total_watchers: all.length,
    due_count: targets.length,
    ran: results.length,
    errors,
    results,
  };
}

export function startWatcherScheduler({
  store,
  zone = 'research',
  pollMs = 60_000,
  omlxClient = null,
  settingsStore = null,
  fetchImpl = globalThis.fetch,
  onTick = null,
  onEnd = null,
  onError = null,
  alertAfterFailures = 3,
  unrefTimer = false,
  isOn = () => true,
  logger = console,
  problems = null,
}) {
  let busy = false;
  let stopped = false;
  let consecutiveFailures = 0;
  let lastError = null;
  let lastRunAt = null;
  const threshold = Math.max(1, Math.floor(Number(alertAfterFailures) || 3));
  const recordFailure = (err) => {
    consecutiveFailures += 1;
    lastError = err instanceof Error ? err.message : String(err);
    logger.error(`[watcher-daemon] tick failed (${consecutiveFailures} consecutive): ${lastError}`);
    if (consecutiveFailures >= threshold) {
      logger.error(
        `[watcher-daemon] ALERT: watcher scheduler failed ${consecutiveFailures} consecutive times (last: ${lastError}).`,
      );
    }
    problems?.record('running the watchers', err);
    if (typeof onError === 'function') onError(err, { consecutiveFailures, lastError });
  };
  const tick = async () => {
    if (busy || stopped) return null;
    busy = true;
    try {
      const ran = isOn() && (await runDueWatchers(store, { zone, fetchImpl, omlxClient, settingsStore, problems }));
      const out = ran || null;
      consecutiveFailures = 0;
      lastError = null;
      lastRunAt = out?.run_at || new Date().toISOString();
      if (typeof onTick === 'function') onTick(out);
      return out;
    } catch (err) {
      recordFailure(err);
      return null;
    } finally {
      await onEnd?.().catch((err) => problems?.record('running the watchers', err));
      busy = false;
    }
  };
  const timer = setInterval(
    () => {
      tick().catch((err) => {
        recordFailure(err);
      });
    },
    Math.max(1000, Number(pollMs) || 60_000),
  );
  if (unrefTimer && typeof timer.unref === 'function') timer.unref();
  return {
    tick,
    timer,
    status() {
      return { busy, stopped, consecutiveFailures, lastError, lastRunAt };
    },
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}

export async function handleWatcherRoutes({
  req,
  res,
  method,
  pathname,
  store,
  omlx,
  appSettings,
  fetchImpl,
  problems,
}) {
  const listMatch = /^\/api\/zones\/(research|private)\/watchers$/.exec(pathname);
  if (method === 'GET' && listMatch) {
    const zone = listMatch[1];
    sendJson(res, 200, { zone, watchers: listWatchers(store, zone), templates: WATCHER_TEMPLATES });
    return true;
  }
  const runDueMatch = /^\/api\/zones\/(research|private)\/watchers\/run-due$/.exec(pathname);
  if (method === 'POST' && runDueMatch) {
    const body = await readJsonBody(req);
    const out = await runDueWatchers(store, {
      zone: runDueMatch[1],
      force: Boolean(body?.force),
      omlxClient: omlx,
      settingsStore: appSettings,
      fetchImpl: fetchImpl || globalThis.fetch,
      problems,
    });
    sendJson(res, 200, out);
    return true;
  }
  const runOneMatch = /^\/api\/zones\/(research|private)\/watchers\/([^/]+)\/run$/.exec(pathname);
  if (method === 'POST' && runOneMatch) {
    const out = await runWatcher(store, {
      zone: runOneMatch[1],
      watcherId: decodeURIComponent(runOneMatch[2]),
      omlxClient: omlx,
      settingsStore: appSettings,
      fetchImpl: fetchImpl || globalThis.fetch,
    });
    sendJson(res, 200, out);
    return true;
  }
  const putOneMatch = /^\/api\/zones\/(research|private)\/watchers\/([^/]+)$/.exec(pathname);
  if (method === 'PUT' && putOneMatch) {
    const body = await readJsonBody(req);
    if (!isPlainObject(body)) throw new Refusal('schema', 'Watcher body must be a JSON object.');
    const saved = saveWatcher(store, {
      zone: putOneMatch[1],
      watcher: { ...body, id: decodeURIComponent(putOneMatch[2]) },
      source: 'http_watcher_config',
    });
    sendJson(res, 200, { zone: putOneMatch[1], watcher: saved });
    return true;
  }
  return false;
}

const sayOthers = (others = []) => {
  if (!others.length) return '';
  const failed = others.filter((one) => one.errors).map(({ code }) => code);
  const ran = others.reduce((sum, one) => sum + one.ran, 0);
  const waiting = others.filter((one) => one.skipped).length;
  const skipped = waiting ? ` ${waiting} of them had to be left out.` : '';
  return ` Ran ${ran} in ${others.length} other workspace(s).${skipped}${failed.length ? ` With errors: ${failed.join(', ')}.` : ''}`;
};

/** The other workspaces, each with its own watchers and mail settings (#3553). */
const runOthers = (place, { force = false } = {}, { settingsStore, problems, omlxClient }) =>
  place.inOthers({ appSettings: settingsStore, problems }, ({ store, settingsStore: own }) =>
    runDueWatchers(store, { force, omlxClient, settingsStore: own, problems }),
  );

async function runAsDaemon(opts, vaultRoot, place, given) {
  const { store, coordinator } = openCommandStore({ vaultRoot, zone: opts.zone, ownerRole: 'watcher' });
  const { problems } = given;
  place.check(coordinator?.researchDb);
  const sched = startWatcherScheduler({
    ...given,
    store,
    pollMs: opts.pollSeconds * 1000,
    isOn: place.isFirstOn,
    onTick: (out) => {
      if (out) refreshDueFeeds(store, { problems }).catch((err) => console.error(`[lists] ${err.message}`));
    },
    // Also when the first one failed. The next look waits until these are done.
    onEnd: async () => {
      if (opts.zone === 'research') await runOthers(place, {}, given);
    },
  });
  await sched.tick();
  const stop = () => {
    sched.stop();
    store.lockPrivate();
    coordinator?.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return 0;
}

async function runFirst(opts, vaultRoot, place, given) {
  const release = place.hold();
  let coordinator = null;
  try {
    // Asked again now that it is held.
    if (!place.isFirstOn()) return null;
    const opened = openCommandStore({ vaultRoot, zone: opts.zone, ownerRole: 'watcher' });
    coordinator = opened.coordinator;
    place.check(coordinator?.researchDb);
    const out = await runDueWatchers(opened.store, { ...given, watcherId: opts.watcherId, force: opts.force });
    // One watcher run by hand should not also start a large download.
    if (!opts.watcherId) out.lists = await refreshDueFeeds(opened.store, { problems: given.problems });
    return out;
  } finally {
    coordinator?.close();
    release();
  }
}

async function runOnce(opts, vaultRoot, place, given) {
  let failure = null;
  let first = null;
  try {
    first = place.isFirstOn() ? await runFirst(opts, vaultRoot, place, given) : null;
  } catch (err) {
    failure = err;
  }
  const out = first ?? { zone: opts.zone, total_watchers: 0, ran: 0, errors: 0, results: [] };
  // What is wrong in the first one stops nobody else.
  const others = opts.watcherId || opts.zone !== 'research' ? [] : await runOthers(place, opts, given);
  if (failure) throw failure;
  if (!others.length) return out;
  return { ...out, errors: out.errors + others.reduce((sum, one) => sum + one.errors, 0), others };
}

export async function runWatcherCli(argv) {
  const opts = parseWatcherCliArgs(argv);
  if (opts.help) {
    console.log(
      'Usage: node src/watcher-daemon.mjs [--once | --daemon] [--watcher <id> --force] [--launchd-plist] [--vault <dir>] [--zone research|private] [--poll-seconds 60] [--json]',
    );
    return 0;
  }
  const settingsStore = new AppSettingsStore({ configDir: opts.configDir });
  const cfg = settingsStore.getSettings();
  const problems = openJobLog('watchers', opts.configDir);
  const vaultRoot = opts.vault || cfg.resolvedVaultRoot || resolveDefaultVaultRoot();
  try {
    assertCliSetupReady({ vaultRoot, configDir: settingsStore.configDir });
  } catch (err) {
    if (opts.once) problems.record('running the watchers', err);
    console.error(err.message);
    return 2;
  }
  if (opts.launchdPlist) {
    console.log(buildLaunchdPlist({ vaultRoot, configDir: opts.configDir, intervalSeconds: opts.intervalSeconds }));
    return 0;
  }
  const place = placeOfJob(appPlaces({ configDir: opts.configDir }), vaultRoot);
  const omlx = new OmlxClient({ baseUrl: cfg.omlxUrl || undefined });
  const given = { zone: opts.zone, omlxClient: omlx, settingsStore, problems };
  if (opts.daemon) return runAsDaemon(opts, vaultRoot, place, given);
  const out = await runOnce(opts, vaultRoot, place, given);
  if (opts.json) {
    console.log(JSON.stringify(out, null, 2));
  } else if (!opts.quiet) {
    const status = out.errors > 0 ? 'WARN' : 'OK';
    const nextSteps =
      out.errors > 0
        ? 'Inspect the failing watcher error in ThoughtKnot Watchers tab before re-enabling.'
        : 'Review newly captured sources/ and analysis artefacts in ThoughtKnot.';
    printReport({
      status,
      exitCode: out.errors > 0 ? 1 : 0,
      summary: `Ran ${out.ran}/${out.total_watchers} watcher(s) in ${out.zone} (errors: ${out.errors}).${sayOthers(out.others)}`,
      nextSteps,
    });
  }
  return out.errors > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runWatcherCli(process.argv.slice(2))
    .then((code) => {
      if (code) process.exit(code);
    })
    .catch((err) => {
      noteJobFailure('watchers', 'running the watchers', err);
      const msg = err instanceof Error ? err.message : String(err);
      console.error(msg);
      printReport({
        status: 'FAIL',
        exitCode: 1,
        summary: msg,
        nextSteps: 'Check vault path, watcher configuration, and feed allowlist.',
      });
      process.exit(1);
    });
}
