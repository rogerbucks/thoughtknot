// Stage 3 Core Search & Filter (#3118) using nodes_fts and batched tag/focus helpers (#3213).
// Re-exports Research Groupings (#3119) from ./core-repo-groupings.mjs for backwards compatibility.

import { getActiveGrouping, normalizeStringList } from './core-repo-groupings.mjs';
import { resolveQueryFieldExpr } from './core-repo-helpers.mjs';
import { deletedKeys, hideKeys } from './field-privacy.mjs';
import { collectNodeTagMap, evaluateFocusFilterDb, normalizeTag } from './core-repo-tags-focus.mjs';
import { Refusal } from './schema.mjs';
import { extractSearchableText } from './type-registry.mjs';
import { sanitizeFtsQuery } from './vault-fts.mjs';

export {
  addGroupingMembers,
  annotateResearchGrouping,
  createResearchGrouping,
  getResearchGroupingDetail,
  listResearchGroupings,
  removeGroupingMember,
  saveResearchGrouping,
} from './core-repo-groupings.mjs';

const VALID_SEARCH_FIELDS = new Set(['title', 'body', 'tags', 'properties']);
const NOTE_COMPAT_KINDS = new Set(['note', 'text']);
const SCAN_CAP = 2000;

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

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

function matchesQuery(node, needle, { caseSensitive, fields, nodeTags, hidden }) {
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
  const props = () => (hidden.size > 0 ? hideKeys(node, hidden) : node).properties_json;
  if (fields.includes('properties') && hay(props()).includes(q)) matchedFields.push('properties');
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
  const fts = needle ? sanitizeFtsQuery(needle) : '';
  if (fts) {
    const ftsOr = [
      'rowid IN (SELECT f.rowid FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid WHERE nodes_fts MATCH ? AND n.deleted_at IS NULL)',
    ];
    params.push(fts);
    if (activeFields.includes('tags')) {
      const like = `%${needle.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
      ftsOr.push("id IN (SELECT node_id FROM node_tags WHERE LOWER(tag) LIKE ? ESCAPE '\\')");
      params.push(like);
    }
    where.push(`(${ftsOr.join(' OR ')})`);
  }
  return { whereSql: where.join(' AND '), params };
}

/**
 * Evaluates Stage 3 Search & Filter (#3118) with FTS5 prefiltering, case sensitivity, element-type
 * filter, field parameters, Research Grouping scoping (#3119), Focus Filter awareness (#3117),
 * and explicit `truncated` reporting when safety caps are reached.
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
  const rawNodes = studioDb.db
    .prepare(`SELECT * FROM nodes WHERE ${whereSql} ORDER BY updated_at DESC LIMIT ?`)
    .all(...params, SCAN_CAP + 1);
  const scanTruncated = rawNodes.length > SCAN_CAP;
  const allNodes = scanTruncated ? rawNodes.slice(0, SCAN_CAP) : rawNodes;
  const tagMap = collectNodeTagMap(studioDb, allNodes);
  const preFocusMatches = [];
  const hidden = new Set(deletedKeys(studioDb.db));
  for (const n of allNodes) {
    if (normKinds.length > 0 && !matchesSelectedKinds(n, normKinds)) continue;
    const nodeTags = tagMap.get(n.id) || new Set();
    if (normTags.length > 0 && !normTags.every((t) => nodeTags.has(t))) continue;
    const hit = matchesQuery(n, needle, { caseSensitive, fields: activeFields, nodeTags, hidden });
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
  const truncated = scanTruncated || Boolean(focusEval?.truncated) || filtered.length > cap;
  const focusSummary = focusConstrained
    ? (({ criteria, hops, directCount, visibleCount, truncated: ft }) => ({
        criteria,
        hops,
        directCount,
        visibleCount,
        truncated: ft,
      }))(focusEval)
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
    truncated,
    results,
  };
}
