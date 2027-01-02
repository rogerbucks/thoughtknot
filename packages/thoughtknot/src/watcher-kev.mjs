// The KEV part of a watcher run. The whole KEV list goes to the linked file. Only recent entries that match the
// watcher's assets or keywords, and have no Reference yet, become References (#3342).
import { canHaveFeedFile, withFeedFile } from './feed-file.mjs';
import { listReferenceTags, savedListReferences } from './feed-references.mjs';
import { fetchKevItems, storeKevItems } from './kev-feed.mjs';
import { inspectUntrustedItem } from './watcher-safety.mjs';

const LOOK_BACK_MS = 7 * 24 * 60 * 60 * 1000;

/** Fetches KEV and returns only the entries this watcher should save, with tags that tie each one to its list entry. */
export async function pickKevItems(store, { zone, watcher, fetchImpl, nowIso, assess }) {
  const { url, allowed_hosts: allowedHosts } = watcher.source;
  const items = await fetchKevItems({ url, allowedHosts, fetchImpl });
  if (zone === 'research' && canHaveFeedFile(store)) {
    try {
      withFeedFile(store, (db) => storeKevItems(db, items, nowIso), { create: true });
    } catch (err) {
      // An alert matters more than the list, which is stored again on the next run.
      console.error(`[lists] The known exploited list could not be stored: ${err.message}`);
    }
  }
  // Counted from the last run that worked, so entries added during an outage are still seen.
  const { last_ok_at: lastOk, last_run_at: lastRun } = watcher.schedule || {};
  const from = Date.parse(lastOk || lastRun || '') || Date.parse(nowIso);
  const since = new Date(Math.min(from, Date.parse(nowIso)) - LOOK_BACK_MS).toISOString().slice(0, 10);
  // A news item or a saved CVE is no reason to stay silent, so only an earlier known exploited alert counts.
  const saved = savedListReferences(store, { zone, issuer: 'CISA KEV' });
  const picked = [];
  let duplicates = 0;
  for (const item of items) {
    if (item.published_date < since) continue;
    const {
      applicable,
      matched_assets: assets,
      matched_interests: interests = [],
      matched_keywords: keywords,
    } = assess(item);
    // With nothing to match against, every entry would count as a match. They are all in the list already.
    if (!applicable || assets.length + interests.length + keywords.length === 0) continue;
    if (saved.has(item.external_id)) duplicates += 1;
    else picked.push({ item, tags: listReferenceTags(item.external_id, ['watcher', watcher.id]) });
  }
  // An unsafe entry is reported whether or not it matches, as before, but only while it is recent.
  const unsafe = items.filter((i) => i.published_date >= since && !inspectUntrustedItem(i).safe);
  const extra = unsafe.filter((i) => !picked.some((p) => p.item === i)).map((item) => ({ item, tags: [] }));
  return { entries: [...picked, ...extra], duplicates, scanned: items.length };
}
