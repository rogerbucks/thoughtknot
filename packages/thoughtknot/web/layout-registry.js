// Zero-dependency extensible ES-module Layout Registry & 1-click Auto-Layouts (#3115 Slice 4).
// Ethos Principle 8: auto-layouts run strictly on explicit user click — never automatically.

const REGISTRY = new Map();

export function registerLayout(mode, definition) {
  if (!mode || typeof mode !== 'string') throw new Error('Layout mode must be a non-empty string.');
  if (!definition || typeof definition.compute !== 'function') {
    throw new Error(`Layout "${mode}" must provide a compute(ctx) function.`);
  }
  REGISTRY.set(mode, { mode, label: definition.label || mode, spatial: Boolean(definition.spatial), ...definition });
  return REGISTRY.get(mode);
}

export function getLayout(mode) {
  return REGISTRY.get(mode) || REGISTRY.get('flow');
}

export function hasLayout(mode) {
  return REGISTRY.has(mode);
}

export function listLayouts() {
  return [...REGISTRY.values()].map(({ mode, label, spatial }) => ({ mode, label, spatial }));
}

/** Two with the same number go by their ids, compared as the server does (`asShown` in core-repo-groups.mjs). */
const byId = (a, b) => (String(a.id) < String(b.id) ? -1 : 1);

function sortByOrder(placements) {
  return [...placements].sort((a, b) => (Number(a.order_idx) || 0) - (Number(b.order_idx) || 0) || byId(a, b));
}

function parseProps(node) {
  try {
    return typeof node?.properties_json === 'string' ? JSON.parse(node.properties_json) : node?.properties_json || {};
  } catch {
    return {};
  }
}

/** Counts search matches inside a tab container subtree (for inactive-tab search badges). */
export function countTabSearchMatches(tabNodeId, { nodesById, placementsByParent, query }) {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  if (!q) return 0;
  const visited = new Set([tabNodeId]);
  const queue = [tabNodeId];
  let hits = 0;
  while (queue.length > 0 && visited.size <= 500) {
    const id = queue.shift();
    const node = nodesById.get(id);
    if (node) {
      const hay = `${node.title || ''} ${node.content_json || ''} ${node.properties_json || ''}`.toLowerCase();
      if (hay.includes(q)) hits += 1;
    }
    const kids = placementsByParent.get(id) || [];
    for (const p of kids) {
      if (!visited.has(p.child_id)) {
        visited.add(p.child_id);
        queue.push(p.child_id);
      }
    }
  }
  return hits;
}

registerLayout('spatial', {
  label: 'Map (Spatial)',
  spatial: true,
  compute({ placements }) {
    const items = sortByOrder(placements).map((p, idx) => ({
      placement: p,
      x: typeof p.x === 'number' ? p.x : 40 + (idx % 4) * 260,
      y: typeof p.y === 'number' ? p.y : 40 + Math.floor(idx / 4) * 160,
      w: typeof p.w === 'number' && p.w > 0 ? p.w : 230,
      h: typeof p.h === 'number' && p.h > 0 ? p.h : 110,
    }));
    return { mode: 'spatial', items };
  },
});

registerLayout('columns', {
  label: 'Columns',
  spatial: false,
  compute({ placements }) {
    const groups = new Map();
    for (const p of sortByOrder(placements)) {
      const col = Number.isInteger(p.col) ? p.col : 0;
      if (!groups.has(col)) groups.set(col, []);
      groups.get(col).push(p);
    }
    const columns = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([col, items]) => ({ col, items }));
    return { mode: 'columns', columns };
  },
});

registerLayout('grid', {
  label: '2D Grid',
  spatial: false,
  compute({ placements, columnCount = 4 }) {
    const cols = Math.max(1, Number(columnCount) || 4);
    const items = sortByOrder(placements).map((p) => ({
      placement: p,
      colSpan: Math.min(cols, Math.max(1, Number(p.col_span) || 1)),
      rowSpan: Math.max(1, Number(p.row_span) || 1),
    }));
    return { mode: 'grid', columnCount: cols, items };
  },
});

/** Its lanes are the groups of the note, which are put round the items once those are drawn (`note-lanes.js`). */
registerLayout('board', {
  label: 'Board',
  spatial: false,
  compute({ placements }) {
    return { mode: 'board', items: sortByOrder(placements) };
  },
});

/** Drawn as a whole: `note-dates.js` for the first two, `note-tree.js` and `note-pivot.js`. */
for (const [mode, label] of [
  ['calendar', 'Calendar'],
  ['schedule', 'Schedule'],
  ['hierarchy', 'Hierarchy'],
  ['pivot', 'Pivot'],
]) {
  registerLayout(mode, { label, compute: ({ placements }) => ({ mode, items: sortByOrder(placements) }) });
}

/** One page. The contents list and the numbers are added once the items are drawn (`note-document.js`). */
registerLayout('document', {
  label: 'Document',
  spatial: false,
  compute: ({ placements }) => ({ mode: 'document', items: sortByOrder(placements) }),
});

registerLayout('flow', {
  label: 'Flow',
  spatial: false,
  compute({ placements }) {
    return { mode: 'flow', items: sortByOrder(placements) };
  },
});

const inTabOrder = (placements) =>
  [...placements].sort((a, b) => {
    const ta = a.tab_order ?? a.order_idx ?? 0;
    const tb = b.tab_order ?? b.order_idx ?? 0;
    return ta - tb || byId(a, b);
  });

/** The item of the tab that is open: the chosen one, or else the first. */
export const openTab = (placements, chosen) =>
  placements.some((p) => p.child_id === chosen) ? chosen : (inTabOrder(placements)[0]?.child_id ?? null);

registerLayout('tabs', {
  label: 'Tabs',
  spatial: false,
  compute({ placements, nodesById, placementsByParent, activeTabId = null, searchQuery = '' }) {
    const sorted = inTabOrder(placements);
    const resolvedActive = openTab(sorted, activeTabId);
    const tabs = sorted.map((p) => {
      const child = nodesById.get(p.child_id) || null;
      const isActive = p.child_id === resolvedActive;
      const searchHits =
        !isActive && searchQuery
          ? countTabSearchMatches(p.child_id, { nodesById, placementsByParent, query: searchQuery })
          : 0;
      return {
        placement: p,
        node: child,
        tabId: p.child_id,
        title: child?.title || p.child_id,
        layoutMode: child?.default_layout || 'flow',
        active: isActive,
        searchHits,
      };
    });
    return { mode: 'tabs', activeTabId: resolvedActive, tabs };
  },
});

registerLayout('table', {
  label: 'Editable Table',
  spatial: false,
  compute({ placements, nodesById }) {
    const ordered = sortByOrder(placements);
    const extraKeys = new Set();
    const rows = ordered.map((p) => {
      const node = nodesById.get(p.child_id);
      const props = parseProps(node);
      for (const k of Object.keys(props)) {
        if (!k.startsWith('_')) extraKeys.add(k);
      }
      return { placement: p, node, props };
    });
    const columns = ['title', 'kind', 'lifecycle_status', 'trust_status', ...[...extraKeys].sort().slice(0, 8)];
    return { mode: 'table', editable: true, columns, rows };
  },
});

registerLayout('chart', {
  label: 'Chart',
  spatial: false,
  compute({ placements, nodesById, valueField = 'value' }) {
    const ordered = sortByOrder(placements);
    const points = ordered.map((p, idx) => {
      const node = nodesById.get(p.child_id);
      const props = parseProps(node);
      const raw = props[valueField] ?? props.score ?? props.amount ?? props.progress ?? idx + 1;
      const numeric = Number.isFinite(Number(raw)) ? Number(raw) : idx + 1;
      return {
        placement: p,
        nodeId: p.child_id,
        label: node?.title || p.child_id,
        value: numeric,
        kind: node?.kind || 'note',
      };
    });
    const maxVal = Math.max(1, ...points.map((pt) => Math.abs(pt.value)));
    return { mode: 'chart', valueField, maxVal, points };
  },
});

function layoutHierarchy(placements, edges, { gapX = 260, gapY = 150, startX = 40, startY = 40 } = {}) {
  const childIds = new Set(placements.map((p) => p.child_id));
  const incoming = new Map([...childIds].map((id) => [id, 0]));
  const adj = new Map([...childIds].map((id) => [id, []]));
  for (const e of edges || []) {
    if (childIds.has(e.from_id) && childIds.has(e.to_id) && e.from_id !== e.to_id) {
      adj.get(e.from_id).push(e.to_id);
      incoming.set(e.to_id, (incoming.get(e.to_id) || 0) + 1);
    }
  }
  const level = new Map();
  const queue = [...childIds].filter((id) => (incoming.get(id) || 0) === 0).sort();
  for (const id of queue) level.set(id, 0);
  while (queue.length > 0) {
    const cur = queue.shift();
    const curLvl = level.get(cur) || 0;
    for (const nxt of adj.get(cur) || []) {
      if (!level.has(nxt) || level.get(nxt) < curLvl + 1) {
        level.set(nxt, Math.min(curLvl + 1, childIds.size));
        queue.push(nxt);
      }
    }
  }
  const rows = new Map();
  for (const p of sortByOrder(placements)) {
    const lvl = level.get(p.child_id) ?? 0;
    if (!rows.has(lvl)) rows.set(lvl, []);
    rows.get(lvl).push(p);
  }
  const patches = [];
  for (const [lvl, list] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    list.forEach((p, idx) => {
      patches.push({
        id: p.id,
        x: Math.round(startX + idx * gapX),
        y: Math.round(startY + lvl * gapY),
        w: p.w || 220,
        h: p.h || 110,
      });
    });
  }
  return patches;
}

function layoutCluster(placements, nodesById, { startX = 40, startY = 40, gapX = 250, gapY = 140 } = {}) {
  const groups = new Map();
  for (const p of sortByOrder(placements)) {
    const node = nodesById?.get(p.child_id);
    const key = `${node?.topic || 'default'}::${node?.kind || 'note'}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  const patches = [];
  let clusterIdx = 0;
  for (const [, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const cx = startX + (clusterIdx % 3) * (gapX * 2 + 80);
    const cy = startY + Math.floor(clusterIdx / 3) * (gapY * 2 + 80);
    list.forEach((p, idx) => {
      patches.push({
        id: p.id,
        x: Math.round(cx + (idx % 2) * gapX),
        y: Math.round(cy + Math.floor(idx / 2) * gapY),
        w: p.w || 220,
        h: p.h || 110,
      });
    });
    clusterIdx += 1;
  }
  return patches;
}

function layoutTidyGrid(placements, { columns = 4, gapX = 260, gapY = 150, startX = 40, startY = 40 } = {}) {
  const cols = Math.max(1, Number(columns) || 4);
  return sortByOrder(placements).map((p, idx) => ({
    id: p.id,
    x: Math.round(startX + (idx % cols) * gapX),
    y: Math.round(startY + Math.floor(idx / cols) * gapY),
    w: p.w || 220,
    h: p.h || 110,
  }));
}

function layoutAlignDistribute(placements, { axis = 'x', mode = 'distribute' } = {}) {
  if (placements.length === 0) return [];
  const items = placements.map((p, idx) => ({
    id: p.id,
    x: typeof p.x === 'number' ? p.x : 40 + idx * 240,
    y: typeof p.y === 'number' ? p.y : 40,
    w: p.w || 220,
    h: p.h || 110,
  }));
  if (mode === 'align_start') {
    const minVal = Math.min(...items.map((i) => (axis === 'x' ? i.x : i.y)));
    return items.map((i) => ({ ...i, [axis]: Math.round(minVal) }));
  }
  if (mode === 'align_center') {
    const avg = items.reduce((s, i) => s + (axis === 'x' ? i.x + i.w / 2 : i.y + i.h / 2), 0) / items.length;
    return items.map((i) => ({ ...i, [axis]: Math.round(avg - (axis === 'x' ? i.w / 2 : i.h / 2)) }));
  }
  const sorted = [...items].sort((a, b) => a[axis] - b[axis]);
  if (sorted.length < 3) return sorted;
  const first = sorted[0][axis];
  const last = sorted.at(-1)[axis];
  const step = (last - first) / (sorted.length - 1);
  return sorted.map((item, idx) => ({ ...item, [axis]: Math.round(first + idx * step) }));
}

/** Computes explicit 1-click auto-layout coordinate patches without mutating source records. */
export function computeAutoLayout(kind, { placements = [], edges = [], nodesById = new Map(), options = {} } = {}) {
  let placementPatches;
  if (kind === 'hierarchy') placementPatches = layoutHierarchy(placements, edges, options);
  else if (kind === 'cluster') placementPatches = layoutCluster(placements, nodesById, options);
  else if (kind === 'tidy_grid') placementPatches = layoutTidyGrid(placements, options);
  else if (kind === 'align_distribute') placementPatches = layoutAlignDistribute(placements, options);
  else throw new Error(`Unknown auto-layout kind: ${String(kind)}`);
  return { kind, placementPatches, changedCount: placementPatches.length };
}
