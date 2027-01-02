// Zero-dependency Chrome/Nesting renderer, cycle mirrors, and <= 8 ms BFS scheduler (#3115 Slice 4).

import { renderAltitudeBadge, resolveAltitudeForNode } from './altitude-and-media-ui.js';
import {
  isOnControl,
  placeSpatialSlot,
  renderChartLayout,
  renderContainerLeadBody,
  renderEmbeddedMapElement,
  renderExpander,
  renderJump,
  renderLeafElement,
  renderTabStrip,
  renderTableLayout,
  sizeSpatialFrame,
  typeTitle,
} from './container-render-views.js';
import { foldLeaf } from './item-fold.js';
import { sizeAll, sizeSlot } from './item-size.js';
import { getLayout } from './layout-registry.js';
import { asGroupHeading, canHoldItems, renderNotePage, rootLook } from './note-page.js';
import { isGroup } from './note-screen-used.js';
import { bindDropAndPasteCapture } from './uxin-capture-and-tabs.js';
import { countInside, isOnlyRow } from './all-notes.js';
import { itemCount, untitled } from './common-words.js';

export const CHROME_MODES = Object.freeze(['unbounded', 'whisper', 'boxed']);
export const NESTING_STYLES = Object.freeze(['flush', 'indented']);
export const MAX_MIRROR_UNROLLS = 8;
export const DEFAULT_CHUNK_BUDGET_MS = 8;
export const normalizeChrome = (chrome) => (CHROME_MODES.includes(chrome) ? chrome : 'whisper');
export const normalizeNesting = (nesting) => (NESTING_STYLES.includes(nesting) ? nesting : 'indented');

/** Chooses chip, frozen preview, or live preview for an embedded Map. */
export function resolveEmbeddedMapMode({ childNode, placement, parentNode, parentLayoutMode }) {
  const isMap = childNode?.kind === 'map' || childNode?.default_layout === 'spatial';
  if (!isMap) return null;
  if (parentNode?.kind === 'comment') return 'chip';
  if (parentLayoutMode === 'spatial' && parentNode?.kind === 'note') return 'chip';
  if (placement?.frozen_snapshot_id) return 'frozen_preview';
  return 'live_preview';
}

/** Classifies a placement step as an ancestor cycle, a DAG diamond, or a normal render. */
export function classifyTraversalNode({
  childId,
  ancestorIds,
  renderedIds,
  unrolledMirrorPaths,
  placementPath,
  mirrorCount,
}) {
  if (ancestorIds.has(childId)) {
    const canUnroll = unrolledMirrorPaths?.has(placementPath) && mirrorCount < MAX_MIRROR_UNROLLS;
    return { kind: 'ancestor_cycle', canUnroll, capped: mirrorCount >= MAX_MIRROR_UNROLLS };
  }
  if (renderedIds.has(childId)) {
    return { kind: 'dag_diamond', canUnroll: false, capped: false };
  }
  return { kind: 'render', canUnroll: false, capped: false };
}

/** Breadth-first progressive renderer running in <= 8 ms chunks with clean cancellation. */
export class ProgressiveRenderer {
  constructor({
    chunkBudgetMs = DEFAULT_CHUNK_BUDGET_MS,
    now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    schedule = (cb) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : setTimeout(cb, 0)),
    cancelSchedule = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id)),
  } = {}) {
    this.chunkBudgetMs = Math.max(1, Number(chunkBudgetMs) || DEFAULT_CHUNK_BUDGET_MS);
    this.now = now;
    this.schedule = schedule;
    this.cancelSchedule = cancelSchedule;
    this._queue = [];
    this._handle = null;
    this._cancelled = false;
    this.stats = { chunks: 0, tasksRun: 0, maxChunkMs: 0 };
  }

  enqueue(task, depth = 0) {
    this._queue.push({ task, depth });
    this._queue.sort((a, b) => a.depth - b.depth);
  }

  cancel() {
    this._cancelled = true;
    this._queue = [];
    if (this._handle !== null) {
      this.cancelSchedule(this._handle);
      this._handle = null;
    }
  }

  run(onDone = null, onChunk = null) {
    this._cancelled = false;
    const step = () => {
      this._handle = null;
      if (this._cancelled) return;
      const t0 = this.now();
      let ran = 0;
      while (this._queue.length > 0) {
        this._queue.shift().task();
        ran += 1;
        this.stats.tasksRun += 1;
        if (this.now() - t0 >= this.chunkBudgetMs) break;
      }
      onChunk?.();
      if (ran > 0) {
        this.stats.chunks += 1;
        this.stats.maxChunkMs = Math.max(this.stats.maxChunkMs, this.now() - t0);
      }
      if (this._queue.length > 0 && !this._cancelled) this._handle = this.schedule(step);
      else if (typeof onDone === 'function' && !this._cancelled) onDone(this.stats);
    };
    step();
  }
}

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function renderTabsBody(ctx, body, computed, { node, depth, placementPath, ancestorIds, layoutMode, readOnly }) {
  body.appendChild(renderTabStrip(ctx.doc, { node, computed, callbacks: ctx.callbacks }));
  const activeTab = computed.tabs.find((t) => t.active);
  if (!activeTab) return;
  const nextAnc = new Set(ancestorIds);
  nextAnc.add(node.id);
  mountChild(ctx, body, activeTab.placement, {
    depth: depth + 1,
    parentPath: placementPath,
    ancestorIds: nextAnc,
    parentNode: node,
    parentLayout: layoutMode,
    readOnly,
  });
}

const levelOf = ({ rootNodeId, nodesById, edges, allPlacements: placements }, nodeId) =>
  resolveAltitudeForNode({ nodeId, rootNodeId, nodesById, edges, placements });

function mountChild(
  ctx,
  parentEl,
  placement,
  { depth, parentPath, ancestorIds, parentNode, parentLayout, readOnly, spatialBox = null },
) {
  const { doc, nodesById, renderedIds, unrolledMirrorPaths, stateRef, stepInOnDoubleClick, steppedInIds, callbacks } =
    ctx;
  const child = nodesById.get(placement.child_id);
  if (!child) return;
  const childPath = `${parentPath}/${placement.id}`;
  const slot = mk(doc, 'div', 'tk-slot');
  parentEl.appendChild(slot);
  sizeSlot(slot, placement);
  if (spatialBox) placeSpatialSlot(slot, spatialBox);
  const tile = parentLayout === 'overview' && callbacks.drawTile?.(child);
  if (tile) return void slot.appendChild(tile);
  const mapMode = resolveEmbeddedMapMode({ childNode: child, placement, parentNode, parentLayoutMode: parentLayout });
  if (mapMode) {
    const count = callbacks.countIn?.(child.id) || (ctx.placementsByParent.get(child.id)?.length ?? 0);
    slot.appendChild(renderEmbeddedMapElement(doc, { mode: mapMode, childNode: child, placement, count, callbacks }));
    return;
  }
  const step = classifyTraversalNode({
    childId: child.id,
    ancestorIds,
    renderedIds,
    unrolledMirrorPaths,
    placementPath: childPath,
    mirrorCount: stateRef.mirrorCount,
  });
  if (step.kind === 'ancestor_cycle') {
    const btn = mk(doc, 'button', 'tk-cycle-chip', `▸ ↩ ${child.title || child.id}`);
    btn.type = 'button';
    btn.dataset.quicklookType = 'parent_link';
    btn.dataset.quicklookId = child.id;
    btn.onclick = (ev) => (ev?.stopPropagation?.(), callbacks.onToggleMirror?.(childPath));
    slot.appendChild(btn);
    if (step.canUnroll) {
      stateRef.mirrorCount += 1;
      mountContainer(ctx, slot, child.id, { depth, placementPath: childPath, ancestorIds, readOnly: true });
    }
    return;
  }
  if (step.kind === 'dag_diamond') {
    const chip = mk(doc, 'button', 'tk-diamond-chip', `↗ ${child.title || child.id}`);
    Object.assign(chip, { type: 'button' }).dataset.chipFor = child.id;
    chip.onclick = (ev) => (ev?.stopPropagation?.(), callbacks.onJumpToNode?.(child.id));
    slot.appendChild(chip);
    return;
  }
  if (child.role === 'container') {
    mountContainer(ctx, slot, child.id, { depth, placementPath: childPath, ancestorIds, readOnly });
  } else {
    const isShut = ctx.collapsedIds.has(childPath);
    slot.appendChild(
      renderLeafElement(doc, child, {
        readOnly,
        stepInOnDoubleClick,
        steppedIn: steppedInIds.has(parentNode?.id),
        placement,
        nodesById,
        edges: ctx.edges,
        inkStrokes: ctx.inkStrokes,
        inkVisible: ctx.inkVisible,
        activeZone: ctx.activeZone,
        altitude: ctx.isTitles ? null : levelOf(ctx, child.id),
        isTitle: ctx.isTitles && isShut,
        callbacks,
      }),
    );
    const fold = { isShut, toggle: () => callbacks.onToggleCollapse?.(childPath) };
    foldLeaf(doc, slot, { ...fold, place: placement, child, mode: parentLayout });
  }
}

function mountContainer(ctx, parentEl, nodeId, { depth, placementPath, ancestorIds, readOnly }) {
  const { doc, renderer, nodesById, placementsByParent, overridesByContainer, activeTabByContainer } = ctx;
  const { collapsedIds, steppedInIds, stepInOnDoubleClick, searchQuery, renderedIds, callbacks } = ctx;
  const node = nodesById.get(nodeId);
  if (!node) return;
  renderedIds.add(nodeId);
  const ov = overridesByContainer.get(nodeId) || null;
  const layoutMode = (node.kind !== 'dataset' && (ov?.layout_mode || node.default_layout)) || 'flow';
  const group = isGroup(node); // It has no box unless the user gives it one.
  const chrome = normalizeChrome(ov?.chrome || node.default_chrome || (group ? 'unbounded' : null));
  const nesting = normalizeNesting(ov?.nesting_style || node.nesting_style || (group ? 'flush' : null));
  const collapsed = collapsedIds.has(placementPath);
  const steppedIn = steppedInIds.has(nodeId);
  const frame = mk(
    doc,
    'section',
    `tk-container chrome-${chrome} nest-${nesting} layout-${layoutMode}${readOnly ? ' is-mirror' : ''}${depth === 0 ? rootLook(node) : ''}${collapsed ? ' is-folded' : ''}${group ? ' is-group' : ''}`,
  );
  frame.dataset.nodeId = nodeId;
  frame.setAttribute('role', 'group');
  frame.setAttribute('aria-label', node.title || untitled());
  frame.dataset.placementPath = placementPath;
  const head = mk(doc, 'header', 'tk-container-head');
  if (chrome === 'unbounded' && !group) head.appendChild(mk(doc, 'span', 'tk-drag-handle', '⋮⋮'));
  const toggle = () => callbacks.onToggleCollapse?.(placementPath);
  const placeId = placementPath.slice(placementPath.lastIndexOf('/') + 1);
  head.appendChild(renderExpander(doc, { node, isShut: collapsed, toggle, placeId }));
  // It is no note, so there is nothing to select or to open.
  if (isOnlyRow(nodeId) && depth > 0) head.onclick = (ev) => (ev.stopPropagation(), toggle());
  const title = mk(doc, group ? 'h3' : 'span', 'tk-container-title', node.title || node.id);
  if (group) asGroupHeading(title, { depth, select: () => callbacks.onSelect?.(node.id) });
  else if (!readOnly && !node._virtual && (!stepInOnDoubleClick || steppedIn)) {
    typeTitle(title, node, callbacks);
  }
  head.appendChild(title);
  const isCounted = depth > 0 && (ctx.isTitles || isOnlyRow(nodeId));
  const cAlt = isCounted
    ? mk(doc, 'span', 'tk-held-count', itemCount(countInside(placementsByParent, nodeId)))
    : renderAltitudeBadge(doc, levelOf(ctx, nodeId));
  if (cAlt) head.appendChild(cAlt);
  if (!readOnly && !node._virtual && canHoldItems(node) && callbacks.onDropCapture) {
    bindDropAndPasteCapture({
      containerEl: frame,
      containerId: nodeId,
      defaultTopic: node.topic || undefined,
      getFocusFilter: callbacks.getFocusFilter,
      onCapture: callbacks.onDropCapture,
    });
  }
  if (readOnly) head.appendChild(renderJump(doc, () => callbacks.onJumpToNode?.(node.id)));
  frame.appendChild(head);
  frame.onclick = (ev) => {
    ev.stopPropagation();
    callbacks.onSelect?.(node.id);
  };
  if (stepInOnDoubleClick ? !readOnly : depth > 0) {
    frame.ondblclick = (ev) => {
      ev.stopPropagation();
      if (stepInOnDoubleClick) callbacks.onStepIn?.(node.id);
      else if (!group && !node._virtual && !isOnControl(ev)) callbacks.onOpen?.(node.id);
    };
  }
  if (!collapsed) (depth === 0 || group ? renderNotePage : renderContainerLeadBody)(doc, node, frame, ctx);
  const body = mk(doc, 'div', `tk-container-body layout-body-${layoutMode}`);
  // Before it is on the screen, so that nothing in it is styled twice.
  const space = callbacks.spaceIn?.(nodeId);
  if (space) body.style.setProperty?.('--tk-space', String(space));
  frame.appendChild(body);
  parentEl.appendChild(frame);
  if (collapsed) return;

  renderer.enqueue(() => {
    const placements = placementsByParent.get(nodeId) || [];
    const computed = getLayout(layoutMode).compute({
      placements,
      nodesById,
      placementsByParent,
      activeTabId: activeTabByContainer.get(nodeId) || null,
      searchQuery,
    });
    const own = computed.mode === 'table' && callbacks.renderTable?.(node, computed, { readOnly });
    if (computed.mode === 'table') return void body.appendChild(own || renderTableLayout(doc, computed, { callbacks }));
    // Drawn as a whole. Without a note screen around it, it shows as a list.
    const whole = callbacks.drawLayout?.(node, computed);
    if (whole) return void body.appendChild(whole);
    if (computed.mode === 'chart') return void body.appendChild(renderChartLayout(doc, computed, { callbacks }));
    if (computed.mode === 'tabs') {
      return renderTabsBody(ctx, body, computed, { node, depth, placementPath, ancestorIds, layoutMode, readOnly });
    }
    if (computed.mode === 'spatial') sizeSpatialFrame(frame, body, computed.items);
    const nextAnc = new Set(ancestorIds);
    nextAnc.add(nodeId);
    const entries =
      computed.mode === 'columns'
        ? computed.columns.flatMap((c) => c.items.map((p) => ({ placement: p, item: null })))
        : (computed.items || []).map((it) => ({ placement: it.placement || it, item: it }));
    for (const { placement: p, item } of entries) {
      mountChild(ctx, body, p, {
        depth: depth + 1,
        parentPath: placementPath,
        ancestorIds: nextAnc,
        parentNode: node,
        parentLayout: layoutMode,
        readOnly,
        spatialBox: computed.mode === 'spatial' ? item : null,
      });
    }
    ctx.unsized.push(body);
  }, depth + 1);
}

/** Renders a Stage 2 Container tree in <= 8 ms breadth-first chunks. */
export function renderContainerTree({
  doc = globalThis.document,
  targetEl,
  rootNodeId,
  nodesById,
  placementsByParent,
  edges = [],
  inkStrokes = [],
  inkVisible = true,
  activeZone = 'research',
  overridesByContainer = new Map(),
  activeTabByContainer = new Map(),
  collapsedIds = new Set(),
  unrolledMirrorPaths = new Set(),
  steppedInIds = new Set(),
  stepInOnDoubleClick = false,
  searchQuery = '',
  isTitles = false,
  callbacks = {},
  chunkBudgetMs = DEFAULT_CHUNK_BUDGET_MS,
}) {
  const renderer = new ProgressiveRenderer({ chunkBudgetMs });
  targetEl.textContent = '';
  const allPlacements = [...placementsByParent.values()].flat();
  const ctx = {
    doc,
    renderer,
    rootNodeId,
    nodesById,
    placementsByParent,
    allPlacements,
    edges,
    inkStrokes,
    inkVisible,
    activeZone,
    overridesByContainer,
    activeTabByContainer,
    collapsedIds,
    unrolledMirrorPaths,
    steppedInIds,
    stepInOnDoubleClick,
    searchQuery,
    isTitles,
    callbacks,
    renderedIds: new Set(),
    stateRef: { mirrorCount: 0 },
    unsized: [],
  };
  mountContainer(ctx, targetEl, rootNodeId, {
    depth: 0,
    placementPath: rootNodeId,
    ancestorIds: new Set(),
    readOnly: false,
  });
  renderer.run(callbacks.onDone, () => sizeAll(ctx.unsized.splice(0)));
  return renderer;
}
