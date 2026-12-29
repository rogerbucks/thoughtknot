// Embedded Map, editable Table, click-to-inspect Chart, and leaf Element renderers (#3115 Slice 4).

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function renderEmbeddedMapElement(doc, { mode, childNode, placement, callbacks }) {
  if (mode === 'chip') {
    const chip = mk(doc, 'button', 'tk-map-chip', `🗺️ ${childNode.title || childNode.id}`);
    chip.type = 'button';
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
    const freezeBtn = mk(doc, 'button', 'btn-tiny', 'Freeze as-at snapshot');
    freezeBtn.type = 'button';
    freezeBtn.onclick = (ev) => {
      ev.stopPropagation();
      callbacks.onFreezeSnapshot?.({ rootNodeId: childNode.id, placement });
    };
    head.appendChild(freezeBtn);
  }
  box.appendChild(head);
  box.appendChild(mk(doc, 'div', 'tk-map-preview-body muted', 'Read-only spatial preview. Click to open full Map.'));
  box.onclick = () => callbacks.onJumpToNode?.(childNode.id);
  return box;
}

export function renderTableLayout(doc, layoutData, { callbacks, readOnly }) {
  const table = mk(doc, 'table', 'tk-layout-table');
  const thead = mk(doc, 'thead');
  const headRow = mk(doc, 'tr');
  for (const col of layoutData.columns) headRow.appendChild(mk(doc, 'th', '', col));
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = mk(doc, 'tbody');
  for (const row of layoutData.rows) {
    const tr = mk(doc, 'tr');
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
        td.textContent = String(val ?? '');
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

export function renderLeafElement(doc, node, { readOnly, stepInOnDoubleClick, steppedIn, callbacks }) {
  const el = mk(doc, 'article', 'tk-element');
  el.dataset.nodeId = node.id;
  const titleEl = mk(doc, 'div', 'tk-element-title', node.title || node.id);
  const allowDirectEdit = !readOnly && (!stepInOnDoubleClick || steppedIn);
  if (allowDirectEdit) {
    titleEl.contentEditable = 'true';
    titleEl.onblur = () => {
      if (titleEl.textContent !== node.title) callbacks.onEditTitle?.(node.id, titleEl.textContent || '');
    };
  }
  el.appendChild(titleEl);
  let bodyText = '';
  try {
    const parsed = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json;
    bodyText = parsed?.note || parsed?.text || parsed?.summary || '';
  } catch {
    bodyText = '';
  }
  if (bodyText) el.appendChild(mk(doc, 'p', 'tk-element-body', bodyText));
  el.onclick = (ev) => {
    ev.stopPropagation();
    callbacks.onSelect?.(node.id);
  };
  return el;
}
