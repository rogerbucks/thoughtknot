// Snapshot assembly helpers for the ThoughtKnot MCP App.
import { buildAppSettingsStatus } from './app-settings.mjs';
import { primaryFinanceCurrency } from './language-settings.mjs';
import { getRuntimeInfo } from './mcp-html.mjs';
import { ZONE } from './mcp-tools-schema.mjs';
import { computeMissionDerived } from './mission-derived.mjs';
import { normalizeMissionRecord, redactSqlCipherError } from './sqlcipher-adapter.mjs';
import { deriveCollectionLists } from './type-registry.mjs';
import { WATCHER_TEMPLATES } from './watcher-config.mjs';

async function loadSqlCipherStores(sqlcipherAdapter, appSettings = null) {
  const missionStores = {};
  for (const st of deriveCollectionLists().LIVE_MISSION_STORES) {
    const rows = await sqlcipherAdapter.list({ zone: ZONE, store: st });
    missionStores[st] = rows.map((r) => normalizeMissionRecord(r, st));
  }
  const backupStatus = await sqlcipherAdapter.backupStatus().catch(() => null);
  const { currency: primaryCurrency, fallback: fallbackCurrency } = primaryFinanceCurrency(appSettings);
  const derivedOpts = { primaryCurrency, fallbackCurrency };
  const derived =
    typeof sqlcipherAdapter.derived === 'function'
      ? await sqlcipherAdapter.derived(missionStores, derivedOpts).catch(() => null)
      : computeMissionDerived(missionStores, derivedOpts);
  return { missionStores, backupStatus, derived };
}

async function resolveLiveMissionState(
  sqlcipherAdapter,
  fallbackMissionAdapter,
  sqlcipherConfigured,
  appSettings = null,
) {
  let live = null;
  let sqlcipherError = null;
  if (sqlcipherAdapter) {
    try {
      live = await loadSqlCipherStores(sqlcipherAdapter, appSettings);
    } catch (err) {
      sqlcipherError = redactSqlCipherError(err, sqlcipherAdapter);
    }
  }
  if (!live && fallbackMissionAdapter) {
    try {
      live = await loadSqlCipherStores(fallbackMissionAdapter, appSettings);
      if (live) sqlcipherError = null;
    } catch (err) {
      sqlcipherError = sqlcipherError || redactSqlCipherError(err, fallbackMissionAdapter);
    }
  } else if (!sqlcipherAdapter && sqlcipherConfigured) {
    sqlcipherError = 'SQLCipher is configured but credentials/token could not be loaded.';
  }
  return {
    missionStores: live?.missionStores || {},
    backupStatus: live?.backupStatus || null,
    derived: live?.derived || null,
    sqlcipherConnected: Boolean(live),
    sqlcipherError,
  };
}

export async function collectStudioSnapshot(
  store,
  sqlcipherAdapter,
  appSettings,
  ensureStarterTopic,
  requestedTopic = null,
  fallbackMissionAdapter = null,
  getSetupStatus = null,
  sqlcipherConfigured = false,
  runtime = null,
) {
  const setupStatus = typeof getSetupStatus === 'function' ? getSetupStatus() : { needsSetup: false, issues: [] };
  let topics = store.list(ZONE, 'topics');
  if (topics.length === 0 && !setupStatus.needsSetup) topics = [ensureStarterTopic('workspace-main')];
  const activeTopic =
    requestedTopic && topics.some((t) => t.id === requestedTopic) ? requestedTopic : topics[0]?.id || 'workspace-main';
  const items = store.list(ZONE, 'items');
  const relations = store.list(ZONE, 'relations');
  const boardels = store.list(ZONE, 'boardels');
  const { missionStores, backupStatus, derived, sqlcipherConnected, sqlcipherError } = await resolveLiveMissionState(
    sqlcipherAdapter,
    fallbackMissionAdapter,
    sqlcipherConfigured,
    appSettings,
  );
  const readLocal = !sqlcipherConnected && !sqlcipherConfigured;
  if (!sqlcipherConnected) {
    for (const ls of deriveCollectionLists().LIVE_MISSION_STORES) {
      missionStores[ls] = readLocal ? store.list(ZONE, ls) : [];
    }
  }
  const pick = (n) => (Array.isArray(missionStores[n]) ? missionStores[n] : []);
  const mCols = Object.fromEntries(
    ['goals', 'outcomes', 'objectives', 'now', 'risks', 'issues'].map((c) => [c, pick(c)]),
  );
  const sKeys =
    'questions,sources,comments,feeds,files,decisions,pages,containers,sections,placements,livelists,layouts';
  const sCols = Object.fromEntries(sKeys.split(',').map((c) => [c, store.list(ZONE, c)]));
  const pagePresets = store.list(ZONE, 'page_presets');
  const watchers = store.list(ZONE, 'recipes').filter((r) => r && r.kind === 'watcher');
  const journal =
    typeof store.listRecent === 'function'
      ? store.listRecent(ZONE, 'journal', 60)
      : store
          .list(ZONE, 'journal')
          .slice()
          .sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')))
          .slice(0, 60);
  const appSettingsStatus = buildAppSettingsStatus(appSettings);
  const base = { topics, items, relations, boardels, ...mCols, ...sCols, watchers, journal };
  const skipCounts = new Set(['decisions', 'pages', 'containers', 'sections']);
  const counts = Object.fromEntries(
    Object.entries(base)
      .filter(([k]) => !skipCounts.has(k))
      .map(([k, v]) => [k, v.length]),
  );
  return {
    zone: ZONE,
    activeTopic,
    runtime: runtime || getRuntimeInfo(),
    setupStatus,
    sqlcipherConfigured,
    sqlcipherConnected,
    sqlcipherError,
    backupStatus,
    appSettingsStatus,
    derived,
    missionStores,
    pagePresets,
    watcherTemplates: WATCHER_TEMPLATES,
    ...base,
    counts,
  };
}
