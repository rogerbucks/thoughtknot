// CISA's list of vulnerabilities that are known to be exploited (KEV). Always read whole, because it is small.
import { screenFeedText } from './feed-screen.mjs';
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

/** Fetches the list and stores it. Returns the parsed items too, so a watcher can look at them without a second fetch. */
export async function refreshKevFeed(
  db,
  { url = KEV_URL, allowedHosts = KEV_HOSTS, fetchImpl = globalThis.fetch, nowIso = new Date().toISOString() } = {},
) {
  const fetched = await fetchFeedSafely({ url, allowedHosts, fetchImpl });
  const items = parseFeedPayload({
    adapter: 'cisa_kev',
    text: fetched.text,
    url: fetched.url,
    maxItems: 20_000,
  }).filter((item) => CVE_ID_RE.test(item.external_id));
  const counts = upsertFeedRecords(db, {
    source: KEV_SOURCE,
    records: items.map(toFeedRecord),
    complete: true,
    nowIso,
  });
  return { items, counts: { mode: 'whole', ...counts } };
}
