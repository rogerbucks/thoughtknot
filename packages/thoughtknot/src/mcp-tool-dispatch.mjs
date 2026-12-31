// Modular MCP tool execution handlers for ThoughtKnot (Tier 2 research only).
import { translateSqliteConstraintError } from './core-constraints.mjs';
import { showVersion } from './core-repo-several.mjs';
import { assertNothingHidden } from './embed-privacy.mjs';
import { handleConnectionTestTool } from './connection-test.mjs';
import { handleFeedToolCall } from './feed-mcp.mjs';
import { handleLinkToolCall } from './link-mcp.mjs';
import { runIntake } from './intake.mjs';
import { draftMissionFromResearch, saveMissionDraft } from './mission-generator.mjs';
import { PresetRegistry } from './presets.mjs';
import { handlePublisherToolCall } from './publisher-mcp.mjs';
import { composePage } from './publisher.mjs';
import { withReasons } from './reasons.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readLiveOrLocalGet, readLiveOrLocalList } from './sqlcipher-adapter.mjs';
import { handleAppWriteTools } from './mcp-app-write-dispatch.mjs';
import { handleContainerToolCall } from './mcp-container-tools.mjs';
import { dispatchMcpCoreRequest, handleReferenceTools } from './mcp-core-dispatch.mjs';
import { handleDataToolCall } from './mcp-data-tools.mjs';
import { assertValidTargetParent, upsertAutoItemPlacement } from './placement-auto.mjs';
import {
  assertScopedWriteAllowed,
  auditToolInvocation,
  isCollectionAllowed,
  isToolAllowed,
  recordInTopicScope,
  resolveProposalTopic,
  runScopedSearch,
  sanitizeRecordForScope,
  stampExternalProvenance,
  topicInScope,
  uniformScopeRefusal,
} from './mcp-scope.mjs';
import { formatCoreQueryText, formatListText, formatRecordText, formatSearchText } from './mcp-text-format.mjs';
import { ALLOWED_READ_COLLECTIONS, LIVE_MISSION_STORES, ZONE } from './mcp-tools-schema.mjs';
import { handleLanguageTool } from './language-settings.mjs';
import { handleChangeFastmailKeyTool } from './secret-prompt.mjs';
import { isExpected } from './problem-log.mjs';
import { handleProblemTool, noteToolFault } from './problem-tool.mjs';
import { handleWatcherToolCall } from './watcher-mcp.mjs';
import { handleWorkbackToolCall } from './workback-mcp.mjs';

const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 200;
const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});
const compactWriteMeta = (col, recId, action, saved) => ({
  id: recId,
  collection: col,
  action,
  rev: saved?.record?.rev ?? 1,
  trust_status: saved?.record?.trust_status ?? 'not checked',
  status: saved?.record?.status ?? 'not checked',
  source: 'ai',
  topic: saved?.record?.topic ?? 'workspace-main',
});

async function handleReadAndBackupTools(id, toolName, args, ctx) {
  const { store, sqlcipherAdapter, collectSnapshot } = ctx;
  if (toolName === 'open_thoughtknot' || toolName === 'thoughtknot_app_snapshot') {
    const snap = await collectSnapshot(args.topic || null);
    return okRes(
      id,
      `ThoughtKnot (Tier 2 · ${snap.sqlcipherConnected ? 'SQLCipher AES-256 live' : 'local vault'} · ${snap.activeTopic}): ${snap.counts.goals} goals, ${snap.counts.now} now, ${snap.counts.risks} risks, ${snap.counts.items} notes, ${snap.counts.boardels} ink.`,
      snap,
    );
  }
  if (toolName === 'thoughtknot_backup_status') {
    if (!sqlcipherAdapter) return okRes(id, 'SQLCipher daemon not configured for this session.', { configured: false });
    const st = await sqlcipherAdapter.backupStatus();
    return okRes(id, `Encrypted backups: ${st.count} snapshot(s), latest=${st.latest || 'none'}.`, {
      configured: true,
      ...st,
    });
  }
  if (toolName === 'thoughtknot_backup_now') {
    if (!sqlcipherAdapter) throw new Refusal('unavailable', 'SQLCipher daemon is not configured.');
    const res = await sqlcipherAdapter.backupNow();
    const st = await sqlcipherAdapter.backupStatus();
    return okRes(id, `Encrypted SQLCipher backup written: ${st.latest} (${st.count} total).`, {
      ...res,
      backupStatus: st,
    });
  }
  if (toolName === 'thoughtknot_search') {
    const query = String(args.query || '');
    const results = ctx.scope?.isExternal
      ? runScopedSearch(store, ZONE, query, args, ctx.scope)
      : store.search(ZONE, query, {
          collection: args.collection || null,
          goalId: args.goalId || null,
          limit: args.limit || 20,
          pieces: args.pieces === true,
        });
    return okRes(id, formatSearchText(query, results), { zone: ZONE, count: results.length, results });
  }
  if (toolName === 'thoughtknot_list') {
    const scope = ctx.scope || null;
    const col = String(args.collection || '');
    if (scope?.isExternal && !isCollectionAllowed(scope, col)) throw uniformScopeRefusal();
    if (!ALLOWED_READ_COLLECTIONS.has(col)) throw new Refusal('schema', `Collection not readable via MCP: ${col}`);
    const topic = args.topic ? String(args.topic) : null;
    if (scope?.isExternal && topic && !topicInScope(scope, topic)) throw uniformScopeRefusal();
    const raw =
      !scope?.isExternal && LIVE_MISSION_STORES.includes(col)
        ? await readLiveOrLocalList(ctx, ZONE, col, topic)
        : store.list(ZONE, col, topic ? { field: 'topic', value: topic } : null);
    const allRecords = scope?.isExternal
      ? raw
          .filter((r) => recordInTopicScope(col, r, scope, store))
          .map((r) => showVersion(sanitizeRecordForScope(col, r, scope), r))
      : raw.map((r) => showVersion(r));
    const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
    const limit = Math.max(1, Math.min(Math.floor(Number(args.limit) || DEFAULT_LIST_LIMIT), MAX_LIST_LIMIT));
    const records = allRecords.slice(offset, offset + limit);
    const total = allRecords.length;
    const hasMore = offset + records.length < total;
    const payload = {
      zone: ZONE,
      collection: col,
      count: records.length,
      total,
      offset,
      limit,
      hasMore,
      truncated: hasMore,
      records,
    };
    return okRes(id, formatListText(col, records, { total, offset, limit, hasMore }), payload);
  }
  if (toolName === 'thoughtknot_get') {
    const scope = ctx.scope || null;
    const col = String(args.collection || '');
    if (scope?.isExternal && !isCollectionAllowed(scope, col)) throw uniformScopeRefusal();
    if (!ALLOWED_READ_COLLECTIONS.has(col)) throw new Refusal('schema', `Collection not readable via MCP: ${col}`);
    const recId = String(args.id || '');
    const rawRec =
      !scope?.isExternal && LIVE_MISSION_STORES.includes(col)
        ? await readLiveOrLocalGet(ctx, ZONE, col, recId)
        : store.get(ZONE, col, recId);
    if (!rawRec) {
      if (scope?.isExternal) throw uniformScopeRefusal();
      throw new Refusal('not_found', `Record ${col}/${args.id} not found in research/.`);
    }
    if (scope?.isExternal && !recordInTopicScope(col, rawRec, scope, store)) throw uniformScopeRefusal();
    const rec = showVersion(scope?.isExternal ? sanitizeRecordForScope(col, rawRec, scope) : rawRec, rawRec);
    return okRes(id, formatRecordText(col, recId, rec), { zone: ZONE, collection: col, record: rec });
  }
  if (toolName === 'thoughtknot_core_query') {
    const repo = ctx.coordinator?.researchRepo;
    if (!repo) throw new Refusal('unavailable', 'Research SQLite3MC repository is not open.');
    const grammar = args.grammar || 'guard_v1';
    const nodes = repo.queryNodes(args.query, grammar, { maxLimit: 200 });
    return okRes(id, formatCoreQueryText(grammar, nodes), {
      zone: ZONE,
      grammar,
      count: nodes.length,
      nodes,
    });
  }
  return null;
}

function handleProposeNote(id, args, { store, makeId, ensureStarterTopic, scope = null }) {
  assertScopedWriteAllowed(scope, { col: 'items' });
  if (args.status === 'official' || args.trust_status === 'official')
    throw new Refusal('trust', 'AI proposals cannot set trust_status="official".');
  const recId = args.id ? String(args.id) : makeId('note');
  const parentId = args.parent_id ? String(args.parent_id) : null;
  const existing = store.get(ZONE, 'items', recId);
  const topic = resolveProposalTopic(scope, args.topic || existing?.topic);
  assertScopedWriteAllowed(scope, {
    col: 'items',
    existing,
    store,
    refs: parentId ? [{ value: parentId, store }] : [],
  });
  if (parentId) assertValidTargetParent(store, { zone: ZONE, parentId, childId: recId });
  else if (!scope?.readOnly) ensureStarterTopic(topic);
  const goalIds = scope?.isExternal
    ? []
    : Array.isArray(args.goal_ids)
      ? args.goal_ids.map(String)
      : existing?.classification?.goal_ids || [];
  const classification = {
    ...(existing?.classification || {}),
    goal_ids: goalIds,
    topics: [topic],
    status: existing?.classification?.status || 'active',
  };
  const baseRecord = {
    ...(existing || {}),
    id: recId,
    topic,
    kind: 'note',
    name: String(args.name || existing?.name || recId),
    note: args.note !== undefined ? String(args.note) : existing?.note || '',
    trust_status: 'not checked',
    status: 'not checked',
    rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
    classification,
    properties: isPlainObject(args.properties)
      ? { ...(existing?.properties || {}), ...args.properties }
      : existing?.properties || {},
    spans: Array.isArray(args.spans) ? args.spans : existing?.spans || [],
    ...withReasons(existing, args.reasons),
    ...(typeof args.x === 'number' ? { x: args.x } : {}),
    ...(typeof args.y === 'number' ? { y: args.y } : {}),
  };
  const record = stampExternalProvenance(baseRecord, scope);
  const saved = store.save({ zone: ZONE, collection: 'items', id: recId, record, source: 'ai' });
  upsertAutoItemPlacement(store, {
    zone: ZONE,
    itemId: recId,
    topic,
    parentId,
    x: args.x,
    y: args.y,
    orderIdx: args.order_idx,
    source: 'ai',
    ensureStarterTopic,
  });
  return okRes(
    id,
    `Proposed note items/${recId} in research/ (trust_status="${saved.record.trust_status}").`,
    compactWriteMeta('items', recId, existing ? 'update' : 'create', saved),
  );
}

async function handleProposeAndComposeTools(id, toolName, args, ctx) {
  const { store, omlx, makeId, ensureStarterTopic } = ctx;
  if (toolName === 'thoughtknot_propose_note') return handleProposeNote(id, args, ctx);
  if (toolName === 'thoughtknot_propose_connector') {
    const scope = ctx.scope || null;
    assertScopedWriteAllowed(scope, { col: 'relations' });
    if (args.status === 'official' || args.trust_status === 'official')
      throw new Refusal('trust', 'AI proposals cannot set trust_status="official".');
    const recId = args.id ? String(args.id) : makeId('rel');
    const existing = store.get(ZONE, 'relations', recId);
    const topic = resolveProposalTopic(scope, args.topic || existing?.topic);
    const fromRef = String(args.from || '');
    const toRef = String(args.to || '');
    assertScopedWriteAllowed(scope, {
      col: 'relations',
      existing,
      store,
      refs: [
        { value: fromRef, store },
        { value: toRef, store },
      ],
    });
    if (!scope?.readOnly) ensureStarterTopic(topic);
    const baseRecord = {
      ...(existing || {}),
      id: recId,
      topic,
      from: fromRef,
      to: toRef,
      label: String(args.label || 'relates to'),
      why: args.why !== undefined ? String(args.why) : existing?.why || '',
      routing_mode: args.routing_mode || existing?.routing_mode || 'auto_orthogonal',
      trust_status: 'not checked',
      status: 'not checked',
      rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
    };
    const record = stampExternalProvenance(baseRecord, scope);
    const saved = store.save({ zone: ZONE, collection: 'relations', id: recId, record, source: 'ai' });
    return okRes(
      id,
      `Proposed connector relations/${recId} (${record.from} -> ${record.to}, trust_status="${saved.record.trust_status}").`,
      compactWriteMeta('relations', recId, existing ? 'update' : 'create', saved),
    );
  }
  if (toolName === 'thoughtknot_compose_page') {
    const pageId = String(args.pageId || '');
    const page = store.get(ZONE, 'pages', pageId);
    if (!page) throw new Refusal('not_found', `Page not found: ${pageId}`);
    const recordsByStore = {};
    for (const col of ALLOWED_READ_COLLECTIONS) recordsByStore[col] = store.list(ZONE, col);
    const composed = composePage({
      page,
      placements: recordsByStore.placements || [],
      livelists: recordsByStore.livelists || [],
      layouts: recordsByStore.layouts || [],
      recordsByStore,
      registry: new PresetRegistry(store.list(ZONE, 'page_presets')),
      presetIdOverride: args.presetId ? String(args.presetId) : null,
    });
    return okRes(
      id,
      `Composed page "${composed.title}" with preset "${composed.preset.preset_id}" (${composed.blocks.length} blocks).`,
      composed,
    );
  }
  if (toolName === 'thoughtknot_draft_mission') {
    const draft = draftMissionFromResearch({
      topic: String(args.topic || 'workspace-main'),
      items: store.list(ZONE, 'items'),
      questions: store.list(ZONE, 'questions'),
    });
    if (args.save) saveMissionDraft(store, ZONE, draft);
    return okRes(
      id,
      `Drafted ${draft.goals.length} goal(s) and ${draft.risks.length} risk(s) from ${draft.sourceOfficialCount} official finding(s) (all trust_status="not checked").`,
      draft,
    );
  }
  if (toolName === 'thoughtknot_intake_run') {
    const out = await runIntake(store, {
      zone: ZONE,
      collection: args.collection || 'items',
      ocrMode: args.ocrMode || 'none',
      topic: args.topic || 'workspace-main',
      goalIds: args.goalId ? [String(args.goalId)] : [],
      omlxClient: omlx,
      source: 'intake_by_ai',
    });
    return okRes(
      id,
      `Intake complete: ${out.ingested ?? 0} ingested, ${out.quarantined ?? 0} quarantined, ${out.skipped ?? 0} skipped.`,
      out,
    );
  }
  return null;
}

const TOOL_HANDLERS = [
  handleReadAndBackupTools,
  handleProposeAndComposeTools,
  handleContainerToolCall,
  handleDataToolCall,
  handlePublisherToolCall,
  handleReferenceTools,
  handleConnectionTestTool,
  handleChangeFastmailKeyTool,
  handleLanguageTool,
  handleWatcherToolCall,
  handleFeedToolCall,
  handleLinkToolCall,
  handleWorkbackToolCall,
  handleAppWriteTools,
  handleProblemTool,
];
export async function dispatchToolCall(id, toolName, args, ctx) {
  const scope = ctx?.scope || null;
  const audit = (status) => auditToolInvocation(scope, toolName, args, status, ctx?.auditWriter);
  if (scope?.isExternal && !isToolAllowed(scope, toolName)) {
    audit('refused');
    return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Tool not available in current scope profile.' } };
  }
  if (args.zone !== undefined && args.zone !== ZONE) {
    audit('refused');
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: 'MCP access is strictly limited to Tier 2 research/; private/ is forbidden.' },
    };
  }
  try {
    if (!ctx?.isAppWindow) assertNothingHidden(args);
    for (const fn of TOOL_HANDLERS) {
      const res = await fn(id, toolName, args, ctx);
      if (res) {
        audit(res?.result?.isError ? 'error' : 'ok');
        return res;
      }
    }
    if (toolName === 'thoughtknot_core_request') {
      const res = await dispatchMcpCoreRequest(id, args, ctx);
      audit(res?.result?.isError ? 'error' : 'ok');
      return res;
    }
    audit('refused');
    return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${String(toolName)}` } };
  } catch (err) {
    audit(err?.code === 'not_found' ? 'not_found' : 'error');
    const known = isExpected(err) ? err : translateSqliteConstraintError(err);
    const text = known ? known.message : noteToolFault(toolName, args, err, ctx);
    return { jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text }] } };
  }
}
