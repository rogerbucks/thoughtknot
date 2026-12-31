#!/usr/bin/env node
// Unified open-file intake, quarantine, OCR-proposal, and cited-recall CLI/library
// for ThoughtKnot. Writes strictly through VaultStore so both zones share one schema.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OmlxClient, assertNotPrivate } from './omlx-client.mjs';
import { extractDocumentRepresentation } from './references.mjs';
import { Refusal, isSafeId, tierForZone } from './schema.mjs';
import { wasTakenBack } from './space-recheck.mjs';
import {
  autoRuleMetaFields,
  listIntakeEntries,
  listWorkingAutoRules,
  matchWorkingAutoRule,
} from './working-autorules.mjs';
import { createWatchInbox, queryVault, runIntakeCli } from './intake-cli.mjs';
import {
  buildRegionBoxSpans,
  buildShaIndex,
  buildTextBlockSpans,
  createMockOmlxClient,
  ensureTopicExists,
  handleDuplicateFile,
  quarantineFile,
  readPrivateQuarantine,
} from './intake-spans.mjs';
import { readingIn } from './who-writes.mjs';
import { holdStoredFiles, readProposals, storeAssetFile, writeProposalsFile } from './stored-files.mjs';
import {
  DEFAULT_COLLECTION,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_TOPIC,
  INTAKE_COLLECTIONS,
  SUPPORTED_EXTENSIONS,
  detectMediaKind,
  flagSuspectText,
  ensureDir,
  shouldSkipEntry,
  slugifyStem,
  validateInboxFile,
} from './intake-validate.mjs';

export {
  DEFAULT_MAX_FILE_BYTES,
  SUPPORTED_EXTENSIONS,
  buildRegionBoxSpans,
  buildTextBlockSpans,
  createMockOmlxClient,
  detectMediaKind,
  queryVault,
  readPrivateQuarantine,
  readProposals,
  validateInboxFile,
};

const MAX_NOTE_RECORD_CHARS = 120_000;
const OCR_MODES = new Set(['none', 'mock', 'omlx']);
const intakeLocks = new Map();

function withIntakeLock(lockKey, fn) {
  const prev = intakeLocks.get(lockKey) || Promise.resolve();
  const current = prev.then(fn, fn);
  const tail = current.catch(() => {});
  intakeLocks.set(lockKey, tail);
  tail.finally(() => {
    if (intakeLocks.get(lockKey) === tail) intakeLocks.delete(lockKey);
  });
  return current;
}

async function extractImageRepresentation(ctx, intakeMeta, representations) {
  const {
    store,
    zone,
    collection,
    id,
    name,
    meta,
    buf,
    sha256,
    sourceRel,
    nowIso,
    privacyTier,
    ocrMode,
    ocr,
    summary,
  } = ctx;
  intakeMeta.ocr_mode = ocrMode;
  if (!ocr) {
    intakeMeta.ocr_status = 'none';
    return { spans: [], proposalWrittenThisAttempt: false };
  }
  try {
    const ocrResult = await ocr.ocrDrawing({
      imageDataUrl: `data:${meta.mime};base64,${buf.toString('base64')}`,
      hint: slugifyStem(name).replace(/-/g, ' '),
      privacyTier,
    });
    const spans = buildRegionBoxSpans(ocrResult.regions, { sourceFile: sourceRel, sha256, ocrText: ocrResult.ocrText });
    const written = writeProposalsFile(store, zone, id, {
      schema_version: '1.1.0',
      record_id: id,
      collection,
      zone,
      privacy_tier: privacyTier,
      source_file: sourceRel,
      sha256,
      ocr_mode: ocrMode,
      model: ocrResult.model,
      trust_status: 'not checked',
      applied: false,
      generated_at: nowIso,
      suggestions: { ocr_text: ocrResult.ocrText, regions: spans },
    });
    representations.proposals = written.rel;
    intakeMeta.ocr_status = 'proposed';
    intakeMeta.ocr_model = ocrResult.model;
    summary.proposals_written += 1;
    return { spans, proposalWrittenThisAttempt: !written.existed };
  } catch (err) {
    intakeMeta.ocr_status = 'failed';
    intakeMeta.ocr_error_code = err instanceof Refusal ? err.code : 'ocr_error';
    intakeMeta.ocr_error = err instanceof Error ? err.message : String(err);
    return { spans: [], proposalWrittenThisAttempt: false };
  }
}

async function extractRepresentations(ctx) {
  const { name, meta, buf, text, sha256, sourceRel, nowIso } = ctx;
  const intakeMeta = {
    kind: meta.kind,
    original_filename: name,
    mime: meta.mime,
    size_bytes: buf.length,
    sha256,
    ingested_at: nowIso,
  };
  const displayKeys = ['intake.kind', 'intake.original_filename'];
  const representations = { original: sourceRel };
  let spans = [];
  let noteBody = '';
  let referenceMeta = null;
  let titleHint = null;
  let proposalWrittenThisAttempt = false;

  if (meta.kind === 'note') {
    representations.text = sourceRel;
    const sr = buildTextBlockSpans(text, { sourceFile: sourceRel, sha256 });
    spans = sr.spans;
    intakeMeta.line_count = sr.lineCount;
    if (sr.truncated) intakeMeta.spans_truncated = true;
    noteBody =
      text.length > MAX_NOTE_RECORD_CHARS
        ? ((intakeMeta.note_truncated = true), text.slice(0, MAX_NOTE_RECORD_CHARS))
        : text;
    displayKeys.push('intake.line_count');
  } else if (meta.kind === 'audio') {
    intakeMeta.stt_status = 'pending';
    displayKeys.push('intake.stt_status');
  } else if (meta.kind === 'pdf' || meta.kind === 'email' || meta.kind === 'statement') {
    const docRep = extractDocumentRepresentation({ ...ctx, intakeMeta, displayKeys, representations });
    if (docRep) ({ spans, noteBody, referenceMeta = null, titleHint = null } = docRep);
  } else if (meta.kind === 'image') {
    ({ spans, proposalWrittenThisAttempt } = await extractImageRepresentation(ctx, intakeMeta, representations));
    displayKeys.push('intake.ocr_status');
  }
  return {
    intakeMeta,
    displayKeys,
    representations,
    spans,
    noteBody,
    referenceMeta,
    titleHint,
    proposalWrittenThisAttempt,
  };
}

function cleanupFailedIngest(ctx, { id, sha256, sizeBytes, storedAsset, rep, err }) {
  const { store, zone, zoneDir, collection, filePath, summary } = ctx;
  const committedOwner = buildShaIndex(store, zone).has(sha256) || Boolean(store.get(zone, collection, id));
  if (!(err && err.code === 'aborted') && !committedOwner) {
    if (!storedAsset.existed) fs.rmSync(path.join(zoneDir, storedAsset.rel), { force: true });
    if (rep.proposalWrittenThisAttempt && rep.representations.proposals) {
      fs.rmSync(path.join(zoneDir, rep.representations.proposals), { force: true });
    }
  }
  // Nothing is wrong with the file, so it stays where it is.
  if (wasTakenBack(err)) throw err;
  const q = quarantineFile(store, zone, filePath, {
    zone,
    reason: 'save_refused',
    detail: err instanceof Error ? err.message : String(err),
    sizeBytes,
    sha256,
  });
  if (q) {
    summary.items.push(q);
    summary.quarantined += 1;
  }
}

async function ingestValidatedFile(ctx, validation) {
  const { store, zone, zoneDir, collection, topic, cleanGoalIds, filePath, name, folder = '', autoRules = [] } = ctx;
  const { shaIndex, privacyTier, summary } = ctx;
  const { meta, buf, text, sha256, sizeBytes } = validation;
  const existing = shaIndex.get(sha256);
  if (existing) return handleDuplicateFile({ zone, zoneDir, filePath, name, sha256, existing, summary });

  const idPrefix = collection === 'sources' ? 'ref' : collection === 'entities' ? 'ent' : 'it';
  const id = `${idPrefix}_${sha256.slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const autoMatch = folder ? matchWorkingAutoRule(autoRules, { source: 'intake', folder, nowIso }) : null;
  const storedAsset = storeAssetFile(store, zone, { sha256, filename: name, ext: meta.ext, kind: meta.kind, buf });
  const sourceRel = storedAsset.rel;
  const rep = await extractRepresentations({ ...ctx, id, meta, buf, text, sha256, sourceRel, nowIso });
  flagSuspectText(rep.noteBody, rep.intakeMeta, rep.displayKeys);
  if (folder) rep.intakeMeta.folder = folder;
  const isTopicScoped = collection === 'items' || collection === 'sources';
  const classification = {
    goal_ids: cleanGoalIds,
    topics: isTopicScoped ? [topic] : [],
    status: collection === 'sources' ? 'reference' : 'seed',
  };
  const props = { display_keys: [...new Set(rep.displayKeys)], intake: rep.intakeMeta };
  if (rep.referenceMeta) props.reference = rep.referenceMeta;
  if (autoMatch) props.working_autorule_id = autoMatch.rule_id;
  const recordTitle = rep.titleHint || path.basename(name, meta.ext);
  const trustLabel = autoMatch ? 'working' : 'not checked';
  const record = {
    id,
    name: recordTitle,
    ...(collection === 'sources' ? { title: recordTitle } : {}),
    rev: 1,
    trust_status: trustLabel,
    status: trustLabel,
    ...(autoMatch
      ? { expires_at: autoMatch.working_expires_at, working_expires_at: autoMatch.working_expires_at }
      : {}),
    control: { privacy_tier: privacyTier, source: 'intake', version: '1.1.0', sha256 },
    classification,
    properties: props,
    representations: rep.representations,
    spans: rep.spans,
    ...(isTopicScoped ? { topic } : {}),
    ...(rep.noteBody ? { note: rep.noteBody } : {}),
  };
  try {
    if (isTopicScoped) ensureTopicExists(store, zone, topic);
    storeAssetFile(store, zone, { sha256, filename: name, ext: meta.ext, kind: meta.kind, buf });
    const restoreFiles = holdStoredFiles(store, zone, Object.values(rep.representations));
    const saved = store.save({ zone, collection, id, record, source: ctx.source });
    restoreFiles();
    shaIndex.set(sha256, { collection, id });
    fs.rmSync(filePath, { force: true });
    summary.ingested += 1;
    summary.items.push({
      status: 'ingested',
      collection,
      id: saved.record.id,
      original_filename: name,
      kind: meta.kind,
      sha256,
      source_file: sourceRel,
      proposals: rep.representations.proposals || null,
      spans_count: rep.spans.length,
      ocr_status: rep.intakeMeta.ocr_status || null,
      stt_status: rep.intakeMeta.stt_status || null,
      trust_status: saved.record.trust_status,
      ...autoRuleMetaFields(autoMatch),
    });
  } catch (err) {
    cleanupFailedIngest(ctx, { id, sha256, sizeBytes, storedAsset, rep, err });
  }
}

export async function runIntake(store, opts = {}) {
  const zone = opts.zone ?? 'research';
  tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  return withIntakeLock(`${path.resolve(store.vaultRoot)}:${zone}`, () =>
    readingIn(() => runIntakeUnlocked(store, { ...opts, zone })),
  );
}

async function runIntakeUnlocked(
  store,
  {
    zone = 'research',
    collection = DEFAULT_COLLECTION,
    topic = DEFAULT_TOPIC,
    goalIds = [],
    ocrMode = 'none',
    omlxClient = null,
    maxBytes = DEFAULT_MAX_FILE_BYTES,
    source = 'intake',
  } = {},
) {
  const privacyTier = tierForZone(zone);
  if (zone === 'private') store.keyRing.requireKey();
  if (!OCR_MODES.has(ocrMode))
    throw new Refusal('schema', `Unknown ocrMode "${String(ocrMode)}". Use none, mock, or omlx.`);
  if (ocrMode === 'omlx') assertNotPrivate(privacyTier);
  if (!INTAKE_COLLECTIONS.has(collection))
    throw new Refusal(
      'schema',
      `Intake collection must be "items", "entities", or "sources", got "${String(collection)}".`,
    );
  if ((collection === 'items' || collection === 'sources') && !isSafeId(topic))
    throw new Refusal('schema', `Invalid topic id: ${String(topic)}`);

  const zoneDir = store.zoneDir(zone);
  if (zone === 'private') ensureDir(zoneDir, 0o700);
  const inboxDir = path.join(zoneDir, 'inbox');
  ensureDir(inboxDir, zone === 'private' ? 0o700 : 0o755);

  const entries = listIntakeEntries(inboxDir, shouldSkipEntry);
  const autoRules = listWorkingAutoRules(store, zone);
  const shaIndex = buildShaIndex(store, zone);
  const ocr = ocrMode === 'mock' ? createMockOmlxClient() : ocrMode === 'omlx' ? omlxClient || new OmlxClient() : null;
  const cleanGoalIds = [...new Set((Array.isArray(goalIds) ? goalIds : []).filter(Boolean).map(String))];
  const summary = {
    zone,
    collection,
    ocr_mode: ocrMode,
    scanned: entries.length,
    ingested: 0,
    duplicates: 0,
    quarantined: 0,
    proposals_written: 0,
    items: [],
  };

  for (const { filePath, name, folder } of entries) {
    let validation;
    try {
      validation = validateInboxFile(filePath, { zone, maxBytes });
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      const q = quarantineFile(store, zone, filePath, {
        zone,
        reason: 'invalid_content',
        detail: err instanceof Error ? err.message : String(err),
      });
      if (q) (summary.items.push(q), (summary.quarantined += 1));
      continue;
    }
    if (!validation.ok) {
      const q = quarantineFile(store, zone, filePath, { zone, ...validation });
      if (q) (summary.items.push(q), (summary.quarantined += 1));
      continue;
    }
    const base = { store, zone, zoneDir, collection, topic, cleanGoalIds, shaIndex, privacyTier, ocrMode, ocr, source };
    await ingestValidatedFile({ ...base, filePath, name, folder, autoRules, summary }, validation);
  }
  if (zone === 'research' && summary.ingested > 0) store.rebuildIndex('research');
  return summary;
}

export const watchInbox = createWatchInbox(runIntake);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runIntakeCli(process.argv.slice(2), { runIntake, watchInbox })
    .then((code) => {
      if (code) process.exit(code);
    })
    .catch((err) => {
      console.error(
        err instanceof Refusal ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err),
      );
      process.exit(1);
    });
}
