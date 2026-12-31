// Shared validation, resolution, and atomic SQLite write helpers for container MCP tools (#3263).

import crypto from 'node:crypto';
import { assertValidPlacement, detectPlacementCycle, validateNodeFields } from './core-constraints.mjs';
import { applyOfficialDemotion, repeatsCheckedContainer } from './checked-records.mjs';
import { canonicalJson, computeFieldDiffs } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { NODE_SUBSTANTIVE_FIELDS } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

export const ZONE = 'research';
export const PRIVACY_TIER = 'tier2_research';
const RESERVED_PROPS = new Set(['_legacy_collection', '_legacy_id', '_mission_store', 'trust_status', 'status']);
const KIND_COL = { topic: 'topics', page: 'pages', section: 'sections', mission: 'missions', container: 'containers' };
const PLC_FIELDS = ['x', 'y', 'w', 'h', 'col', 'order_idx', 'col_span', 'row_span', 'tab_order', 'properties_json'];
const NODE_UPDATE_FIELDS = [
  'title',
  'topic',
  'default_layout',
  'default_chrome',
  'nesting_style',
  'trust_status',
  'verified_at',
  'content_json',
  'properties_json',
];

export function safeJson(raw, fallback = {}) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

export function cleanProps(raw) {
  if (!isPlainObject(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([k]) => !RESERVED_PROPS.has(k) && k !== '_lens_meta'));
}

export function isAiPlacement(row) {
  return Boolean(row && (row.created_by_kind === 'ai' || safeJson(row.properties_json).source === 'ai'));
}

export function assertNotPrivate(val, label) {
  if (typeof val !== 'string') return;
  const s = val.trim().toLowerCase();
  if (s === 'private' || s.startsWith('private/')) {
    throw new Refusal('forbidden', `Tier 1 private/ reference forbidden in ${label}.`);
  }
}

export function assertNoOfficial(obj, label) {
  if (!isPlainObject(obj)) return;
  if (obj.trust_status === 'official' || obj.status === 'official') {
    throw new Refusal('trust', `${label} cannot set trust_status="official" or status="official".`);
  }
  if (isPlainObject(obj.properties)) {
    if (obj.properties.trust_status === 'official' || obj.properties.status === 'official') {
      throw new Refusal('trust', `${label}.properties cannot set trust_status="official" or status="official".`);
    }
  }
}

export function resolveLiveNode(db, rawRef) {
  if (typeof rawRef !== 'string' || !rawRef.trim()) return null;
  const ref = rawRef.trim();
  assertNotPrivate(ref, 'node reference');
  const direct = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(ref);
  if (direct) return direct;
  const slash = ref.indexOf('/');
  if (slash > 0) {
    const col = ref.slice(0, slash);
    const legId = ref.slice(slash + 1);
    const byLeg = db
      .prepare(
        `SELECT * FROM nodes WHERE deleted_at IS NULL
         AND (json_extract(properties_json,'$._legacy_collection')=? OR json_extract(properties_json,'$._mission_store')=?)
         AND json_extract(properties_json,'$._legacy_id')=? LIMIT 1`,
      )
      .get(col, col, legId);
    if (byLeg) return byLeg;
    const byId = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(legId);
    if (byId) return byId;
  }
  return (
    db
      .prepare(
        "SELECT * FROM nodes WHERE deleted_at IS NULL AND json_extract(properties_json,'$._legacy_id')=? LIMIT 1",
      )
      .get(ref) || null
  );
}

export function validateChildren(db, parentId, entries) {
  const seen = new Set();
  return entries.map((e) => {
    const child = resolveLiveNode(db, e.child_ref);
    if (!child) throw new Refusal('not_found', `Child node not found in research/: ${e.child_ref}`);
    if (seen.has(child.id)) throw new Refusal('schema', `Duplicate child_id in request: ${child.id}`);
    seen.add(child.id);
    if (parentId && child.id === parentId) {
      throw new Refusal('schema', `Self-placement is not allowed (parent_id and child_id are both "${parentId}").`);
    }
    if (parentId && detectPlacementCycle(db, parentId, child.id)) {
      throw new Refusal('schema', `Placement cycle detected adding "${child.id}" under "${parentId}".`);
    }
    return { ...e, child_id: child.id };
  });
}

function logAiRev(db, { txId, entryKind, recordRev, tableName, recordId, op, diff, now }) {
  logRevision(db, {
    txId,
    entryKind,
    recordRev,
    tableName,
    recordId,
    op,
    diff,
    recordedAt: now,
    source: 'mcp',
    actorKind: 'ai',
    actorId: 'ai',
  });
}

/** An assistant that sends an item again without a size or a place on the map leaves those as the user set them. */
function keepSize(existing, prevProps, item) {
  if (!existing) return item;
  const spot = Object.fromEntries(['x', 'y', 'w', 'h'].map((key) => [key, item[key] ?? existing[key]]));
  const spans = prevProps.look ? { col_span: existing.col_span, row_span: existing.row_span } : {};
  return { ...item, ...spot, ...spans };
}

function writePlacementRow(db, { existing, parentId, item: sent, now, txId }) {
  const prevProps = existing ? cleanProps(safeJson(existing.properties_json)) : {};
  const item = keepSize(existing, prevProps, sent);
  const propsJson = canonicalJson({
    ...prevProps,
    ...item.properties,
    look: prevProps.look, // The size of an item is for the user to choose.
    source: 'ai',
    trust_status: 'not checked',
    ...(item.section !== null ? { section: item.section } : {}),
  });
  if (existing) {
    const fields = ['x', 'y', 'w', 'h', 'col', 'order_idx', 'col_span', 'row_span', 'tab_order'];
    db.prepare(
      `UPDATE placements SET ${fields.map((field) => `${field}=?`).join(',')},properties_json=?,rev=rev+1 WHERE id=?`,
    ).run(...fields.map((field) => item[field]), propsJson, existing.id);
    const row = db.prepare('SELECT * FROM placements WHERE id = ?').get(existing.id);
    logAiRev(db, {
      txId,
      entryKind: 'diff',
      recordRev: row.rev,
      tableName: 'placements',
      recordId: existing.id,
      op: 'update',
      diff: computeFieldDiffs(existing, row, PLC_FIELDS),
      now,
    });
    return { kind: 'updated', row };
  }
  assertValidPlacement(db, parentId, item.child_id);
  const id = `place-${crypto.randomUUID()}`;
  const cols = [
    id,
    parentId,
    item.child_id,
    item.x,
    item.y,
    item.w,
    item.h,
    item.col,
    item.order_idx,
    item.col_span,
    item.row_span,
    item.tab_order,
    propsJson,
  ];
  db.prepare(
    'INSERT INTO placements (id,parent_id,child_id,x,y,w,h,col,order_idx,col_span,row_span,tab_order,frozen_snapshot_id,properties_json,created_by_kind,rev) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,NULL,?,?,1)',
  ).run(...cols, 'ai');
  const row = db.prepare('SELECT * FROM placements WHERE id = ?').get(id);
  logAiRev(db, {
    txId,
    entryKind: 'snapshot',
    recordRev: 1,
    tableName: 'placements',
    recordId: id,
    op: 'insert',
    diff: row,
    now,
  });
  return { kind: 'created', row };
}

export function applyPlacementsTx(db, { parentId, entries, mode, now, txId }) {
  const rows = db
    .prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC')
    .all(parentId);
  const byChild = new Map();
  for (const r of rows) {
    if (!byChild.has(r.child_id)) byChild.set(r.child_id, []);
    byChild.get(r.child_id).push(r);
  }
  const keptIds = new Set();
  const [created, updated, removed, protectedIds, active] = [[], [], [], [], []];
  for (const item of entries) {
    const pool = byChild.get(item.child_id) || [];
    const existing = pool.find(isAiPlacement) || pool[0] || null;
    if (existing && !isAiPlacement(existing)) {
      keptIds.add(existing.id);
      protectedIds.push(existing.id);
      active.push(existing);
      continue;
    }
    const res = writePlacementRow(db, { existing, parentId, item, now, txId });
    keptIds.add(res.row.id);
    active.push(res.row);
    (res.kind === 'created' ? created : updated).push(res.row);
  }
  if (mode === 'replace_ai_only') {
    for (const old of rows) {
      if (keptIds.has(old.id)) continue;
      if (!isAiPlacement(old)) {
        protectedIds.push(old.id);
        continue;
      }
      db.prepare('UPDATE placements SET deleted_at = ?, rev = rev + 1 WHERE id = ?').run(now, old.id);
      const diff = [{ op: 'replace', path: '/deleted_at', before: null, after: now }];
      logAiRev(db, {
        txId,
        entryKind: 'diff',
        recordRev: old.rev + 1,
        tableName: 'placements',
        recordId: old.id,
        op: 'delete',
        diff,
        now,
      });
      removed.push(old.id);
    }
  }
  return { active, created, updated, removed, protectedIds: [...new Set(protectedIds)] };
}

function updateContainerNodeTx(db, existing, spec, layout, contentObj, propsObj, now, txId) {
  const updates = {
    title: spec.title,
    topic: spec.topic,
    default_layout: layout,
    default_chrome: spec.defaultChrome !== null ? spec.defaultChrome : existing.default_chrome,
    nesting_style: spec.nestingStyle !== null ? spec.nestingStyle : existing.nesting_style,
    content_json: canonicalJson(contentObj),
    properties_json: canonicalJson(propsObj),
  };
  applyOfficialDemotion(existing, updates, NODE_SUBSTANTIVE_FIELDS);
  const trustStatus = updates.trust_status ?? existing.trust_status;
  contentObj.trust_status = trustStatus;
  contentObj.status = trustStatus;
  updates.content_json = canonicalJson(contentObj);
  const next = { ...existing, ...updates, updated_by_kind: 'ai', updated_at: now, rev: existing.rev + 1 };
  validateNodeFields(next);
  db.prepare(
    "UPDATE nodes SET title=?,topic=?,default_layout=?,default_chrome=?,nesting_style=?,trust_status=?,verified_at=?,content_json=?,properties_json=?,updated_by_kind='ai',updated_at=?,rev=rev+1 WHERE id=?",
  ).run(
    next.title,
    next.topic,
    next.default_layout,
    next.default_chrome,
    next.nesting_style,
    next.trust_status,
    next.verified_at,
    next.content_json,
    next.properties_json,
    now,
    existing.id,
  );
  const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(existing.id);
  const diff = computeFieldDiffs(existing, node, NODE_UPDATE_FIELDS);
  logAiRev(db, {
    txId,
    entryKind: 'diff',
    recordRev: node.rev,
    tableName: 'nodes',
    recordId: existing.id,
    op: 'update',
    diff,
    now,
  });
  return { action: 'update', node };
}

function insertContainerNodeTx(db, spec, layout, contentObj, propsObj, now, txId) {
  const row = {
    id: spec.containerId,
    role: 'container',
    kind: spec.kind,
    title: spec.title,
    topic: spec.topic,
    context_id: null,
    privacy_tier: PRIVACY_TIER,
    lifecycle_status: 'active',
    trust_status: 'not checked',
    verified_at: null,
    default_layout: layout,
    default_chrome: spec.defaultChrome,
    nesting_style: spec.nestingStyle,
    source_query: null,
    query_grammar: null,
    inspector_binding: null,
    inspector_hint: null,
    representations: '{}',
    content_json: canonicalJson(contentObj),
    properties_json: canonicalJson(propsObj),
    persistence: 'saved',
    bin_state: 'open',
    closed_at: null,
    expires_at: null,
    created_by_kind: 'ai',
    updated_by_kind: 'ai',
    valid_from: null,
    valid_to: null,
    rev: 1,
    created_at: now,
    updated_at: now,
  };
  validateNodeFields(row);
  db.prepare(
    `INSERT INTO nodes (id,role,kind,title,topic,context_id,privacy_tier,lifecycle_status,trust_status,verified_at,default_layout,default_chrome,nesting_style,source_query,query_grammar,inspector_binding,inspector_hint,representations,content_json,properties_json,persistence,bin_state,closed_at,expires_at,created_by_kind,updated_by_kind,valid_from,valid_to,rev,created_at,updated_at)
     VALUES (@id,@role,@kind,@title,@topic,@context_id,@privacy_tier,@lifecycle_status,@trust_status,@verified_at,@default_layout,@default_chrome,@nesting_style,@source_query,@query_grammar,@inspector_binding,@inspector_hint,@representations,@content_json,@properties_json,@persistence,@bin_state,@closed_at,@expires_at,@created_by_kind,@updated_by_kind,@valid_from,@valid_to,@rev,@created_at,@updated_at)`,
  ).run(row);
  const node = db.prepare('SELECT * FROM nodes WHERE id = ?').get(spec.containerId);
  logAiRev(db, {
    txId,
    entryKind: 'snapshot',
    recordRev: 1,
    tableName: 'nodes',
    recordId: spec.containerId,
    op: 'insert',
    diff: node,
    now,
  });
  return { action: 'create', node };
}

export function upsertContainerNodeTx(db, existing, spec, now, txId) {
  const prevContent = existing ? safeJson(existing.content_json) : {};
  const prevProps = existing ? safeJson(existing.properties_json) : {};
  const tags = spec.tags ?? [prevProps.tags, prevContent.tags].find(Array.isArray) ?? []; // The user's own tags are only in the first.
  const legacyCol = KIND_COL[spec.kind] || null;
  const fallbackLayout = spec.kind === 'topic' ? 'spatial' : 'flow';
  const layout = spec.defaultLayout ?? existing?.default_layout ?? fallbackLayout;
  const contentObj = {
    ...prevContent,
    id: spec.containerId,
    role: 'container',
    kind: spec.kind,
    title: spec.title,
    name: spec.title,
    topic: spec.topic,
    summary: spec.summary !== undefined ? spec.summary : prevContent.summary || '',
    note: spec.note !== undefined ? spec.note : prevContent.note || '',
    default_layout: layout,
    default_chrome: spec.defaultChrome ?? existing?.default_chrome ?? null,
    nesting_style: spec.nestingStyle ?? existing?.nesting_style ?? null,
    tags,
    trust_status: 'not checked',
    status: 'not checked',
    source: 'ai',
    rev: existing ? existing.rev + 1 : 1,
  };
  const legProps =
    legacyCol && !prevProps._legacy_collection ? { _legacy_collection: legacyCol, _legacy_id: spec.containerId } : {};
  const propsObj = { ...prevProps, ...spec.properties, tags, source: 'ai', ...legProps };
  const said = { prevContent, prevProps, content: contentObj, props: propsObj, fallbackLayout };
  if (repeatsCheckedContainer(existing, said)) return { action: 'update', node: existing };
  return existing
    ? updateContainerNodeTx(db, existing, spec, layout, contentObj, propsObj, now, txId)
    : insertContainerNodeTx(db, spec, layout, contentObj, propsObj, now, txId);
}
