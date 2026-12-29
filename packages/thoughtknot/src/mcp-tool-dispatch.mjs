// Modular MCP tool execution handlers for ThoughtKnot (Tier 2 research only).
import { handleConnectionTestTool } from './connection-test.mjs';
import { runIntake } from './intake.mjs';
import { draftMissionFromResearch } from './mission-generator.mjs';
import { PresetRegistry } from './presets.mjs';
import { composePage } from './publisher.mjs';
import { captureReference, citeReference } from './references.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { assertLiveMissionWrite, readLiveOrLocalGet, readLiveOrLocalList } from './sqlcipher-adapter.mjs';
import { dispatchMcpCoreRequest } from './mcp-core-dispatch.mjs';
import { ALLOWED_READ_COLLECTIONS, APP_WRITABLE_COLLECTIONS, LIVE_MISSION_STORES, ZONE } from './mcp-tools-schema.mjs';
import { handleWatcherToolCall } from './watcher-mcp.mjs';

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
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
    const results = store.search(ZONE, String(args.query || ''), {
      collection: args.collection || null,
      goalId: args.goalId || null,
      limit: args.limit || 20,
    });
    return okRes(id, JSON.stringify({ zone: ZONE, count: results.length, results }, null, 2), {
      zone: ZONE,
      count: results.length,
      results,
    });
  }
  if (toolName === 'thoughtknot_list') {
    const col = String(args.collection || '');
    if (!ALLOWED_READ_COLLECTIONS.has(col)) throw new Refusal('schema', `Collection not readable via MCP: ${col}`);
    const topic = args.topic ? String(args.topic) : null;
    const records = LIVE_MISSION_STORES.includes(col)
      ? await readLiveOrLocalList(ctx, ZONE, col, topic)
      : store.list(ZONE, col, topic ? { field: 'topic', value: topic } : null);
    return okRes(id, JSON.stringify({ zone: ZONE, collection: col, count: records.length, records }, null, 2), {
      zone: ZONE,
      collection: col,
      count: records.length,
      records,
    });
  }
  if (toolName === 'thoughtknot_get') {
    const col = String(args.collection || '');
    if (!ALLOWED_READ_COLLECTIONS.has(col)) throw new Refusal('schema', `Collection not readable via MCP: ${col}`);
    const recId = String(args.id || '');
    const rec = LIVE_MISSION_STORES.includes(col)
      ? await readLiveOrLocalGet(ctx, ZONE, col, recId)
      : store.get(ZONE, col, recId);
    if (!rec) throw new Refusal('not_found', `Record ${col}/${args.id} not found in research/.`);
    return okRes(id, JSON.stringify(rec, null, 2), { zone: ZONE, collection: col, record: rec });
  }
  if (toolName === 'thoughtknot_core_query') {
    const repo = ctx.coordinator?.researchRepo;
    if (!repo) throw new Refusal('unavailable', 'Research SQLite3MC repository is not open.');
    const grammar = args.grammar || 'guard_v1';
    const nodes = repo.queryNodes(args.query, grammar, { maxLimit: 200 });
    return okRes(id, JSON.stringify({ zone: ZONE, grammar, count: nodes.length, nodes }, null, 2), {
      zone: ZONE,
      grammar,
      count: nodes.length,
      nodes,
    });
  }
  return null;
}

function handleProposeNote(id, args, { store, makeId, ensureStarterTopic }) {
  if (args.status === 'official' || args.trust_status === 'official')
    throw new Refusal('trust', 'AI proposals cannot set trust_status="official".');
  const topic = String(args.topic || 'workspace-main');
  ensureStarterTopic(topic);
  const recId = args.id ? String(args.id) : makeId('note');
  const existing = store.get(ZONE, 'items', recId);
  const classification = {
    ...(existing?.classification || {}),
    goal_ids: Array.isArray(args.goal_ids) ? args.goal_ids.map(String) : existing?.classification?.goal_ids || [],
    topics: [topic],
    status: existing?.classification?.status || 'active',
  };
  const record = {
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
    ...(typeof args.x === 'number' ? { x: args.x } : {}),
    ...(typeof args.y === 'number' ? { y: args.y } : {}),
  };
  const saved = store.save({ zone: ZONE, collection: 'items', id: recId, record, source: 'ai' });
  return okRes(id, `Proposed note items/${recId} in research/ (trust_status="not checked").`, saved);
}

function handleReferenceTools(id, toolName, args, { store }) {
  if (toolName === 'thoughtknot_capture_reference') {
    const out = captureReference(store, { ...args, zone: ZONE, source: 'mcp_reference_capture' });
    return okRes(
      id,
      `${out.status === 'duplicate' ? 'Duplicate reference' : 'Captured reference'} sources/${out.record.id} (trust_status="${out.record.trust_status}").`,
      out,
    );
  }
  if (toolName === 'thoughtknot_cite_reference') {
    const out = citeReference(store, {
      zone: ZONE,
      referenceId: String(args.referenceId || ''),
      targetCollection: String(args.targetCollection || ''),
      targetId: String(args.targetId || ''),
      topic: args.topic ? String(args.topic) : null,
      spanId: args.spanId ? String(args.spanId) : null,
      quote: args.quote ? String(args.quote) : '',
      why: args.why ? String(args.why) : '',
    });
    return okRes(
      id,
      `Cited sources/${args.referenceId} from ${args.targetCollection}/${args.targetId} (${out.domain}, trust_status="not checked").`,
      out,
    );
  }
  return null;
}

async function handleProposeAndComposeTools(id, toolName, args, ctx) {
  const { store, omlx, makeId, ensureStarterTopic } = ctx;
  if (toolName === 'thoughtknot_propose_note') return handleProposeNote(id, args, ctx);
  if (toolName === 'thoughtknot_propose_connector') {
    if (args.status === 'official' || args.trust_status === 'official')
      throw new Refusal('trust', 'AI proposals cannot set trust_status="official".');
    const topic = String(args.topic || 'workspace-main');
    ensureStarterTopic(topic);
    const recId = args.id ? String(args.id) : makeId('rel');
    const existing = store.get(ZONE, 'relations', recId);
    const record = {
      ...(existing || {}),
      id: recId,
      topic,
      from: String(args.from || ''),
      to: String(args.to || ''),
      label: String(args.label || 'relates to'),
      why: args.why !== undefined ? String(args.why) : existing?.why || '',
      routing_mode: args.routing_mode || existing?.routing_mode || 'auto_orthogonal',
      trust_status: 'not checked',
      status: 'not checked',
      rev: existing && typeof existing.rev === 'number' ? existing.rev + 1 : 1,
    };
    const saved = store.save({ zone: ZONE, collection: 'relations', id: recId, record, source: 'ai' });
    return okRes(
      id,
      `Proposed connector relations/${recId} (${record.from} -> ${record.to}, trust_status="not checked").`,
      saved,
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
    if (args.save) {
      for (const g of draft.goals) store.save({ zone: ZONE, collection: 'goals', id: g.id, record: g, source: 'ai' });
      for (const r of draft.risks) store.save({ zone: ZONE, collection: 'risks', id: r.id, record: r, source: 'ai' });
      for (const rel of draft.relations)
        store.save({ zone: ZONE, collection: 'relations', id: rel.id, record: rel, source: 'ai' });
    }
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
    });
    return okRes(id, JSON.stringify(out, null, 2), out);
  }
  return null;
}

async function handleAppSaveTool(id, args, ctx) {
  const { store, sqlcipherAdapter, ensureStarterTopic, recordJournal, collectSnapshot } = ctx;
  const col = String(args.collection || '');
  if (!APP_WRITABLE_COLLECTIONS.has(col)) throw new Refusal('schema', `App save not supported for collection: ${col}`);
  const rec = args.record;
  if (!isPlainObject(rec) || !rec.id) throw new Refusal('schema', 'record with id is required.');
  const before = store.get(ZONE, col, String(rec.id));
  const alreadyOfficial = (before?.trust_status ?? before?.status) === 'official';
  const incomingOfficial = rec.status === 'official' || rec.trust_status === 'official';
  if (incomingOfficial && !alreadyOfficial) {
    throw new Refusal('trust', 'Confirm official records in the local ThoughtKnot host bar (127.0.0.1:8787).');
  }
  if (LIVE_MISSION_STORES.includes(col)) assertLiveMissionWrite(col, sqlcipherAdapter, ctx.sqlcipherConfigured);
  if (sqlcipherAdapter && LIVE_MISSION_STORES.includes(col)) {
    const { id: recId, etag: recEtag, store: _st, rev: _rev, ...patchBody } = rec;
    if (recEtag) {
      await sqlcipherAdapter.patch({
        zone: ZONE,
        store: col,
        id: String(recId),
        patch: patchBody,
        expectedEtag: String(recEtag),
        reason: String(args.reason || `Updated ${col}/${recId} from ThoughtKnot`),
      });
    } else {
      await sqlcipherAdapter.create({
        zone: ZONE,
        store: col,
        payload: patchBody,
        reason: String(args.reason || `Created ${col}/${recId} from ThoughtKnot`),
      });
    }
    return okRes(id, `Saved ${col}/${rec.id} to encrypted SQLCipher.`, await collectSnapshot(rec.topic || null));
  }
  if (col !== 'topics' && rec.topic) ensureStarterTopic(String(rec.topic));
  store.save({ zone: ZONE, collection: col, id: String(rec.id), record: rec, source: 'mcp_app' });
  recordJournal({
    collection: col,
    recordId: String(rec.id),
    action: before ? 'update' : 'create',
    before,
    after: rec,
    summary: String(args.reason || (before ? `Updated ${col}/${rec.id}` : `Created ${col}/${rec.id}`)),
  });
  return okRes(id, `Saved ${col}/${rec.id}.`, await collectSnapshot(rec.topic || null));
}

async function handleAppWriteTools(id, toolName, args, ctx) {
  const { store, sqlcipherAdapter, recordJournal, collectSnapshot } = ctx;
  if (toolName === 'thoughtknot_app_save') return handleAppSaveTool(id, args, ctx);
  if (toolName === 'thoughtknot_app_restore') {
    const ver = store.get(ZONE, 'journal', String(args.versionId || ''));
    if (!ver || !ver.before || !APP_WRITABLE_COLLECTIONS.has(ver.collection))
      throw new Refusal('not_found', `Restorable version snapshot not found: ${String(args.versionId)}`);
    const current = store.get(ZONE, ver.collection, ver.recordId);
    const restored = { ...ver.before, rev: Math.max(Number(current?.rev || 0), Number(ver.before.rev || 0)) + 1 };
    if (restored.trust_status === 'official' || restored.status === 'official') {
      restored.trust_status = 'not checked';
      if (restored.status === 'official') restored.status = 'not checked';
    }
    store.save({ zone: ZONE, collection: ver.collection, id: ver.recordId, record: restored, source: 'mcp_app' });
    recordJournal({
      collection: ver.collection,
      recordId: ver.recordId,
      action: 'restore',
      before: current,
      after: restored,
      summary: `Restored ${ver.collection}/${ver.recordId} from ${ver.id}`,
    });
    return okRes(
      id,
      `Restored ${ver.collection}/${ver.recordId} from ${ver.id}.`,
      await collectSnapshot(restored.topic || null),
    );
  }
  if (toolName === 'thoughtknot_app_delete') {
    const col = String(args.collection || '');
    if (!APP_WRITABLE_COLLECTIONS.has(col) || col === 'topics')
      throw new Refusal('schema', `App delete not supported for collection: ${col}`);
    if (LIVE_MISSION_STORES.includes(col)) assertLiveMissionWrite(col, sqlcipherAdapter, ctx.sqlcipherConfigured);
    if (sqlcipherAdapter && LIVE_MISSION_STORES.includes(col)) {
      if (!args.expectedEtag)
        throw new Refusal(
          'precondition',
          `expectedEtag is required to delete live SQLCipher record ${col}/${String(args.id || '')}.`,
        );
      await sqlcipherAdapter.remove({
        zone: ZONE,
        store: col,
        id: String(args.id || ''),
        expectedEtag: String(args.expectedEtag),
        reason: 'Deleted from ThoughtKnot',
      });
      return okRes(id, `Deleted ${col}/${String(args.id || '')} from encrypted SQLCipher.`, await collectSnapshot());
    }
    const before = store.get(ZONE, col, String(args.id || ''));
    store.delete(ZONE, col, String(args.id || ''));
    if (before)
      recordJournal({
        collection: col,
        recordId: String(args.id || ''),
        action: 'delete',
        before,
        after: null,
        summary: `Deleted ${col}/${String(args.id || '')}`,
      });
    return okRes(id, `Deleted ${col}/${args.id}.`, await collectSnapshot());
  }
  return null;
}

export async function dispatchToolCall(id, toolName, args, ctx) {
  if (args.zone !== undefined && args.zone !== ZONE) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: 'MCP access is strictly limited to Tier 2 research/; private/ is forbidden.' },
    };
  }
  try {
    const r1 = await handleReadAndBackupTools(id, toolName, args, ctx);
    if (r1) return r1;
    const r2 = await handleProposeAndComposeTools(id, toolName, args, ctx);
    if (r2) return r2;
    const rRef = handleReferenceTools(id, toolName, args, ctx);
    if (rRef) return rRef;
    const rConn = await handleConnectionTestTool(id, toolName, args, ctx);
    if (rConn) return rConn;
    const rWatch = await handleWatcherToolCall(id, toolName, args, ctx);
    if (rWatch) return rWatch;
    const r3 = await handleAppWriteTools(id, toolName, args, ctx);
    if (r3) return r3;
    if (toolName === 'thoughtknot_core_request') return dispatchMcpCoreRequest(id, args, ctx);
    return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${String(toolName)}` } };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      result: { isError: true, content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }] },
    };
  }
}
