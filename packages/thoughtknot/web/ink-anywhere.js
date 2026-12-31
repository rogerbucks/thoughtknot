// Ink Anywhere: ink_strokes + annotates (anchor_space: 'element' | 'container') with visibility toggles (#3115 Slice 4).
// Cleanly preserves container-anchored ink when switching to non-spatial layouts (never deletes or corrupts strokes).

import { addLineTo } from './ink-line.js';
import { readPen } from './ink-style.js';
import { getLayout, hasLayout } from './layout-registry.js';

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
  const isNonSpatial = hasLayout(layoutMode) && !getLayout(layoutMode).spatial;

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

/** Renders visible SVG ink strokes into an overlay SVG element. */
export function renderInkOverlay({ doc = globalThis.document, svgEl, visibleStrokes = [] }) {
  if (!svgEl) return;
  svgEl.setAttribute('viewBox', '0 0 1 1');
  svgEl.setAttribute('preserveAspectRatio', 'none');
  svgEl.textContent = '';
  const { width: wide, height: high } = svgEl.getBoundingClientRect?.() ?? {};
  for (const { stroke } of visibleStrokes) {
    let pts;
    try {
      pts = typeof stroke.path_json === 'string' ? JSON.parse(stroke.path_json) : stroke.path_json || [];
    } catch {
      pts = [];
    }
    if (!Array.isArray(pts) || pts.length < 2) continue;
    const poly = addLineTo(svgEl, {
      doc,
      points: pts.map((pt) => (Array.isArray(pt) ? `${pt[0]},${pt[1]}` : `${pt.x},${pt.y}`)).join(' '),
      color: stroke.color || '#facc15',
      width: stroke.width || 2.5,
      // Without a size, as when it is hidden, there is nothing to work out the look from.
      pen: wide && high ? stroke.pen : undefined,
      stretch: [wide, high],
    });
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');
    poly.setAttribute('vector-effect', 'non-scaling-stroke');
    poly.setAttribute('data-drawing', stroke.ink_node_id);
    poly.setAttribute('data-line', stroke.stroke_id);
  }
}

/** Resolves the target object (`element` for `[data-node-id]` card, else `container`) for a cross-cutting Ink stroke. */
export function resolveInkTargetFromElement(targetEl, fallbackContainerId, surfaceEl = null, openSpace = 'container') {
  const host = typeof targetEl?.closest === 'function' ? targetEl.closest('[data-node-id]') : null;
  const nodeId = host?.dataset?.nodeId || null;
  const isEl = Boolean(nodeId && nodeId !== fallbackContainerId);
  const rectHost = isEl ? host : surfaceEl || host || targetEl;
  const rect = rectHost?.getBoundingClientRect?.() || { left: 0, top: 0, width: 100, height: 100 };
  return { targetId: isEl ? nodeId : fallbackContainerId, anchorSpace: isEl ? 'element' : openSpace, rect };
}

/** Normalizes client pointer points into clamped [0..1] target-local coordinates so Ink moves cleanly with its target. */
export function normalizePointsToBounds(
  points = [],
  rect = { left: 0, top: 0, width: 100, height: 100 },
  clamp = true,
) {
  const w = Math.max(1, Number(rect?.width) || 100);
  const h = Math.max(1, Number(rect?.height) || 100);
  const left = Number(rect?.left) || 0;
  const top = Number(rect?.top) || 0;
  const clamp01 = (v) => (!Number.isFinite(v) ? 0 : clamp ? Math.min(1, Math.max(0, v)) : v);
  return points.map((pt) => {
    const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt.x);
    const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt.y);
    return [Number(clamp01((x - left) / w).toFixed(6)), Number(clamp01((y - top) / h).toFixed(6))];
  });
}

/** Builds a POST /api/core/:zone/ink/annotate payload anchoring normalized strokes to any target object. */
export function buildObjectAttachedInkPayload({
  targetId,
  anchorSpace = 'element',
  points = [],
  rect = null,
  size = null, // How big the target is without zoom, when a line may also go over its edge.
  color = '#facc15',
  width = 2.5,
  pen = null,
  page = null,
}) {
  if (!targetId) throw new Error('targetId is required to build object-attached Ink payload.');
  const normPts = rect ? normalizePointsToBounds(points, rect, !size) : points;
  const bounds = computeStrokeBounds(normPts);
  return {
    target_id: targetId,
    anchor_space: anchorSpace,
    strokes: [
      {
        seq: 1,
        coord_unit: rect ? 'norm' : 'px',
        page,
        ref_w: rect ? (size?.width ?? Math.round(rect.width || 0)) : null,
        ref_h: rect ? (size?.height ?? Math.round(rect.height || 0)) : null,
        ...bounds,
        path_json: normPts,
        color,
        width: Math.max(0.5, Number(width) || 2.5),
        ...(Object.keys(readPen(pen)).length > 0 ? { pen: readPen(pen) } : {}),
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

/** How far a pen or a finger may slip in a press on a button, in pixels. */
const SLIP = 5;

/** Binds pointer events so Global Ink Review anchors strokes to cards/containers. */
export function bindInkSurfacePointers({ surfaceEl, inkController, getContainerId, getSpace, canStart = () => true }) {
  if (!surfaceEl || typeof surfaceEl.addEventListener !== 'function') return () => {};
  let pen = null;
  let from = null;
  const onDown = (ev) => {
    if (!inkController?.getState().drawMode) return;
    ev.preventDefault?.();
    // A second finger or a palm is not the pen.
    if (pen !== null || !canStart(ev)) return;
    pen = ev.pointerId ?? 0;
    from = [ev.clientX ?? 0, ev.clientY ?? 0];
    inkController.beginStroke({
      targetEl: ev.target,
      surfaceEl,
      fallbackContainerId: getContainerId?.(),
      openSpace: getSpace?.(),
      x: ev.clientX ?? 0,
      y: ev.clientY ?? 0,
    });
  };
  const isPen = (ev) => pen !== null && (ev.pointerId ?? pen) === pen;
  const onMove = (ev) => {
    // So that letting go outside the note also ends the stroke. A press that hardly moves is still one on a button.
    const isStroke = isPen(ev) && Math.hypot((ev.clientX ?? 0) - from[0], (ev.clientY ?? 0) - from[1]) >= SLIP;
    if (isStroke && !surfaceEl.hasPointerCapture?.(pen)) surfaceEl.setPointerCapture?.(pen);
    if (isPen(ev) && inkController?.getState().drawMode) inkController.appendPoint(ev.clientX ?? 0, ev.clientY ?? 0);
  };
  const onUp = (ev) => {
    if (!isPen(ev)) return;
    pen = null;
    inkController?.endStroke();
  };
  const handlers = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onUp],
    ['pointercancel', onUp],
    ['lostpointercapture', onUp],
  ];
  for (const [e, fn] of handlers) surfaceEl.addEventListener(e, fn);
  return () => handlers.forEach(([e, fn]) => surfaceEl.removeEventListener?.(e, fn));
}

/** Resolves ink visibility, renders the control bar (with drawMode toggle), and updates the SVG overlay. */
export function renderWorkspaceInk({ doc, ui, local, activeNode, eff, childPlacements, inkController, hasOwnInk }) {
  const inkSummary = resolveVisibleInk({
    containerId: activeNode.id,
    layoutMode: eff.layout_mode,
    strokes: local.inkStrokes,
    annotatesEdges: local.edges,
    visibilityState: local.inkVisibility,
    elementIdsInContainer: new Set(childPlacements.map((p) => p.child_id)),
  });
  const drawMode = Boolean(inkController?.getState().drawMode);
  ui.inkSvg?.classList?.toggle('is-drawing', drawMode);
  ui.stageBody?.classList?.toggle('is-ink-drawing', drawMode);
  // An item that shows its own drawings does not need them here too, stretched over the whole page.
  const onPage = inkSummary.visibleStrokes.filter(
    ({ edge }) => edge.to_id === activeNode.id || !hasOwnInk?.(edge.to_id),
  );
  renderInkOverlay({ doc, svgEl: ui.inkSvg, visibleStrokes: onPage });
  return inkSummary;
}

/** Cross-cutting Global Ink Review controller (#3121). */
export function createGlobalInkController({
  onCommitStroke = null,
  onStateChange = null,
  placeStroke = null,
  finishStroke = null,
  onDraft = null,
} = {}) {
  const state = {
    drawMode: false,
    color: '#facc15',
    width: 2.5,
    pen: {},
    way: 'free',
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
    setPen({ color, width, pen, way } = {}) {
      if (way) state.way = way;
      if (pen) state.pen = readPen(pen);
      if (color) state.color = String(color);
      if (width) state.width = Math.max(0.5, Number(width) || 2.5);
      onStateChange?.(this.getState());
    },
    beginStroke({ targetEl, surfaceEl = null, fallbackContainerId, openSpace, x, y }) {
      if (!state.drawMode) return false;
      state.activeTarget = resolveInkTargetFromElement(targetEl, fallbackContainerId, surfaceEl, openSpace);
      state.draftPoints = [[x, y]];
      onDraft?.(state.draftPoints, state);
      return true;
    },
    appendPoint(x, y) {
      if (!state.drawMode || !state.activeTarget) return;
      state.draftPoints.push([x, y]);
      onDraft?.(state.draftPoints, state);
    },
    /** Leaves out the line that is being drawn. Says whether there was one. */
    dropStroke() {
      const had = state.activeTarget !== null;
      if (had) onDraft?.(null, state);
      state.activeTarget = null;
      state.draftPoints = [];
      return had;
    },
    endStroke() {
      if (!state.activeTarget || state.draftPoints.length < 2) {
        if (state.activeTarget) onDraft?.(null, state);
        state.activeTarget = null;
        state.draftPoints = [];
        return null;
      }
      const { draftPoints: drawn } = state;
      const points = finishStroke?.(drawn, state.way) ?? drawn;
      const { target, ...more } = placeStroke?.(points) || {};
      const { targetId, anchorSpace, rect, size } = target || state.activeTarget;
      const { color, width, pen } = state;
      const payload = buildObjectAttachedInkPayload({ targetId, anchorSpace, points, rect, size, color, width, pen });
      Object.assign(payload, more);
      // How it was really drawn is kept with it.
      if (points !== drawn) payload.strokes[0].first_path = rect ? normalizePointsToBounds(drawn, rect, !size) : drawn;
      state.activeTarget = null;
      state.draftPoints = [];
      onCommitStroke?.(payload);
      return payload;
    },
  };
}
