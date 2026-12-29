// Stage 2 Core Workspace surface for /api/core/:zone/* (#3115 Slices 4-5).
// Integrates Layouts, Chrome/Overrides, Inspector, Slash, Ink, Timelines, UXIN A/B/C/E, Altitude & Derived Media.

import { renderContainerTree } from './container-renderer.js';
import {
  applyFocusFilterVisuals,
  bindPeekAllKeyboard,
  isFocusFilterActive,
  normalizeFocusFilter,
} from './focus-filter.js';
import { renderInkControls, renderInkOverlay, resolveVisibleInk } from './ink-anywhere.js';
import { listLayouts } from './layout-registry.js';
import { renderLinkedInspector } from './linked-inspector.js';
import { createSlashPalette } from './slash-commands.js';
import {
  applyAutoLayout,
  buildMaps,
  makeTreeCallbacks,
  renderFocusSection,
  renderTimelineSection,
  runSlash,
} from './stage2-workspace-actions.js';
import {
  buildQuickLookSummary,
  computeBreadcrumbTrail,
  computeMinimapModel,
  createQuickLookController,
  renderBreadcrumbTrail,
  renderSpatialMinimap,
} from './uxin-nav-and-preview.js';
import { createCalmModeOverride, renderViewOverrideBar, resolveEffectiveView } from './view-overrides.js';

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function renderStageToolbar(ctx) {
  const { doc, ui, local, slashPalette } = ctx;
  ui.toolbar.textContent = '';
  const addOptions = (sel, items) => {
    for (const [val, lbl] of items) {
      const opt = mk(doc, 'option', '', lbl);
      opt.value = val;
      sel.appendChild(opt);
    }
  };
  const layoutSel = mk(doc, 'select', 'tk-stage2-select');
  layoutSel.setAttribute('aria-label', 'Container layout');
  addOptions(
    layoutSel,
    listLayouts().map((l) => [l.mode, l.label]),
  );
  const eff = resolveEffectiveView(
    local.nodes.find((n) => n.id === local.activeContainerId),
    local.activeOverride,
  );
  layoutSel.value = eff.layout_mode;
  layoutSel.onchange = () => ctx.applyTemporaryOverride({ layout_mode: layoutSel.value });

  const autoSel = mk(doc, 'select', 'tk-stage2-select');
  autoSel.setAttribute('aria-label', '1-click auto-layout');
  addOptions(autoSel, [
    ['', 'Auto-Layout (1-click)…'],
    ['hierarchy', 'Top-Down Hierarchy'],
    ['cluster', 'Force / Cluster'],
    ['tidy_grid', 'Tidy Grid'],
    ['align_distribute', 'Align & Distribute'],
  ]);
  autoSel.onchange = async () => {
    const kind = autoSel.value;
    autoSel.value = '';
    if (kind) await applyAutoLayout(ctx, kind);
  };

  const btnCalm = mk(doc, 'button', `btn-tiny${eff.calmMode ? ' active' : ''}`, '/calm');
  btnCalm.type = 'button';
  btnCalm.onclick = () => ctx.toggleCalmMode();
  const btnSlash = mk(doc, 'button', 'btn-tiny', '/ Commands');
  btnSlash.type = 'button';
  btnSlash.onclick = () => slashPalette.open('/');
  ui.toolbar.append(layoutSel, autoSel, btnCalm, btnSlash);
}

function renderInspectorPanel(ctx, nodesById, activeNode) {
  if (!ctx.inspectorEl) return;
  const { api, coreBase, loadStage } = ctx;
  renderLinkedInspector({
    doc: ctx.doc,
    targetEl: ctx.inspectorEl,
    selectedNode: nodesById.get(ctx.local.selectedNodeId) || null,
    activeContainer: activeNode,
    nodesById,
    placements: ctx.local.placements,
    edges: ctx.local.edges,
    allTags: ctx.local.tags,
    activeTab: ctx.local.inspectorTab,
    callbacks: {
      onSwitchTab: (tab) => {
        ctx.local.inspectorTab = tab;
        renderInspectorPanel(ctx, nodesById, activeNode);
      },
      onFilterByTag: (tag) => ctx.onFilterByTag(tag),
      onAddTag: async (nodeId, tag) => {
        await api(`${coreBase()}/nodes/${encodeURIComponent(nodeId)}/tags`, { method: 'POST', body: { tags: [tag] } });
        await loadStage();
      },
      onRemoveTag: async (nodeId, tag) => {
        await api(`${coreBase()}/nodes/${encodeURIComponent(nodeId)}/tags/${encodeURIComponent(tag)}`, {
          method: 'DELETE',
        });
        await loadStage();
      },
    },
  });
}

function renderStage(ctx) {
  const { doc, hostEl, ui, local, api, coreBase, setStatus, getStepInSetting } = ctx;
  local.renderer?.cancel();
  renderStageToolbar(ctx);
  const focusEval = renderFocusSection(ctx);
  const { nodesById, placementsByParent } = buildMaps(local);
  const activeNode = nodesById.get(local.activeContainerId) || nodesById.get(local.rootNodeId);
  if (!activeNode) {
    ui.treeHost.textContent = '';
    ui.treeHost.appendChild(mk(doc, 'p', 'muted', 'No Stage 2 containers yet in this zone.'));
    return;
  }
  const trail = computeBreadcrumbTrail(local.rootNodeId, activeNode.id, local.placements, nodesById);
  renderBreadcrumbTrail({
    doc,
    targetEl: ui.breadcrumbHost,
    trail,
    onNavigate: (id) => {
      local.activeContainerId = id;
      renderStage(ctx);
    },
  });
  const savedOverrides = local.viewOverrides.filter((v) => v.target_container_id === activeNode.id);
  renderViewOverrideBar({
    doc,
    targetEl: ui.overrideHost,
    container: activeNode,
    activeOverride: local.activeOverride,
    savedOverrides,
    canEditDefault: true,
    callbacks: {
      onReset: () => ctx.setOverride(null),
      onSelectSaved: (id) => ctx.setOverride(savedOverrides.find((v) => v.id === id) || null),
      onSaveMyView: async (payload) => {
        await api(`${coreBase()}/view-overrides`, { method: 'POST', body: payload });
        await loadStage(ctx);
        setStatus(`Saved "${payload.name}" view override.`);
      },
      onUpdateDefault: async (patch) => {
        await api(`${coreBase()}/nodes/${encodeURIComponent(activeNode.id)}`, {
          method: 'PATCH',
          body: { expected_rev: activeNode.rev, patch },
        });
        local.activeOverride = null;
        await loadStage(ctx);
        setStatus(`Updated default layout/chrome for "${activeNode.title || activeNode.id}".`);
      },
    },
  });
  const eff = resolveEffectiveView(activeNode, local.activeOverride);
  const childPlacements = placementsByParent.get(activeNode.id) || [];
  renderSpatialMinimap({
    doc,
    targetEl: ui.minimapHost,
    model: computeMinimapModel({ placements: childPlacements, nodesById }),
    visible: eff.layout_mode === 'spatial' && trail.length > 1,
    onPanTo: (pt) => setStatus(`Panned spatial viewport to (${pt.x}, ${pt.y}).`),
  });
  const inkSummary = resolveVisibleInk({
    containerId: activeNode.id,
    layoutMode: eff.layout_mode,
    strokes: local.inkStrokes,
    annotatesEdges: local.edges,
    visibilityState: local.inkVisibility,
    elementIdsInContainer: new Set(childPlacements.map((p) => p.child_id)),
  });
  renderInkControls({
    doc,
    targetEl: ui.inkControlHost,
    containerId: activeNode.id,
    inkSummary,
    callbacks: {
      onToggleGlobal: () => {
        local.inkVisibility.globalVisible = !local.inkVisibility.globalVisible;
        renderStage(ctx);
      },
      onToggleContainer: (cid) => {
        local.inkVisibility.containerVisible[cid] = local.inkVisibility.containerVisible[cid] === false;
        renderStage(ctx);
      },
    },
  });
  renderInkOverlay({ doc, svgEl: ui.inkSvg, visibleStrokes: inkSummary.visibleStrokes });
  renderTimelineSection(ctx, activeNode, nodesById);
  local.renderer = renderContainerTree({
    doc,
    targetEl: ui.treeHost,
    rootNodeId: activeNode.id,
    nodesById,
    placementsByParent,
    edges: local.edges,
    overridesByContainer: local.activeOverride ? new Map([[activeNode.id, local.activeOverride]]) : new Map(),
    activeTabByContainer: local.activeTabByContainer,
    collapsedIds: local.collapsedIds,
    unrolledMirrorPaths: local.unrolledMirrorPaths,
    steppedInIds: local.steppedInIds,
    stepInOnDoubleClick: Boolean(getStepInSetting()),
    searchQuery: local.searchQuery,
    callbacks: makeTreeCallbacks(ctx, nodesById, activeNode),
  });
  renderInspectorPanel(ctx, nodesById, activeNode);
  applyFocusFilterVisuals({ hostEl, treeHost: ui.treeHost, evaluation: focusEval, peekingAll: local.peekingAll });
}

async function loadStage(ctx) {
  const { local, api, coreBase, setStatus } = ctx;
  try {
    const [n, p, e, v, i, t, c, tg] = await Promise.all([
      api(`${coreBase()}/nodes?limit=500`),
      api(`${coreBase()}/placements?limit=1000`),
      api(`${coreBase()}/edges?limit=1000`),
      api(`${coreBase()}/view-overrides?limit=200`),
      api(`${coreBase()}/ink-strokes?limit=1000`),
      api(`${coreBase()}/timelines?limit=200`),
      api(`${coreBase()}/timeline-cues?limit=1000`),
      api(`${coreBase()}/tags?limit=200`),
    ]);
    Object.assign(local, {
      nodes: n.nodes || [],
      placements: p.placements || [],
      edges: e.edges || [],
      viewOverrides: v.view_overrides || [],
      inkStrokes: i.ink_strokes || [],
      timelines: t.timelines || [],
      timelineCues: c.cues || [],
      tags: tg.tags || [],
    });
    if (!local.rootNodeId || !local.nodes.some((x) => x.id === local.rootNodeId)) {
      local.rootNodeId = (local.nodes.find((x) => x.role === 'container') || local.nodes[0])?.id || null;
      local.activeContainerId = local.rootNodeId;
    }
    renderStage(ctx);
  } catch (err) {
    setStatus(`Stage 2 Core unavailable: ${err.message}`);
  }
}

export function createStage2Workspace({
  doc = globalThis.document,
  hostEl,
  inspectorEl,
  getZone,
  api,
  setStatus,
  getStepInSetting = () => false,
}) {
  const local = {
    nodes: [],
    placements: [],
    edges: [],
    viewOverrides: [],
    inkStrokes: [],
    timelines: [],
    timelineCues: [],
    tags: [],
    rootNodeId: null,
    activeContainerId: null,
    selectedNodeId: null,
    activeOverride: null,
    activeTabByContainer: new Map(),
    collapsedIds: new Set(),
    unrolledMirrorPaths: new Set(),
    steppedInIds: new Set(),
    inspectorTab: 'auto',
    inkVisibility: { globalVisible: true, containerVisible: {} },
    focusFilter: null,
    peekingAll: false,
    searchQuery: '',
    timelineDrawerOpen: false,
    player: null,
    lastRecordedState: null,
    renderer: null,
  };
  hostEl.textContent = '';
  const ui = {
    focusHost: mk(doc, 'div', 'tk-focus-host'),
    toolbar: mk(doc, 'div', 'tk-stage2-bar'),
    breadcrumbHost: mk(doc, 'div', 'tk-breadcrumb-host'),
    overrideHost: mk(doc, 'div', 'tk-override-host'),
    inkControlHost: mk(doc, 'div', 'tk-ink-control-host'),
    timelineHost: mk(doc, 'div', 'tk-timeline-host'),
    stageBody: mk(doc, 'div', 'tk-stage2-body'),
    treeHost: mk(doc, 'div', 'tk-tree-host'),
    minimapHost: mk(doc, 'div', 'tk-minimap-host'),
    inkSvg: doc.createElementNS('http://www.w3.org/2000/svg', 'svg'),
  };
  ui.inkSvg.setAttribute('class', 'tk-ink-overlay');
  ui.stageBody.append(ui.treeHost, ui.inkSvg, ui.minimapHost);
  hostEl.append(
    ui.focusHost,
    ui.toolbar,
    ui.breadcrumbHost,
    ui.overrideHost,
    ui.inkControlHost,
    ui.timelineHost,
    ui.stageBody,
  );
  const ctx = {
    doc,
    hostEl,
    ui,
    local,
    inspectorEl,
    api,
    setStatus,
    getStepInSetting,
    coreBase: () => `/api/core/${encodeURIComponent(getZone())}`,
    slashPalette: null,
    quickLook: null,
    loadStage: () => loadStage(ctx),
    renderStage: () => renderStage(ctx),
    renderInspector: (nodesById, activeNode) => renderInspectorPanel(ctx, nodesById, activeNode),
    onFilterByTag: (tag) => {
      const cur = normalizeFocusFilter(local.focusFilter);
      local.focusFilter = { ...cur, tags: [...new Set([...cur.tags, tag])] };
      renderStage(ctx);
    },
    setOverride: (next) => {
      if (!local.activeContainerId) return;
      local.activeOverride = next;
      renderStage(ctx);
    },
    applyTemporaryOverride: (patch) => {
      ctx.setOverride({
        ...(local.activeOverride || { target_container_id: local.activeContainerId, owner_id: 'reader', name: '' }),
        ...patch,
      });
    },
    toggleCalmMode: () => {
      const eff = resolveEffectiveView(
        local.nodes.find((n) => n.id === local.activeContainerId),
        local.activeOverride,
      );
      ctx.setOverride(eff.calmMode ? null : createCalmModeOverride(local.activeContainerId));
    },
  };
  ctx.slashPalette = createSlashPalette({ doc, hostEl, onExecute: (cmd) => void runSlash(ctx, cmd) });
  ctx.quickLook = createQuickLookController({
    doc,
    hostEl,
    resolvePreview: (targetType, nodeId) => {
      const { nodesById, placementsByParent } = buildMaps(local);
      return buildQuickLookSummary({ targetType, node: nodesById.get(nodeId), nodesById, placementsByParent });
    },
  });
  ctx.quickLook.bindHost(ui.treeHost);
  bindPeekAllKeyboard({
    isActive: () => isFocusFilterActive(local.focusFilter),
    onPeekChange: (peeking) => {
      if (local.peekingAll === peeking) return;
      local.peekingAll = peeking;
      renderStage(ctx);
    },
  });
  return {
    load: () => loadStage(ctx),
    render: () => renderStage(ctx),
    openSlashPalette: () => ctx.slashPalette.open('/'),
    setFocusFilter: (f) => {
      local.focusFilter = f;
    },
    setSearchQuery: (q) => {
      local.searchQuery = q;
      renderStage(ctx);
    },
  };
}
