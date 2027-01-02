// Stage 3 Core Search & Filter (#3118) using nodes_fts and batched tag/focus helpers (#3213).
// Re-exports Research Groupings (#3119) from ./core-repo-groupings.mjs for backwards compatibility.

import { getActiveGrouping, normalizeStringList } from './core-repo-groupings.mjs';
import { resolveQueryFieldExpr } from './core-repo-helpers.mjs';
import { gather, keepWanted, oneByOne, picksPieces } from '../web/whats-listed.js';
import { maybePiece, readHolders } from './core-repo-listed.mjs';
import { collectNodeTagMap, evaluateFocusFilterDb, normalizeTag } from './core-repo-tags-focus.mjs';
import { whoWrites } from './who-writes.mjs';
import { onlyReadable } from './search-readable.mjs';
import { Refusal } from './schema.mjs';
import { extractSearchableText } from './type-registry.mjs';
import { wordsToFind } from './search-lines.mjs';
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
const MAX_INSIDE = 10;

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

/** What was asked for apart from the words. It is asked of what is listed, not of a piece that was found inside it. */
function buildFilterWhere(opts, normKinds) {
  const where = ['1'];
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
  return { sql: where.join(' AND '), params };
}

function buildSearchWhere(db, filter, needle, activeFields, flat) {
  const where = ['deleted_at IS NULL', "kind != 'altitude_band'"];
  const params = [...filter.params];
  where.push(flat || !needle ? filter.sql : `((${filter.sql}) OR ${maybePiece()})`);
  const words = needle ? wordsToFind(db, needle) : null;
  if (words) {
    const ftsOr = [
      `rowid IN (SELECT f.rowid FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid WHERE ${words.sql} AND n.deleted_at IS NULL)`,
    ];
    params.push(...words.params);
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
 * As many rows as one search looks at, and one more when there are. An assistant finds a note only by what it can read of
 * it (`search-readable.mjs`), so for one the others are left out before they are counted.
 */
function readableRows(studioDb, found, needle) {
  const words = whoWrites().leaveOut && needle ? sanitizeFtsQuery(needle) : '';
  const rows = [];
  let some = [];
  const take = () => {
    const ok = new Set(words ? onlyReadable(some, words) : some);
    const tags = ok.size < some.length ? collectNodeTagMap(studioDb, some) : null;
    const hasTag = ({ id }) =>
      [...(tags.get(id) ?? [])].some((tag) => tag.toLowerCase().includes(needle.toLowerCase()));
    rows.push(...some.filter((row) => ok.has(row) || hasTag(row)));
    some = [];
  };
  for (const row of found) {
    some.push(row);
    if (rows.length + some.length > SCAN_CAP) take();
    if (rows.length > SCAN_CAP) break;
  }
  take();
  return rows.slice(0, SCAN_CAP + 1);
}

/** Every item with the words in it, newest first. */
function findMatches(studioDb, { opts, normKinds, needle, activeFields, caseSensitive, flat }) {
  const filter = buildFilterWhere(opts, normKinds);
  const { whereSql, params } = buildSearchWhere(studioDb.db, filter, needle, activeFields, flat);
  // A drawing can hold hundreds of pieces, so notes are read first and pieces never crowd them out.
  const found = studioDb.db.prepare(`SELECT * FROM nodes WHERE ${whereSql} ORDER BY ${maybePiece()}, updated_at DESC`);
  const rows = readableRows(studioDb, found.iterate(...params), needle);
  const scanTruncated = rows.length > SCAN_CAP;
  const read = rows.slice(0, SCAN_CAP).sort((a, b) => (a.updated_at < b.updated_at) - (a.updated_at > b.updated_at));
  const tagMap = collectNodeTagMap(studioDb, read);
  const matches = [];
  const { leaveOut } = whoWrites();
  for (const node of read) {
    const nodeTags = tagMap.get(node.id) || new Set();
    const hit = matchesQuery(node, needle, { caseSensitive, fields: activeFields, nodeTags });
    if (!hit.matched) continue;
    const again = leaveOut && needle ? matchesQuery(leaveOut(node), needle, { caseSensitive, fields: activeFields, nodeTags }) : hit; // prettier-ignore
    if (again.matched) matches.push({ node, fields: again.matchedFields });
  }
  return { matches, scanTruncated };
}

const nameOf = ({ id, kind, title }) => ({ id, kind, title });

/** Turns matches into what is listed (web/whats-listed.js), and keeps what the other filters ask for. */
function listMatches(studioDb, matches, { opts, normKinds, normTags, needle, flat }) {
  const filter = buildFilterWhere(opts, normKinds);
  const query = studioDb.db.prepare(
    `SELECT * FROM nodes WHERE id IN (SELECT value FROM json_each(?)) AND ${filter.sql}`,
  );
  const passing = (nodes) => {
    const rows = query.all(JSON.stringify([...new Set(nodes.map((n) => n.id))]), ...filter.params);
    const tagMap = normTags.length > 0 ? collectNodeTagMap(studioDb, rows) : null;
    const ok = rows.filter(
      (n) =>
        (normKinds.length === 0 || matchesSelectedKinds(n, normKinds)) &&
        normTags.every((t) => tagMap.get(n.id)?.has(t)),
    );
    return new Set(ok.map((n) => n.id));
  };
  let found = matches;
  // With no words to look for, only what the filters ask for is a match.
  if (!needle) {
    const ids = passing(matches.map((m) => m.node));
    found = matches.filter((m) => ids.has(m.node.id));
  }
  const holdersOf = readHolders(
    studioDb.db,
    found.map((m) => m.node),
  );
  const entries = flat ? oneByOne(found, holdersOf) : gather(found, holdersOf);
  if (!needle) return entries;
  const ids = passing(entries.flatMap((e) => [e.node, ...e.inside.map((m) => m.node)]));
  return keepWanted(entries, (n) => ids.has(n.id));
}

/** One result: the row, and what was found inside it or which notes it is in. */
function toResult({ node, own, inside, places }, { needle, showPieces, tagsOf, hopOf }) {
  const found = inside.length > 0 && (needle || !own);
  return {
    ...node,
    _matched_fields: own?.fields || [],
    _tags: tagsOf(node),
    ...(found
      ? { _found_inside: inside.slice(0, MAX_INSIDE).map((m) => nameOf(m.node)), _found_count: inside.length }
      : {}),
    ...(places.length > 0 ? { _in_notes: places.map(nameOf) } : {}),
    ...(showPieces
      ? { _pieces: inside.map((m) => ({ ...m.node, _matched_fields: m.fields, _tags: tagsOf(m.node) })) }
      : {}),
    ...(hopOf ? { _focus_hop: Math.min(...[node, ...inside.map((m) => m.node)].map(hopOf)) } : {}),
  };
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
  const flat = picksPieces(normKinds);
  const { matches, scanTruncated } = findMatches(studioDb, {
    opts,
    normKinds,
    needle,
    activeFields,
    caseSensitive,
    flat,
  });
  const preFocusMatches = listMatches(studioDb, matches, { opts, normKinds, normTags, needle, flat });

  let focusEval = null;
  let focusConstrained = false;
  let filtered = preFocusMatches;
  if (focus_filter && typeof focus_filter === 'object') {
    focusEval = evaluateFocusFilterDb(studioDb, focus_filter);
    if (focusEval.active) {
      focusConstrained = true;
      filtered = keepWanted(preFocusMatches, (n) => focusEval.hopByNodeId[n.id] !== undefined);
    }
  }
  const showPieces = opts.pieces === true || opts.pieces === 'true' || opts.pieces === '1';
  const shown = filtered.slice(0, cap);
  const tagMap = collectNodeTagMap(
    studioDb,
    shown.flatMap((e) => [e.node, ...(showPieces ? e.inside.map((m) => m.node) : [])]),
  );
  const results = shown.map((entry) =>
    toResult(entry, {
      needle,
      showPieces,
      tagsOf: (n) => [...(tagMap.get(n.id) || [])].sort(),
      hopOf: focusConstrained ? (n) => focusEval.hopByNodeId[n.id] ?? Infinity : null,
    }),
  );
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
