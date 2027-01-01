// Tier 2 MCP handlers for thoughtknot_propose_container and thoughtknot_propose_placements (#3263).
// Enforces Content != Placement != Layout, Tier 2 isolation, cycle checks, and AI-only replacement safety.

import crypto from 'node:crypto';
import { LAYOUTS } from '../web/layout-list.js';
import { assertWithinReach, promoteNodeToContainer } from './core-constraints.mjs';
import { nowUtcZ } from './core-repo-helpers.mjs';
import {
  ZONE,
  applyPlacementsTx,
  assertNoOfficial,
  assertNotPrivate,
  cleanProps,
  resolveLiveNode,
  upsertContainerNodeTx,
  validateChildren,
} from './mcp-container-tools-helpers.mjs';
import { CONTAINER_CHROME, CONTAINER_KINDS, NESTING_STYLES, PLACEMENT_MODES } from './mcp-container-tools-schema.mjs';
import {
  assertScopedWriteAllowed,
  isCollectionAllowed,
  nodeRefInScope,
  resolveProposalTopic,
  topicInScope,
  uniformScopeRefusal,
} from './mcp-scope.mjs';
import { MAX_TEXT_BYTES } from './mcp-text-format.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { handleTableToolCall } from './table-mcp.mjs';

const KIND_SET = new Set(CONTAINER_KINDS);
const LAYOUT_SET = new Set(LAYOUTS);
const CHROME_SET = new Set(CONTAINER_CHROME);
const NESTING_SET = new Set(NESTING_STYLES);
const MODE_SET = new Set(PLACEMENT_MODES);
const PROMOTABLE_KINDS = new Set(['note', 'items']);
const KIND_COLLECTION = {
  topic: 'topics',
  page: 'pages',
  section: 'sections',
  mission: 'missions',
  note: 'items',
  container: 'containers',
  grouping: 'containers',
};

function stampExternalProps(props, scope, topic = null) {
  if (!scope?.isExternal) return props;
  return {
    ...props,
    created_by_kind: 'ai',
    scope_profile: scope.profile,
    ...(scope.clientId ? { external_client_id: scope.clientId } : {}),
    ...(topic ? { topic } : {}),
  };
}

function assertExternalRefsInScope(db, entries, scope, store) {
  if (!scope?.isExternal) return;
  for (const e of entries) {
    if (!nodeRefInScope(e.child_ref, scope, store)) throw uniformScopeRefusal();
    const node = resolveLiveNode(db, e.child_ref);
    if (!node || !nodeRefInScope(node.id, scope, store)) throw uniformScopeRefusal();
  }
}

const okRes = (id, text, structuredContent) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], structuredContent },
});

function requireResearchSqlite(ctx) {
  const studioDb = ctx?.coordinator?.researchDb;
  const repo = ctx?.coordinator?.researchRepo;
  if (!studioDb?.isOpen?.() || !repo) throw new Refusal('unavailable', 'Research SQLite3MC repository is not open.');
  return { studioDb, repo };
}

function boundedSummary(header, lines) {
  const out = [header];
  let used = Buffer.byteLength(header, 'utf8');
  for (let i = 0; i < lines.length; i += 1) {
    const cost = Buffer.byteLength(`\n${lines[i]}`, 'utf8');
    if (used + cost + 48 > MAX_TEXT_BYTES) {
      out.push(`... (+${lines.length - i} more truncated)`);
      break;
    }
    out.push(lines[i]);
    used += cost;
  }
  return out.join('\n');
}

function optNum(val, label, { int = false, pos = false, min = null } = {}) {
  if (val === undefined || val === null) return null;
  const n = Number(val);
  if (!Number.isFinite(n)) throw new Refusal('schema', `${label} must be a finite number.`);
  if (int && !Number.isInteger(n)) throw new Refusal('schema', `${label} must be an integer.`);
  if (pos && n <= 0) throw new Refusal('schema', `${label} must be greater than 0.`);
  if (min !== null && n < min) throw new Refusal('schema', `${label} must be >= ${min}.`);
  return n;
}

function normalizeEntries(rawList, field) {
  if (!Array.isArray(rawList)) throw new Refusal('schema', `${field} must be an array.`);
  return rawList.map((e, i) => {
    const p = `${field}[${i}]`;
    if (!isPlainObject(e)) throw new Refusal('schema', `${p} must be a plain object.`);
    if (e.zone !== undefined && e.zone !== ZONE) {
      throw new Refusal('forbidden', 'MCP access is strictly limited to Tier 2 research/; private/ is forbidden.');
    }
    assertNoOfficial(e, p);
    const childRef = typeof e.child_id === 'string' ? e.child_id.trim() : '';
    if (!childRef) throw new Refusal('schema', `${p}.child_id must be a non-empty string.`);
    assertNotPrivate(childRef, `${p}.child_id`);
    const entry = {
      child_ref: childRef,
      order_idx: optNum(e.order_idx, `${p}.order_idx`) ?? i,
      x: optNum(e.x, `${p}.x`),
      y: optNum(e.y, `${p}.y`),
      w: optNum(e.w, `${p}.w`, { pos: true }),
      h: optNum(e.h, `${p}.h`, { pos: true }),
      col: optNum(e.col, `${p}.col`, { int: true }),
      col_span: optNum(e.col_span, `${p}.col_span`, { int: true, min: 1 }) ?? 1,
      row_span: optNum(e.row_span, `${p}.row_span`, { int: true, min: 1 }) ?? 1,
      tab_order: optNum(e.tab_order, `${p}.tab_order`, { int: true }),
      section: e.section !== undefined && e.section !== null ? String(e.section).trim() || null : null,
      properties: cleanProps(e.properties),
    };
    assertWithinReach('ai', entry);
    return entry;
  });
}

/** `kept` is the topic of the container that is there already. It stays unless another is given. */
function parseContainerArgs(args, ctx, kept) {
  const scope = ctx?.scope || null;
  assertNoOfficial(args, 'AI container proposals');
  const title = typeof args.title === 'string' ? args.title.trim() : '';
  if (!title) throw new Refusal('schema', 'title must be a non-empty string.');
  const kind = args.kind ? String(args.kind).trim() : 'container';
  if (!KIND_SET.has(kind)) throw new Refusal('schema', `Invalid container kind: ${kind}.`);
  const col = KIND_COLLECTION[kind] || 'containers';
  if (scope?.isExternal) {
    assertScopedWriteAllowed(scope, { col });
    if (!isCollectionAllowed(scope, col)) throw uniformScopeRefusal();
    if (kind === 'topic' && !scope.allowCreateTopics) throw uniformScopeRefusal();
  }
  const hasCallerId = args.id !== undefined && args.id !== null && String(args.id).trim() !== '';
  let containerId = hasCallerId
    ? String(args.id).trim()
    : typeof ctx.makeId === 'function'
      ? ctx.makeId(kind)
      : `${kind}-${crypto.randomUUID().slice(0, 8)}`;
  if (scope?.isExternal && kind === 'topic') {
    if (hasCallerId && !containerId.startsWith(scope.topicPrefix)) throw uniformScopeRefusal();
    if (!hasCallerId) containerId = `${scope.topicPrefix}${containerId}`;
  }
  assertNotPrivate(containerId, 'id');
  if (!isSafeId(containerId)) throw new Refusal('schema', `Invalid container id: ${containerId}.`);
  let topic;
  if (scope?.isExternal) {
    if (kind === 'topic') {
      const reqTopic = args.topic !== undefined && args.topic !== null ? String(args.topic).trim() : '';
      if (reqTopic && !topicInScope(scope, reqTopic)) throw uniformScopeRefusal();
      topic = containerId;
    } else {
      topic = resolveProposalTopic(scope, args.topic || kept);
    }
  } else {
    topic = String(args.topic || kept || 'workspace-main').trim();
  }
  assertNotPrivate(topic, 'topic');
  const defaultLayout =
    args.default_layout !== undefined && args.default_layout !== null ? String(args.default_layout).trim() : null;
  if (defaultLayout !== null && !LAYOUT_SET.has(defaultLayout)) {
    throw new Refusal('schema', `Invalid default_layout: ${defaultLayout}.`);
  }
  const defaultChrome = args.default_chrome ?? null;
  if (defaultChrome !== null && !CHROME_SET.has(defaultChrome)) {
    throw new Refusal('schema', `Invalid default_chrome: ${String(defaultChrome)}.`);
  }
  const nestingStyle = args.nesting_style ?? null;
  if (nestingStyle !== null && !NESTING_SET.has(nestingStyle)) {
    throw new Refusal('schema', `Invalid nesting_style: ${String(nestingStyle)}.`);
  }
  const children = args.children !== undefined ? normalizeEntries(args.children, 'children') : [];
  if (scope?.isExternal) {
    for (const c of children) c.properties = stampExternalProps(c.properties, scope, topic);
  }
  return {
    containerId,
    kind,
    title,
    topic,
    defaultLayout,
    defaultChrome,
    nestingStyle,
    summary: args.summary !== undefined ? String(args.summary) : undefined,
    reasons: args.reasons,
    note: args.note !== undefined ? String(args.note) : undefined,
    tags: Array.isArray(args.tags) ? args.tags.map(String) : undefined,
    properties: stampExternalProps(cleanProps(args.properties), scope),
    children,
  };
}

const topicNow = (db, id) =>
  db
    .prepare('SELECT topic FROM nodes WHERE id = ? AND deleted_at IS NULL')
    .pluck()
    .get(String(id ?? '').trim());

function handleProposeContainer(id, args, ctx) {
  const { studioDb } = requireResearchSqlite(ctx);
  const scope = ctx?.scope || null;
  const spec = parseContainerArgs(args, ctx, topicNow(studioDb.db, args.id));
  const now = nowUtcZ();
  const txId = crypto.randomUUID();
  const out = studioDb.writeImmediate((db) => {
    const existing = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(spec.containerId);
    if (scope?.isExternal && existing && !nodeRefInScope(existing.id, scope, ctx.store)) throw uniformScopeRefusal();
    if (existing && existing.role !== 'container') {
      throw new Refusal(
        'schema',
        `Existing node "${spec.containerId}" is role="${existing.role}". Use thoughtknot_propose_placements with promoteParent=true.`,
      );
    }
    assertExternalRefsInScope(db, spec.children, scope, ctx.store);
    const children = validateChildren(db, spec.containerId, spec.children);
    const { action, node } = upsertContainerNodeTx(db, existing, spec, now, txId);
    const txOut = applyPlacementsTx(db, { parentId: node.id, entries: children, mode: 'upsert', now, txId });
    return { action, node, txOut };
  }).result;
  if (typeof ctx.recordJournal === 'function') {
    ctx.recordJournal({
      collection: 'containers',
      recordId: out.node.id,
      action: out.action,
      summary: `${out.action === 'update' ? 'Updated' : 'Proposed'} container "${out.node.title}" (${out.txOut.active.length} placements)`,
    });
  }
  const style = [
    `layout=${out.node.default_layout}`,
    out.node.default_chrome && `chrome=${out.node.default_chrome}`,
    out.node.nesting_style && `nesting=${out.node.nesting_style}`,
  ]
    .filter(Boolean)
    .join(', ');
  const header = `${out.action === 'update' ? 'Updated' : 'Created'} container ${out.node.id} (${out.node.kind}, topic=${out.node.topic}, ${style}, trust_status="${out.node.trust_status}", created_by_kind="${out.node.created_by_kind}") with ${out.txOut.active.length} placement(s) (+${out.txOut.created.length} created, ${out.txOut.updated.length} updated).`;
  const lines = out.txOut.active.map((p) => `- ${p.order_idx}. ${p.child_id} (${p.id})`);
  return okRes(id, boundedSummary(header, lines), {
    zone: ZONE,
    action: out.action,
    id: out.node.id,
    kind: out.node.kind,
    role: out.node.role,
    topic: out.node.topic,
    title: out.node.title,
    default_layout: out.node.default_layout,
    default_chrome: out.node.default_chrome,
    nesting_style: out.node.nesting_style,
    trust_status: out.node.trust_status,
    created_by_kind: out.node.created_by_kind,
    ...(scope?.isExternal && scope.clientId ? { external_client_id: scope.clientId } : {}),
    placement_count: out.txOut.active.length,
    created_placement_count: out.txOut.created.length,
    updated_placement_count: out.txOut.updated.length,
    protected_placement_ids: out.txOut.protectedIds,
    container: out.node,
    placements: out.txOut.active,
  });
}

function handleProposePlacements(id, args, ctx) {
  const { studioDb, repo } = requireResearchSqlite(ctx);
  const scope = ctx?.scope || null;
  if (scope?.isExternal) assertScopedWriteAllowed(scope, { col: 'placements' });
  assertNoOfficial(args, 'AI placement proposals');
  const parentRef = typeof args.parent_id === 'string' ? args.parent_id.trim() : '';
  if (!parentRef) throw new Refusal('schema', 'parent_id must be a non-empty string.');
  assertNotPrivate(parentRef, 'parent_id');
  if (scope?.isExternal && !nodeRefInScope(parentRef, scope, ctx.store)) throw uniformScopeRefusal();
  const mode = args.mode ? String(args.mode).trim() : 'upsert';
  if (!MODE_SET.has(mode)) throw new Refusal('schema', `Invalid placement mode: ${mode}.`);
  const promoteLayout = args.default_layout ? String(args.default_layout).trim() : 'flow';
  if (!LAYOUT_SET.has(promoteLayout)) throw new Refusal('schema', `Invalid default_layout: ${promoteLayout}.`);
  const entries = normalizeEntries(args.placements, 'placements');
  const now = nowUtcZ();
  const txId = crypto.randomUUID();

  let parentNode = resolveLiveNode(studioDb.db, parentRef);
  if (!parentNode) {
    if (scope?.isExternal) throw uniformScopeRefusal();
    throw new Refusal('not_found', `Parent node not found in research/: ${parentRef}`);
  }
  if (scope?.isExternal) {
    if (!nodeRefInScope(parentNode.id, scope, ctx.store)) throw uniformScopeRefusal();
    assertExternalRefsInScope(studioDb.db, entries, scope, ctx.store);
    const parentTopic = parentNode.kind === 'topic' ? parentNode.id : parentNode.topic;
    for (const e of entries) e.properties = stampExternalProps(e.properties, scope, parentTopic);
  }
  validateChildren(studioDb.db, parentNode.id, entries);
  let promoted = false;
  if (parentNode.role !== 'container') {
    if (!args.promoteParent) {
      throw new Refusal(
        'schema',
        `Placement parent_id must be a container (role="container"), got role="${parentNode.role}" for ${parentNode.id}. Set promoteParent=true for note/items elements.`,
      );
    }
    if (parentNode.role !== 'element' || !PROMOTABLE_KINDS.has(String(parentNode.kind || '').toLowerCase())) {
      throw new Refusal(
        'schema',
        `Only note/items elements may be promoted to container (got role="${parentNode.role}", kind="${parentNode.kind}").`,
      );
    }
    parentNode = promoteNodeToContainer(
      studioDb,
      repo,
      parentNode.id,
      { default_layout: promoteLayout },
      { actorKind: 'ai', source: 'mcp', now, txId },
    );
    promoted = true;
  }
  const txOut = studioDb.writeImmediate((db) =>
    applyPlacementsTx(db, {
      parentId: parentNode.id,
      entries: validateChildren(db, parentNode.id, entries),
      mode,
      now,
      txId,
    }),
  ).result;
  const protTag = txOut.protectedIds.length ? `, ${txOut.protectedIds.length} placed by others stay` : '';
  const header = `Updated placements for ${parentNode.id}${promoted ? ' [promoted]' : ''} (mode=${mode}, layout=${parentNode.default_layout || 'flow'}, trust_status="not checked", created_by_kind="ai"): +${txOut.created.length} created, ${txOut.updated.length} updated, ${txOut.removed.length} removed${protTag}.`;
  const lines = txOut.active.map((p) => `- ${p.order_idx}. ${p.child_id} (${p.id}, by=${p.created_by_kind})`);
  return okRes(id, boundedSummary(header, lines), {
    zone: ZONE,
    parent_id: parentNode.id,
    mode,
    promoted,
    trust_status: 'not checked',
    created_by_kind: 'ai',
    ...(scope?.isExternal && scope.clientId ? { external_client_id: scope.clientId } : {}),
    placement_count: txOut.active.length,
    created_count: txOut.created.length,
    updated_count: txOut.updated.length,
    removed_count: txOut.removed.length,
    protected_count: txOut.protectedIds.length,
    placements: txOut.active,
    created_placement_ids: txOut.created.map((p) => p.id),
    updated_placement_ids: txOut.updated.map((p) => p.id),
    removed_placement_ids: txOut.removed,
    protected_placement_ids: txOut.protectedIds,
  });
}

export function handleContainerToolCall(id, toolName, args, ctx) {
  if (toolName === 'thoughtknot_propose_container') return handleProposeContainer(id, args, ctx);
  if (toolName === 'thoughtknot_propose_placements') return handleProposePlacements(id, args, ctx);
  return handleTableToolCall(id, toolName, args, ctx);
}
