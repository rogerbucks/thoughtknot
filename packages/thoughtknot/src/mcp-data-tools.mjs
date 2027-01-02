// Generic Tier 2 MCP data tools: propose records, read derived rollups, and list types/views.
import crypto from 'node:crypto';
import {
  applyExternalProposalScope,
  assertExternalProposalCollection,
  assertExternalProposalRefs,
  assertExternalProposalTopicId,
  buildDerivedSummary,
  compactCommit,
  parseDetail,
  summarizeSection,
  validateCandidateMedia,
  extractProposalInputs,
} from './mcp-data-tools-helpers.mjs';
import { FINANCE_SUMS } from './ai-tool-jobs.mjs';
import { primaryFinanceCurrency } from './language-settings.mjs';
import { stripFinanceFromDerived } from './leave-out.mjs';
import { repeatsCheckedRecord } from './checked-records.mjs';
import { startOf, versionOf } from './core-repo-several.mjs';
import { DATA_MCP_TOOLS } from './mcp-data-tools-schema.mjs';
import { formatDerivedText, formatTypesText } from './mcp-text-format.mjs';
import { isCollectionAllowed } from './mcp-scope.mjs';
import { computeMissionDerived } from './mission-derived.mjs';
import { Refusal, TRUST_LABELS, checkRecordSave, isPlainObject, isSafeId } from './schema.mjs';
import { assertLiveMissionWrite, readLiveOrLocalGet, readLiveOrLocalList } from './sqlcipher-adapter.mjs';
import { deriveCollectionLists, listTypes } from './type-registry.mjs';
import { listViews } from './view-registry.mjs';

export { DATA_MCP_TOOLS };

const ZONE = 'research';
const okRes = (id, text, sc) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent: sc },
});
const genId = (col, ctx) =>
  typeof ctx.makeId === 'function'
    ? String(ctx.makeId(col))
    : `${col}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

async function prepareProposalItem(raw, { col, args, ctx, isLiveMission, restoredSet, trustedSet }) {
  if (!isPlainObject(raw)) throw new Refusal('schema', 'Each record must be a plain object.');
  if (raw.zone !== undefined && raw.zone !== ZONE) {
    throw new Refusal('forbidden', 'MCP writes are strictly limited to Tier 2 research/; private/ is forbidden.');
  }
  if (raw.trust_status === 'official' || raw.status === 'official') {
    throw new Refusal('trust', 'AI proposals cannot set trust_status="official" or status="official".');
  }
  const scope = ctx.scope || null;
  const hasCallerId = raw.id !== undefined && raw.id !== null && raw.id !== '';
  assertExternalProposalTopicId(scope, col, raw, hasCallerId);
  const recId = hasCallerId ? (scope?.isExternal ? String(raw.id).trim() : String(raw.id)) : genId(col, ctx);
  if (!isSafeId(recId)) throw new Refusal('schema', `Invalid record id: ${String(recId)}`);
  const existing = hasCallerId
    ? isLiveMission && ctx.sqlcipherAdapter
      ? await readLiveOrLocalGet(ctx, ZONE, col, recId)
      : ctx.store.get(ZONE, col, recId)
    : null;
  assertExternalProposalRefs(scope, col, raw, existing, ctx.store);
  // Before anything of a list is saved, so that it is saved whole or not at all.
  const start = existing && versionOf(existing) ? startOf(recId) : undefined;
  let candidate = { ...(existing || {}), ...raw, id: recId, trust_status: 'not checked', source: 'ai' };
  delete candidate.verifiedAt;
  delete candidate.verified_at;
  if (col !== 'topics' && (restoredSet.has(col) || isLiveMission) && !scope?.isExternal) {
    candidate.topic = String(raw.topic || args.topic || existing?.topic || 'workspace-main');
  }
  if (trustedSet.has(col) && (raw.status === undefined || TRUST_LABELS.includes(raw.status))) {
    candidate.status = 'not checked';
  }
  candidate = applyExternalProposalScope(candidate, { scope, col, recId, raw, args, existing });
  validateCandidateMedia(candidate);
  const baseRev = existing && typeof existing.rev === 'number' ? existing.rev : 0;
  candidate.rev = typeof raw.rev === 'number' && raw.rev > baseRev ? raw.rev : baseRev + 1;
  const checked = checkRecordSave({
    collection: col,
    id: recId,
    record: candidate,
    zone: ZONE,
    source: 'ai',
    stored: existing,
  });
  return {
    recId,
    existing,
    start,
    checked,
    changedFields: Object.keys(raw),
    rawEtag: raw.etag ? String(raw.etag) : null,
  };
}

async function commitProposalItem(item, { col, reason, ctx, isLiveMission, restoredSet }) {
  const { sqlcipherAdapter, store, ensureStarterTopic, recordJournal } = ctx;
  const entryReason = reason || `${item.existing ? 'Proposed update to' : 'Proposed'} ${col}/${item.recId}`;
  const log = (recordId, action, after) =>
    recordJournal?.({ collection: col, recordId, action, before: item.existing, after, summary: entryReason });
  if (repeatsCheckedRecord(item.existing, item.checked, ZONE, isLiveMission ? ['etag', 'store'] : [])) {
    const storage = sqlcipherAdapter && isLiveMission ? 'sqlcipher' : 'local';
    return compactCommit(item.recId, 'unchanged', storage, item.existing, [], item.existing.etag || null);
  }
  if (sqlcipherAdapter && isLiveMission) {
    const { id: _id, etag: _etag, store: _store, rev: _rev, ...body } = item.checked;
    const isRevStated = item.start !== undefined;
    const expectedEtag = isRevStated ? `rev:${item.start}` : item.rawEtag || item.existing?.etag || null;
    const saved = expectedEtag
      ? await sqlcipherAdapter.patch({
          zone: ZONE,
          store: col,
          id: item.recId,
          patch: body,
          expectedEtag,
          isRevStated,
          reason: entryReason,
          actorKind: 'ai',
        })
      : await sqlcipherAdapter.create({
          zone: ZONE,
          store: col,
          payload: { ...body, id: item.recId },
          reason: entryReason,
          actorKind: 'ai',
        });
    const savedId = String(saved?.itemId || saved?.item?.id || item.recId);
    const after = saved?.item?.payload ? { ...saved.item.payload, id: savedId } : { ...item.checked, id: savedId };
    const action = expectedEtag ? 'update' : 'create';
    log(savedId, action, after);
    return compactCommit(savedId, action, 'sqlcipher', after, item.changedFields, saved?.etag || expectedEtag);
  }
  if (col !== 'topics' && restoredSet.has(col) && ensureStarterTopic) ensureStarterTopic(item.checked.topic);
  const saved = store.save({ zone: ZONE, collection: col, id: item.recId, record: item.checked, source: 'ai' });
  const action = item.existing ? 'update' : 'create';
  log(item.recId, action, saved.record);
  return compactCommit(item.recId, action, 'local', saved.record, item.changedFields, null);
}

async function handleProposeRecord(id, args, ctx) {
  const lists = deriveCollectionLists();
  const col = String(args.collection || '');
  assertExternalProposalCollection(ctx.scope || null, col, args);
  if (!lists.APP_WRITABLE_COLLECTIONS.has(col)) {
    throw new Refusal('schema', `Collection is not writable via MCP: ${col}`);
  }
  const { mode, items } = extractProposalInputs(args);
  const isLiveMission = lists.LIVE_MISSION_STORES.includes(col);
  if (isLiveMission) assertLiveMissionWrite(col, ctx.sqlcipherAdapter, ctx.sqlcipherConfigured);
  const restoredSet = new Set(lists.RESTORED_COLLECTIONS);
  const trustedSet = lists.TRUSTED_COLLECTIONS;
  const seenIds = new Set();
  const prepared = [];
  for (const raw of items) {
    const item = await prepareProposalItem(raw, { col, args, ctx, isLiveMission, restoredSet, trustedSet });
    if (seenIds.has(item.recId)) throw new Refusal('schema', `Duplicate record id in batch: ${item.recId}`);
    seenIds.add(item.recId);
    prepared.push(item);
  }
  const reason = args.reason ? String(args.reason) : '';
  const results = [];
  for (const item of prepared) {
    results.push(await commitProposalItem(item, { col, reason, ctx, isLiveMission, restoredSet }));
  }
  const storage = results[0]?.storage || (isLiveMission && ctx.sqlcipherAdapter ? 'sqlcipher' : 'local');
  const text =
    mode === 'single'
      ? `Proposed ${col}/${results[0].id} (${results[0].action}, ${storage}, trust_status="${results[0].trust_status}").`
      : `Proposed ${results.length} ${col} record(s) (${storage}, trust_status="${[...new Set(results.map((r) => r.trust_status))].join('", "')}").`;
  const sc = {
    zone: ZONE,
    collection: col,
    mode,
    count: results.length,
    results,
    ...(mode === 'single' ? { saved: results[0] } : {}),
  };
  return okRes(id, text, sc);
}

async function handleGetDerived(id, args, ctx) {
  const cashFloor = args.cashFloor == null ? 0 : Number(args.cashFloor);
  if (!Number.isFinite(cashFloor)) throw new Refusal('schema', 'cashFloor must be a finite number.');
  const requestedDetail = args.detail !== undefined && args.detail !== null ? parseDetail(args.detail) : null;
  const hasSectionFilter = args.section != null || args.sections != null;
  const effectiveDetail = requestedDetail || (hasSectionFilter ? 'full' : 'summary');
  const missionStores = {};
  for (const col of deriveCollectionLists().LIVE_MISSION_STORES) {
    missionStores[col] = await readLiveOrLocalList(ctx, ZONE, col, null);
  }
  const isWithoutFinance = Boolean(ctx.leaveOut?.includes('finance'));
  const { currency: primaryCurrency, fallback: fallbackCurrency } = isWithoutFinance
    ? { currency: null, fallback: 'AUD' }
    : primaryFinanceCurrency(ctx.appSettings);
  const rawDerived = computeMissionDerived(missionStores, {
    today: args.today ? String(args.today) : null,
    cashFloor,
    primaryCurrency,
    fallbackCurrency,
  });
  const derived = isWithoutFinance ? stripFinanceFromDerived(rawDerived) : rawDerived;
  let keys = Object.keys(derived).filter((key) => !isWithoutFinance || !FINANCE_SUMS.includes(key));
  if (hasSectionFilter) {
    if (args.sections != null && !Array.isArray(args.sections)) {
      throw new Refusal('schema', 'sections must be an array of section keys.');
    }
    keys = [
      ...new Set([...(args.section != null ? [String(args.section)] : []), ...(args.sections || []).map(String)]),
    ];
    for (const k of keys) {
      if (!Object.prototype.hasOwnProperty.call(derived, k))
        throw new Refusal('schema', `Unknown derived section: ${k}`);
      if (isWithoutFinance && FINANCE_SUMS.includes(k)) {
        throw new Refusal('forbidden', "Finance isn't included.");
      }
    }
  }
  const selected = Object.fromEntries(keys.map((k) => [k, derived[k]]));
  const { summary, text } = isWithoutFinance ? { summary: {}, text: '' } : buildDerivedSummary(derived);
  const sectionCounts = Object.fromEntries(keys.map((k) => [k, summarizeSection(derived[k])]));
  const sc = {
    zone: ZONE,
    storage: ctx.sqlcipherAdapter ? 'sqlcipher' : 'local',
    detail: effectiveDetail,
    summary,
    sections: keys,
    ...(effectiveDetail === 'full' ? { derived: selected } : { sectionCounts }),
  };
  const outText = formatDerivedText(text, {
    detail: effectiveDetail,
    sectionCounts,
    derived: effectiveDetail === 'full' ? selected : null,
  });
  return okRes(id, outText, sc);
}

const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj[k]]));

function handleListTypes(id, args, ctx) {
  const scope = ctx?.scope || null;
  const detail = parseDetail(args.detail);
  const filter = {};
  if (args.group) filter.group = String(args.group);
  if (args.writableOnly === true) filter.writable = true;
  const rawTypes = listTypes(Object.keys(filter).length ? filter : null).filter((t) =>
    scope?.isExternal ? isCollectionAllowed(scope, t.id) : true,
  );
  const includeViews = args.includeViews !== false;
  const rawViews = includeViews
    ? listViews().filter((v) =>
        scope?.isExternal ? v.researchScoped === true && v.stores.every((s) => isCollectionAllowed(scope, s)) : true,
      )
    : [];
  const typeKeys = ['id', 'label', 'group', 'writable', 'liveMission', 'trusted'];
  const viewKeys = ['id', 'label', 'group', 'researchScoped', 'publishable', 'supportsNotes'];
  const types = detail === 'full' ? rawTypes : rawTypes.map((t) => pick(t, typeKeys));
  const views = detail === 'full' ? rawViews : rawViews.map((v) => pick(v, viewKeys));
  const text = formatTypesText(types, views, detail, includeViews);
  return okRes(id, text, {
    zone: ZONE,
    detail,
    typeCount: types.length,
    viewCount: views.length,
    types,
    ...(includeViews ? { views } : {}),
  });
}

export async function handleDataToolCall(id, toolName, args, ctx) {
  if (toolName === 'thoughtknot_propose_record') return handleProposeRecord(id, args, ctx);
  if (toolName === 'thoughtknot_get_derived') return handleGetDerived(id, args, ctx);
  if (toolName === 'thoughtknot_list_types') return handleListTypes(id, args, ctx);
  return null;
}
