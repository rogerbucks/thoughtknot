// Ink Anywhere: ink_strokes + annotates (anchor_space: 'element' | 'container') with visibility toggles (#3115 Slice 4).
// Cleanly preserves container-anchored ink when switching to non-spatial layouts (never deletes or corrupts strokes).

const NON_SPATIAL_LAYOUTS = new Set(['columns', 'grid', 'flow', 'tabs', 'table', 'chart']);

/** Computes tight bounding box { min_x, min_y, max_x, max_y } for an array of [x, y] or { x, y } points. */
export function computeStrokeBounds(points = []) {
  if (!Array.isArray(points) || points.length === 0) {
    return { min_x: 0, min_y: 0, max_x: 0, max_y: 0 };
  }
  let min_x = Infinity;
  let min_y = Infinity;
  let max_x = -Infinity;
  let max_y = -Infinity;
  for (const pt of points) {
    const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
    const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < min_x) min_x = x;
    if (y < min_y) min_y = y;
    if (x > max_x) max_x = x;
    if (y > max_y) max_y = y;
  }
  if (!Number.isFinite(min_x)) return { min_x: 0, min_y: 0, max_x: 0, max_y: 0 };
  return { min_x, min_y, max_x, max_y };
}

/** Builds a schema-valid ink_strokes insert payload ready for POST /api/core/:zone/ink-strokes. */
export function createInkStrokePayload({
  inkNodeId,
  seq = 1,
  points = [],
  color = '#facc15',
  width = 2.5,
  coordUnit = 'norm',
  page = null,
  refW = null,
  refH = null,
}) {
  const bounds = computeStrokeBounds(points);
  return {
    ink_node_id: inkNodeId,
    seq,
    coord_unit: coordUnit,
    page,
    ref_w: refW,
    ref_h: refH,
    ...bounds,
    path_json: points,
    color,
    width: Math.max(0.5, Number(width) || 2.5),
  };
}

/** Builds an annotates edge payload pinning an ink node to either an element or a container. */
export function createInkAnnotatesEdge({ inkNodeId, targetId, anchorSpace = 'container', anchor = null }) {
  if (anchorSpace !== 'element' && anchorSpace !== 'container') {
    throw new Error(`Invalid anchor_space: ${String(anchorSpace)}. Use "element" or "container".`);
  }
  return {
    from_id: inkNodeId,
    to_id: targetId,
    kind: 'annotates',
    anchor_space: anchorSpace,
    anchor_json: anchor,
  };
}

/**
 * Resolves which ink strokes are visible vs preserved-hidden for a Container:
 * - Honors globalVisible toggle and per-Container visibility toggle (containerVisible[containerId]).
 * - On non-spatial layouts, container-anchored ink (anchor_space='container') is hidden & preserved
 *   without mutating strokes, while element-anchored ink (anchor_space='element') stays visible on its element.
 */
export function resolveVisibleInk({
  containerId,
  layoutMode = 'spatial',
  strokes = [],
  annotatesEdges = [],
  visibilityState = {},
  elementIdsInContainer = null,
}) {
  const globalVisible = visibilityState.globalVisible !== false;
  const containerMap = visibilityState.containerVisible || {};
  const containerVisible = containerMap[containerId] !== false;
  const isNonSpatial = NON_SPATIAL_LAYOUTS.has(layoutMode);

  const edgeByInkNode = new Map();
  for (const e of annotatesEdges) {
    if (e.deleted_at || e.kind !== 'annotates') continue;
    if (!edgeByInkNode.has(e.from_id)) edgeByInkNode.set(e.from_id, []);
    edgeByInkNode.get(e.from_id).push(e);
  }

  const visibleStrokes = [];
  const preservedHiddenStrokes = [];
  let elementAnchoredCount = 0;
  let containerAnchoredCount = 0;

  for (const stroke of strokes) {
    if (stroke.deleted_at) continue;
    const edges = edgeByInkNode.get(stroke.ink_node_id) || [];
    const matching = edges.find(
      (e) =>
        (e.anchor_space === 'container' && e.to_id === containerId) ||
        (e.anchor_space === 'element' &&
          (!elementIdsInContainer || elementIdsInContainer.has(e.to_id) || e.to_id === containerId)),
    );
    if (!matching) continue;

    const isContainerAnchored = matching.anchor_space === 'container';
    if (isContainerAnchored) containerAnchoredCount += 1;
    else elementAnchoredCount += 1;

    if (!globalVisible || !containerVisible) {
      preservedHiddenStrokes.push({ stroke, edge: matching, reason: 'toggled_off' });
      continue;
    }
    if (isContainerAnchored && isNonSpatial) {
      preservedHiddenStrokes.push({ stroke, edge: matching, reason: 'non_spatial_layout' });
      continue;
    }
    visibleStrokes.push({ stroke, edge: matching });
  }

  return {
    globalVisible,
    containerVisible,
    isNonSpatial,
    visibleStrokes,
    preservedHiddenStrokes,
    preservedHiddenCount: preservedHiddenStrokes.length,
    elementAnchoredCount,
    containerAnchoredCount,
  };
}

/** Renders the Ink Anywhere visibility control bar (global toggle, per-Container toggle, preserved badge). */
export function renderInkControls({ doc = globalThis.document, targetEl, containerId, inkSummary, callbacks = {} }) {
  if (!targetEl) return;
  targetEl.textContent = '';
  const bar = doc.createElement('div');
  bar.className = 'tk-ink-controls';

  const btnGlobal = doc.createElement('button');
  btnGlobal.type = 'button';
  btnGlobal.className = `btn-tiny${inkSummary.globalVisible ? ' active' : ''}`;
  btnGlobal.textContent = inkSummary.globalVisible ? 'Global Ink: On' : 'Global Ink: Off';
  btnGlobal.onclick = () => callbacks.onToggleGlobal?.();
  bar.appendChild(btnGlobal);

  const btnContainer = doc.createElement('button');
  btnContainer.type = 'button';
  btnContainer.className = `btn-tiny${inkSummary.containerVisible ? ' active' : ''}`;
  btnContainer.textContent = inkSummary.containerVisible ? 'Container Ink: On' : 'Container Ink: Off';
  btnContainer.onclick = () => callbacks.onToggleContainer?.(containerId);
  bar.appendChild(btnContainer);

  if (inkSummary.preservedHiddenCount > 0) {
    const badge = doc.createElement('span');
    badge.className = 'badge';
    badge.textContent = `${inkSummary.preservedHiddenCount} ink stroke(s) preserved`;
    bar.appendChild(badge);
  }
  targetEl.appendChild(bar);
}

/** Renders visible SVG ink strokes into an overlay SVG element. */
export function renderInkOverlay({ doc = globalThis.document, svgEl, visibleStrokes = [] }) {
  if (!svgEl) return;
  svgEl.textContent = '';
  for (const { stroke } of visibleStrokes) {
    let pts = [];
    try {
      pts = typeof stroke.path_json === 'string' ? JSON.parse(stroke.path_json) : stroke.path_json || [];
    } catch {
      pts = [];
    }
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const poly = doc.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute(
      'points',
      pts.map((pt) => (Array.isArray(pt) ? `${pt[0]},${pt[1]}` : `${pt.x},${pt.y}`)).join(' '),
    );
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', stroke.color || '#facc15');
    poly.setAttribute('stroke-width', String(stroke.width || 2.5));
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    svgEl.appendChild(poly);
  }
}
