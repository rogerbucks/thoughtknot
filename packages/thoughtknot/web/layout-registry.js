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
  label: 'Canvas',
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

/** Drawn as a whole: `note-dates.js` for the first two, `note-tree.js`, `note-pivot.js`, `note-links.js`,
 * `note-compare.js` and `note-measures.js`. */
for (const [mode, label] of [
  ['calendar', 'Calendar'],
  ['schedule', 'Schedule'],
  ['hierarchy', 'Hierarchy'],
  ['pivot', 'Pivot'],
  ['mind', 'Mind map'],
  ['network', 'Network'],
  ['compare', 'Side by side'],
  ['scatter', 'Scatter'],
  ['blocks', 'Blocks by size'],
  ['dashboard', 'Dashboard'],
  ['hill', 'Hill'],
]) {
  registerLayout(mode, { label, compute: ({ placements }) => ({ mode, items: sortByOrder(placements) }) });
}

/**
 * For arranging and reading (#3631), and with boxes (#3637). Each has all of its items on the page, one after the other, and what it adds to them
 * is in `note-read-layouts.js` and `note-box-layouts.js`.
 */
for (const [mode, label] of [
  ['main', 'Main and side'],
  ['gallery', 'Gallery'],
  ['fold', 'Fold-out list'],
  ['checklist', 'Checklist'],
  ['flashcards', 'Flashcards'],
  ['steps', 'Steps'],
  ['boxes', 'Named boxes'],
  ['matrix', 'Matrix'],
  ['pyramid', 'Pyramid'],
  ['cycle', 'Cycle'],
  ['fishbone', 'Cause and effect'],
  ['overlap', 'Overlap'],
  ['bydate', 'By date'],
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
  // The note screen draws it by the field that the user chose. Anywhere else it goes by a value that the items have.
  compute({ placements, nodesById, valueField = 'value' }) {
    const items = sortByOrder(placements);
    const points = items.flatMap((p) => {
      const node = nodesById.get(p.child_id);
      const props = parseProps(node);
      const raw = props[valueField] ?? props.score ?? props.amount ?? props.progress ?? '';
      // An item without a number has no bar. A made-up one would look like a fact.
      if (String(raw).trim() === '' || !Number.isFinite(Number(raw))) return [];
      return [{ placement: p, nodeId: p.child_id, label: node?.title || p.child_id, value: Number(raw) }];
    });
    const maxVal = Math.max(...points.map((pt) => Math.abs(pt.value)), 0) || 1;
    return { mode: 'chart', valueField, maxVal, points, items };
  },
});
