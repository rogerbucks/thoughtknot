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
  return {
    ink_node_id: inkNodeId,
    seq,
    coord_unit: coordUnit,
    page,
    ref_w: refW,
    ref_h: refH,
    ...computeStrokeBounds(points),
    path_json: points,
    color,
    width: Math.max(0.5, Number(width) || 2.5),
  };
}

/** Builds an annotates edge payload pinning an ink node to either an element or a container. */
export function createInkAnnotatesEdge({ inkNodeId, targetId, anchorSpace = 'container', anchor = null }) {
  if (anchorSpace !== 'element' && anchorSpace !== 'container')
    throw new Error(`Invalid anchor_space: ${String(anchorSpace)}. Use "element" or "container".`);
  return { from_id: inkNodeId, to_id: targetId, kind: 'annotates', anchor_space: anchorSpace, anchor_json: anchor };
}

/** Resolves ink visibility for a Container; hides container-anchored ink on non-spatial layouts without mutating strokes. */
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
    if (!globalVisible || !containerVisible)
      preservedHiddenStrokes.push({ stroke, edge: matching, reason: 'toggled_off' });
    else if (isContainerAnchored && isNonSpatial)
      preservedHiddenStrokes.push({ stroke, edge: matching, reason: 'non_spatial_layout' });
    else visibleStrokes.push({ stroke, edge: matching });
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

/** Renders the Ink Anywhere visibility & cross-cutting draw control bar (#3121). */
export function renderInkControls({
  doc = globalThis.document,
  targetEl,
  containerId,
  inkSummary,
  drawMode = false,
  callbacks = {},
}) {
  if (!targetEl) return;
  targetEl.textContent = '';
  const bar = doc.createElement('div');
  bar.className = `tk-ink-controls${drawMode ? ' is-drawing' : ''}`;

  const mkBtn = (cls, label, fn) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.onclick = fn;
    return b;
  };
  const btnDraw = mkBtn(
    `btn-tiny tk-ink-draw-toggle${drawMode ? ' active' : ''}`,
    drawMode ? 'Ink Review: Drawing' : 'Ink Review: Off',
    () => callbacks.onToggleDrawMode?.(),
  );
  btnDraw.setAttribute('aria-pressed', drawMode ? 'true' : 'false');
  const btnGlobal = mkBtn(
    `btn-tiny${inkSummary.globalVisible ? ' active' : ''}`,
    inkSummary.globalVisible ? 'Global Ink: On' : 'Global Ink: Off',
    () => callbacks.onToggleGlobal?.(),
  );
  const btnContainer = mkBtn(
    `btn-tiny${inkSummary.containerVisible ? ' active' : ''}`,
    inkSummary.containerVisible ? 'Container Ink: On' : 'Container Ink: Off',
    () => callbacks.onToggleContainer?.(containerId),
  );
  bar.append(btnDraw, btnGlobal, btnContainer);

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
  svgEl.setAttribute('viewBox', '0 0 1 1');
  svgEl.setAttribute('preserveAspectRatio', 'none');
  svgEl.textContent = '';
  for (const { stroke } of visibleStrokes) {
    let pts;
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
    poly.setAttribute('vector-effect', 'non-scaling-stroke');
    svgEl.appendChild(poly);
  }
}

/** Resolves the target object (`element` for `[data-node-id]` card, else `container`) for a cross-cutting Ink stroke. */
export function resolveInkTargetFromElement(targetEl, fallbackContainerId, surfaceEl = null) {
  const host = typeof targetEl?.closest === 'function' ? targetEl.closest('[data-node-id]') : null;
  const nodeId = host?.dataset?.nodeId || null;
  const isEl = Boolean(nodeId && nodeId !== fallbackContainerId);
  const rectHost = isEl ? host : surfaceEl || host || targetEl;
  const rect = rectHost?.getBoundingClientRect?.() || { left: 0, top: 0, width: 100, height: 100 };
  return { targetId: isEl ? nodeId : fallbackContainerId, anchorSpace: isEl ? 'element' : 'container', rect };
}

/** Normalizes client pointer points into clamped [0..1] target-local coordinates so Ink moves cleanly with its target. */
export function normalizePointsToBounds(points = [], rect = { left: 0, top: 0, width: 100, height: 100 }) {
  const w = Math.max(1, Number(rect?.width) || 100);
  const h = Math.max(1, Number(rect?.height) || 100);
  const left = Number(rect?.left) || 0;
  const top = Number(rect?.top) || 0;
  const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  return points.map((pt) => {
    const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
    const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
    return [Number(clamp01((x - left) / w).toFixed(4)), Number(clamp01((y - top) / h).toFixed(4))];
  });
}

/** Builds a POST /api/core/:zone/ink/annotate payload anchoring normalized strokes to any target object. */
export function buildObjectAttachedInkPayload({
  targetId,
  anchorSpace = 'element',
  points = [],
  rect = null,
  color = '#facc15',
  width = 2.5,
  page = null,
}) {
  if (!targetId) throw new Error('targetId is required to build object-attached Ink payload.');
  const normPts = rect ? normalizePointsToBounds(points, rect) : points;
  const bounds = computeStrokeBounds(normPts);
  return {
    target_id: targetId,
    anchor_space: anchorSpace,
    strokes: [
      {
        seq: 1,
        coord_unit: rect ? 'norm' : 'px',
        page,
        ref_w: rect ? Math.round(rect.width || 0) : null,
        ref_h: rect ? Math.round(rect.height || 0) : null,
        ...bounds,
        path_json: normPts,
        color,
        width: Math.max(0.5, Number(width) || 2.5),
      },
    ],
  };
}

export function commitObjectInk(api, coreBase, payload) {
  return api(`${coreBase}/ink/annotate`, { method: 'POST', body: payload });
}

export function fetchInkForTarget(api, coreBase, targetId, anchorSpace = null) {
  const qs = anchorSpace ? `?anchor_space=${encodeURIComponent(anchorSpace)}` : '';
  return api(`${coreBase}/ink/for-target/${encodeURIComponent(targetId)}${qs}`);
}

export function updateNodeBlocks(api, coreBase, nodeId, body) {
  return api(`${coreBase}/nodes/${encodeURIComponent(nodeId)}/blocks`, { method: 'POST', body });
}

/** Binds pointer events so Global Ink Review anchors strokes to cards/containers. */
export function bindInkSurfacePointers({ surfaceEl, inkController, getContainerId, canStart = () => true }) {
  if (!surfaceEl || typeof surfaceEl.addEventListener !== 'function') return () => {};
  const onDown = (ev) => {
    if (!inkController?.getState().drawMode) return;
    ev.preventDefault?.();
    if (!canStart(ev)) return;
    inkController.beginStroke({
      targetEl: ev.target,
      surfaceEl,
      fallbackContainerId: getContainerId?.(),
      x: ev.clientX ?? 0,
      y: ev.clientY ?? 0,
    });
  };
  const onMove = (ev) =>
    inkController?.getState().drawMode && inkController.appendPoint(ev.clientX ?? 0, ev.clientY ?? 0);
  const onUp = () => inkController?.endStroke();
  const handlers = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onUp],
  ];
  for (const [e, fn] of handlers) surfaceEl.addEventListener(e, fn);
  return () => handlers.forEach(([e, fn]) => surfaceEl.removeEventListener?.(e, fn));
}

/** Resolves ink visibility, renders the control bar (with drawMode toggle), and updates the SVG overlay. */
export function renderWorkspaceInk({ doc, ui, local, activeNode, eff, childPlacements, inkController, onRerender }) {
  const inkSummary = resolveVisibleInk({
    containerId: activeNode.id,
    layoutMode: eff.layout_mode,
    strokes: local.inkStrokes,
    annotatesEdges: local.edges,
    visibilityState: local.inkVisibility,
    elementIdsInContainer: new Set(childPlacements.map((p) => p.child_id)),
  });
  const drawMode = Boolean(inkController?.getState().drawMode);
  renderInkControls({
    doc,
    targetEl: ui.inkControlHost,
    containerId: activeNode.id,
    inkSummary,
    drawMode,
    callbacks: {
      onToggleDrawMode: () => {
        inkController?.toggleDrawMode();
        onRerender?.();
      },
      onToggleGlobal: () => {
        local.inkVisibility.globalVisible = !local.inkVisibility.globalVisible;
        onRerender?.();
      },
      onToggleContainer: (cid) => {
        local.inkVisibility.containerVisible[cid] = local.inkVisibility.containerVisible[cid] === false;
        onRerender?.();
      },
    },
  });
  ui.inkSvg?.classList?.toggle('is-drawing', drawMode);
  ui.stageBody?.classList?.toggle('is-ink-drawing', drawMode);
  renderInkOverlay({ doc, svgEl: ui.inkSvg, visibleStrokes: inkSummary.visibleStrokes });
  return inkSummary;
}

/** Cross-cutting Global Ink Review controller (#3121). */
export function createGlobalInkController({ onCommitStroke = null, onStateChange = null } = {}) {
  const state = {
    drawMode: false,
    color: '#facc15',
    width: 2.5,
    activeSurface: 'ideate',
    activeTarget: null,
    draftPoints: [],
  };

  return {
    getState: () => ({ ...state, draftPoints: [...state.draftPoints] }),
    setSurface(surface) {
      state.activeSurface = String(surface || 'ideate');
      onStateChange?.(this.getState());
    },
    toggleDrawMode(force) {
      state.drawMode = typeof force === 'boolean' ? force : !state.drawMode;
      onStateChange?.(this.getState());
      return state.drawMode;
    },
    setPen({ color, width } = {}) {
      if (color) state.color = String(color);
      if (width) state.width = Math.max(0.5, Number(width) || 2.5);
      onStateChange?.(this.getState());
    },
    beginStroke({ targetEl, surfaceEl = null, fallbackContainerId, x, y }) {
      if (!state.drawMode) return false;
      state.activeTarget = resolveInkTargetFromElement(targetEl, fallbackContainerId, surfaceEl);
      state.draftPoints = [[x, y]];
      return true;
    },
    appendPoint(x, y) {
      if (!state.drawMode || !state.activeTarget) return;
      state.draftPoints.push([x, y]);
    },
    endStroke() {
      if (!state.activeTarget || state.draftPoints.length < 2) {
        state.activeTarget = null;
        state.draftPoints = [];
        return null;
      }
      const payload = buildObjectAttachedInkPayload({
        targetId: state.activeTarget.targetId,
        anchorSpace: state.activeTarget.anchorSpace,
        points: state.draftPoints,
        rect: state.activeTarget.rect,
        color: state.color,
        width: state.width,
      });
      state.activeTarget = null;
      state.draftPoints = [];
      onCommitStroke?.(payload);
      return payload;
    },
  };
}
