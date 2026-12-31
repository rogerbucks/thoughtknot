// Zero-dependency Focus Filter engine, 0-3 hop traversal, auto-attach on create & always-visible UX (#3117).
// Approved UX: tinted viewport border + sticky scope ribbon + live X of Y pill + hold-Alt / 1-click Peek all.

import { hasNoArea } from './research-scope.js';
import { extractNodeTags, normalizeClientTag } from './tags-ui.js';
import { allResearch } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('focusFilter', {
  showingAllItems: { one: 'Showing the only item', other: 'Showing all {count} items' },
  hops: { one: '+{count} hop', other: '+{count} hops' },
  filteredShowing: 'Filtered to {filters} · showing {shown} of {total}',
  focusFilter: 'Focus Filter',
  researchArea: 'Research area',
  filterTag: 'Filter by #tag…',
  addFocusTag: 'Add focus tag',
  relatedMatterHops: 'Related matter hops',
  noHops: '0 hops (direct)',
  showingFiltered: 'Showing {shown} of {total} — filtered',
  items: { one: '{count} item', other: '{count} items' },
  peekingAll: 'Peeking all',
  peekAllAlt: 'Peek all (Alt)',
  clear: 'Clear',
});

export const FOCUS_HOP_OPTIONS = Object.freeze([0, 1, 2, 3]);

export function ensureChildSlot(doc, parent, cls) {
  const found =
    parent?.querySelector?.(`.${cls}`) ||
    Array.from(parent?.children || []).find(
      (c) => typeof c?.className === 'string' && c.className.split(/\s+/).includes(cls),
    );
  if (found) return found;
  const el = doc.createElement('div');
  el.className = cls;
  parent.appendChild(el);
  return el;
}

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** Normalizes a Focus Filter descriptor with safe 0-3 hop clamping. */
export function normalizeFocusFilter(raw = null) {
  if (!raw || typeof raw !== 'object') {
    return { topic: null, context_id: null, kind: null, tags: [], hops: 0 };
  }
  const hopsNum = Number(raw.hops ?? 0);
  const hops = Number.isInteger(hopsNum) && hopsNum >= 0 && hopsNum <= 3 ? hopsNum : 0;
  const tags = [...new Set((Array.isArray(raw.tags) ? raw.tags : []).map(normalizeClientTag).filter(Boolean))].sort();
  return {
    topic: raw.topic ? String(raw.topic).trim() : null,
    context_id: raw.context_id ? String(raw.context_id).trim() : null,
    kind: raw.kind ? String(raw.kind).trim() : null,
    tags,
    hops,
  };
}

export function isFocusFilterActive(filter) {
  const f = normalizeFocusFilter(filter);
  return Boolean(f.topic || f.context_id || f.kind || f.tags.length > 0);
}

/**
 * Evaluates a Focus Filter locally over loaded nodes, edges, and placements with 0-3 hop BFS expansion.
 * Distinguishes direct matches (hop 0) from hop-included neighbours (hop 1..3).
 */
export function evaluateFocusFilter({ nodes = [], edges = [], placements = [], filter = null }) {
  const f = normalizeFocusFilter(filter);
  const eligible = nodes.filter((n) => !n.deleted_at && n.kind !== 'altitude_band');
  const active = isFocusFilterActive(f);
  if (!active) {
    const hopByNodeId = new Map(eligible.map((n) => [n.id, 0]));
    return {
      active: false,
      filter: f,
      totalCount: eligible.length,
      directCount: eligible.length,
      visibleCount: eligible.length,
      hiddenCount: 0,
      directIds: new Set(eligible.map((n) => n.id)),
      hopByNodeId,
    };
  }

  const directIds = new Set();
  const hopByNodeId = new Map();
  for (const n of eligible) {
    if (f.topic && n.topic !== f.topic && !hasNoArea(n)) continue;
    if (f.context_id && n.context_id !== f.context_id) continue;
    if (f.kind && n.kind !== f.kind) continue;
    if (f.tags.length > 0) {
      const nodeTags = new Set(extractNodeTags(n));
      if (!f.tags.every((t) => nodeTags.has(t))) continue;
    }
    directIds.add(n.id);
    hopByNodeId.set(n.id, 0);
  }

  if (f.hops > 0 && directIds.size > 0) {
    const adj = new Map();
    const link = (a, b) => {
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b);
      adj.get(b).add(a);
    };
    for (const e of edges) if (!e.deleted_at) link(e.from_id, e.to_id);
    for (const p of placements) if (!p.deleted_at) link(p.parent_id, p.child_id);

    const queue = [...directIds].map((id) => ({ id, d: 0 }));
    while (queue.length > 0) {
      const { id, d } = queue.shift();
      if (d >= f.hops) continue;
      for (const nxt of adj.get(id) || []) {
        if (!hopByNodeId.has(nxt)) {
          hopByNodeId.set(nxt, d + 1);
          queue.push({ id: nxt, d: d + 1 });
        }
      }
    }
  }

  const visibleCount = eligible.filter((n) => hopByNodeId.has(n.id)).length;
  return {
    active: true,
    filter: f,
    totalCount: eligible.length,
    directCount: directIds.size,
    visibleCount,
    hiddenCount: Math.max(0, eligible.length - visibleCount),
    directIds,
    hopByNodeId,
  };
}

/** Auto-attaches active exact-match Focus Filter criteria onto newly created node payloads. */
export function applyFocusFilterToCreate(nodePayload = {}, activeFilter = null) {
  const f = normalizeFocusFilter(activeFilter);
  if (!isFocusFilterActive(f)) {
    return { nodePayload: { ...nodePayload }, inheritedTags: [], inheritedChips: [] };
  }
  const existingProps =
    typeof nodePayload.properties_json === 'string'
      ? JSON.parse(nodePayload.properties_json || '{}')
      : { ...(nodePayload.properties_json || {}) };
  const mergedTags = [
    ...new Set(
      [...(Array.isArray(existingProps.tags) ? existingProps.tags : []), ...f.tags]
        .map(normalizeClientTag)
        .filter(Boolean),
    ),
  ].sort();
  const nextPayload = {
    ...nodePayload,
    topic: f.topic || nodePayload.topic || 'default',
    context_id: f.context_id || nodePayload.context_id || null,
    properties_json: { ...existingProps, ...(mergedTags.length > 0 ? { tags: mergedTags } : {}) },
  };
  const inheritedChips = [
    ...(f.topic ? [`topic:${f.topic}`] : []),
    ...(f.context_id ? [`context:${f.context_id}`] : []),
    ...f.tags.map((t) => `#${t}`),
  ];
  return { nodePayload: nextPayload, inheritedTags: f.tags, inheritedChips };
}

/** Builds the live Focus Filter counter label (`Showing X of Y — filtered`). */
export function formatFocusSummary(evaluation) {
  if (!evaluation?.active) return say('showingAllItems', { count: evaluation?.totalCount ?? 0 });
  const parts = [];
  if (evaluation.filter.topic) parts.push(`topic:${evaluation.filter.topic}`);
  if (evaluation.filter.context_id) parts.push(`context:${evaluation.filter.context_id}`);
  if (evaluation.filter.kind) parts.push(`kind:${evaluation.filter.kind}`);
  for (const t of evaluation.filter.tags) parts.push(`#${t}`);
  if (evaluation.filter.hops > 0) parts.push(say('hops', { count: evaluation.filter.hops }));
  return say('filteredShowing', {
    filters: parts.join(' · '),
    shown: evaluation.visibleCount,
    total: evaluation.totalCount,
  });
}

/** Fills the research area picker. Areas are { id, label } or plain ids. */
function fillAreaSelect(doc, sel, topics, active) {
  const areas = new Map();
  for (const t of topics) if (t) areas.set(t.id || t, t.label || t.id || t);
  if (active && !areas.has(active)) areas.set(active, active);
  const sorted = [...areas].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  for (const [value, label] of [['', allResearch()], ...sorted]) {
    const opt = mk(doc, 'option', '', label);
    opt.value = value;
    sel.appendChild(opt);
  }
  sel.value = active || '';
}

/** Renders the sticky Focus Filter scope ribbon with topic, tag, 0-3 hop selector, live counter pill, and Peek All toggle. */
export function renderFocusFilterRibbon({
  doc = globalThis.document,
  targetEl,
  evaluation,
  topics = [],
  allTags = [],
  peekingAll = false,
  callbacks = {},
}) {
  if (!targetEl) return null;
  const f = evaluation?.filter || normalizeFocusFilter(null);
  const bar = mk(
    doc,
    'div',
    `tk-focus-ribbon${evaluation?.active ? ' is-active' : ''}${peekingAll ? ' is-peeking' : ''}`,
  );
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', say('focusFilter'));

  const topicSel = mk(doc, 'select', 'tk-stage2-select');
  topicSel.setAttribute('aria-label', say('researchArea'));
  fillAreaSelect(doc, topicSel, topics, f.topic);
  topicSel.onchange = () => callbacks.onChangeFilter?.({ ...f, topic: topicSel.value || null });

  const tagInput = mk(doc, 'input', 'tk-tag-input');
  tagInput.type = 'text';
  tagInput.placeholder = say('filterTag');
  tagInput.setAttribute('aria-label', say('addFocusTag'));
  tagInput.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const t = normalizeClientTag(tagInput.value);
    if (!t) return;
    tagInput.value = '';
    callbacks.onChangeFilter?.({ ...f, tags: [...new Set([...f.tags, t])] });
  };

  const hopSel = mk(doc, 'select', 'tk-stage2-select');
  hopSel.setAttribute('aria-label', say('relatedMatterHops'));
  for (const h of FOCUS_HOP_OPTIONS) {
    const opt = mk(doc, 'option', '', h === 0 ? say('noHops') : say('hops', { count: h }));
    opt.value = String(h);
    hopSel.appendChild(opt);
  }
  hopSel.value = String(f.hops || 0);
  hopSel.onchange = () => callbacks.onChangeFilter?.({ ...f, hops: Number(hopSel.value) });

  bar.append(topicSel, tagInput, hopSel);

  for (const t of f.tags) {
    const chip = mk(doc, 'button', 'tk-tag-chip is-focus-tag', `#${t} ×`);
    chip.type = 'button';
    chip.onclick = () => callbacks.onChangeFilter?.({ ...f, tags: f.tags.filter((x) => x !== t) });
    bar.appendChild(chip);
  }

  const counterText = evaluation?.active
    ? say('showingFiltered', { shown: evaluation.visibleCount, total: evaluation.totalCount })
    : say('items', { count: evaluation?.totalCount ?? 0 });
  const pill = mk(doc, 'span', `tk-focus-pill${evaluation?.active ? ' is-filtered' : ''}`, counterText);
  pill.title = formatFocusSummary(evaluation);
  bar.appendChild(pill);

  if (evaluation?.active) {
    const peekBtn = mk(
      doc,
      'button',
      `btn-tiny${peekingAll ? ' active' : ''}`,
      peekingAll ? say('peekingAll') : say('peekAllAlt'),
    );
    peekBtn.type = 'button';
    peekBtn.onclick = () => callbacks.onTogglePeekAll?.();
    bar.appendChild(peekBtn);
    // With only an area chosen there is nothing to clear: the area is changed in its own picker.
    if (evaluation.canClear !== false) {
      const clearBtn = mk(doc, 'button', 'btn-tiny', say('clear'));
      clearBtn.type = 'button';
      clearBtn.onclick = () => callbacks.onClearFilter?.();
      bar.appendChild(clearBtn);
    }
  }

  if (allTags.length > 0) appendFocusTagsDatalist(doc, bar, tagInput, allTags);
  mountOrReplaceRibbon(targetEl, bar);
  return bar;
}

function appendFocusTagsDatalist(doc, bar, tagInput, allTags) {
  const dl = mk(doc, 'datalist');
  dl.id = 'tk-focus-tags-dl';
  tagInput.setAttribute('list', dl.id);
  for (const item of allTags.slice(0, 30)) {
    const opt = mk(doc, 'option');
    opt.value = typeof item === 'string' ? item : item.tag;
    dl.appendChild(opt);
  }
  bar.appendChild(dl);
}

function mountOrReplaceRibbon(targetEl, bar) {
  const existing =
    targetEl.querySelector?.('.tk-focus-ribbon') ||
    Array.from(targetEl.children || []).find(
      (c) => typeof c?.className === 'string' && c.className.includes('tk-focus-ribbon'),
    );
  if (existing && typeof existing.replaceWith === 'function') existing.replaceWith(bar);
  else if (existing && Array.isArray(targetEl.children)) {
    const idx = targetEl.children.indexOf(existing);
    if (idx >= 0) targetEl.children.splice(idx, 1, bar);
    else targetEl.appendChild(bar);
  } else {
    targetEl.appendChild(bar);
  }
}

/** Binds hold-Alt keyboard shortcut to temporarily peek all hidden items while Focus Filter is active. */
export function bindPeekAllKeyboard({ win = globalThis.window, isActive, onPeekChange }) {
  if (!win || typeof win.addEventListener !== 'function') return () => {};
  const onDown = (ev) => {
    if (ev.key === 'Alt' && isActive?.()) onPeekChange?.(true);
  };
  const onUp = (ev) => {
    if (ev.key === 'Alt') onPeekChange?.(false);
  };
  const onBlur = () => onPeekChange?.(false);
  win.addEventListener('keydown', onDown);
  win.addEventListener('keyup', onUp);
  win.addEventListener('blur', onBlur);
  return () => {
    win.removeEventListener('keydown', onDown);
    win.removeEventListener('keyup', onUp);
    win.removeEventListener('blur', onBlur);
  };
}

/** Applies Focus Filter viewport border tint and direct vs hop-neighbour vs hidden classes onto DOM nodes. */
export function applyFocusFilterVisuals({ hostEl, treeHost, evaluation, peekingAll = false }) {
  const active = Boolean(evaluation?.active);
  hostEl?.classList?.toggle('is-focus-filtered', active && !peekingAll);
  hostEl?.classList?.toggle('is-focus-peeking', active && peekingAll);
  if (!treeHost || typeof treeHost.querySelectorAll !== 'function') return;
  for (const el of treeHost.querySelectorAll('[data-node-id]')) {
    const id = el.dataset?.nodeId;
    const hop = evaluation?.hopByNodeId?.get(id);
    el.classList?.toggle('tk-focus-direct', active && hop === 0);
    el.classList?.toggle('tk-focus-hop', active && typeof hop === 'number' && hop > 0);
    el.classList?.toggle('tk-focus-hidden', active && hop === undefined && !peekingAll);
    el.classList?.toggle('tk-focus-peeked', active && hop === undefined && peekingAll);
    if (active && typeof hop === 'number' && hop > 0) el.setAttribute?.('data-focus-hop', String(hop));
    else el.removeAttribute?.('data-focus-hop');
  }
}
