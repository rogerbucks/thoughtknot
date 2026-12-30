// The KEV part of a watcher run. The whole KEV list goes to the linked file. Only recent entries that match the
// watcher's assets or keywords, and have no Reference yet, become References (#3342).
import { withFeedFile } from './feed-file.mjs';
import { listReferenceTags, savedListReferences } from './feed-references.mjs';
import { refreshKevFeed } from './kev-feed.mjs';
import { inspectUntrustedItem } from './watcher-safety.mjs';

const LOOK_BACK_MS = 7 * 24 * 60 * 60 * 1000;

/** Fetches KEV and returns only the entries this watcher should save, with tags that tie each one to its list entry. */
export async function pickKevItems(store, { zone, watcher, fetchImpl, nowIso, assess }) {
  const { items } = await withFeedFile(
    store,
    (db) =>
      refreshKevFeed(db, {
        url: watcher.source.url,
        allowedHosts: watcher.source.allowed_hosts,
        fetchImpl,
        nowIso,
      }),
    { create: true },
  );
  const lastRun = Date.parse(watcher.schedule?.last_run_at || '') || Date.parse(nowIso);
  const since = new Date(Math.min(lastRun, Date.parse(nowIso)) - LOOK_BACK_MS).toISOString().slice(0, 10);
  const saved = savedListReferences(store, zone);
  const picked = [];
  let duplicates = 0;
  for (const item of items) {
    if (item.published_date < since) continue;
    const { applicable, matched_assets: assets, matched_keywords: keywords } = assess(item);
    // With nothing to match against, every entry would count as a match. They are all in the list already.
    if (!applicable || assets.length + keywords.length === 0) continue;
    if (saved.has(item.external_id)) duplicates += 1;
    else picked.push({ item, tags: listReferenceTags(item.external_id, ['watcher', watcher.id]) });
  }
  // An unsafe entry is reported whether or not it matches, as before, but only while it is recent.
  const unsafe = items.filter((i) => i.published_date >= since && !inspectUntrustedItem(i).safe);
  const extra = unsafe.filter((i) => !picked.some((p) => p.item === i)).map((item) => ({ item, tags: [] }));
  return { entries: [...picked, ...extra], duplicates, scanned: items.length };
}
