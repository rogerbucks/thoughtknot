// Embedded Map, editable Table, click-to-inspect Chart, and leaf Element renderers (#3115 Slices 4-5).

import { renderAltitudeBadge, renderExternalRefCard } from './altitude-and-media-ui.js';
import { isBodyControlClick, renderMarkdownBody } from './markdown-body.js';
import { drawSketch } from './note-sketch.js';
import { UNIFIED_BLOCK_KINDS, renderUnifiedMultimediaBody } from './multimedia-block-view.js';
import { editTitle } from './note-screen-menus.js';
import { isOthers, renderFacts } from './other-records.js';
import { fieldWords, readWords } from './note-words.js';
import { extractNodeTags, renderTagChips } from './tags-ui.js';
import { bindTabStripDragDrop } from './uxin-capture-and-tabs.js';
import { itemCount, untitled } from './common-words.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('containerViews', {
  jump: 'Jump ↑',
  whatIsIn: 'What is in {name}',
  kept: 'A canvas, kept as it was.',
  canvas: 'A canvas with {items}.',
  emptyCanvas: 'An empty canvas.',
  openCanvas: 'Open the canvas',
  isChecked: 'checked',
  summary: 'Summary',
  notes: 'Notes',
  justNow: 'Just now',
  updatedAt: 'Updated {when}',
});
/** The columns that every table has, by the names that they are stored under. */
const sayColumn = wordsFor('containerColumns', {
  title: 'Title',
  kind: 'Type',
  lifecycle_status: 'State',
  trust_status: 'Checked',
});

/** Whether a press was on something that does its own work, so that two quick ones on it do not open the note. */
export const isOnControl = (ev) =>
  Boolean(ev?.target?.closest?.('button, a, summary, input, select, textarea, audio, video'));

/** Lets the user type in the title of an item. The words are kept from the first key, so a reload can't lose them. */
export function typeTitle(title, node, callbacks) {
  const was = node.title ?? '';
  editTitle(
    title,
    node.title || node.id,
    (next, before = was) => callbacks.onEditTitle?.(node.id, next, before),
    (words) => callbacks.onTypeTitle?.(node.id, was, words),
  );
}

/** The way from a copy of an item to the item itself. */
export function renderJump(doc, run) {
  const jump = mk(doc, 'button', 'btn-tiny', say('jump'));
  jump.type = 'button';
  jump.onclick = run;
  return jump;
}

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** Shared `<time>` element builder for a note's `updated_at` timestamp, omitted for virtual or undated notes. */
export function renderUpdatedTime(doc, node, cls, format) {
  if (!node || node._virtual || !node.updated_at) return null;
  const when = region().moment(node.updated_at);
  if (!when) return null;
  const isRecent = Math.abs(Date.now() - Date.parse(node.updated_at)) < 60_000;
  const { text, title } = format({ isRecent, when, relative: () => region().relative(node.updated_at) });
  const el = mk(doc, 'time', cls, text);
  el.dateTime = node.updated_at;
  el.setAttribute('datetime', node.updated_at);
  el.title = title;
  return el;
}

const renderCardUpdated = (doc, node) =>
  renderUpdatedTime(doc, node, 'tk-element-updated', ({ isRecent, when, relative }) => ({
    text: isRecent ? say('justNow') : relative(),
    title: say('updatedAt', { when }),
  }));

/** Puts a Map card in its own box, so a long note can't run over its neighbours. */
export function placeSpatialSlot(slot, box) {
  if (typeof box.x !== 'number') return;
  slot.style.left = `${box.x}px`;
  slot.style.top = `${box.y || 0}px`;
  slot.style.width = `${box.w}px`;
  slot.style.setProperty?.('--tk-slot-h', `${box.h}px`);
}

/** Grows a Map frame to hold its absolutely placed cards, which add no size of their own. */
export function sizeSpatialFrame(frame, body, items) {
  const pad = 40;
  const right = Math.max(0, ...items.map((it) => (it.x || 0) + it.w));
  const bottom = Math.max(0, ...items.map((it) => (it.y || 0) + it.h));
  frame.style.minWidth = `${right + pad}px`;
  body.style.minHeight = `${Math.max(360, bottom + pad)}px`;
}

/** The button that folds a note inside the open one. */
export function renderExpander(doc, { node, isShut, toggle, placeId }) {
  const button = mk(doc, 'button', 'tk-expander', isShut ? '▸' : '▾');
  button.type = 'button';
  button.setAttribute('aria-expanded', String(!isShut));
  button.setAttribute('aria-label', say('whatIsIn', { name: node.title || untitled() }));
  button.dataset.k = `fold-${placeId}`;
  // The name of the note stands beside it, so Accessibility view writes no words there.
  button.dataset.tkNoWords = '';
  if (isShut) Object.assign(button.dataset, { quicklookType: 'collapsed_container', quicklookId: node.id });
  button.onclick = (ev) => {
    ev.stopPropagation();
    toggle();
  };
  return button;
}

/** A map inside another note: an item with its name, how much is on it and a button that opens it. */
export function renderEmbeddedMapElement(doc, { mode, childNode, count = 0, callbacks }) {
  const { id } = childNode;
  const name = childNode.title || untitled();
  const button = (cls, text, run) => {
    const b = mk(doc, 'button', cls, text);
    b.type = 'button';
    b.onclick = (ev) => {
      ev?.stopPropagation?.();
      run();
    };
    return b;
  };
  const open = () => callbacks.onOpen?.(id, { isButton: true });
  if (mode === 'chip') {
    const chip = button('tk-map-chip', `🗺️ ${name}`, open);
    Object.assign(chip.dataset, { quicklookType: 'map_chip', quicklookId: id });
    return chip;
  }
  const box = mk(doc, 'article', `tk-element tk-map-preview ${mode}`);
  box.dataset.nodeId = id;
  box.tabIndex = 0;
  box.setAttribute('aria-label', name);
  const isFrozen = mode === 'frozen_preview';
  const head = mk(doc, 'div', 'tk-element-head');
  head.append(mk(doc, 'div', 'tk-element-title', name));
  const holds = () => (count > 0 ? say('canvas', { items: itemCount(count) }) : say('emptyCanvas'));
  const words = isFrozen ? say('kept') : holds();
  const foot = mk(doc, 'div', 'tk-map-preview-foot');
  foot.append(button('btn-tiny', say('openCanvas'), open));
  box.append(head, mk(doc, 'p', 'tk-element-body', words), foot);
  box.onclick = (ev) => {
    ev?.stopPropagation?.();
    callbacks.onPick?.(id);
  };
  box.ondblclick = (ev) => {
    ev?.stopPropagation?.();
    if (!ev?.target?.closest?.('button')) callbacks.onOpen?.(id);
  };
  return box;
}

/** A plain table, for a place that has no note screen around it. */
export function renderTableLayout(doc, layoutData, { callbacks }) {
  const table = mk(doc, 'table', 'tk-layout-table');
  const thead = mk(doc, 'thead');
  const headRow = mk(doc, 'tr');
  for (const col of layoutData.columns)
    headRow.appendChild(mk(doc, 'th', '', sayColumn.has(col) ? sayColumn(col) : col));
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = mk(doc, 'tbody');
  for (const row of layoutData.rows) {
    const tr = mk(doc, 'tr');
    tr.dataset.nodeId = row.node?.id || row.placement.child_id;
    tr.onclick = () => callbacks.onSelect?.(row.node?.id || row.placement.child_id);
    for (const col of layoutData.columns) {
      const td = mk(doc, 'td');
      const val = col in (row.node || {}) ? row.node[col] : (row.props[col] ?? '');
      td.textContent = col === 'trust_status' && val === 'official' ? say('isChecked') : String(val ?? '');
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  return table;
}

export function renderChartLayout(doc, layoutData, { callbacks }) {
  const wrap = mk(doc, 'div', 'tk-layout-chart');
  const list = mk(doc, 'div', 'tk-chart-bars');
  if (layoutData.points.every((pt) => !pt.nodeId)) list.setAttribute('role', 'list');
  for (const pt of layoutData.points) {
    // A bar for a group of items leads nowhere, so there is nothing to press.
    const row = mk(doc, pt.nodeId ? 'button' : 'div', 'tk-chart-bar-row');
    if (pt.nodeId) Object.assign(row, { type: 'button' }).dataset.names = pt.nodeId;
    else row.setAttribute('role', 'listitem');
    const part = (Math.abs(pt.value) / layoutData.maxVal) * 100;
    const pct = part > 0 ? Math.max(1, Math.round(part)) : 0;
    row.appendChild(mk(doc, 'span', 'tk-chart-label', pt.label));
    const lane = mk(doc, 'span', 'tk-chart-lane');
    const bar = mk(doc, 'span', `tk-chart-bar${pt.value < 0 ? ' is-minus' : ''}`);
    bar.style.width = `${pct}%`;
    lane.appendChild(bar);
    row.appendChild(lane);
    row.appendChild(mk(doc, 'span', 'tk-chart-val', String(pt.text ?? pt.value)));
    // A bar is not the item itself, so it leads to it.
    if (pt.nodeId) row.onclick = () => (callbacks.onJumpToNode ?? callbacks.onSelect)?.(pt.nodeId);
    list.appendChild(row);
  }
  wrap.appendChild(list);
  return wrap;
}

/** Only these items show the drawings made on them. Boxes, table rows and other kinds do not. */
export const showsOwnInk = (node, layoutMode) =>
  node?.role === 'element' && UNIFIED_BLOCK_KINDS.has(node.kind || 'note') && !['table', 'chart'].includes(layoutMode);

export function renderLeafElement(
  doc,
  node,
  {
    readOnly,
    stepInOnDoubleClick,
    steppedIn,
    placement = null,
    nodesById = new Map(),
    edges = [],
    inkStrokes = [],
    inkVisible = true,
    activeZone = 'research',
    altitude = null,
    isTitle = false,
    callbacks,
  },
) {
  if (node.kind === 'external_ref') {
    return renderExternalRefCard({ doc, node, callbacks });
  }
  const el = mk(doc, 'article', 'tk-element');
  el.dataset.nodeId = node.id;
  if (placement && !readOnly) {
    el.draggable = true;
    el.addEventListener?.('dragstart', (ev) => {
      ev.dataTransfer?.setData('application/x-tk-card', JSON.stringify(placement));
    });
  }
  const titleRow = mk(doc, 'div', 'tk-element-head');
  const titleEl = mk(doc, 'div', 'tk-element-title', node.title || node.id);
  const allowDirectEdit = !readOnly && (!stepInOnDoubleClick || steppedIn);
  if (allowDirectEdit) {
    typeTitle(titleEl, node, callbacks);
  }
  titleRow.appendChild(titleEl);
  const altBadge = renderAltitudeBadge(doc, altitude);
  if (altBadge) titleRow.appendChild(altBadge);
  const updatedEl = renderCardUpdated(doc, node);
  if (updatedEl) titleRow.appendChild(updatedEl);
  el.appendChild(titleRow);

  if (isTitle) {
    // Its words are drawn when it is opened.
  } else if (node.kind === 'dataset' && callbacks.renderData) {
    el.appendChild(callbacks.renderData(node, { readOnly, nth: placement?.id }));
  } else if (UNIFIED_BLOCK_KINDS.has(node.kind || 'note')) {
    el.appendChild(
      renderUnifiedMultimediaBody({
        doc,
        node,
        activeZone,
        nodesById,
        edges,
        inkStrokes,
        inkVisible,
        callbacks,
      }),
    );
  } else {
    const field = fieldWords(node);
    if (field) {
      const words = renderMarkdownBody(doc, readWords(node, field), 'tk-element-body');
      words.dataset.words = field;
      el.appendChild(words);
    }
    // Among the other records of a topic there is room for them. On a card in a note, they show once it is opened.
    const facts = isOthers(placement?.parent_id) ? renderFacts(doc, node) : null;
    if (facts) el.appendChild(facts);
    const sketch = drawSketch(doc, node);
    if (sketch) el.appendChild(sketch);
  }

  const nodeTags = extractNodeTags(node);
  if (nodeTags.length > 0) {
    el.appendChild(renderTagChips({ doc, tags: nodeTags, readOnly: true, onClickTag: callbacks.onFilterByTag }));
  }
  el.onclick = (ev) => {
    ev.stopPropagation();
    if (!isBodyControlClick(ev)) callbacks.onSelect?.(node.id);
  };
  if (allowDirectEdit) {
    el.tabIndex = 0;
    el.setAttribute('aria-label', node.title || untitled());
  }
  if (!stepInOnDoubleClick || steppedIn) {
    el.ondblclick = (ev) => {
      ev.stopPropagation();
      if (!isOnControl(ev)) callbacks.onOpen?.(node.id);
    };
  }
  return el;
}

export function renderTabStrip(doc, { node, computed, callbacks }) {
  const strip = mk(doc, 'div', 'tk-tab-strip');
  strip.setAttribute('role', 'tablist');
  for (const tab of computed.tabs) {
    const btn = mk(doc, 'button', `tk-tab-btn${tab.active ? ' active' : ''}`, tab.title);
    btn.type = 'button';
    btn.dataset.tabId = tab.tabId;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', tab.active ? 'true' : 'false');
    if (tab.searchHits > 0) btn.appendChild(mk(doc, 'span', 'tk-tab-badge', String(tab.searchHits)));
    btn.onclick = (ev) => {
      ev.stopPropagation();
      callbacks.onSelectTab?.(node.id, tab.tabId);
    };
    strip.appendChild(btn);
  }
  bindTabStripDragDrop({
    stripEl: strip,
    tabsContainerId: node.id,
    tabPlacements: computed.tabs.map((t) => t.placement),
    onTearOff: callbacks.onTearOffTab,
    onDropCardToTab: callbacks.onDropCardToTab,
  });
  return strip;
}

/** Extracts a container's own summary or note prose from content_json safely. */
export function extractContainerLeadInfo(node) {
  let parsed = null;
  if (node?.content_json && typeof node.content_json === 'object' && !Array.isArray(node.content_json)) {
    parsed = node.content_json;
  } else if (typeof node?.content_json === 'string' && node.content_json.trim()) {
    try {
      const val = JSON.parse(node.content_json);
      if (val && typeof val === 'object' && !Array.isArray(val)) parsed = val;
    } catch {
      parsed = null;
    }
  }
  const summary = typeof parsed?.summary === 'string' ? parsed.summary.trim() : '';
  const note = typeof parsed?.note === 'string' ? parsed.note.trim() : '';
  if (!summary && !note) return null;
  const text = summary && note && summary !== note ? `${summary}\n\n${note}` : summary || note;
  const parts = [
    ['summary', summary],
    ['note', note === summary ? '' : note],
  ].filter(([, words]) => words);
  return { label: say(summary ? 'summary' : 'notes'), text, parts };
}

/** Renders a collapsible, DOM-safe lead body block above a container's placed children. */
export function renderContainerLeadBody(doc, node, parentEl = null) {
  const lead = extractContainerLeadInfo(node);
  if (!lead) return null;
  const details = mk(doc, 'details', 'tk-container-lead');
  details.open = true;
  const toggle = mk(doc, 'summary', 'tk-container-lead-toggle', lead.label);
  toggle.onclick = (ev) => ev?.stopPropagation?.();
  details.appendChild(toggle);
  const body = mk(doc, 'div', 'tk-container-lead-body');
  for (const [key, words] of lead.parts) {
    // The blank space before the words is not drawn, and places in them are counted with it.
    const stored = readWords(node, key);
    const from = stored.length - stored.trimStart().length;
    const part = renderMarkdownBody(doc, words, 'tk-container-lead-text', from);
    part.dataset.words = key;
    body.appendChild(part);
  }
  details.appendChild(body);
  if (parentEl) parentEl.appendChild(details);
  return details;
}
