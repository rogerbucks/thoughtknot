// Moves a chosen entry from a public list into References, and archives old alert References that nothing uses (#3342).
import { withFeedFile } from './feed-file.mjs';
import { getFeedRecord } from './feed-store.mjs';
import { captureReference } from './references.mjs';
import { ALL_COLLECTIONS, Refusal } from './schema.mjs';

const CVE_ID_RE = /^CVE-\d{4}-\d{4,12}$/;
const KEV_ISSUER = 'CISA KEV';
/** Written on a Reference that the tidy-up archived, so it is not mistaken for one that a person archived. */
const TIDIED = 'list_tidy';
/** Marks a Reference that came from a list on purpose, so the tidy-up below leaves it alone. */
const FROM_LIST_TAG = 'from-list';

const referenceOf = (rec) => rec?.properties?.reference || {};
const isArchived = (rec) => rec?.classification?.status === 'archived';

/** Which list entries already have a Reference: list record id to Reference id. Archived ones do not count. */
export function savedListReferences(store, { zone = 'research', issuer = null } = {}) {
  const saved = new Map();
  for (const rec of store.list(zone, 'sources')) {
    const tags = referenceOf(rec).tags;
    if (isArchived(rec) || !Array.isArray(tags) || (issuer && referenceOf(rec).issuer !== issuer)) continue;
    // A news item can name a CVE too. Only one saved from the list, or a known exploited alert, stands for the entry.
    if (!tags.includes(FROM_LIST_TAG) && referenceOf(rec).issuer !== KEV_ISSUER) continue;
    const ids = tags.filter((t) => CVE_ID_RE.test(t));
    if (ids.length === 1 && !saved.has(ids[0])) saved.set(ids[0], rec.id);
  }
  return saved;
}

export const listReferenceTags = (recordId, extra = []) => [...extra, FROM_LIST_TAG, recordId];

/** Saves one list entry as a Reference, for a person to check. Asking twice returns the first Reference. */
export function saveListRecordAsReference(store, { source, recordId, topic = 'workspace-main' }) {
  const existing = savedListReferences(store).get(recordId);
  if (existing) return { status: 'duplicate', reference_id: existing };
  const rec = withFeedFile(store, (db) => (db ? getFeedRecord(db, { source, recordId }) : null));
  if (!rec) throw new Refusal('not_found', `${String(recordId).slice(0, 80)} is not in the list.`);
  const title = [rec.record_id, rec.title || [rec.vendor, rec.product].filter(Boolean).join(' ')].filter(Boolean);
  const out = captureReference(store, {
    topic,
    title: title.join(' — ').slice(0, 300),
    filename: `${rec.record_id}.txt`,
    mime: 'text/plain',
    bodyText: [
      `Title: ${title.join(' — ')}`,
      rec.vendor ? `Vendor: ${rec.vendor}` : '',
      rec.product ? `Product: ${rec.product}` : '',
      rec.removed_at ? 'Status: withdrawn by the source' : '',
      rec.score === null ? '' : `Severity score (CVSS): ${rec.score}`,
      `Published: ${rec.published}`,
      `Copied from the list on: ${new Date().toISOString().slice(0, 10)}`,
      `Link: ${rec.url}`,
      '',
      rec.summary,
    ]
      .filter((line, i) => line || i === 8)
      .join('\n'),
    refType: 'advisory',
    issuer: source === 'cve' ? 'CVE Program' : KEV_ISSUER,
    docDate: rec.published,
    tags: listReferenceTags(rec.record_id),
    source: 'list_save',
    // The private-word check would refuse any public CVE that mentions a password or a secret. This text comes from
    // the public list alone, so there is nothing private in it to stop.
    tier1Markers: [],
  });
  if (isArchived(out.record)) restoreReference(store, out.record.id);
  return { status: 'saved', reference_id: out.record.id };
}

/** Everything that points at a Reference, apart from the watcher's own daily brief. */
function collectUsedReferences(store, zone) {
  const used = new Set();
  const note = (value) => {
    for (const m of JSON.stringify(value ?? '').matchAll(/ref_[0-9a-f]{12}/g)) used.add(m[0]);
  };
  for (const rel of store.list(zone, 'relations')) {
    const ends = [String(rel.from || ''), String(rel.to || '')];
    if (!ends.some((e) => e.startsWith('items/artefact-'))) ends.forEach(note);
  }
  const skip = new Set(['sources', 'relations', 'journal', 'recipes', 'items']);
  for (const collection of ALL_COLLECTIONS) if (!skip.has(collection)) store.list(zone, collection).forEach(note);
  for (const item of store.list(zone, 'items')) if (item.kind !== 'analysis_artefact') note(item);
  return used;
}

/**
 * Archives KEV alerts that an older watcher saved and that nothing uses, now that the list itself holds them. An alert
 * stays if it was confirmed, edited, cited, placed or commented on, or raised a risk. Archived records can be restored.
 */
export function archiveUnusedKevReferences(store, zone = 'research') {
  const old = store.list(zone, 'sources').filter((rec) => {
    const ref = referenceOf(rec);
    return (
      rec.control?.source === 'watcher_capture' &&
      ref.issuer === KEV_ISSUER &&
      ['not checked', 'working'].includes(rec.trust_status) &&
      rec.rev === 1 &&
      !isArchived(rec) &&
      !ref.tags?.includes(FROM_LIST_TAG)
    );
  });
  if (old.length === 0) return 0;
  const used = collectUsedReferences(store, zone);
  const unused = old.filter((rec) => !used.has(rec.id));
  for (const rec of unused) setReferenceStatus(store, rec, 'archived', zone);
  return unused.length;
}

function setReferenceStatus(store, rec, status, zone) {
  const reference = { ...referenceOf(rec), archived_by: status === 'archived' ? TIDIED : null };
  const classification = { ...rec.classification, status };
  const record = {
    ...rec,
    classification,
    properties: { ...rec.properties, reference },
    rev: (rec.rev || 1) + 1,
  };
  store.save({ zone, collection: 'sources', id: rec.id, record, source: 'list_tidy' });
}

/** True for an alert that the tidy-up archived, not a person. */
export const wasTidiedAway = (rec) => isArchived(rec) && referenceOf(rec).archived_by === TIDIED;

export function restoreReference(store, referenceId, zone = 'research') {
  const rec = store.get(zone, 'sources', referenceId);
  if (!rec) throw new Refusal('not_found', 'That Reference was not found.');
  if (isArchived(rec)) setReferenceStatus(store, rec, 'reference', zone);
  return { status: 'restored', reference_id: rec.id };
}
