// Helpers that format bounded readable text blocks for MCP read tools.
// Keeps structuredContent unchanged while ensuring text-only MCP hosts still see records.

import { whoWrites } from './who-writes.mjs';

export const MAX_TEXT_BYTES = 12 * 1024;
const DEFAULT_SNIPPET_CHARS = 120;
const byteLen = (str) => Buffer.byteLength(str, 'utf8');

function compact(value, maxChars = DEFAULT_SNIPPET_CHARS) {
  if (value === undefined || value === null) return '';
  const clean = String(value).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxChars ? `${clean.slice(0, maxChars - 1)}…` : clean;
}

function pickFirst(obj, keys, maxChars = DEFAULT_SNIPPET_CHARS) {
  if (!obj || typeof obj !== 'object') return { key: null, value: '' };
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) return { key, value: compact(val, maxChars) };
  }
  return { key: null, value: '' };
}

function truncateUtf8(str, maxBytes) {
  if (maxBytes <= 0) return '';
  if (byteLen(str) <= maxBytes) return str;
  let [lo, hi] = [0, str.length];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (byteLen(str.slice(0, mid)) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  if (lo > 0 && lo < str.length && str.charCodeAt(lo - 1) >= 0xd800 && str.charCodeAt(lo - 1) <= 0xdbff) lo--;
  return str.slice(0, lo);
}

function formatMarker(omitted, unit = 'more') {
  return `... (+${omitted}${unit === 'bytes' ? ' bytes' : ' more'} truncated; paginate with offset/limit)`;
}

function clampHeader(header) {
  const text = String(header ?? '');
  if (byteLen(text) <= MAX_TEXT_BYTES - 96) return text;
  return `${truncateUtf8(text, MAX_TEXT_BYTES - 112)}…`;
}

function joinBoundedLines(header, lines) {
  const safeHeader = clampHeader(header);
  if (!lines.length) return safeHeader;
  const out = [safeHeader];
  let used = byteLen(safeHeader);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineCost = byteLen(`\n${line}`);
    const remainingAfter = lines.length - (i + 1);
    const reserve = remainingAfter > 0 ? byteLen(`\n${formatMarker(remainingAfter)}`) : 0;
    if (used + lineCost + reserve > MAX_TEXT_BYTES) {
      out.push(formatMarker(lines.length - i));
      return out.join('\n');
    }
    out.push(line);
    used += lineCost;
  }
  return out.join('\n');
}

function appendBoundedBody(header, body, unit = 'bytes') {
  const safeHeader = clampHeader(header);
  const full = `${safeHeader}\n${body}`;
  if (byteLen(full) <= MAX_TEXT_BYTES) return full;
  const worstMarker = byteLen(`\n${formatMarker(byteLen(body), unit)}`);
  const budget = Math.max(0, MAX_TEXT_BYTES - byteLen(safeHeader) - 1 - worstMarker);
  const clipped = truncateUtf8(body, budget);
  const omitted = Math.max(1, byteLen(body) - byteLen(clipped));
  return `${safeHeader}\n${clipped}\n${formatMarker(omitted, unit)}`;
}

function appendBoundedJson(header, value) {
  let json;
  // What an assistant can't read goes first: once the text is cut, it may no longer show that it names something hidden.
  const { leaveOut = null } = whoWrites();
  try {
    json = JSON.stringify(leaveOut ? leaveOut(value) : value) ?? 'null';
  } catch {
    json = String(value);
  }
  return appendBoundedBody(header, json, 'bytes');
}

/** Formats thoughtknot_list text output while preserving the first summary line. */
export function formatListText(col, records, { total = 0, offset = 0, limit = 50, hasMore = false } = {}) {
  const list = Array.isArray(records) ? records : [];
  const header = `Listed ${list.length} of ${total} record(s) in ${col} (offset=${offset}, limit=${limit}, hasMore=${hasMore}).`;
  const lines = list.map((rec) => {
    const recId = compact(rec?.id ?? '?', 80);
    const titlePick = pickFirst(rec, ['title', 'name', 'label', 'subject', 'summary'], 120);
    const title = titlePick.value;
    const meta = [];
    if (rec?.topic) meta.push(`topic=${compact(rec.topic, 40)}`);
    if (rec?.trust_status) meta.push(`trust=${compact(rec.trust_status, 24)}`);
    const statusVal = rec?.status ?? rec?.lifecycle_status ?? rec?.state;
    if (statusVal && String(statusVal) !== String(rec?.trust_status || '')) {
      meta.push(`status=${compact(statusVal, 24)}`);
    }
    const dueVal = rec?.due ?? rec?.due_date ?? rec?.due_month ?? rec?.target_date;
    if (dueVal) meta.push(`due=${compact(dueVal, 24)}`);
    const snippetKeys = ['note', 'summary', 'description', 'body', 'why', 'action', 'content'].filter(
      (k) => k !== titlePick.key,
    );
    const snippet = pickFirst(rec, snippetKeys, DEFAULT_SNIPPET_CHARS).value;
    const head = title && title !== recId ? `${recId} | ${title}` : recId;
    const metaStr = meta.length ? ` [${meta.join(', ')}]` : '';
    const snippetStr = snippet && snippet !== title ? ` — ${snippet}` : '';
    return `- ${head}${metaStr}${snippetStr}`;
  });
  return joinBoundedLines(header, lines);
}

/** Formats thoughtknot_get text output with bounded compact JSON. */
export function formatRecordText(col, recId, rec) {
  return appendBoundedJson(`Loaded ${col}/${recId} from research/.`, rec);
}

/** Formats thoughtknot_search text output with compact match lines. */
export function formatSearchText(query, results) {
  const list = Array.isArray(results) ? results : [];
  const header = `Found ${list.length} research match(es) for "${query}".`;
  const lines = list.map((r) => {
    const col = compact(r?.collection ?? '?', 40);
    const recId = compact(r?.record_id ?? r?.id ?? '?', 80);
    const title = compact(r?.title, 120);
    const snippet = compact(r?.snippet, DEFAULT_SNIPPET_CHARS);
    const titleStr = title ? ` | ${title}` : '';
    const snippetStr = snippet ? ` — ${snippet}` : '';
    const named = (list) => list.map((one) => compact(one.title || 'Untitled', 60)).join(', ');
    const found = r?.found_inside ? ` | found inside: ${named(r.found_inside.slice(0, 3))}` : '';
    const places = r?.in_notes ? ` | in: ${named(r.in_notes.slice(0, 3))}` : '';
    return `- ${col}/${recId}${titleStr}${found}${places}${snippetStr}`;
  });
  return joinBoundedLines(header, lines);
}

/** Formats thoughtknot_core_query text output with compact node lines. */
export function formatCoreQueryText(grammar, nodes) {
  const list = Array.isArray(nodes) ? nodes : [];
  const lines = list.map((n) => {
    const title = compact(n?.title, 120);
    const meta = [
      n?.topic && `topic=${compact(n.topic, 40)}`,
      n?.trust_status && `trust=${compact(n.trust_status, 24)}`,
    ].filter(Boolean);
    return `- ${compact(n?.id ?? '?', 80)} | ${compact(n?.role ?? '?', 24)}/${compact(n?.kind ?? '?', 32)}${title ? ` | ${title}` : ''}${meta.length ? ` [${meta.join(', ')}]` : ''}`;
  });
  return joinBoundedLines(`Queried ${list.length} core node(s) via ${grammar}.`, lines);
}

/** Formats thoughtknot_list_types text output (compact list or bounded JSON for detail="full"). */
export function formatTypesText(types, views, detail, includeViews) {
  const tList = Array.isArray(types) ? types : [];
  const vList = Array.isArray(views) ? views : [];
  const header = includeViews
    ? `Listed ${tList.length} data type(s) and ${vList.length} view(s) (${detail}).`
    : `Listed ${tList.length} data type(s) (${detail}).`;
  if (detail === 'full')
    return appendBoundedJson(header, includeViews ? { types: tList, views: vList } : { types: tList });
  const fmtType = (t) =>
    `- ${compact(t?.id, 48)} (${compact(t?.group, 24)}, ${t?.writable ? 'writable' : 'read-only'})`;
  const lines = tList.map(fmtType);
  if (includeViews && vList.length)
    lines.push('Views:', ...vList.map((v) => `- ${compact(v?.id, 48)} (${compact(v?.group, 24)})`));
  return joinBoundedLines(header, lines);
}

/** Formats thoughtknot_get_derived text output with KPI summary plus counts or bounded JSON. */
export function formatDerivedText(summaryText, { detail = 'summary', sectionCounts = null, derived = null } = {}) {
  const header = String(summaryText ?? '');
  if (detail === 'full') return appendBoundedJson(header, derived ?? {});
  const entries = Object.entries(sectionCounts || {}).map(
    ([k, v]) => `${k}=${v && typeof v === 'object' ? JSON.stringify(v) : String(v)}`,
  );
  if (!entries.length) return clampHeader(header);
  return appendBoundedBody(header, `Sections: ${entries.join(', ')}`, 'bytes');
}

/** Formats thoughtknot_list_watchers text output with watchers and starter template ids. */
export function formatWatchersText(watchers, templates) {
  const wList = Array.isArray(watchers) ? watchers : [];
  const tList = Array.isArray(templates) ? templates : [];
  const header = `Found ${wList.length} watcher(s) and ${tList.length} template(s).`;
  const lines = wList.map((w) => {
    const recId = compact(w?.id ?? '?', 80);
    const name = compact(w?.name, 100);
    const adapter = compact(w?.source?.adapter ?? w?.adapter ?? 'unknown', 32);
    const trust = compact(w?.trust_level ?? 'not checked', 24);
    const nameStr = name && name !== recId ? ` | ${name}` : '';
    return `- ${recId}${nameStr} [${w?.enabled ? 'enabled' : 'disabled'}, adapter=${adapter}, trust=${trust}]`;
  });
  if (tList.length)
    lines.push(`Templates: ${tList.map((t) => compact(t?.template_id ?? t?.id ?? '?', 48)).join(', ')}`);
  return joinBoundedLines(header, lines);
}
