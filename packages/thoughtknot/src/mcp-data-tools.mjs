// Generic Tier 2 MCP data tools: propose records, read derived rollups, and list types/views.
import crypto from 'node:crypto';
import { validateMediaBlocks } from './core-repo-multimedia-ink.mjs';
import { computeMissionDerived } from './mission-derived.mjs';
import { Refusal, TRUST_LABELS, checkRecordSave, isPlainObject, isSafeId } from './schema.mjs';
import { assertLiveMissionWrite, readLiveOrLocalGet, readLiveOrLocalList } from './sqlcipher-adapter.mjs';
import { deriveCollectionLists, listTypes } from './type-registry.mjs';
import { listViews } from './view-registry.mjs';

const ZONE = 'research';
const MAX_BATCH = 50;
const prop = (type, description, extra) => ({ type, description, ...extra });

export const DATA_MCP_TOOLS = Object.freeze([
  {
    name: 'thoughtknot_propose_record',
    title: 'Propose Typed Research Record',
    description:
      'Create/update one record or a batch (max 50) in a writable Tier 2 research/ collection. Forces trust_status="not checked" and source="ai", validates media blocks, and routes live Mission stores through SQLCipher fail-closed.',
    inputSchema: {
      type: 'object',
      required: ['collection'],
      properties: {
        collection: prop('string', 'Writable collection id from thoughtknot_list_types.'),
        id: prop('string', 'Optional safe record id for single-record create/update.'),
        record: prop('object', 'Single record payload (mutually exclusive with records).'),
        records: prop('array', 'Batch up to 50 payloads (mutually exclusive with record).', {
          maxItems: MAX_BATCH,
          items: { type: 'object' },
        }),
        topic: prop('string', 'Optional default workspace topic id.'),
        reason: prop('string', 'Optional short journal/audit reason.'),
      },
    },
  },
  {
    name: 'thoughtknot_get_derived',
    title: 'Get Derived Mission Rollups',
    description:
      'Read-only Tier 2 rollup query over live Mission stores (spend_plan, assets, spend_12m, contracts, proof_registry, etc.) plus a concise plain-English summary.',
    inputSchema: {
      type: 'object',
      properties: {
        sections: prop('array', 'Section keys to return (omit for all).', { items: { type: 'string' } }),
        today: prop('string', 'Optional YYYY-MM-DD reference date.'),
        cashFloor: prop('number', 'Optional cash floor threshold for crunch-month detection.'),
      },
    },
  },
  {
    name: 'thoughtknot_list_types',
    title: 'List ThoughtKnot Data Types & Views',
    description: 'Read-only catalog of registered ThoughtKnot data types (with fields[]) and top-level views.',
    inputSchema: {
      type: 'object',
      properties: {
        group: prop('string', 'Optional group filter (workspace, later, mission, system).'),
        writableOnly: prop('boolean', 'When true, return only writable data types.'),
        includeViews: prop('boolean', 'Include registered top-level views (default true).'),
      },
    },
  },
]);

const okRes = (id, text, sc) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent: sc },
});
const genId = (col, ctx) =>
  typeof ctx.makeId === 'function'
    ? String(ctx.makeId(col))
    : `${col}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
const fmtMoney = (n, cur) => `${cur} ${(Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

function extractProposalInputs(args) {
  const hasSingle = args.record !== undefined;
  const hasBatch = args.records !== undefined;
  if (hasSingle === hasBatch)
    throw new Refusal('schema', 'Provide either record (single) or records (batch up to 50), not both or neither.');
  if (hasBatch) {
    if (!Array.isArray(args.records) || args.records.length === 0)
      throw new Refusal('schema', 'records must be a non-empty array.');
    if (args.records.length > MAX_BATCH)
      throw new Refusal('schema', `Batch limit exceeded: max ${MAX_BATCH} records per call.`);
    return { mode: 'batch', items: args.records };
  }
  if (!isPlainObject(args.record)) throw new Refusal('schema', 'record must be a plain object.');
  return { mode: 'single', items: [args.id !== undefined ? { ...args.record, id: args.id } : args.record] };
}

async function prepareProposalItem(raw, { col, args, ctx, isLiveMission, restoredSet, trustedSet }) {
  if (!isPlainObject(raw)) throw new Refusal('schema', 'Each record must be a plain object.');
  if (raw.zone !== undefined && raw.zone !== ZONE)
    throw new Refusal('forbidden', 'MCP writes are strictly limited to Tier 2 research/; private/ is forbidden.');
  if (raw.trust_status === 'official' || raw.status === 'official')
    throw new Refusal('trust', 'AI proposals cannot set trust_status="official" or status="official".');
  const hasCallerId = raw.id !== undefined && raw.id !== null && raw.id !== '';
  const recId = hasCallerId ? String(raw.id) : genId(col, ctx);
  if (!isSafeId(recId)) throw new Refusal('schema', `Invalid record id: ${String(recId)}`);
  const existing = hasCallerId
    ? isLiveMission && ctx.sqlcipherAdapter
      ? await readLiveOrLocalGet(ctx, ZONE, col, recId)
      : ctx.store.get(ZONE, col, recId)
    : null;
  const candidate = { ...(existing || {}), ...raw, id: recId, trust_status: 'not checked', source: 'ai' };
  delete candidate.verifiedAt;
  if (col !== 'topics' && (restoredSet.has(col) || isLiveMission))
    candidate.topic = String(raw.topic || args.topic || existing?.topic || 'workspace-main');
  if (trustedSet.has(col) && (raw.status === undefined || TRUST_LABELS.includes(raw.status)))
    candidate.status = 'not checked';
  if (candidate.blocks !== undefined) {
    candidate.blocks = validateMediaBlocks(candidate.blocks, { privacyTier: 'tier2_research' });
  }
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
  return { recId, existing, checked, rawEtag: raw.etag ? String(raw.etag) : null };
}

async function commitProposalItem(item, { col, reason, ctx, isLiveMission, restoredSet }) {
  const { sqlcipherAdapter, store, ensureStarterTopic, recordJournal } = ctx;
  const entryReason = reason || `${item.existing ? 'Proposed update to' : 'Proposed'} ${col}/${item.recId}`;
  const log = (recordId, action, after) =>
    recordJournal?.({ collection: col, recordId, action, before: item.existing, after, summary: entryReason });
  if (sqlcipherAdapter && isLiveMission) {
    const { id: _id, etag: _etag, store: _store, rev: _rev, ...body } = item.checked;
    const expectedEtag = item.rawEtag || item.existing?.etag || null;
    const actorKind = 'ai';
    const saved = expectedEtag
      ? await sqlcipherAdapter.patch({
          zone: ZONE,
          store: col,
          id: item.recId,
          patch: body,
          expectedEtag,
          reason: entryReason,
          actorKind,
        })
      : await sqlcipherAdapter.create({
          zone: ZONE,
          store: col,
          payload: { ...body, id: item.recId },
          reason: entryReason,
          actorKind,
        });
    const savedId = String(saved?.itemId || saved?.item?.id || item.recId);
    const after = saved?.item?.payload ? { ...saved.item.payload, id: savedId } : { ...item.checked, id: savedId };
    const action = expectedEtag ? 'update' : 'create';
    log(savedId, action, after);
    return { id: savedId, action, storage: 'sqlcipher', etag: saved?.etag || expectedEtag, record: after };
  }
  if (col !== 'topics' && restoredSet.has(col) && ensureStarterTopic) ensureStarterTopic(item.checked.topic);
  const saved = store.save({ zone: ZONE, collection: col, id: item.recId, record: item.checked, source: 'ai' });
  const action = item.existing ? 'update' : 'create';
  log(item.recId, action, saved.record);
  return { id: item.recId, action, storage: 'local', record: saved.record };
}

async function handleProposeRecord(id, args, ctx) {
  const lists = deriveCollectionLists();
  const col = String(args.collection || '');
  if (!lists.APP_WRITABLE_COLLECTIONS.has(col)) {
    throw new Refusal('schema', `Collection is not writable via MCP: ${col}`);
  }
  const { mode, items } = extractProposalInputs(args);
  const isLiveMission = lists.LIVE_MISSION_STORES.includes(col);
  if (isLiveMission) assertLiveMissionWrite(col, ctx.sqlcipherAdapter, ctx.sqlcipherConfigured);

  const restoredSet = new Set(lists.RESTORED_COLLECTIONS);
  const trustedSet = lists.TRUSTED_COLLECTIONS;
  const prepared = [];
  for (const raw of items)
    prepared.push(await prepareProposalItem(raw, { col, args, ctx, isLiveMission, restoredSet, trustedSet }));
  const reason = args.reason ? String(args.reason) : '';
  const results = [];
  for (const item of prepared)
    results.push(await commitProposalItem(item, { col, reason, ctx, isLiveMission, restoredSet }));
  const storage = results[0]?.storage || (isLiveMission && ctx.sqlcipherAdapter ? 'sqlcipher' : 'local');
  const text =
    mode === 'single'
      ? `Proposed ${col}/${results[0].id} (${results[0].action}, ${storage}, trust_status="not checked").`
      : `Proposed ${results.length} ${col} record(s) (${storage}, trust_status="not checked").`;
  const sc = { zone: ZONE, collection: col, mode, count: results.length, results };
  if (mode === 'single') sc.saved = results[0];
  return okRes(id, text, sc);
}

function buildDerivedSummary(derived) {
  const { currency, crunch_months, monthly_ongoing_total } = derived.spend_plan;
  const net_equity = derived.assets.totals.net_equity;
  const one_off_12m = derived.spend_12m.one_off_12m;
  const mixed_currency_warnings = [
    ...new Set(
      [derived.assets, derived.spend_plan, derived.spend_12m].map((x) => x.mixed_currency_warning).filter(Boolean),
    ),
  ];
  const parts = [
    `Net equity: ${fmtMoney(net_equity, currency)}`,
    `Ongoing spend: ${fmtMoney(monthly_ongoing_total, currency)}/mo`,
    `12m one-off: ${fmtMoney(one_off_12m, currency)}`,
    `Crunch months: ${crunch_months.length ? crunch_months.join(', ') : 'none'}`,
    ...(mixed_currency_warnings.length ? [`Warnings: ${mixed_currency_warnings.join(' | ')}`] : []),
  ];
  return {
    summary: { currency, crunch_months, net_equity, monthly_ongoing_total, one_off_12m, mixed_currency_warnings },
    text: parts.join(' · '),
  };
}

async function handleGetDerived(id, args, ctx) {
  const cashFloor = args.cashFloor == null ? 0 : Number(args.cashFloor);
  if (!Number.isFinite(cashFloor)) throw new Refusal('schema', 'cashFloor must be a finite number.');
  const missionStores = {};
  for (const col of deriveCollectionLists().LIVE_MISSION_STORES) {
    missionStores[col] = await readLiveOrLocalList(ctx, ZONE, col, null);
  }
  const derived = computeMissionDerived(missionStores, { today: args.today ? String(args.today) : null, cashFloor });
  let selected = derived;
  if (args.sections != null) {
    if (!Array.isArray(args.sections)) throw new Refusal('schema', 'sections must be an array of section keys.');
    selected = {};
    for (const rawKey of args.sections) {
      const key = String(rawKey);
      if (!Object.prototype.hasOwnProperty.call(derived, key))
        throw new Refusal('schema', `Unknown derived section: ${key}`);
      selected[key] = derived[key];
    }
  }
  const { summary, text } = buildDerivedSummary(derived);
  const sc = {
    zone: ZONE,
    storage: ctx.sqlcipherAdapter ? 'sqlcipher' : 'local',
    summary,
    sections: Object.keys(selected),
    derived: selected,
  };
  return okRes(id, text, sc);
}

function handleListTypes(id, args) {
  const filter = {};
  if (args.group) filter.group = String(args.group);
  if (args.writableOnly === true) filter.writable = true;
  const types = listTypes(Object.keys(filter).length ? filter : null);
  const includeViews = args.includeViews !== false;
  const views = includeViews ? listViews() : [];
  const text = includeViews
    ? `Listed ${types.length} data type(s) and ${views.length} view(s).`
    : `Listed ${types.length} data type(s).`;
  return okRes(id, text, {
    zone: ZONE,
    typeCount: types.length,
    viewCount: views.length,
    types,
    ...(includeViews ? { views } : {}),
  });
}

export async function handleDataToolCall(id, toolName, args, ctx) {
  if (toolName === 'thoughtknot_propose_record') return handleProposeRecord(id, args, ctx);
  if (toolName === 'thoughtknot_get_derived') return handleGetDerived(id, args, ctx);
  if (toolName === 'thoughtknot_list_types') return handleListTypes(id, args);
  return null;
}
