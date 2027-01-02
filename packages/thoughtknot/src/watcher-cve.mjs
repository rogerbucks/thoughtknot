// Near-real-time CVE deltaLog + CISA KEV stream adapter for ThoughtKnot Watchers (#3946).
// Updates the shared #3342 feeds.sqlite store in place without starting a 790 MB archive download,
// pages bursts cleanly, retries transient 404s for 3 days without wedging, and captures only matching CVEs.
import { CVE_SOURCE, parseCveRecord } from './cve-feed.mjs';
import { canHaveFeedFile, withFeedFile } from './feed-file.mjs';
import { listReferenceTags, savedListReferences, wasTidiedAway } from './feed-references.mjs';
import { upsertFeedRecords } from './feed-store.mjs';
import { fetchKevItems, storeKevItems } from './kev-feed.mjs';
import { isPlainObject } from './schema.mjs';
import { fetchFeedSafely, isAllowedHost } from './watcher-safety.mjs';

export const CVE_DELTA_URL = 'https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves/deltaLog.json';
export const CVE_DELTA_HOSTS = Object.freeze(['raw.githubusercontent.com', 'www.cisa.gov']);
const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const RAW_CVE_ROOT = 'https://raw.githubusercontent.com/CVEProject/cvelistV5/main/cves';
const CVE_ID_RE = /^CVE-(\d{4})-(\d{4,12})$/;
const FIRST_RUN_WINDOW_MS = 24 * 3_600_000;
const KEV_LOOKBACK_MS = 7 * 24 * 3_600_000;
const RETRY_SKIPPED_MS = 3 * 24 * 3_600_000;
const PARALLEL = 6;
const MAX_DELTA_BYTES = 256 * 1024 * 1024;

function severityFromScore(score, exploited) {
  if (typeof score === 'number') {
    if (score >= 9) return 'critical';
    if (score >= 7) return 'high';
    if (score >= 4) return 'medium';
    return exploited ? 'high' : 'low';
  }
  return exploited ? 'high' : '';
}

function selectOrderedDeltaBatch(log, sinceMs, cursorOffset, seenAtCursor, skippedMap, nowMs, maxItems) {
  const byId = new Map();
  for (const [id, firstIso] of Object.entries(skippedMap)) {
    const firstMs = Date.parse(firstIso);
    if (CVE_ID_RE.test(id) && Number.isFinite(firstMs) && nowMs - firstMs <= RETRY_SKIPPED_MS) {
      byId.set(id, { id, retryFirstIso: firstIso });
    }
  }
  const hasInProgress = cursorOffset > 0 || seenAtCursor.size > 0;
  const valid = (Array.isArray(log) ? log : [])
    .map((e) => ({ entry: e, ms: Date.parse(String(e?.fetchTime || '')) }))
    .filter((x) => Number.isFinite(x.ms) && (x.ms > sinceMs || (x.ms === sinceMs && hasInProgress)))
    .sort((a, b) => a.ms - b.ms);

  let nextCursorIso = Number.isFinite(sinceMs) && hasInProgress ? new Date(sinceMs).toISOString() : null;
  let nextCursorOffset = hasInProgress ? cursorOffset : 0;
  let nextCursorSeen = cursorOffset === 0 && seenAtCursor.size > 0 ? [...seenAtCursor].slice(0, 400) : [];

  for (const { entry, ms } of valid) {
    const entryIso = new Date(ms).toISOString();
    const isResumed = ms === sinceMs;
    const startIdx = isResumed ? cursorOffset : 0;
    const rows = [...(entry.new || []), ...(entry.updated || [])];
    for (let idx = startIdx; idx < rows.length; idx += 1) {
      const id = String(rows[idx]?.cveId || '').trim();
      if (!CVE_ID_RE.test(id)) continue;
      if (isResumed && seenAtCursor.has(id)) continue;
      if (byId.size >= maxItems && !byId.has(id)) {
        if (idx > 0) {
          return {
            changes: [...byId.values()],
            nextCursorIso: entryIso,
            nextCursorOffset: idx,
            nextCursorSeen: [],
          };
        }
        return {
          changes: [...byId.values()],
          nextCursorIso,
          nextCursorOffset,
          nextCursorSeen,
        };
      }
      byId.set(id, { id, retryFirstIso: skippedMap[id] || null });
    }
    nextCursorIso = entryIso;
    nextCursorOffset = 0;
    nextCursorSeen = [];
  }
  return { changes: [...byId.values()], nextCursorIso, nextCursorOffset: 0, nextCursorSeen: [] };
}

async function fetchChangedCves(changes, { allowedHosts, fetchImpl, nowIso }) {
  const queue = changes.slice();
  const out = [];
  const nextSkipped = {};
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [, year, num] = CVE_ID_RE.exec(item.id);
      const prefix = `${num.slice(0, -3) || '0'}xxx`;
      const url = `${RAW_CVE_ROOT}/${year}/${prefix}/${item.id}.json`;
      try {
        const { text } = await fetchFeedSafely({ url, allowedHosts, maxBytes: 8 * 1024 * 1024, fetchImpl });
        out.push({ id: item.id, parsed: parseCveRecord(JSON.parse(text)) });
      } catch (err) {
        if (!(err instanceof SyntaxError || /HTTP 404|exceeds max limit/.test(String(err?.message || '')))) throw err;
        const firstIso = item.retryFirstIso || nowIso;
        if (Date.parse(nowIso) - Date.parse(firstIso) <= RETRY_SKIPPED_MS) nextSkipped[item.id] = firstIso;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, Math.max(1, changes.length)) }, worker));
  return { fetched: out, nextSkipped };
}

function buildCveWatcherItem(record, kevHit) {
  const exploited = Boolean(kevHit);
  const parts = [record.record_id, record.vendor, record.product, record.title || kevHit?.title].filter(Boolean);
  const summary = record.summary || kevHit?.summary || '';
  const dueDate = kevHit?.due_date || '';
  return {
    external_id: record.record_id,
    title: parts.join(' — ').slice(0, 300),
    vendor: record.vendor || kevHit?.vendor || '',
    product: record.product || kevHit?.product || '',
    summary,
    body: [
      summary,
      record.score === null ? '' : `CVSS score: ${record.score}`,
      exploited ? `CISA KEV: actively exploited${dueDate ? ` (due ${dueDate})` : ''}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    published_date: kevHit?.published_date || record.published || new Date().toISOString().slice(0, 10),
    due_date: dueDate,
    source_url: record.url,
    issuer: exploited ? 'CISA KEV' : 'CVE Program',
    cve_ids: [record.record_id],
    exploited,
    score: record.score,
    severity: kevHit?.severity === 'critical' ? 'critical' : severityFromScore(record.score, exploited),
  };
}

function manuallyArchivedIds(store, zone, onlyKev = false) {
  const ids = new Set();
  for (const rec of store.list(zone, 'sources')) {
    if (rec?.classification?.status !== 'archived' || wasTidiedAway(rec)) continue;
    const ref = rec?.properties?.reference || {};
    const tags = Array.isArray(ref.tags) ? ref.tags : [];
    if (onlyKev && ref.issuer !== 'CISA KEV') continue;
    if (!onlyKev && !tags.includes('from-list') && ref.issuer !== 'CISA KEV') continue;
    for (const tag of tags) {
      if (CVE_ID_RE.test(tag)) ids.add(tag);
    }
  }
  return ids;
}

export async function pickCveDeltaItems(store, { zone, watcher, fetchImpl, nowIso, assess }) {
  const { url = CVE_DELTA_URL, allowed_hosts: allowedHosts = [], max_items: rawMax = 100 } = watcher.source || {};
  const maxItems = Math.min(Math.max(Number(rawMax) || 100, 1), 400);
  const nowMs = Date.parse(nowIso) || Date.now();
  const props = isPlainObject(watcher.properties) ? watcher.properties : {};
  const storedCursorMs = Date.parse(props.cve_delta_cursor || '');
  const prevRunMs = Date.parse(watcher.schedule?.last_ok_at || watcher.schedule?.last_run_at || '');
  const sinceMs = Number.isFinite(storedCursorMs)
    ? storedCursorMs
    : Number.isFinite(prevRunMs)
      ? Math.min(prevRunMs, nowMs)
      : nowMs - FIRST_RUN_WINDOW_MS;
  const rawOffset = Number(props.cve_delta_cursor_offset);
  const cursorOffset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const seenAtCursor = new Set(Array.isArray(props.cve_delta_cursor_seen) ? props.cve_delta_cursor_seen : []);
  const skippedMap = isPlainObject(props.cve_delta_skipped) ? props.cve_delta_skipped : {};
  const kevSinceDate = new Date(Math.min(sinceMs, nowMs) - KEV_LOOKBACK_MS).toISOString().slice(0, 10);

  let kevItems = [];
  if (isAllowedHost('www.cisa.gov', allowedHosts)) {
    try {
      kevItems = await fetchKevItems({ url: KEV_URL, allowedHosts, fetchImpl });
    } catch (err) {
      console.error(`[lists] Optional KEV enrichment skipped during CVE delta run: ${err.message}`);
    }
  }
  const kevMap = new Map(kevItems.map((k) => [k.external_id, k]));

  const deltaFetched = await fetchFeedSafely({
    url,
    allowedHosts,
    maxBytes: MAX_DELTA_BYTES,
    timeoutMs: 300_000,
    fetchImpl,
  });
  const batch = selectOrderedDeltaBatch(
    JSON.parse(deltaFetched.text),
    sinceMs,
    cursorOffset,
    seenAtCursor,
    skippedMap,
    nowMs,
    maxItems,
  );
  const { fetched: fetchedCves, nextSkipped } = await fetchChangedCves(batch.changes, {
    allowedHosts,
    fetchImpl,
    nowIso,
  });

  if (zone === 'research' && canHaveFeedFile(store)) {
    try {
      withFeedFile(
        store,
        (db) => {
          if (kevItems.length > 0) storeKevItems(db, kevItems, nowIso);
          const records = fetchedCves.map((c) => c.parsed.record).filter(Boolean);
          const removedIds = fetchedCves.map((c) => c.parsed.removedId).filter(Boolean);
          if (records.length > 0 || removedIds.length > 0) {
            upsertFeedRecords(db, { source: CVE_SOURCE, records, removedIds, nowIso });
          }
        },
        { create: true },
      );
    } catch (err) {
      console.error(`[lists] The CVE delta update could not be stored: ${err.message}`);
    }
  }

  const candidates = [];
  const seenIds = new Set();
  for (const entry of fetchedCves) {
    if (!entry.parsed.record) continue;
    seenIds.add(entry.id);
    candidates.push(buildCveWatcherItem(entry.parsed.record, kevMap.get(entry.id)));
  }
  for (const kevItem of kevItems) {
    if (kevItem.published_date >= kevSinceDate && !seenIds.has(kevItem.external_id)) candidates.push(kevItem);
  }

  const savedAny = savedListReferences(store, { zone });
  const savedKev = savedListReferences(store, { zone, issuer: 'CISA KEV' });
  const archivedAny = manuallyArchivedIds(store, zone, false);
  const archivedKev = manuallyArchivedIds(store, zone, true);
  const picked = [];
  let duplicates = 0;
  for (const item of candidates) {
    const {
      applicable,
      matched_assets: assets,
      matched_interests: interests = [],
      matched_keywords: keywords,
    } = assess(item);
    if (!applicable || assets.length + interests.length + keywords.length === 0) continue;
    const alreadySaved = item.exploited
      ? savedKev.has(item.external_id) || archivedKev.has(item.external_id)
      : savedAny.has(item.external_id) || archivedAny.has(item.external_id);
    if (alreadySaved) duplicates += 1;
    else picked.push({ item, tags: listReferenceTags(item.external_id, ['watcher', watcher.id]) });
  }
  return {
    entries: picked,
    duplicates,
    scanned: candidates.length,
    nextProperties: {
      cve_delta_cursor: batch.nextCursorIso || props.cve_delta_cursor || null,
      cve_delta_cursor_offset: batch.nextCursorOffset,
      cve_delta_cursor_seen: batch.nextCursorSeen,
      cve_delta_skipped: nextSkipped,
    },
  };
}
