#!/usr/bin/env node
// Standalone Watchers CLI, overlap-safe background scheduler, HTTP route handler, and macOS LaunchAgent generator.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppSettingsStore } from './app-settings.mjs';
import { resolveDefaultVaultRoot } from './mcp-html.mjs';
import { refreshDueFeeds } from './feed-refresh.mjs';
import { assertCliSetupReady } from './setup-repair.mjs';
import { OmlxClient } from './omlx-client.mjs';
import { Refusal, isPlainObject, tierForZone } from './schema.mjs';
import { readJsonBody, sendJson } from './server-static.mjs';
import { StudioSqliteCoordinator, hasLocalResearchSqlite } from './sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from './sqlite-vault-store.mjs';
import { VaultStore } from './vault-store.mjs';
import { WATCHER_TEMPLATES, computeNextRunIso, isWatcherDue } from './watcher-config.mjs';
import { listWatchers, runWatcher, saveWatcher } from './watcher-engine.mjs';

/** Marks a watcher as failed without re-checking its settings, because bad settings may be why it failed. */
function recordWatcherFailure(store, { zone, watcher, nowIso, msg }) {
  const schedule = isPlainObject(watcher.schedule) ? watcher.schedule : {};
  const record = {
    ...watcher,
    schedule: { ...schedule, last_run_at: nowIso, next_run_at: computeNextRunIso(nowIso, schedule) },
    last_status: 'error',
    last_summary: { watcher_id: watcher.id, status: 'error', run_at: nowIso, error: msg.slice(0, 400) },
    rev: (Number(watcher.rev) || 0) + 1,
  };
  try {
    store.save({ zone, collection: 'recipes', id: watcher.id, record, source: 'watcher_run' });
  } catch (err) {
    console.error(`[watcher-daemon] could not record the failure of "${watcher.id}": ${err?.message || err}`);
  }
}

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
      recordWatcherFailure(store, { zone, watcher: w, nowIso, msg });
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
  onError = null,
  alertAfterFailures = 3,
  unrefTimer = false,
  logger = console,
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
    if (typeof onError === 'function') onError(err, { consecutiveFailures, lastError });
  };
  const tick = async () => {
    if (busy || stopped) return null;
    busy = true;
    try {
      const out = await runDueWatchers(store, { zone, fetchImpl, omlxClient, settingsStore });
      consecutiveFailures = 0;
      lastError = null;
      lastRunAt = out?.run_at || new Date().toISOString();
      if (typeof onTick === 'function') onTick(out);
      return out;
    } catch (err) {
      recordFailure(err);
      return null;
    } finally {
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

const escapeXml = (s) => String(s || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function buildLaunchdPlist({
  label = 'com.thoughtknot.watchers',
  nodePath = process.execPath,
  scriptPath = fileURLToPath(import.meta.url),
  vaultRoot = resolveDefaultVaultRoot(),
  configDir = path.join(os.homedir(), '.config', 'thoughtknot'),
  intervalSeconds = 300,
  logPath = path.join(os.homedir(), '.thoughtknot', 'watchers.log'),
} = {}) {
  const secs = Math.max(60, Math.round(Number(intervalSeconds) || 300));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key><string>${escapeXml(label)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    `    <string>${escapeXml(nodePath)}</string>`,
    `    <string>${escapeXml(scriptPath)}</string>`,
    '    <string>--once</string>',
    '    <string>--vault</string>',
    `    <string>${escapeXml(vaultRoot)}</string>`,
    '    <string>--config-dir</string>',
    `    <string>${escapeXml(configDir)}</string>`,
    '    <string>--json</string>',
    '  </array>',
    `  <key>StartInterval</key><integer>${secs}</integer>`,
    '  <key>RunAtLoad</key><false/>',
    `  <key>StandardOutPath</key><string>${escapeXml(logPath)}</string>`,
    `  <key>StandardErrorPath</key><string>${escapeXml(logPath)}</string>`,
    '</dict>',
    '</plist>',
  ].join('\n');
}

export async function handleWatcherRoutes({ req, res, method, pathname, store, omlx, appSettings, fetchImpl }) {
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

function parseWatcherCliArgs(argv) {
  const opts = {
    configDir: path.join(os.homedir(), '.config', 'thoughtknot'),
    vault: '',
    zone: 'research',
    watcherId: null,
    once: false,
    daemon: false,
    force: false,
    pollSeconds: 60,
    launchdPlist: false,
    intervalSeconds: 300,
    json: false,
    quiet: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--config-dir') opts.configDir = argv[++i];
    else if (a === '--vault') opts.vault = argv[++i];
    else if (a === '--zone') opts.zone = argv[++i];
    else if (a === '--watcher') opts.watcherId = argv[++i];
    else if (a === '--once') opts.once = true;
    else if (a === '--daemon') opts.daemon = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--poll-seconds') opts.pollSeconds = Number(argv[++i]);
    else if (a === '--launchd-plist') opts.launchdPlist = true;
    else if (a === '--interval-seconds') opts.intervalSeconds = Number(argv[++i]);
    else if (a === '--json') opts.json = true;
    else if (a === '--quiet') opts.quiet = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Refusal('schema', `Unknown option: ${a}`);
  }
  return opts;
}

function printReport({ status, exitCode, summary, nextSteps }) {
  console.log('\n=== SCRIPT REPORT ===');
  console.log(`Status: ${status} (exit ${exitCode})`);
  console.log(`Summary: ${summary}`);
  console.log(`Consider next (for Sara): ${nextSteps}`);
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
  const vaultRoot = opts.vault || cfg.resolvedVaultRoot || resolveDefaultVaultRoot();
  try {
    assertCliSetupReady({ vaultRoot, configDir: settingsStore.configDir });
  } catch (err) {
    console.error(err.message);
    return 2;
  }
  if (opts.launchdPlist) {
    console.log(buildLaunchdPlist({ vaultRoot, configDir: opts.configDir, intervalSeconds: opts.intervalSeconds }));
    return 0;
  }
  const coordinator = hasLocalResearchSqlite(vaultRoot)
    ? new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'watcher' })
    : null;
  const store = coordinator?.researchDb
    ? new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 30 * 60 * 1000 })
    : new VaultStore(vaultRoot, { autoLockMs: 30 * 60 * 1000 });
  const omlx = new OmlxClient({ baseUrl: cfg.omlxUrl || undefined });
  if (opts.daemon) {
    const sched = startWatcherScheduler({
      store,
      zone: opts.zone,
      pollMs: opts.pollSeconds * 1000,
      omlxClient: omlx,
      settingsStore,
      onTick: () => refreshDueFeeds(store).catch((err) => console.error(`[lists] ${err.message}`)),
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
  let out;
  try {
    out = await runDueWatchers(store, {
      zone: opts.zone,
      watcherId: opts.watcherId,
      force: opts.force,
      omlxClient: omlx,
      settingsStore,
    });
    // One watcher run by hand should not also start a large download.
    if (!opts.watcherId) out.lists = await refreshDueFeeds(store);
  } finally {
    coordinator?.close();
  }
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
      summary: `Ran ${out.ran}/${out.total_watchers} watcher(s) in ${out.zone} (errors: ${out.errors}).`,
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
