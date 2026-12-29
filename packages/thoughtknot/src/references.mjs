// Shared Reference library helpers for ThoughtKnot (sources collection).
// Keeps original statements immutable and lets both Research and Planning cite them by ID and span.
import fs from 'node:fs';
import path from 'node:path';
import { sealBuffer } from './crypto-vault.mjs';
import { buildTextBlockSpans, ensureTopicExists, storeAssetFile } from './intake-spans.mjs';
import { atomicWriteBuffer, atomicWriteJson, detectMediaKind, ensureDir, sha256Hex } from './intake-validate.mjs';
import { Refusal, isPlainObject, isSafeId, tierForZone } from './schema.mjs';
import { extractCsvStatement, extractEmailEml, extractPdfText, inferStatementMetadata } from './statement-extract.mjs';

const MAX_NOTE_RECORD_CHARS = 120_000;
const MAX_PAGE_SPANS = 100;
// eslint-disable-next-line no-misleading-character-class
const HIDDEN_CHAR_RE = /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{E0100}-\u{E01EF}]/u;

export const RESEARCH_CITING_COLLECTIONS = new Set(['items', 'questions', 'decisions', 'plans', 'pages']);
export const PLANNING_CITING_COLLECTIONS = new Set(
  'goals,outcomes,strategic_goals,outcome_specs,now,schedule,recurring_items,spend_ongoing,spend_one_off,assets,contracts,people,risks,issues,situations'.split(
    ',',
  ),
);
export const CITABLE_TARGET_COLLECTIONS = new Set([...RESEARCH_CITING_COLLECTIONS, ...PLANNING_CITING_COLLECTIONS]);

export function buildPageTextSpans(pages, { sourceFile, sha256, maxSpans = MAX_PAGE_SPANS } = {}) {
  const spans = [];
  for (const entry of Array.isArray(pages) ? pages : []) {
    if (spans.length >= maxSpans) break;
    const pageNum = Number.isInteger(entry?.page) && entry.page >= 1 ? entry.page : 1;
    const blockResult = buildTextBlockSpans(entry?.text || '', {
      sourceFile,
      sha256: `${sha256 || 'pdf'}p${pageNum}`,
      maxSpans: maxSpans - spans.length,
    });
    for (const sp of blockResult.spans) {
      spans.push({
        ...sp,
        span_id: `sp_${String(sha256 || 'pdf').slice(0, 8)}_p${pageNum}_${spans.length + 1}`,
        page: pageNum,
      });
    }
  }
  return spans;
}

export function storeExtractedTextFile(store, zone, { sha256, id, text }) {
  const plainBuf = Buffer.from(String(text || ''), 'utf8');
  const dir = path.join(store.zoneDir(zone), 'extracted');
  if (zone === 'private') {
    const key = store.keyRing.requireKey();
    ensureDir(dir, 0o700);
    const fileName = `${id}.extracted.sealed.json`;
    const dest = path.join(dir, fileName);
    if (!fs.existsSync(dest)) atomicWriteJson(dest, sealBuffer(plainBuf, key, 'extracted', id), 0o600);
    return path.posix.join('extracted', fileName);
  }
  ensureDir(dir, 0o755);
  const fileName = `${sha256.slice(0, 12)}-${id}.txt`;
  const dest = path.join(dir, fileName);
  if (!fs.existsSync(dest)) atomicWriteBuffer(dest, plainBuf, 0o644);
  return path.posix.join('extracted', fileName);
}

function clampNote(text, intakeMeta) {
  if (text.length <= MAX_NOTE_RECORD_CHARS) return text;
  intakeMeta.note_truncated = true;
  return text.slice(0, MAX_NOTE_RECORD_CHARS);
}

export function extractDocumentRepresentation({
  store,
  zone,
  id,
  name,
  meta,
  buf,
  text,
  sha256,
  sourceRel: _sourceRel,
  intakeMeta,
  displayKeys,
  representations,
}) {
  if (meta.kind === 'pdf') {
    const pdf = extractPdfText(buf, { filename: name });
    intakeMeta.ocr_status = 'none';
    if (!pdf.ok) {
      intakeMeta.extract_status = 'pending';
      displayKeys.push('intake.extract_status');
      return { spans: [], noteBody: '', referenceMeta: pdf.metadata };
    }
    intakeMeta.extract_status = 'extracted';
    intakeMeta.page_count = pdf.pages.length;
    representations.text = storeExtractedTextFile(store, zone, { sha256, id, text: pdf.fullText });
    const spans = buildPageTextSpans(pdf.pages, { sourceFile: representations.text, sha256 });
    displayKeys.push('intake.extract_status', 'reference.ref_type', 'reference.doc_date');
    return { spans, noteBody: clampNote(pdf.fullText, intakeMeta), referenceMeta: pdf.metadata };
  }
  if (meta.kind === 'email') {
    const eml = extractEmailEml(text, { filename: name });
    intakeMeta.extract_status = 'extracted';
    representations.text = storeExtractedTextFile(store, zone, { sha256, id, text: eml.fullText });
    const sr = buildTextBlockSpans(eml.fullText, { sourceFile: representations.text, sha256 });
    intakeMeta.line_count = sr.lineCount;
    displayKeys.push('reference.ref_type', 'reference.issuer', 'reference.doc_date');
    return {
      spans: sr.spans,
      noteBody: clampNote(eml.fullText, intakeMeta),
      referenceMeta: eml.metadata,
      titleHint: eml.metadata.subject || null,
    };
  }
  if (meta.kind === 'statement') {
    const csv = extractCsvStatement(text, { filename: name });
    intakeMeta.extract_status = 'extracted';
    intakeMeta.row_count = csv.rowCount;
    representations.text = storeExtractedTextFile(store, zone, { sha256, id, text: csv.fullText });
    const sr = buildTextBlockSpans(csv.fullText, { sourceFile: representations.text, sha256 });
    displayKeys.push('reference.ref_type', 'reference.period_start', 'reference.period_end');
    return { spans: sr.spans, noteBody: clampNote(csv.fullText, intakeMeta), referenceMeta: csv.metadata };
  }
  return null;
}

export function findExistingReference(store, zone, { sha256 = null, emailMessageId = null } = {}) {
  const existing = store.list(zone, 'sources');
  for (const rec of existing) {
    if (sha256 && (rec?.control?.sha256 === sha256 || rec?.properties?.intake?.sha256 === sha256)) {
      return { matchedBy: 'sha256', record: rec };
    }
    const msgId = rec?.properties?.reference?.email_message_id;
    if (emailMessageId && msgId && String(msgId).trim() === String(emailMessageId).trim()) {
      return { matchedBy: 'email_message_id', record: rec };
    }
  }
  return null;
}

const REF_OPT_FIELDS = [
  ['refType', 'ref_type'],
  ['issuer', 'issuer'],
  ['docDate', 'doc_date'],
  ['periodStart', 'period_start'],
  ['periodEnd', 'period_end'],
  ['emailMessageId', 'email_message_id'],
  ['subject', 'subject'],
  ['from', 'from'],
  ['to', 'to'],
  ['accountRef', 'account_ref'],
  ['parentRefId', 'parent_ref_id'],
  ['supersedes', 'supersedes'],
];

function buildReferenceMetadata(extractedMeta, opts) {
  const out = { ...extractedMeta };
  for (const [optKey, metaKey] of REF_OPT_FIELDS) {
    if (opts[optKey]) out[metaKey] = String(opts[optKey]);
  }
  if (Array.isArray(opts.tags) && opts.tags.length > 0) out.tags = opts.tags.map(String);
  return out;
}

function extractCapturedBody({
  store,
  zone,
  id,
  filename,
  media,
  rawBuf,
  textForCheck,
  sha256,
  storedAsset,
  opts,
  intakeMeta,
  displayKeys,
  representations,
}) {
  const docRep = extractDocumentRepresentation({
    store,
    zone,
    id,
    name: filename,
    meta: media,
    buf: rawBuf,
    text: textForCheck,
    sha256,
    sourceRel: storedAsset.rel,
    intakeMeta,
    displayKeys,
    representations,
  });
  if (docRep) {
    return {
      spans: docRep.spans,
      noteBody: docRep.noteBody,
      extractedMeta: docRep.referenceMeta || {},
      titleHint: docRep.titleHint || null,
    };
  }
  representations.text = storedAsset.rel;
  const sr = buildTextBlockSpans(textForCheck, { sourceFile: storedAsset.rel, sha256 });
  return {
    spans: sr.spans,
    noteBody: clampNote(textForCheck, intakeMeta),
    extractedMeta: inferStatementMetadata(textForCheck, filename, opts.refType || 'reference'),
    titleHint: null,
  };
}

/**
 * Captures an email, PDF, CSV, or statement directly into the immutable `sources` collection.
 * Always stamps trust_status = "not checked" so only a human Confirm raises it to official.
 */
export function captureReference(store, opts = {}) {
  const zone = opts.zone || 'research';
  const privacyTier = tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  if (opts.status === 'official' || opts.trust_status === 'official') {
    throw new Refusal('trust', 'Captured references cannot start as official; confirm them in Studio.');
  }

  const topic = String(opts.topic || 'workspace-main');
  if (!isSafeId(topic)) throw new Refusal('schema', `Invalid topic id: ${topic}`);

  const rawBuf = opts.rawBase64
    ? Buffer.from(String(opts.rawBase64), 'base64')
    : Buffer.from(String(opts.bodyText || opts.text || ''), 'utf8');
  if (rawBuf.length === 0) throw new Refusal('schema', 'Reference capture requires bodyText or rawBase64.');

  const filename = String(opts.filename || (opts.emailMessageId ? 'email.eml' : 'statement.txt'));
  const media = detectMediaKind(filename) || { ext: '.txt', kind: 'note', mime: String(opts.mime || 'text/plain') };
  const textForCheck =
    media.kind === 'note' || media.kind === 'email' || media.kind === 'statement' ? rawBuf.toString('utf8') : '';
  if (textForCheck && HIDDEN_CHAR_RE.test(textForCheck)) {
    throw new Refusal('security', 'Refused reference containing disallowed hidden Unicode characters.');
  }

  const sha256 = sha256Hex(rawBuf);
  const dup = findExistingReference(store, zone, { sha256, emailMessageId: opts.emailMessageId || null });
  if (dup) return { status: 'duplicate', matched_by: dup.matchedBy, record: dup.record };

  const id = `ref_${sha256.slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const storedAsset = storeAssetFile(store, zone, { sha256, filename, ext: media.ext, kind: media.kind, buf: rawBuf });
  const intakeMeta = {
    kind: media.kind,
    original_filename: filename,
    mime: opts.mime || media.mime,
    size_bytes: rawBuf.length,
    sha256,
    ingested_at: nowIso,
  };
  const displayKeys = ['reference.ref_type', 'reference.issuer', 'reference.doc_date'];
  const representations = { original: storedAsset.rel };
  const { spans, noteBody, extractedMeta, titleHint } = extractCapturedBody({
    store,
    zone,
    id,
    filename,
    media,
    rawBuf,
    textForCheck,
    sha256,
    storedAsset,
    opts,
    intakeMeta,
    displayKeys,
    representations,
  });

  const referenceMeta = buildReferenceMetadata(extractedMeta, opts);
  const title = String(opts.title || titleHint || opts.subject || path.basename(filename, media.ext)).trim() || id;
  const cleanGoalIds = [...new Set((Array.isArray(opts.goalIds) ? opts.goalIds : []).filter(Boolean).map(String))];
  const classification = { goal_ids: cleanGoalIds, topics: [topic], status: 'reference' };
  ensureTopicExists(store, zone, topic);
  const record = {
    id,
    topic,
    name: title,
    title,
    rev: 1,
    trust_status: 'not checked',
    status: 'not checked',
    control: { privacy_tier: privacyTier, source: opts.source || 'reference_capture', version: '1.1.0', sha256 },
    classification,
    properties: { display_keys: [...new Set(displayKeys)], intake: intakeMeta, reference: referenceMeta },
    representations,
    spans,
    ...(noteBody ? { note: noteBody } : {}),
  };
  const saved = store.save({ zone, collection: 'sources', id, record, source: opts.source || 'reference_capture' });
  if (zone === 'research') store.rebuildIndex('research');
  return { status: 'captured', record: saved.record };
}

/**
 * Links a Research or Planning record to a canonical Reference in `sources/`.
 * Always creates a `cites` relation with trust_status = "not checked".
 */
export function citeReference(
  store,
  {
    zone = 'research',
    referenceId,
    targetCollection,
    targetId,
    topic = null,
    spanId = null,
    quote = '',
    why = '',
  } = {},
) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  if (!isSafeId(referenceId)) throw new Refusal('schema', `Invalid referenceId: ${String(referenceId)}`);
  if (!CITABLE_TARGET_COLLECTIONS.has(targetCollection)) {
    throw new Refusal('schema', `Collection "${String(targetCollection)}" cannot cite references.`);
  }
  if (!isSafeId(targetId)) throw new Refusal('schema', `Invalid targetId: ${String(targetId)}`);

  const refRec = store.get(zone, 'sources', referenceId);
  if (!refRec) throw new Refusal('not_found', `Reference sources/${referenceId} not found.`);
  const targetRec = store.get(zone, targetCollection, targetId);
  if (!targetRec) throw new Refusal('not_found', `Target record ${targetCollection}/${targetId} not found.`);

  if (spanId) {
    const hasSpan = Array.isArray(refRec.spans) && refRec.spans.some((s) => s.span_id === spanId);
    if (!hasSpan) throw new Refusal('not_found', `Span "${spanId}" not found on sources/${referenceId}.`);
  }

  const resolvedTopic = String(topic || targetRec.topic || refRec.topic || 'workspace-main');
  ensureTopicExists(store, zone, resolvedTopic);
  const relId = `rel-cite-${sha256Hex(`${targetCollection}/${targetId}->sources/${referenceId}:${spanId || ''}`).slice(0, 12)}`;
  const existing = store.get(zone, 'relations', relId);
  const domain = RESEARCH_CITING_COLLECTIONS.has(targetCollection) ? 'research' : 'planning';

  const record = {
    ...(existing || {}),
    id: relId,
    topic: resolvedTopic,
    from: `${targetCollection}/${targetId}`,
    to: `sources/${referenceId}`,
    kind: 'cites',
    label: 'cites reference',
    why: String(why || existing?.why || ''),
    trust_status: 'not checked',
    status: 'not checked',
    rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
    properties: {
      ...(isPlainObject(existing?.properties) ? existing.properties : {}),
      domain,
      target_collection: targetCollection,
      target_id: targetId,
      reference_id: referenceId,
      ...(spanId ? { span_id: String(spanId) } : {}),
      ...(quote ? { quote: String(quote).slice(0, 1000) } : {}),
    },
  };
  const saved = store.save({ zone, collection: 'relations', id: relId, record, source: 'reference_cite' });
  return { status: 'cited', domain, relation: saved.record, usage: getReferenceUsage(store, zone, referenceId) };
}

export function getReferenceUsage(store, zone, referenceId) {
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  const targetKey = `sources/${referenceId}`;
  const research = [];
  const planning = [];
  for (const rel of store.list(zone, 'relations')) {
    if (!rel || (rel.to !== targetKey && rel.from !== targetKey)) continue;
    const other = rel.to === targetKey ? String(rel.from || '') : String(rel.to || '');
    const [col, recId] = other.split('/');
    if (!col || !recId) continue;
    const entry = {
      relation_id: rel.id,
      collection: col,
      id: recId,
      kind: rel.kind || 'cites',
      span_id: rel.properties?.span_id || null,
      quote: rel.properties?.quote || null,
      trust_status: rel.trust_status || 'not checked',
    };
    if (RESEARCH_CITING_COLLECTIONS.has(col)) research.push(entry);
    else if (PLANNING_CITING_COLLECTIONS.has(col)) planning.push(entry);
  }
  return { reference_id: referenceId, research, planning, total: research.length + planning.length };
}
