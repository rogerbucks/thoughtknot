// CISA's list of vulnerabilities that are known to be exploited (KEV). Always read whole, because it is small.
import { screenFeedText } from './feed-screen.mjs';
import { Refusal } from './schema.mjs';
import { upsertFeedRecords } from './feed-store.mjs';
import { fetchFeedSafely, parseFeedPayload } from './watcher-safety.mjs';

export const KEV_SOURCE = 'cisa-kev';
const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const KEV_HOSTS = Object.freeze(['www.cisa.gov']);
const CVE_ID_RE = /^CVE-\d{4}-\d{4,12}$/;

function toFeedRecord(item) {
  return screenFeedText({
    record_id: item.external_id,
    title: item.title.replace(/^CVE-\S+ — /, ''),
    vendor: item.vendor,
    product: item.product,
    summary: item.summary,
    url: `https://www.cve.org/CVERecord?id=${item.external_id}`,
    published: item.published_date,
    updated: item.published_date,
    details: { due_date: item.due_date || '', ransomware: item.severity === 'critical' },
  });
}

export async function fetchKevItems({ url = KEV_URL, allowedHosts = KEV_HOSTS, fetchImpl = globalThis.fetch } = {}) {
  const fetched = await fetchFeedSafely({ url, allowedHosts, fetchImpl });
  const items = parseFeedPayload({
    adapter: 'cisa_kev',
    text: fetched.text,
    url: fetched.url,
    maxItems: 20_000,
  }).filter((item) => CVE_ID_RE.test(item.external_id));
  if (items.length === 0)
    throw new Refusal('schema', 'The known exploited list arrived empty, so nothing was changed.');
  return items;
}

export function storeKevItems(db, items, nowIso = new Date().toISOString()) {
  const records = items.map(toFeedRecord);
  return { mode: 'whole', ...upsertFeedRecords(db, { source: KEV_SOURCE, records, complete: true, nowIso }) };
}

export const refreshKevFeed = async (db, { fetchImpl, nowIso } = {}) =>
  storeKevItems(db, await fetchKevItems({ fetchImpl }), nowIso);
