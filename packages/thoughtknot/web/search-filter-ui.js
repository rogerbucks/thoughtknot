// Zero-dependency Stage 3 Search & Filter UI (#3118).
// Provides case-sensitivity toggle (Aa), element-type filter pills, progressive field parameters,
// Research Grouping scoping (#3119), and explicit Focus Filter awareness (#3117).

import { renderHits } from './search-hits.js';
import { extractNodeTags, normalizeClientTag } from './tags-ui.js';
import { gather, holdersIn, keepWanted, oneByOne, picksPieces } from './whats-listed.js';

export const ELEMENT_TYPE_OPTIONS = Object.freeze([
  { id: 'note', label: 'Note' },
  { id: 'comment', label: 'Comment' },
  { id: 'reference', label: 'Reference' },
  { id: 'risk', label: 'Risk' },
  { id: 'goal', label: 'Goal' },
  { id: 'map', label: 'Map' },
  { id: 'ink', label: 'Ink' },
  { id: 'media', label: 'Media' },
  { id: 'data', label: 'Data' },
  { id: 'grouping', label: 'Grouping' },
]);

export const SEARCH_FIELD_OPTIONS = Object.freeze([
  { id: 'title', label: 'Title' },
  { id: 'body', label: 'Body' },
  { id: 'tags', label: 'Tags' },
  { id: 'properties', label: 'Fields' },
]);

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

/** Normalizes client search & filter parameters. Case-insensitive by default. */
export function normalizeSearchParams(raw = null) {
  if (!raw || typeof raw !== 'object') {
    return {
      q: '',
      caseSensitive: false,
      kinds: [],
      fields: ['title', 'body', 'tags', 'properties'],
      trustStatus: '',
      pieces: false,
      expanded: false,
    };
  }
  const kinds = [
    ...new Set((Array.isArray(raw.kinds) ? raw.kinds : []).map((k) => String(k).trim().toLowerCase()).filter(Boolean)),
  ];
  const rawFields = [
    ...new Set(
      (Array.isArray(raw.fields) ? raw.fields : []).map((f) => String(f).trim().toLowerCase()).filter(Boolean),
    ),
  ];
  return {
    q: String(raw.q || ''),
    caseSensitive: Boolean(raw.caseSensitive),
    kinds,
    fields: rawFields.length > 0 ? rawFields : ['title', 'body', 'tags', 'properties'],
    trustStatus: String(raw.trustStatus || ''),
    pieces: Boolean(raw.pieces),
    expanded: Boolean(raw.expanded),
  };
}

export function isSearchActive(params) {
  const p = normalizeSearchParams(params);
  return Boolean(p.q.trim() || p.kinds.length > 0 || p.trustStatus);
}

function extractBody(node) {
  const c = safeJson(node.content_json);
  const parts = [];
  for (const k of ['note', 'text', 'summary', 'body', 'description', 'filename', 'url']) {
    if (typeof c[k] === 'string' && c[k]) parts.push(c[k]);
  }
  if (Array.isArray(c.blocks)) {
    for (const b of c.blocks) {
      if (typeof b?.text === 'string') parts.push(b.text);
      if (typeof b?.caption === 'string') parts.push(b.caption);
    }
  }
  return parts.join('\n');
}

const NOTE_COMPAT_KINDS = new Set(['note', 'text']);

function matchesNodeKind(node, selectedKinds) {
  const k = String(node.kind || '').toLowerCase();
  if (selectedKinds.includes(k)) return true;
  if (!selectedKinds.includes('note')) return false;
  if (NOTE_COMPAT_KINDS.has(k)) return true;
  if (k !== 'items') return false;
  const props = safeJson(node.properties_json);
  if (props._legacy_collection && props._legacy_collection !== 'items') return false;
  const innerKind = String(safeJson(node.content_json).kind || '')
    .trim()
    .toLowerCase();
  return !innerKind || NOTE_COMPAT_KINDS.has(innerKind);
}

/** Where in an item the words are. */
function fieldsWith(n, p, words) {
  const has = (val) => (p.caseSensitive ? String(val || '') : String(val || '').toLowerCase()).includes(words);
  const texts = {
    title: () => n.title,
    body: () => extractBody(n),
    tags: () => extractNodeTags(n).map(normalizeClientTag).join(' '),
    properties: () => n.properties_json,
  };
  return Object.keys(texts).filter((field) => p.fields.includes(field) && has(texts[field]()));
}

/** One result: what is listed, and what was found inside it or which notes it is in. */
const toResult = ({ node, own, inside, places }, p) => ({
  node,
  matchedFields: own?.matchedFields || [],
  foundInside: p.q.trim() || !own ? inside : [],
  pieces: p.pieces ? inside : [],
  places,
  onlyInside: !own,
});

/**
 * Evaluates Stage 3 Search & Filter client-side over loaded nodes.
 * Respects case sensitivity, element types, fields, active Research Grouping, and Focus Filter. What is listed for a
 * match follows whats-listed.js: the words and the filters count for a note and for anything inside it.
 */
export function evaluateClientSearch({
  nodes = [],
  placements = [],
  edges = [],
  params = null,
  focusEvaluation = null,
  groupingMemberIds = null,
}) {
  const p = normalizeSearchParams(params);
  const active = isSearchActive(p);
  const needle = p.q.trim();
  const qNorm = p.caseSensitive ? needle : needle.toLowerCase();

  const eligible = nodes.filter((n) => !n.deleted_at && n.kind !== 'altitude_band');
  const isWanted = (n) =>
    (!groupingMemberIds || groupingMemberIds.has(n.id)) &&
    (!p.trustStatus || n.trust_status === p.trustStatus) &&
    (p.kinds.length === 0 || matchesNodeKind(n, p.kinds));

  // With no words to look for, only what the filters ask for is a match.
  const found = [];
  for (const node of needle ? eligible : eligible.filter(isWanted)) {
    const matchedFields = needle ? fieldsWith(node, p, qNorm) : [];
    if (!needle || matchedFields.length > 0) found.push({ node, matchedFields });
  }
  const list = active && !picksPieces(p.kinds) ? gather : oneByOne;
  const entries = list(found, active ? holdersIn({ nodes, placements, edges }) : () => []);
  const preFocusMatches = needle ? keepWanted(entries, isWanted) : entries;

  const focusConstrained = Boolean(focusEvaluation?.active);
  const inFocus = (node) => focusEvaluation.hopByNodeId?.has(node.id);
  const finalMatches = (focusConstrained ? keepWanted(preFocusMatches, inFocus) : preFocusMatches).map((entry) =>
    toResult(entry, p),
  );

  return {
    active,
    params: p,
    focusConstrained,
    groupingScoped: Boolean(groupingMemberIds),
    totalBeforeFocus: preFocusMatches.length,
    count: finalMatches.length,
    matches: finalMatches,
    matchedIds: new Set(finalMatches.map((m) => m.node.id)),
  };
}

function findByClass(el, cls) {
  return (
    el?.querySelector?.(`.${cls}`) ||
    Array.from(el?.children || []).find(
      (c) => typeof c?.className === 'string' && c.className.split(/\s+/).includes(cls),
    ) ||
    null
  );
}

function trimAfterFirstChild(parent, firstChild) {
  if (typeof parent.removeChild === 'function' && 'lastChild' in parent) {
    while (parent.lastChild && parent.lastChild !== firstChild) parent.removeChild(parent.lastChild);
    return;
  }
  if (Array.isArray(parent.children) && parent.children.length > 1) parent.children.length = 1;
}

function captureSearchFocus(doc) {
  const active = doc?.activeElement;
  if (!active || typeof active.className !== 'string' || !active.className.includes('tk-search-input')) return null;
  return {
    el: active,
    start: typeof active.selectionStart === 'number' ? active.selectionStart : null,
    end: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
  };
}

function restoreSearchFocus(input, saved) {
  if (!saved || saved.el === input) return;
  input.focus?.();
  if (saved.start !== null && saved.end !== null) {
    try {
      input.setSelectionRange?.(saved.start, saved.end);
    } catch {
      /* ignore non-text inputs */
    }
  }
}

function buildSearchControls(doc, row, p, evaluation, callbacks) {
  const caseBtn = mk(doc, 'button', `btn-tiny tk-case-toggle${p.caseSensitive ? ' active' : ''}`, 'Aa');
  caseBtn.type = 'button';
  caseBtn.title = p.caseSensitive ? 'Case-sensitive search (on)' : 'Case-insensitive search (default)';
  caseBtn.setAttribute('aria-pressed', p.caseSensitive ? 'true' : 'false');
  caseBtn.onclick = () => callbacks.onChangeParams?.({ ...p, caseSensitive: !p.caseSensitive });

  const activeFilterCount =
    p.kinds.length + (p.trustStatus ? 1 : 0) + (p.fields.length < 4 ? 1 : 0) + (p.pieces ? 1 : 0);
  const moreBtn = mk(
    doc,
    'button',
    `btn-tiny${p.expanded || activeFilterCount > 0 ? ' active' : ''}`,
    activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters',
  );
  moreBtn.type = 'button';
  moreBtn.setAttribute('aria-expanded', p.expanded ? 'true' : 'false');
  moreBtn.onclick = () => callbacks.onChangeParams?.({ ...p, expanded: !p.expanded });

  row.append(caseBtn, moreBtn);
  if (evaluation?.active) {
    const countLabel = `${evaluation.count} match${evaluation.count === 1 ? '' : 'es'}`;
    row.appendChild(mk(doc, 'span', 'tk-search-count', countLabel));
    const clearBtn = mk(doc, 'button', 'btn-tiny', 'Clear');
    clearBtn.type = 'button';
    clearBtn.onclick = () => callbacks.onChangeParams?.({ ...normalizeSearchParams(null), expanded: p.expanded });
    row.appendChild(clearBtn);
  }
  if (evaluation?.focusConstrained) {
    const badge = mk(
      doc,
      'span',
      'tk-search-focus-badge',
      `Constrained by Focus Filter (${evaluation.count} of ${evaluation.totalBeforeFocus})`,
    );
    badge.title = 'Results are also filtered by the active Focus Filter.';
    row.appendChild(badge);
  }
}

function buildSearchPanels(doc, wrap, p, evaluation, callbacks) {
  if (p.expanded) {
    const panel = mk(doc, 'div', 'tk-search-pills');
    const typeGroup = mk(doc, 'div', 'tk-pill-group');
    typeGroup.appendChild(mk(doc, 'span', 'tk-pill-label', 'Type:'));
    for (const opt of ELEMENT_TYPE_OPTIONS) {
      const on = p.kinds.includes(opt.id);
      const pill = mk(doc, 'button', `tk-filter-pill${on ? ' active' : ''}`, opt.label);
      pill.type = 'button';
      pill.setAttribute('aria-pressed', on ? 'true' : 'false');
      pill.onclick = () => {
        const nextKinds = on ? p.kinds.filter((k) => k !== opt.id) : [...p.kinds, opt.id];
        callbacks.onChangeParams?.({ ...p, kinds: nextKinds });
      };
      typeGroup.appendChild(pill);
    }

    const fieldGroup = mk(doc, 'div', 'tk-pill-group');
    fieldGroup.appendChild(mk(doc, 'span', 'tk-pill-label', 'Fields:'));
    for (const f of SEARCH_FIELD_OPTIONS) {
      const on = p.fields.includes(f.id);
      const pill = mk(doc, 'button', `tk-filter-pill${on ? ' active' : ''}`, f.label);
      pill.type = 'button';
      pill.setAttribute('aria-pressed', on ? 'true' : 'false');
      pill.onclick = () => {
        const next = on ? p.fields.filter((x) => x !== f.id) : [...p.fields, f.id];
        if (next.length > 0) callbacks.onChangeParams?.({ ...p, fields: next });
      };
      fieldGroup.appendChild(pill);
    }

    const forced = picksPieces(p.kinds);
    const piecesOn = forced || p.pieces;
    const piecesBtn = mk(doc, 'button', `tk-filter-pill${piecesOn ? ' active' : ''}`, 'Pieces');
    piecesBtn.type = 'button';
    piecesBtn.disabled = forced;
    piecesBtn.title = forced
      ? 'On, because you picked a type that goes inside notes'
      : 'Also list the matching photos, drawings and other pieces inside each note';
    piecesBtn.setAttribute('aria-pressed', piecesOn ? 'true' : 'false');
    piecesBtn.onclick = () => callbacks.onChangeParams?.({ ...p, pieces: !p.pieces });
    fieldGroup.appendChild(piecesBtn);

    const trustSel = mk(doc, 'select', 'tk-stage2-select');
    trustSel.setAttribute('aria-label', 'Trust status filter');
    for (const [val, lbl] of [
      ['', 'Any trust'],
      ['official', 'Official'],
      ['working', 'Working · Trusted'],
      ['my link', 'My link'],
      ['not checked', 'Not checked'],
    ]) {
      const opt = mk(doc, 'option', '', lbl);
      opt.value = val;
      trustSel.appendChild(opt);
    }
    trustSel.value = p.trustStatus;
    trustSel.onchange = () => callbacks.onChangeParams?.({ ...p, trustStatus: trustSel.value });
    fieldGroup.appendChild(trustSel);

    panel.append(typeGroup, fieldGroup);
    wrap.appendChild(panel);
  }

  if (evaluation?.active && callbacks.isCut?.())
    wrap.appendChild(
      mk(doc, 'p', 'tk-nm-note', 'There are more notes than this screen can load. Only those are searched.'),
    );
  if (evaluation?.active && evaluation.matches.length > 0) {
    wrap.appendChild(renderHits(doc, evaluation.matches, callbacks));
  }
}

/** Renders or updates the Search & Filter bar (#3118) in place without losing search input focus or caret. */
export function renderSearchFilterBar({
  doc = globalThis.document,
  targetEl,
  params = null,
  evaluation = null,
  activeGrouping = null,
  callbacks = {},
}) {
  if (!targetEl) return null;
  const p = normalizeSearchParams(params);
  const savedFocus = captureSearchFocus(doc);
  const existingWrap = findByClass(targetEl, 'tk-search-bar');
  const existingRow = findByClass(existingWrap, 'tk-search-row');
  const existingInput = findByClass(existingRow, 'tk-search-input');

  const wrap = existingWrap && existingRow && existingInput ? existingWrap : mk(doc, 'div', 'tk-search-bar');
  const row = existingWrap && existingRow && existingInput ? existingRow : mk(doc, 'div', 'tk-search-row');
  const input = existingWrap && existingRow && existingInput ? existingInput : mk(doc, 'input', 'tk-search-input');
  const reusing = wrap === existingWrap;

  wrap.className = `tk-search-bar${evaluation?.active ? ' is-active' : ''}`;
  wrap.setAttribute('role', 'search');
  wrap.setAttribute('aria-label', 'Search and filter this topic');

  input.type = 'search';
  input.setAttribute('data-first', '1');
  if (input.value !== p.q) input.value = p.q;
  input.placeholder = activeGrouping ? `Search in "${activeGrouping.title}"…` : 'Search title, body, tags, fields…';
  input.setAttribute('aria-label', 'Search query');
  input.oninput = () => callbacks.onChangeParams?.({ ...p, q: input.value });

  if (reusing) {
    trimAfterFirstChild(row, input);
    trimAfterFirstChild(wrap, row);
  } else {
    row.appendChild(input);
    wrap.appendChild(row);
    targetEl.appendChild(wrap);
  }

  buildSearchControls(doc, row, p, evaluation, callbacks);
  buildSearchPanels(doc, wrap, p, evaluation, callbacks);
  restoreSearchFocus(input, savedFocus);
  return wrap;
}
