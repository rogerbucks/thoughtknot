// Embedded Map, editable Table, click-to-inspect Chart, and leaf Element renderers (#3115 Slices 4-5).

import { renderAltitudeBadge, renderExternalRefCard } from './altitude-and-media-ui.js';
import { isBodyControlClick, renderMarkdownBody } from './markdown-body.js';
import { UNIFIED_BLOCK_KINDS, renderUnifiedMultimediaBody } from './multimedia-block-view.js';
import { extractNodeTags, renderTagChips } from './tags-ui.js';
import { bindTabStripDragDrop } from './uxin-capture-and-tabs.js';

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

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

export function renderEmbeddedMapElement(doc, { mode, childNode, placement, callbacks }) {
  if (mode === 'chip') {
    const chip = mk(doc, 'button', 'tk-map-chip', `🗺️ ${childNode.title || childNode.id}`);
    chip.type = 'button';
    chip.dataset.quicklookType = 'map_chip';
    chip.dataset.quicklookId = childNode.id;
    chip.onclick = () => callbacks.onJumpToNode?.(childNode.id);
    return chip;
  }
  const box = mk(doc, 'div', `tk-map-preview ${mode}`);
  const head = mk(doc, 'div', 'tk-map-preview-head');
  head.appendChild(mk(doc, 'span', 'tk-map-preview-title', `🗺️ ${childNode.title || childNode.id}`));
  if (mode === 'frozen_preview') {
    head.appendChild(mk(doc, 'span', 'badge', `Frozen · ${placement.frozen_snapshot_id.slice(0, 12)}`));
  } else {
    head.appendChild(mk(doc, 'span', 'badge', 'Live Read-Only Preview'));
    if (callbacks.onFreezeSnapshot) {
      const freezeBtn = mk(doc, 'button', 'btn-tiny', 'Freeze as-at snapshot');
      freezeBtn.type = 'button';
      freezeBtn.onclick = (ev) => {
        ev.stopPropagation();
        callbacks.onFreezeSnapshot?.({ rootNodeId: childNode.id, placement });
      };
      head.appendChild(freezeBtn);
    }
  }
  box.appendChild(head);
  box.appendChild(mk(doc, 'div', 'tk-map-preview-body muted', 'Read-only spatial preview. Click to open full Map.'));
  box.onclick = () => callbacks.onJumpToNode?.(childNode.id);
  return box;
}

const COLUMN_NAMES = Object.freeze({
  title: 'Title',
  kind: 'Type',
  lifecycle_status: 'State',
  trust_status: 'Checked',
});

export function renderTableLayout(doc, layoutData, { callbacks, readOnly }) {
  const table = mk(doc, 'table', 'tk-layout-table');
  const thead = mk(doc, 'thead');
  const headRow = mk(doc, 'tr');
  for (const col of layoutData.columns) headRow.appendChild(mk(doc, 'th', '', COLUMN_NAMES[col] || col));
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
      if (!readOnly && (col === 'title' || col in row.props)) {
        const inp = mk(doc, 'input', 'tk-table-input');
        inp.value = String(val ?? '');
        inp.onchange = () => callbacks.onEditCell?.(row.node.id, col, inp.value);
        td.appendChild(inp);
      } else {
        td.textContent = col === 'trust_status' && val === 'official' ? 'checked' : String(val ?? '');
      }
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
  for (const pt of layoutData.points) {
    const row = mk(doc, 'button', 'tk-chart-bar-row');
    row.type = 'button';
    const pct = Math.max(4, Math.round((Math.abs(pt.value) / layoutData.maxVal) * 100));
    row.appendChild(mk(doc, 'span', 'tk-chart-label', pt.label));
    const bar = mk(doc, 'span', 'tk-chart-bar');
    bar.style.width = `${pct}%`;
    row.appendChild(bar);
    row.appendChild(mk(doc, 'span', 'tk-chart-val', String(pt.value)));
    row.onclick = () => callbacks.onSelect?.(pt.nodeId);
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
    titleEl.contentEditable = 'true';
    titleEl.onblur = () => {
      if (titleEl.textContent !== node.title) callbacks.onEditTitle?.(node.id, titleEl.textContent || '');
    };
  }
  titleRow.appendChild(titleEl);
  const altBadge = renderAltitudeBadge(doc, altitude);
  if (altBadge) titleRow.appendChild(altBadge);
  el.appendChild(titleRow);

  if (UNIFIED_BLOCK_KINDS.has(node.kind || 'note')) {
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
    let bodyText;
    try {
      const parsed = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json;
      bodyText = parsed?.note || parsed?.text || parsed?.summary || parsed?.body || '';
    } catch {
      bodyText = '';
    }
    if (bodyText) el.appendChild(renderMarkdownBody(doc, bodyText, 'tk-element-body'));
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
    el.setAttribute('aria-label', node.title || 'Untitled');
    el.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || ev.target !== el) return;
      ev.preventDefault();
      callbacks.onOpen?.(node.id);
    };
    el.ondblclick = (ev) => {
      // In the title, a double-click picks a word to change.
      const onControl = ev.target?.closest?.('button, a, summary, input, audio, video');
      if (onControl || ev.target === titleEl) return;
      ev.stopPropagation();
      callbacks.onOpen?.(node.id);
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
  return { label: summary ? 'Summary' : 'Notes', text, parts };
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
    const part = renderMarkdownBody(doc, words, 'tk-container-lead-text');
    part.dataset.words = key;
    body.appendChild(part);
  }
  details.appendChild(body);
  if (parentEl) parentEl.appendChild(details);
  return details;
}
