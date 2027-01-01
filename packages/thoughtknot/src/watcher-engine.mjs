// Three-stage ThoughtKnot Watcher Engine:
// Stage 1: Deterministic safe capture into immutable sources/ (Clean-Room gate, zero AI)
// Stage 2: Deterministic applicability & SSVC-style priority triage against ThoughtKnot assets
// Stage 3: Optional local oMLX enrichment (loopback/Tailscale only) + Flow 2A Artefact publish
import { pullFastmailReferences } from './fastmail-intake.mjs';
import { DEFAULT_TIER1_MARKERS, detectTier1Marker } from './fastmail-jmap.mjs';
import { captureReference } from './references.mjs';
import { Refusal, tierForZone } from './schema.mjs';
import { publishWatcherArtefact } from './watcher-artefact.mjs';
import { computeNextRunIso, isPublicAlertFeed, normaliseWatcherRecord } from './watcher-config.mjs';
import { pickCveDeltaItems } from './watcher-cve.mjs';
import { collectAreasOfInterest, collectAssetTermsForRedaction, enrichFindingsWithOmlx } from './watcher-interests.mjs';
import { dispatchWatcherNotifications } from './watcher-notify.mjs';
import { extractCveIds, fetchFeedSafely, inspectUntrustedItem, parseFeedPayload } from './watcher-safety.mjs';
import { canHaveFeedFile } from './feed-file.mjs';
import { restoreReference, wasTidiedAway } from './feed-references.mjs';
import { pickKevItems } from './watcher-kev.mjs';
import { assessItemApplicability } from './watcher-triage.mjs';
import { readingIn } from './who-writes.mjs';
import { computeWorkingExpiryIso } from './working-trust.mjs';

export { assessItemApplicability };

function buildSourceBody(item, watcher) {
  return [
    `Title: ${item.title}`,
    `Watcher: ${watcher.name} (${watcher.id})`,
    `Issuer: ${item.issuer || watcher.source.adapter}`,
    `Published: ${item.published_date || ''}`,
    item.due_date ? `Due Date: ${item.due_date}` : '',
    item.vendor ? `Vendor: ${item.vendor}` : '',
    item.product ? `Product: ${item.product}` : '',
    item.cve_ids?.length ? `CVEs: ${item.cve_ids.join(', ')}` : '',
    item.exploited ? 'Exploited: Yes (known/active)' : '',
    item.source_url ? `Source URL: ${item.source_url}` : '',
    '',
    item.body || item.summary || '',
  ]
    .filter((line) => line !== null && line !== undefined)
    .join('\n')
    .trim();
}

async function captureFastmailStage(store, { zone, watcher, fetchImpl, settingsStore, tier1Markers, nowIso }) {
  const captured = [];
  const duplicates = [];
  const quarantined = [];
  const useWorking = watcher.trust_level === 'working';
  const workingExpiresAt = useWorking ? computeWorkingExpiryIso(nowIso, watcher.working_ttl_days) : null;
  const fm = await pullFastmailReferences(store, {
    zone,
    topic: watcher.topic,
    mailbox: watcher.source.mailbox || 'Security',
    limit: watcher.source.max_items || 25,
    fetchImpl,
    settingsStore,
    tier1Markers,
    screenPromptInjection: true,
  });
  for (const entry of fm.items || []) {
    if (entry.status === 'quarantined') {
      quarantined.push({
        external_id: entry.jmap_id || '',
        title: entry.filename || '',
        code: entry.reason,
        reason: 'Blocked before save by pre-save screening.',
      });
      continue;
    }
    if (entry.status !== 'captured' || !entry.reference_id) {
      if (entry.status === 'duplicate') duplicates.push(entry.reference_id);
      continue;
    }
    const rec = store.get(zone, 'sources', entry.reference_id);
    if (!rec) continue;
    const body = String(rec.note || '');
    const item = {
      external_id: entry.jmap_id || rec.id,
      title: rec.title || rec.name || rec.id,
      summary: body.slice(0, 600),
      body,
      published_date: rec.properties?.reference?.doc_date || new Date().toISOString().slice(0, 10),
      source_url: '',
      issuer: rec.properties?.reference?.from || 'Fastmail',
      vendor: '',
      product: '',
      cve_ids: extractCveIds(`${rec.title || ''} ${body}`),
      exploited: /\b(?:actively exploited|known exploited|zero-day|0-day)\b/i.test(body),
      severity: '',
    };
    const check = inspectUntrustedItem(item);
    if (!check.safe) {
      quarantined.push({ external_id: item.external_id, title: item.title, code: check.code, reason: check.reason });
    } else {
      if (useWorking) {
        store.save({
          zone,
          collection: 'sources',
          id: rec.id,
          record: {
            ...rec,
            trust_status: 'working',
            status: 'working',
            expires_at: workingExpiresAt,
            rev: (rec.rev || 1) + 1,
          },
          source: 'watcher_capture',
        });
      }
      captured.push({ reference_id: rec.id, item: check.item });
    }
  }
  return { captured, duplicates, quarantined, skippedTier1: fm.skipped_tier1 || 0, scanned: fm.scanned || 0 };
}

/** Fetches the feed. KEV and CVE delta go to the public list first, and only the entries worth a Reference come back. */
async function readFeedEntries(store, ctx) {
  const { watcher, fetchImpl } = ctx;
  if (watcher.source.adapter === 'cve_delta') return pickCveDeltaItems(store, ctx);
  if (watcher.source.adapter === 'cisa_kev' && canHaveFeedFile(store)) return pickKevItems(store, ctx);
  const fetched = await fetchFeedSafely({
    url: watcher.source.url,
    allowedHosts: watcher.source.allowed_hosts,
    fetchImpl,
  });
  const parsed = parseFeedPayload({
    adapter: watcher.source.adapter,
    text: fetched.text,
    url: fetched.url,
    maxItems: watcher.source.max_items,
  });
  return { entries: parsed.map((item) => ({ item, tags: null })), duplicates: 0, scanned: parsed.length };
}

async function captureFeedStage(store, ctx) {
  if (ctx.watcher.source.adapter === 'fastmail') return captureFastmailStage(store, ctx);
  const { zone, watcher, tier1Markers, nowIso } = ctx;
  const captured = [];
  const duplicates = [];
  const quarantined = [];
  let skippedTier1 = 0;
  const useWorking = watcher.trust_level === 'working';
  const workingExpiresAt = useWorking ? computeWorkingExpiryIso(nowIso, watcher.working_ttl_days) : null;

  const { entries, duplicates: known, scanned, nextProperties = null } = await readFeedEntries(store, ctx);
  for (const { item: rawItem, tags } of entries) {
    const check = inspectUntrustedItem(rawItem);
    if (!check.safe) {
      quarantined.push({
        external_id: rawItem?.external_id || '',
        title: String(rawItem?.title || '').slice(0, 120),
        code: check.code,
        reason: check.reason,
      });
      continue;
    }
    const clean = check.item;
    if (
      zone === 'research' &&
      detectTier1Marker([clean.title, clean.summary, clean.body, clean.issuer], tier1Markers)
    ) {
      skippedTier1 += 1;
      continue;
    }
    const filename = `${String(clean.external_id || 'alert')
      .replace(/[^A-Za-z0-9._-]+/g, '-')
      .slice(0, 48)}.txt`;
    const cap = captureReference(store, {
      zone,
      topic: watcher.topic,
      title: clean.title,
      filename,
      mime: 'text/plain',
      bodyText: buildSourceBody(clean, watcher),
      refType: 'advisory',
      issuer: clean.issuer || watcher.name,
      docDate: clean.published_date,
      tags: tags || ['watcher', watcher.id, ...(clean.cve_ids || [])],
      screenPromptInjection: true,
      tier1Markers,
      source: 'watcher_capture',
      ...(useWorking ? { allowWorkingTrust: true, trust_status: 'working', expires_at: workingExpiresAt } : {}),
    });
    // An alert that was tidied away and now matches comes back, as if it were new.
    const returning = wasTidiedAway(cap.record);
    if (returning) restoreReference(store, cap.record.id, zone);
    if (cap.status === 'duplicate' && !returning) duplicates.push(cap.record.id);
    else captured.push({ reference_id: cap.record.id, item: clean });
  }
  return { captured, duplicates, known, quarantined, skippedTier1, scanned, nextProperties };
}

export function listWatchers(store, zone = 'research') {
  tierForZone(zone);
  return store.list(zone, 'recipes').filter((r) => r && r.kind === 'watcher');
}

export function saveWatcher(store, { zone = 'research', watcher, source = 'watcher_config' }) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  const existing = watcher?.id ? store.get(zone, 'recipes', String(watcher.id)) : null;
  const normalised = normaliseWatcherRecord(watcher, existing);
  const saved = store.save({ zone, collection: 'recipes', id: normalised.id, record: normalised, source });
  return saved.record;
}

function buildWatcherRunSummary(stored, stage1, applicableCount, usedOmlx, published, notifications, nowIso) {
  return {
    watcher_id: stored.id,
    status: published ? 'completed' : 'no_changes',
    run_at: nowIso,
    scanned: stage1.scanned,
    captured_sources: stage1.captured.length,
    duplicates: stage1.duplicates.length + (stage1.known || 0),
    quarantined: stage1.quarantined.length,
    skipped_tier1: stage1.skippedTier1,
    applicable: applicableCount,
    used_omlx: usedOmlx,
    artefact_id: published?.artefact?.id || null,
    page_id: published?.page?.id || null,
    cited_count: published?.cited_count || 0,
    risks_created: published?.risks_created || [],
    signals_created: published?.signals_created || [],
    notifications,
  };
}

async function enrichAndPublishStage(
  store,
  { zone, stored, stage1, assessed, applicableCount, omlxClient, settingsStore, nowIso },
) {
  const skipEmpty = stored.applicability?.skip_empty !== false;
  if (skipEmpty && applicableCount === 0 && stage1.quarantined.length === 0) {
    return { assessed, published: null, usedOmlx: false, executiveSummary: '' };
  }
  const enrich = await enrichFindingsWithOmlx({ omlxClient, watcher: stored, assessed, zone, settingsStore });
  const enrichedRows = assessed.map((r) =>
    enrich.itemImplications[r.reference_id] ? { ...r, implications: enrich.itemImplications[r.reference_id] } : r,
  );
  const published = publishWatcherArtefact(store, {
    zone,
    watcher: stored,
    assessed: enrichedRows,
    quarantined: stage1.quarantined,
    capturedCount: stage1.captured.length,
    nowIso,
    executiveSummary: enrich.executiveSummary,
  });
  return {
    assessed: enrichedRows,
    published,
    usedOmlx: enrich.usedOmlx,
    executiveSummary: enrich.executiveSummary,
  };
}

function persistWatcherRun(store, { zone, stored, stage1, runSummary, nowIso }) {
  const nextProps = stage1.nextProperties
    ? { ...(stored.properties || {}), ...stage1.nextProperties }
    : stored.properties;
  const updatedWatcher = normaliseWatcherRecord(
    {
      ...stored,
      ...(nextProps ? { properties: nextProps } : {}),
      schedule: {
        ...stored.schedule,
        last_run_at: nowIso,
        last_ok_at: nowIso,
        next_run_at: computeNextRunIso(nowIso, stored.schedule),
      },
      last_status: runSummary.status,
      last_summary: runSummary,
    },
    stored,
  );
  store.save({ zone, collection: 'recipes', id: updatedWatcher.id, record: updatedWatcher, source: 'watcher_run' });
  return updatedWatcher;
}

/** What a watcher brings in is not something that the user typed, also when they start it themselves. */
export const runWatcher = (store, opts) => readingIn(() => readFeed(store, opts));

async function readFeed(
  store,
  {
    zone = 'research',
    watcherId,
    fetchImpl = globalThis.fetch,
    omlxClient = null,
    settingsStore = null,
    extraAssets = [],
    execFileImpl,
    platform,
    nowIso = new Date().toISOString(),
  },
) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  const stored = store.get(zone, 'recipes', String(watcherId || ''));
  if (!stored || stored.kind !== 'watcher') {
    throw new Refusal('not_found', `Watcher recipes/${String(watcherId)} not found.`);
  }
  const customMarkers = settingsStore ? settingsStore.getSettings().tier1Markers || [] : [];
  const tier1Markers = isPublicAlertFeed(stored.source) ? customMarkers : [...DEFAULT_TIER1_MARKERS, ...customMarkers];
  const allAssets = [...store.list(zone, 'assets'), ...extraAssets];
  const storeAssets = stored.applicability?.use_assets ? allAssets : [];
  const storeInterests =
    stored.applicability?.use_interests !== false
      ? collectAreasOfInterest(store, { zone, topic: stored.topic || 'workspace-main' })
      : [];
  const assess = (item) =>
    assessItemApplicability(item, {
      assets: storeAssets,
      interests: storeInterests,
      keywords: stored.applicability?.keywords || [],
      minSeverity: stored.applicability?.min_severity || 'medium',
      onlyExploited: Boolean(stored.applicability?.only_exploited),
    });
  const stage1 = await captureFeedStage(store, {
    assess,
    zone,
    watcher: stored,
    fetchImpl,
    settingsStore,
    tier1Markers,
    nowIso,
  });
  const rawAssessed = stage1.captured.map((entry) => ({
    reference_id: entry.reference_id,
    item: entry.item,
    ...assess(entry.item),
  }));
  const applicableCount = rawAssessed.filter((r) => r.applicable).length;
  const { assessed, published, usedOmlx, executiveSummary } = await enrichAndPublishStage(store, {
    zone,
    stored,
    stage1,
    assessed: rawAssessed,
    applicableCount,
    omlxClient,
    settingsStore,
    nowIso,
  });

  const notifications = await dispatchWatcherNotifications({
    zone,
    watcher: stored,
    assessed,
    artefactId: published?.artefact?.id || null,
    executiveSummary,
    hiddenAssetLabels: collectAssetTermsForRedaction(allAssets, assessed),
    settingsStore,
    fetchImpl,
    ...(execFileImpl ? { execFileImpl } : {}),
    ...(platform ? { platform } : {}),
  });
  const runSummary = buildWatcherRunSummary(
    stored,
    stage1,
    applicableCount,
    usedOmlx,
    published,
    notifications,
    nowIso,
  );
  const updatedWatcher = persistWatcherRun(store, { zone, stored, stage1, runSummary, nowIso });
  return { ...runSummary, watcher: updatedWatcher };
}
