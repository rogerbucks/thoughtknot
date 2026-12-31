// Shared Containers & Narratives UI helpers for Research view & Inspector across /app and /.
// Zero external dependencies, zero innerHTML, strictly DOM-safe textContent rendering (#3264).

import { itemCount } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('containersUi', {
  name: 'Containers and Narratives',
  heading: 'Containers & Narratives',
  headingCount: 'Containers & Narratives ({count})',
  what: 'Pages and groups',
  whatIn: 'Pages and groups in {name}',
  empty: 'Nothing here yet. Open a note and choose Convert to Container to start one.',
  open: 'Open Container',
  openNamed: 'Open container {name}',
  actions: 'Container actions',
  actionsTitle: 'Container Actions',
  layoutTitle: 'Container Layout',
  layoutMode: 'Container layout mode',
  existing: 'Existing element to add',
  choose: 'Choose element to add…',
  chooseToo: 'Optional: also add element…',
  convert: 'Convert to Container / Add Element',
  add: 'Add Element',
});
const sayLayout = wordsFor('containerLayouts', {
  flow: 'Flow',
  spatial: 'Canvas',
  map: 'Canvas',
  columns: 'Columns',
  grid: 'Grid',
  tabs: 'Tabs',
  table: 'Table',
  chart: 'Chart',
});
const sayKind = wordsFor('containerKinds', {
  container: 'Container',
  page: 'Page',
  section: 'Section',
  grouping: 'Grouping',
  note: 'Composite Note',
});

const LAYOUTS = ['flow', 'columns', 'grid', 'tabs', 'spatial', 'table', 'chart'];
/** The lists of older records, by what one of them is. */
const KIND_OF_LIST = Object.freeze({ containers: 'container', pages: 'page', sections: 'section', items: 'note' });
const kindName = (kind, collection) =>
  sayKind([kind, KIND_OF_LIST[kind], KIND_OF_LIST[collection]].find((one) => one && sayKind.has(one)) ?? 'container');

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function formatContainerLayoutLabel(rawLayout) {
  const key = String(rawLayout || 'flow')
    .trim()
    .toLowerCase();
  if (sayLayout.has(key || 'flow')) return sayLayout(key || 'flow');
  return key.charAt(0).toUpperCase() + key.slice(1);
}

function matchesTopic(rec, activeTopic) {
  if (!activeTopic) return true;
  if (!rec?.topic) return true;
  return rec.topic === activeTopic || rec.id === activeTopic;
}

function countActiveChildren(placements, id, collection) {
  const seen = new Set();
  for (const plc of placements) {
    if (!plc || plc.deleted_at || plc.in) continue;
    const rawParent = String(plc.parent_id || plc.page || '');
    if (!rawParent) continue;
    const hit = rawParent === id || (collection ? rawParent === `${collection}/${id}` : false);
    if (!hit) continue;
    const key = plc.id || `${rawParent}:${plc.child_id || plc.el?.id || ''}`;
    seen.add(key);
  }
  return seen.size;
}

function parseNodeProps(node) {
  if (node?.properties_json && typeof node.properties_json === 'object') return node.properties_json;
  try {
    const parsed = JSON.parse(node?.properties_json || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function buildEntry({ id, collection, kind, title, layoutMode, childCount, record }) {
  const normLayout = String(layoutMode || 'flow')
    .trim()
    .toLowerCase();
  return {
    id,
    collection,
    kind,
    kindLabel: kindName(kind, collection),
    title: title || id,
    layoutMode: normLayout || 'flow',
    layoutLabel: formatContainerLayoutLabel(normLayout),
    childCount,
    record,
  };
}

/** Collects topic containers (containers, pages, sections, groupings, composite notes) with layout & child counts. */
export function collectTopicContainers({
  activeTopic = '',
  containers = [],
  pages = [],
  sections = [],
  items = [],
  nodes = [],
  placements = [],
} = {}) {
  const byId = new Map();
  const safePlacements = Array.isArray(placements) ? placements : [];

  const register = (entry) => {
    if (!entry || !entry.id) return;
    if (byId.has(entry.id)) {
      const prev = byId.get(entry.id);
      if (entry.childCount > prev.childCount) prev.childCount = entry.childCount;
      if (!prev.title || prev.title === prev.id) prev.title = entry.title;
      return;
    }
    byId.set(entry.id, entry);
  };

  for (const [col, list, fallbackKind] of [
    ['containers', containers, 'container'],
    ['pages', pages, 'page'],
    ['sections', sections, 'section'],
  ]) {
    for (const rec of Array.isArray(list) ? list : []) {
      if (!rec || !rec.id || rec.deleted_at || !matchesTopic(rec, activeTopic)) continue;
      const layoutMode = rec.default_layout || rec.layout_mode || 'flow';
      register(
        buildEntry({
          id: rec.id,
          collection: col,
          kind: rec.kind || fallbackKind,
          title: rec.title || rec.name || rec.id,
          layoutMode,
          childCount: countActiveChildren(safePlacements, rec.id, col),
          record: rec,
        }),
      );
    }
  }

  for (const it of Array.isArray(items) ? items : []) {
    if (!it || !it.id || it.deleted_at || !matchesTopic(it, activeTopic)) continue;
    const childCount = countActiveChildren(safePlacements, it.id, 'items');
    if (it.role !== 'container' && childCount === 0) continue;
    register(
      buildEntry({
        id: it.id,
        collection: 'items',
        kind: 'note',
        title: it.name || it.title || it.id,
        layoutMode: it.default_layout || 'flow',
        childCount,
        record: it,
      }),
    );
  }

  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n || !n.id || n.deleted_at || n.role !== 'container' || !matchesTopic(n, activeTopic)) continue;
    const kind = String(n.kind || '').toLowerCase();
    if (kind === 'topics') continue;
    const props = parseNodeProps(n);
    const col = props._legacy_collection || (kind === 'grouping' ? 'containers' : kind === 'note' ? 'items' : kind);
    const displayKind = kind === 'grouping' ? 'grouping' : kind === 'items' || kind === 'note' ? 'note' : kind;
    register(
      buildEntry({
        id: n.id,
        collection: col || 'containers',
        kind: displayKind || 'container',
        title: n.title || n.name || n.id,
        layoutMode: n.default_layout || 'flow',
        childCount: countActiveChildren(safePlacements, n.id, col),
        record: n,
      }),
    );
  }

  return [...byId.values()];
}

/** Builds a promoted note record preserving trust_status and status without escalating to official. */
export function buildPromotedNoteRecord(rec, defaultLayout = 'flow') {
  const layout = String(defaultLayout || 'flow')
    .trim()
    .toLowerCase();
  return {
    ...rec,
    role: 'container',
    default_layout: layout || 'flow',
    rev: (Number(rec?.rev) || 0) + 1,
  };
}

/** Computes next order_idx for a container's direct active child placements. */
export function nextChildOrderIndex(placements = [], parentId) {
  let maxOrder = -1;
  for (const p of Array.isArray(placements) ? placements : []) {
    if (!p || p.deleted_at || p.parent_id !== parentId) continue;
    maxOrder = Math.max(maxOrder, Number(p.order_idx ?? -1));
  }
  return maxOrder + 1;
}

/** Lists eligible existing elements that can be placed inside containerId (no self or duplicate direct child). */
export function listPlaceableElements({ containerId, items = [], placements = [], activeTopic = '' }) {
  const existingChildren = new Set();
  for (const p of Array.isArray(placements) ? placements : []) {
    if (!p || p.deleted_at) continue;
    if (p.parent_id === containerId && p.child_id) existingChildren.add(String(p.child_id));
  }
  return (Array.isArray(items) ? items : []).filter((it) => {
    if (!it || !it.id || it.deleted_at) return false;
    if (it.id === containerId || existingChildren.has(it.id)) return false;
    return matchesTopic(it, activeTopic);
  });
}

/** Renders the Research view list of containers. What each one is and holds is plain text, so only Open looks like a button. */
export function renderContainersAndNarrativesSection({
  doc = globalThis.document,
  containers = [],
  onOpenContainer = null,
  onInspectContainer = null,
  areaName = '',
  areaNameOf = null,
  loading = null,
} = {}) {
  const card = mk(doc, 'section', 'mm-card tk-containers-section');
  card.setAttribute('aria-label', say('name'));

  const head = mk(doc, 'div', 'mm-section-head');
  const heading = loading ? say('heading') : say('headingCount', { count: containers.length });
  head.appendChild(mk(doc, 'h2', '', heading));
  head.appendChild(mk(doc, 'span', 'mm-sub', areaName ? say('whatIn', { name: areaName }) : say('what')));
  card.appendChild(head);

  // None is known yet, which is not the same as none.
  if (loading) card.appendChild(mk(doc, 'p', 'mm-sub', loading));
  if (containers.length === 0) {
    if (loading) return card;
    card.appendChild(mk(doc, 'p', 'mm-sub', say('empty')));
    return card;
  }

  const list = mk(doc, 'div', 'tk-containers-list');
  for (const entry of containers) {
    const row = mk(doc, 'div', 'tk-container-row');
    row.dataset.containerId = entry.id;

    const info = mk(doc, 'div', 'tk-container-row-info');
    const titleEl = mk(doc, onInspectContainer ? 'button' : 'span', 'tk-container-row-title', entry.title);
    if (onInspectContainer) {
      titleEl.type = 'button';
      titleEl.onclick = () => onInspectContainer(entry);
    }
    const meta = mk(doc, 'div', 'tk-container-row-meta');
    const area = areaNameOf ? areaNameOf(entry.record?.topic) : '';
    const facts = [entry.kindLabel, itemCount(entry.childCount), area].filter(Boolean).join(' · ');
    meta.appendChild(mk(doc, 'span', 'mm-sub tk-container-facts', facts));
    info.append(titleEl, meta);

    const openBtn = mk(doc, 'button', 'mm-icon-btn tk-open-container-btn', say('open'));
    openBtn.type = 'button';
    openBtn.setAttribute('aria-label', say('openNamed', { name: entry.title }));
    openBtn.onclick = (ev) => {
      ev?.stopPropagation?.();
      onOpenContainer?.(entry);
    };

    row.append(info, openBtn);
    list.appendChild(row);
  }
  card.appendChild(list);
  return card;
}

/** Renders Inspector action controls to promote a note to a container and/or add an existing element inside it. */
export function renderNoteContainerActions({
  doc = globalThis.document,
  rec,
  collection = 'items',
  candidateElements = [],
  placements = [],
  onPromoteNote = null,
  onAddElement = null,
  onOpenContainer = null,
} = {}) {
  const isContainer = rec?.role === 'container';
  const wrap = mk(doc, 'section', 'tp-section tk-note-container-actions');
  wrap.setAttribute('aria-label', say('actions'));

  const head = mk(doc, 'div', 'tk-note-container-head');
  head.appendChild(mk(doc, 'div', 'tp-title', say(isContainer ? 'layoutTitle' : 'actionsTitle')));
  if (isContainer) {
    const count = countActiveChildren(placements, rec.id, collection);
    const label = formatContainerLayoutLabel(rec.default_layout || 'flow');
    head.appendChild(mk(doc, 'span', 'mm-badge brand', `${label} · ${itemCount(count)}`));
  }
  wrap.appendChild(head);

  const controls = mk(doc, 'div', 'tk-note-container-controls');
  let layoutSel = null;
  if (!isContainer) {
    layoutSel = mk(doc, 'select', 'tk-container-layout-select');
    layoutSel.setAttribute('aria-label', say('layoutMode'));
    for (const val of LAYOUTS) {
      const opt = mk(doc, 'option', '', sayLayout(val));
      opt.value = val;
      opt.selected = val === (rec?.default_layout || 'flow');
      layoutSel.appendChild(opt);
    }
    controls.appendChild(layoutSel);
  }

  let elemSel = null;
  if (candidateElements.length > 0) {
    elemSel = mk(doc, 'select', 'tk-container-element-select');
    elemSel.setAttribute('aria-label', say('existing'));
    const blank = mk(doc, 'option', '', say(isContainer ? 'choose' : 'chooseToo'));
    blank.value = '';
    elemSel.appendChild(blank);
    for (const cand of candidateElements) {
      const opt = mk(doc, 'option', '', cand.name || cand.title || cand.id);
      opt.value = cand.id;
      elemSel.appendChild(opt);
    }
    controls.appendChild(elemSel);
  }

  const actions = mk(doc, 'div', 'mm-icon-group tk-note-container-btns');
  if (!isContainer && onPromoteNote) {
    const btn = mk(doc, 'button', 'mm-icon-btn tk-convert-container-btn', say('convert'));
    btn.type = 'button';
    btn.onclick = () => {
      const layoutMode = layoutSel ? layoutSel.value || 'flow' : 'flow';
      const childId = elemSel ? elemSel.value || '' : '';
      void onPromoteNote(rec, layoutMode, childId);
    };
    actions.appendChild(btn);
  } else if (isContainer) {
    if (onAddElement && elemSel) {
      const addBtn = mk(doc, 'button', 'mm-icon-btn tk-add-element-btn', say('add'));
      addBtn.type = 'button';
      addBtn.onclick = () => {
        const childId = elemSel.value || '';
        if (childId) void onAddElement(rec, childId);
      };
      actions.appendChild(addBtn);
    }
    if (onOpenContainer) {
      const openBtn = mk(doc, 'button', 'mm-icon-btn tk-open-container-btn', say('open'));
      openBtn.type = 'button';
      openBtn.onclick = () => onOpenContainer(rec);
      actions.appendChild(openBtn);
    }
  }

  wrap.append(controls, actions);
  return wrap;
}
