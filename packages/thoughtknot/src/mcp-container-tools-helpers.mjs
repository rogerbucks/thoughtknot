// Shared validation, resolution, and atomic SQLite write helpers for container MCP tools (#3263).

import { detectPlacementCycle } from './core-constraints.mjs';
import { applyOfficialDemotion, repeatsCheckedContainer } from './checked-records.mjs';
import { softDeletePlacement, updatePlacement } from './core-repo-crud.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { isOthersPlace, startOf } from './core-repo-several.mjs';
import { CoreRepository } from './core-repo.mjs';
import { NODE_SUBSTANTIVE_FIELDS } from './core-security.mjs';
import { toldOf } from './letting-go.mjs';
import { withReasons } from './reasons.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { noteSaved } from './who-writes.mjs';

export const ZONE = 'research';
export const PRIVACY_TIER = 'tier2_research';
const RESERVED_PROPS = new Set(['_legacy_collection', '_legacy_id', '_mission_store', 'trust_status', 'status']);
const KIND_COL = { topic: 'topics', page: 'pages', section: 'sections', mission: 'missions', container: 'containers' };
const PLACE_FIELDS = ['x', 'y', 'w', 'h', 'col', 'order_idx', 'col_span', 'row_span', 'tab_order'];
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

/**
 * The rule layer, inside the transaction that is open. A tool never writes to a table itself, so the checks, the versions
 * and the history are the same here as everywhere else.
 */
const rulesIn = (db) =>
  new CoreRepository({ db, privacyTier: PRIVACY_TIER, writeImmediate: (fn) => ({ result: fn(db) }) });
const byAssistant = ({ now, txId }) => ({ actorKind: 'ai', actorId: 'ai', source: 'mcp', now, txId });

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
  const fields = Object.fromEntries(PLACE_FIELDS.map((field) => [field, item[field]]));
  const repo = rulesIn(db);
  const by = byAssistant({ now, txId });
  if (existing) {
    const patch = { ...fields, properties_json: propsJson };
    return { kind: 'updated', row: updatePlacement(repo.studioDb, existing.id, existing.rev, patch, by) };
  }
  const place = { ...fields, parent_id: parentId, child_id: item.child_id, properties_json: propsJson };
  return { kind: 'created', row: repo.createPlacement(place, by) };
}

export function applyPlacementsTx(db, { parentId, entries, mode, now, txId }) {
  const places = db
    .prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC')
    .all(parentId);
  const rows = toldOf(db, places, ['child_id']);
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
      if (!isAiPlacement(old) || isOthersPlace(db, old.id)) {
        protectedIds.push(old.id);
        continue;
      }
      softDeletePlacement(rulesIn(db).studioDb, old.id, byAssistant({ now, txId }));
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
  // What the row will say of its check, so that the copy in its content says the same.
  const planned = { ...updates };
  applyOfficialDemotion(existing, planned, NODE_SUBSTANTIVE_FIELDS);
  const trustStatus = planned.trust_status ?? existing.trust_status;
  updates.content_json = canonicalJson({ ...contentObj, trust_status: trustStatus, status: trustStatus });
  const start = startOf(spec.containerId, existing.id);
  const by = { ...byAssistant({ now, txId }), isRevStated: start !== undefined };
  const node = rulesIn(db).updateNode(existing.id, start ?? existing.rev, updates, by);
  noteSaved(spec.containerId, node.rev);
  return { action: 'update', node };
}

function insertContainerNodeTx(db, spec, layout, contentObj, propsObj, now, txId) {
  const input = {
    id: spec.containerId,
    role: 'container',
    kind: spec.kind,
    title: spec.title,
    topic: spec.topic,
    default_layout: layout,
    default_chrome: spec.defaultChrome,
    nesting_style: spec.nestingStyle,
    content_json: canonicalJson(contentObj),
    properties_json: canonicalJson(propsObj),
  };
  const node = rulesIn(db).createNode(input, byAssistant({ now, txId }));
  noteSaved(spec.containerId, node.rev);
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
    ...withReasons(prevContent, spec.reasons),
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
