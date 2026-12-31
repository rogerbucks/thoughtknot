// Pure helpers for generic Tier 2 MCP data tools: media URL checks, compact commits, and derived summaries.
import { validateMediaBlocks } from './core-repo-multimedia-ink.mjs';
import { containsPrivatePathSegment, isSafeMediaUrl, validateContentMediaBlocks } from './core-security.mjs';
import {
  assertScopedWriteAllowed,
  isCollectionAllowed,
  resolveProposalTopic,
  stampExternalProvenance,
  topicInScope,
  uniformScopeRefusal,
} from './mcp-scope.mjs';
import { DATA_TOOL_MAX_BATCH as MAX_BATCH } from './mcp-data-tools-schema.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const EXTRA_URL_FIELDS = ['src', 'source_url', 'media_url'];
const fmtMoney = (n, cur) => `${cur} ${(Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export function parseDetail(raw) {
  const val = raw === undefined || raw === null ? 'summary' : String(raw);
  if (val !== 'summary' && val !== 'full') throw new Refusal('schema', 'detail must be "summary" or "full".');
  return val;
}

function checkUrlFields(obj) {
  if (!isPlainObject(obj)) return;
  for (const field of EXTRA_URL_FIELDS) {
    const val = obj[field];
    if (val === undefined || val === null || val === '') continue;
    if (containsPrivatePathSegment(val)) {
      throw new Refusal('forbidden', `Tier 1 private path cannot be embedded in ${field}.`);
    }
    if (!isSafeMediaUrl(val)) {
      throw new Refusal('schema', `${field} must use https://, data:image|audio|video/*, or a safe relative path.`);
    }
  }
}

export function validateCandidateMedia(candidate) {
  checkUrlFields(candidate);
  if (candidate.blocks !== undefined) {
    candidate.blocks = validateMediaBlocks(candidate.blocks, { privacyTier: 'tier2_research' });
    for (const blk of candidate.blocks) checkUrlFields(blk);
  }
  if (candidate.content_json === undefined) return;
  validateContentMediaBlocks(candidate.content_json, 'tier2_research', validateMediaBlocks);
  let parsed = candidate.content_json;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      return;
    }
  }
  if (!isPlainObject(parsed)) return;
  checkUrlFields(parsed);
  if (Array.isArray(parsed.blocks)) {
    for (const blk of parsed.blocks) checkUrlFields(blk);
    if (isPlainObject(candidate.content_json)) {
      candidate.content_json = {
        ...candidate.content_json,
        blocks: validateMediaBlocks(parsed.blocks, { privacyTier: 'tier2_research' }),
      };
    }
  }
}

export const compactCommit = (id, action, storage, rec, changedFields, etag) => ({
  id,
  action,
  storage,
  ...(etag ? { etag } : {}),
  rev: rec?.rev ?? null,
  trust_status: rec?.trust_status ?? 'not checked',
  ...(rec?.status !== undefined ? { status: rec.status } : {}),
  source: rec?.source ?? 'ai',
  ...(rec?.topic !== undefined ? { topic: rec.topic } : {}),
  changedFields,
});

export function summarizeSection(val) {
  if (Array.isArray(val)) return val.length;
  if (!isPlainObject(val)) return val;
  if (Array.isArray(val.items)) return val.items.length;
  if (Array.isArray(val.milestones)) return val.milestones.length;
  if (Array.isArray(val.all)) {
    return { active: val.active?.length || 0, dormant: val.dormant?.length || 0, total: val.all.length };
  }
  if (isPlainObject(val.lenses)) {
    return Object.fromEntries(
      Object.entries(val.lenses).map(([k, l]) => [k, { nodes: l.nodes?.length || 0, edges: l.edges?.length || 0 }]),
    );
  }
  if (Object.prototype.hasOwnProperty.call(val, 'net_equity') || isPlainObject(val.totals)) {
    return val.totals || val;
  }
  if (Object.prototype.hasOwnProperty.call(val, 'monthly_ongoing_total')) {
    return {
      monthly_ongoing_total: val.monthly_ongoing_total,
      one_off_total: val.one_off_total,
      min_closing_cash: val.min_closing_cash,
      crunch_months: val.crunch_months?.length || 0,
    };
  }
  if (Object.prototype.hasOwnProperty.call(val, 'one_off_12m')) return { one_off_12m: val.one_off_12m };
  return Object.fromEntries(Object.entries(val).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v]));
}

export function buildDerivedSummary(derived) {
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

export function assertExternalProposalCollection(scope, col, args) {
  if (!scope?.isExternal) return;
  assertScopedWriteAllowed(scope, { col });
  if (!isCollectionAllowed(scope, col)) throw uniformScopeRefusal();
  if (col === 'topics' && !scope.allowCreateTopics) throw uniformScopeRefusal();
  const argTopic = args.topic !== undefined && args.topic !== null ? String(args.topic).trim() : '';
  if (col === 'topics' && argTopic && !topicInScope(scope, argTopic)) throw uniformScopeRefusal();
}

export function assertExternalProposalTopicId(scope, col, raw, hasCallerId) {
  if (!scope?.isExternal || col !== 'topics') return;
  const callerId = hasCallerId ? String(raw.id).trim() : '';
  if (!callerId || !callerId.startsWith(scope.topicPrefix)) throw uniformScopeRefusal();
}

export function assertExternalProposalRefs(scope, col, raw, existing, store) {
  if (!scope?.isExternal) return;
  const refs = [];
  if (col === 'relations') {
    const fromRef = raw.from ?? existing?.from;
    const toRef = raw.to ?? existing?.to;
    if (fromRef) refs.push({ value: String(fromRef), store });
    if (toRef) refs.push({ value: String(toRef), store });
  }
  if (col === 'placements') {
    const parentRef = raw.parent_id ?? raw.page ?? existing?.parent_id ?? existing?.page;
    const childRef = raw.child_id ?? raw.el?.id ?? existing?.child_id ?? existing?.el?.id;
    if (parentRef) refs.push({ value: String(parentRef), store });
    if (childRef) refs.push({ value: String(childRef), store });
  }
  assertScopedWriteAllowed(scope, { col, existing, refs, store });
}

export function applyExternalProposalScope(candidate, { scope, col, recId, raw, args, existing }) {
  if (!scope?.isExternal) return candidate;
  const next = { ...candidate };
  if (col === 'topics') {
    const rawTopic = raw.topic !== undefined && raw.topic !== null ? String(raw.topic).trim() : '';
    if (rawTopic && !topicInScope(scope, rawTopic)) throw uniformScopeRefusal();
    next.topic = recId;
  } else {
    next.topic = resolveProposalTopic(scope, raw.topic ?? args.topic ?? existing?.topic);
  }
  if (isPlainObject(next.classification)) {
    next.classification = { ...next.classification, goal_ids: [] };
  }
  return stampExternalProvenance(next, scope);
}

/** One record, or a list of them. */
export function extractProposalInputs(args) {
  const hasSingle = args.record !== undefined;
  const hasBatch = args.records !== undefined;
  if (hasSingle === hasBatch) {
    throw new Refusal('schema', 'Provide either record (single) or records (batch up to 50), not both or neither.');
  }
  if (hasBatch) {
    if (!Array.isArray(args.records) || args.records.length === 0) {
      throw new Refusal('schema', 'records must be a non-empty array.');
    }
    if (args.records.length > MAX_BATCH) {
      throw new Refusal('schema', `Batch limit exceeded: max ${MAX_BATCH} records per call.`);
    }
    return { mode: 'batch', items: args.records };
  }
  if (!isPlainObject(args.record)) throw new Refusal('schema', 'record must be a plain object.');
  return { mode: 'single', items: [args.id !== undefined ? { ...args.record, id: args.id } : args.record] };
}
