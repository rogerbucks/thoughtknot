// Stage 3 Core Search & Filter (#3118) and Research Groupings / Working Sets (#3119).
// Non-destructive grouping membership via kind='grouping' containers + placements (integrates with paused_linked).

import { resolveQueryFieldExpr } from './core-repo-helpers.mjs';
import { evaluateFocusFilterDb, normalizeTag } from './core-repo-tags-focus.mjs';
import { Refusal, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { extractSearchableText } from './type-registry.mjs';

const VALID_SEARCH_FIELDS = new Set(['title', 'body', 'tags', 'properties']);
const NOTE_COMPAT_KINDS = new Set(['note', 'text']);

function matchesSelectedKinds(node, selectedKinds) {
  const k = String(node.kind || '').toLowerCase();
  if (selectedKinds.includes(k)) return true;
  if (!selectedKinds.includes('note')) return false;
  if (NOTE_COMPAT_KINDS.has(k)) return true;
  if (k !== 'items') return false;
  const legacy = safeJson(node.properties_json)._legacy_collection;
  const inner = String(safeJson(node.content_json).kind || '')
    .trim()
    .toLowerCase();
  return (!legacy || legacy === 'items') && (!inner || NOTE_COMPAT_KINDS.has(inner));
}

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

function normalizeStringList(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(',');
  return [...new Set(arr.map((s) => String(s || '').trim()).filter(Boolean))];
}

function collectTagMap(studioDb, nodes) {
  const map = new Map();
  for (const n of nodes) {
    const props = safeJson(n.properties_json);
    const set = new Set();
    if (Array.isArray(props.tags)) {
      for (const t of props.tags) {
        try {
          set.add(normalizeTag(t));
        } catch {
          // Ignore legacy malformed tags.
        }
      }
    }
    map.set(n.id, set);
  }
  for (const r of studioDb.db.prepare('SELECT node_id, tag FROM node_tags').all()) {
    if (map.has(r.node_id)) map.get(r.node_id).add(r.tag);
  }
  return map;
}

function extractBodyText(node) {
  const c = safeJson(node.content_json);
  const parts = [];
  const typedText = extractSearchableText(node.kind, c);
  if (typedText) parts.push(typedText);
  for (const k of ['note', 'text', 'summary', 'body', 'description', 'filename', 'url']) {
    if (typeof c[k] === 'string' && c[k] && !parts.includes(c[k])) parts.push(c[k]);
  }
  for (const b of Array.isArray(c.blocks) ? c.blocks : []) {
    if (typeof b?.text === 'string') parts.push(b.text);
    if (typeof b?.caption === 'string') parts.push(b.caption);
  }
  return parts.join('\n');
}

function matchesQuery(node, needle, { caseSensitive, fields, nodeTags }) {
  if (!needle) return { matched: true, matchedFields: [] };
  const hay = (val) => (caseSensitive ? String(val || '') : String(val || '').toLowerCase());
  const q = caseSensitive ? needle : needle.toLowerCase();
  const matchedFields = [];
  if (fields.includes('title') && hay(node.title).includes(q)) matchedFields.push('title');
  if (fields.includes('body') && hay(extractBodyText(node)).includes(q)) matchedFields.push('body');
  if (fields.includes('tags')) {
    const tagStr = [...nodeTags].join(' ');
    if (hay(tagStr).includes(q)) matchedFields.push('tags');
  }
  if (fields.includes('properties') && hay(node.properties_json).includes(q)) matchedFields.push('properties');
  return { matched: matchedFields.length > 0, matchedFields };
}

function buildSearchWhere(opts, normKinds, needle, activeFields) {
  const where = ['deleted_at IS NULL', "kind != 'altitude_band'"];
  const params = [];
  if (opts.grouping_id) {
    where.push('id IN (SELECT child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL)');
    params.push(opts.grouping_id);
  }
  for (const col of ['role', 'topic', 'context_id', 'trust_status', 'lifecycle_status']) {
    if (opts[col]) {
      where.push(`${col} = ?`);
      params.push(opts[col]);
    }
  }
  if (opts.filters && typeof opts.filters === 'object') {
    const entries = Array.isArray(opts.filters)
      ? opts.filters
      : Object.entries(opts.filters).map(([field, value]) => ({ field, op: '=', value }));
    for (const f of entries) {
      where.push(`${resolveQueryFieldExpr(f?.field)} ${['=', '!=', '>=', '<='].includes(f?.op) ? f.op : '='} ?`);
      params.push(f.value);
    }
  }
  if (normKinds.length > 0) {
    const sqlKinds = [...new Set([...normKinds, ...(normKinds.includes('note') ? ['text', 'items'] : [])])];
    where.push(`LOWER(kind) IN (${sqlKinds.map(() => '?').join(',')})`);
    params.push(...sqlKinds);
  }
  // Safe ASCII superset prefilter for q so older text matches survive LIMIT 2000; JS matchesQuery verifies exact hits.
  const hasTags = activeFields.includes('tags');
  if (needle && /^[ -~]+$/.test(needle) && !/["\\]/.test(needle) && !(hasTags && needle.includes('-'))) {
    const like = `%${needle.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    const colMap = { title: 'title', body: 'content_json', properties: 'properties_json', tags: 'properties_json' };
    const qOr = [...new Set(activeFields.map((f) => colMap[f]).filter(Boolean))].map(
      (c) => `LOWER(${c}) LIKE ? ESCAPE '\\'`,
    );
    if (hasTags) qOr.push("id IN (SELECT node_id FROM node_tags WHERE LOWER(tag) LIKE ? ESCAPE '\\')");
    if (qOr.length > 0) {
      where.push(`(${qOr.join(' OR ')})`);
      params.push(...qOr.map(() => like));
    }
  }
  return { whereSql: where.join(' AND '), params };
}

/**
 * Evaluates Stage 3 Search & Filter (#3118) with optional case sensitivity, element-type filter,
 * field parameters, Research Grouping scoping (#3119), and Focus Filter awareness (#3117).
 */
export function searchCoreNodes(studioDb, opts = {}) {
  const { q = '', case_sensitive = false, kinds = [], tags = [], fields = [], grouping_id = null } = opts;
  const { focus_filter = null, limit = 200 } = opts;
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  const caseSensitive = case_sensitive === true || case_sensitive === 'true' || case_sensitive === '1';
  const normKinds = normalizeStringList(kinds).map((k) => k.toLowerCase());
  const normTags = normalizeStringList(tags).map((t) => normalizeTag(t));
  const rawFields = normalizeStringList(fields).map((f) => f.toLowerCase());
  const activeFields = rawFields.length
    ? rawFields.filter((f) => VALID_SEARCH_FIELDS.has(f))
    : ['title', 'body', 'tags', 'properties'];
  if (rawFields.length > 0 && activeFields.length === 0) {
    throw new Refusal('schema', 'Invalid search fields. Use title, body, tags, or properties.');
  }
  if (grouping_id) getActiveGrouping(studioDb, grouping_id);

  const needle = String(q || '').trim();
  const { whereSql, params } = buildSearchWhere(opts, normKinds, needle, activeFields);
  const allNodes = studioDb.db
    .prepare(`SELECT * FROM nodes WHERE ${whereSql} ORDER BY updated_at DESC LIMIT 2000`)
    .all(...params);
  const tagMap = collectTagMap(studioDb, allNodes);
  const preFocusMatches = [];
  for (const n of allNodes) {
    if (normKinds.length > 0 && !matchesSelectedKinds(n, normKinds)) continue;
    const nodeTags = tagMap.get(n.id) || new Set();
    if (normTags.length > 0 && !normTags.every((t) => nodeTags.has(t))) continue;
    const hit = matchesQuery(n, needle, { caseSensitive, fields: activeFields, nodeTags });
    if (!hit.matched) continue;
    preFocusMatches.push({ ...n, _matched_fields: hit.matchedFields, _tags: [...nodeTags].sort() });
  }

  let focusEval = null;
  let focusConstrained = false;
  let filtered = preFocusMatches;
  if (focus_filter && typeof focus_filter === 'object') {
    focusEval = evaluateFocusFilterDb(studioDb, focus_filter);
    if (focusEval.active) {
      focusConstrained = true;
      filtered = preFocusMatches
        .filter((n) => focusEval.hopByNodeId[n.id] !== undefined)
        .map((n) => ({ ...n, _focus_hop: focusEval.hopByNodeId[n.id] }));
    }
  }
  const results = filtered.slice(0, cap);
  const focusSummary = focusConstrained
    ? (({ criteria, hops, directCount, visibleCount }) => ({ criteria, hops, directCount, visibleCount }))(focusEval)
    : null;
  return {
    query: needle,
    case_sensitive: caseSensitive,
    kinds: normKinds,
    fields: activeFields,
    grouping_id: grouping_id || null,
    focus_constrained: focusConstrained,
    focus_summary: focusSummary,
    total_before_focus: preFocusMatches.length,
    count: results.length,
    results,
  };
}

function getActiveGrouping(studioDb, groupingId) {
  const grp = studioDb.db
    .prepare("SELECT * FROM nodes WHERE id = ? AND kind = 'grouping' AND deleted_at IS NULL")
    .get(groupingId);
  if (!grp) throw new Refusal('not_found', `Research grouping not found: ${groupingId}`);
  return grp;
}

function listMemberIds(studioDb, groupingId) {
  const sql =
    'SELECT child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC';
  return studioDb.db
    .prepare(sql)
    .all(groupingId)
    .map((r) => r.child_id);
}

/** Lists all active Research Groupings (kind = 'grouping') with non-destructive member IDs and counts. */
export function listResearchGroupings(studioDb, { persistence = null, limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 500);
  const sql = `SELECT * FROM nodes WHERE kind = 'grouping' ${persistence ? 'AND persistence = ?' : ''} AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?`;
  const rows = studioDb.db.prepare(sql).all(...(persistence ? [persistence, cap] : [cap]));
  return rows.map((g) => {
    const ids = listMemberIds(studioDb, g.id);
    return { ...g, member_ids: ids, member_count: ids.length };
  });
}

/** Creates an ad-hoc (ephemeral) or saved Research Grouping and non-destructively bundles initial member_ids. */
export function createResearchGrouping(studioDb, repo, input = {}, rawCtx = {}) {
  const title = String(input.title || input.name || '').trim();
  if (!title) throw new Refusal('schema', 'Research grouping title is required.');
  const persistence = input.persistence === 'saved' ? 'saved' : 'ephemeral';
  const memberIds = normalizeStringList(input.member_ids);
  for (const mid of memberIds) {
    if (!isSafeId(mid)) throw new Refusal('schema', `Invalid member node id: ${mid}`);
    const exists = studioDb.db.prepare('SELECT id FROM nodes WHERE id = ? AND deleted_at IS NULL').get(mid);
    if (!exists) throw new Refusal('not_found', `Grouping member node not found: ${mid}`);
  }

  const grouping = repo.createNode(
    {
      id: input.id,
      role: 'container',
      kind: 'grouping',
      title,
      topic: input.topic || 'default',
      context_id: input.context_id ?? null,
      persistence,
      bin_state: 'open',
      default_layout: input.default_layout || 'grid',
      content_json: { description: String(input.description || '') },
      properties_json: {
        grouping_mode: persistence === 'saved' ? 'saved_set' : 'ad_hoc',
        ...(Array.isArray(input.tags) ? { tags: input.tags } : {}),
      },
    },
    rawCtx,
  );

  const placements = memberIds.map((child_id, i) =>
    repo.createPlacement({ parent_id: grouping.id, child_id, order_idx: i }, rawCtx),
  );
  return { grouping: { ...grouping, member_ids: memberIds, member_count: memberIds.length }, placements };
}

/** Adds one or more member nodes to a Research Grouping non-destructively (never moves existing placements). */
export function addGroupingMembers(studioDb, repo, groupingId, rawMemberIds, rawCtx = {}) {
  getActiveGrouping(studioDb, groupingId);
  const memberIds = normalizeStringList(rawMemberIds);
  if (memberIds.length === 0) throw new Refusal('schema', 'At least one member_id is required.');

  const existingRows = studioDb.db
    .prepare('SELECT child_id, order_idx FROM placements WHERE parent_id = ? AND deleted_at IS NULL')
    .all(groupingId);
  const existingSet = new Set(existingRows.map((r) => r.child_id));
  let nextOrder = existingRows.reduce((m, r) => Math.max(m, Number(r.order_idx ?? -1)), -1) + 1;

  const added = [];
  for (const mid of memberIds) {
    if (mid === groupingId) throw new Refusal('schema', 'A grouping cannot include itself.');
    const target = studioDb.db.prepare('SELECT id FROM nodes WHERE id = ? AND deleted_at IS NULL').get(mid);
    if (!target) throw new Refusal('not_found', `Member node not found: ${mid}`);
    if (existingSet.has(mid)) continue;
    added.push(repo.createPlacement({ parent_id: groupingId, child_id: mid, order_idx: nextOrder++ }, rawCtx));
    existingSet.add(mid);
  }
  return { grouping_id: groupingId, added, member_ids: [...existingSet], member_count: existingSet.size };
}

/** Removes a member placement from a Research Grouping without deleting or moving the underlying node. */
export function removeGroupingMember(studioDb, softDeletePlacementFn, groupingId, memberId, rawCtx = {}) {
  const row = studioDb.db
    .prepare('SELECT id FROM placements WHERE parent_id = ? AND child_id = ? AND deleted_at IS NULL LIMIT 1')
    .get(groupingId, memberId);
  if (!row) throw new Refusal('not_found', `Member ${memberId} is not in grouping ${groupingId}.`);
  softDeletePlacementFn(studioDb, row.id, rawCtx);
  const memberIds = listMemberIds(studioDb, groupingId);
  return {
    grouping_id: groupingId,
    removed_member_id: memberId,
    member_ids: memberIds,
    member_count: memberIds.length,
  };
}

/** Promotes an ad-hoc grouping to a saved named grouping (activates Medium-ref paused_linked protection). */
export function saveResearchGrouping(studioDb, repo, groupingId, opts = {}, rawCtx = {}) {
  assertActorAllowed(rawCtx.actorKind || 'human', { privileged: true });
  const grp = getActiveGrouping(studioDb, groupingId);
  const { title = null, expectedRev = null } = opts;
  const rev = expectedRev !== null && expectedRev !== undefined ? Number(expectedRev) : grp.rev;
  const props = { ...safeJson(grp.properties_json), grouping_mode: 'saved_set' };
  const patch = { persistence: 'saved', bin_state: 'open', closed_at: null, expires_at: null, properties_json: props };
  if (title) patch.title = String(title).trim();
  return repo.updateNode(groupingId, rev, patch, rawCtx);
}

/** Opens a Research Grouping with its member nodes, internal edges, and scoped annotations. */
export function getResearchGroupingDetail(studioDb, groupingId) {
  const grp = getActiveGrouping(studioDb, groupingId);
  const placements = studioDb.db
    .prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC')
    .all(groupingId);
  const memberIds = placements.map((p) => p.child_id);
  const memberSet = new Set(memberIds);
  const getNode = (id) => studioDb.db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
  const members = memberIds.map(getNode).filter(Boolean);
  const rawEdges = studioDb.db.prepare('SELECT * FROM edges WHERE deleted_at IS NULL').all();
  const scopedEdges = rawEdges.filter(
    (e) =>
      (memberSet.has(e.from_id) && memberSet.has(e.to_id)) ||
      (e.kind === 'annotates' && (e.to_id === groupingId || memberSet.has(e.to_id))),
  );
  const annIds = [
    ...new Set(scopedEdges.filter((e) => e.kind === 'annotates' && e.to_id === groupingId).map((e) => e.from_id)),
  ];
  const grouping = { ...grp, member_ids: memberIds, member_count: memberIds.length };
  return { grouping, placements, members, edges: scopedEdges, annotations: annIds.map(getNode).filter(Boolean) };
}

/** Creates an annotation note/comment scoped to a Research Grouping (or a specific member inside it). */
export function annotateResearchGrouping(studioDb, repo, groupingId, input = {}, rawCtx = {}) {
  const grp = getActiveGrouping(studioDb, groupingId);
  const text = String(input.text || input.note || '').trim();
  if (!text) throw new Refusal('schema', 'Annotation text is required.');
  const targetId = String(input.target_node_id || '').trim() || groupingId;
  if (
    targetId !== groupingId &&
    !studioDb.db.prepare('SELECT id FROM nodes WHERE id = ? AND deleted_at IS NULL').get(targetId)
  ) {
    throw new Refusal('not_found', `Target node not found: ${targetId}`);
  }
  const anchorSpace = targetId === groupingId ? 'container' : 'element';
  const note = repo.createNode(
    {
      role: 'element',
      kind: input.kind === 'comment' ? 'comment' : 'note',
      title: String(input.title || text.slice(0, 64)),
      topic: grp.topic || 'default',
      context_id: grp.context_id ?? null,
      content_json: { text, note: text },
      properties_json: { scoped_grouping_id: groupingId },
    },
    rawCtx,
  );
  const edge = repo.createEdge(
    {
      from_id: note.id,
      to_id: targetId,
      kind: 'annotates',
      anchor_space: anchorSpace,
      properties_json: { grouping_id: groupingId },
    },
    rawCtx,
  );
  return { annotation: note, edge };
}
