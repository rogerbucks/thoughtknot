// Stage 2 Core Workspace surface for /api/core/:zone/* (#3115 Slices 4-5).
// Integrates Layouts, Chrome/Overrides, Inspector, Slash, Ink, Timelines, UXIN A/B/C/E, Altitude & Derived Media.

import { renderContainerTree } from './container-renderer.js';
import {
  applyFocusFilterVisuals,
  bindPeekAllKeyboard,
  isFocusFilterActive,
  normalizeFocusFilter,
} from './focus-filter.js';
import {
  bindInkSurfacePointers,
  commitObjectInk,
  createGlobalInkController,
  fetchInkForTarget,
  renderWorkspaceInk,
  updateNodeBlocks,
} from './ink-anywhere.js';
import { listLayouts } from './layout-registry.js';
import { renderLinkedInspector } from './linked-inspector.js';
import { createSlashPalette } from './slash-commands.js';
import {
  createStage2LocalState,
  isStage2UnavailableError,
  renderStage2Unavailable,
  setStage2ChromeHidden,
} from './stage2-fallback.js';
import { syncRootForTopicAndFocus, withRootFallbackPlacements } from './stage2-slash-actions.js';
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
  setStage2ChromeHidden(ui, false);
  local.renderer?.cancel();
  renderStageToolbar(ctx);
  const focusEval = renderFocusSection(ctx);
  const { nodesById, placementsByParent: rawP } = buildMaps(local);
  const placementsByParent = withRootFallbackPlacements(local, nodesById, rawP);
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
  const inkSummary = renderWorkspaceInk({
    doc,
    ui,
    local,
    activeNode,
    eff,
    childPlacements,
    inkController: ctx.inkController,
    onRerender: () => renderStage(ctx),
  });
  renderTimelineSection(ctx, activeNode, nodesById);
  local.renderer = renderContainerTree({
    doc,
    targetEl: ui.treeHost,
    rootNodeId: activeNode.id,
    nodesById,
    placementsByParent,
    edges: local.edges,
    inkStrokes: local.inkStrokes,
    inkVisible: Boolean(inkSummary.globalVisible && inkSummary.containerVisible),
    activeZone: ctx.getZone(),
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
    syncRootForTopicAndFocus(local, typeof ctx.getTopic === 'function' ? ctx.getTopic() : '');
    renderStage(ctx);
  } catch (err) {
    if (isStage2UnavailableError(err)) {
      local.renderer?.cancel();
      setStage2ChromeHidden(ctx.ui, true);
      renderStage2Unavailable({
        doc: ctx.doc,
        targetEl: ctx.ui.treeHost,
        error: err,
        onRetry: () => void loadStage(ctx),
        onBackToIdeate: ctx.onBackToIdeate,
      });
    }
    setStatus(`Stage 2 Core unavailable: ${err.message}`);
  }
}

export function createStage2Workspace({
  doc = globalThis.document,
  hostEl,
  inspectorEl,
  getZone,
  getTopic = () => '',
  api,
  setStatus,
  getStepInSetting = () => false,
  onBackToIdeate = null,
}) {
  const local = createStage2LocalState();
  hostEl.textContent = '';
  const ui = {};
  const add = (k, cls) => (ui[k] = mk(doc, 'div', cls));
  ui.inkSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ui.inkSvg.setAttribute('class', 'tk-ink-overlay');
  ui.inkSvg.setAttribute('viewBox', '0 0 1 1');
  ui.inkSvg.setAttribute('preserveAspectRatio', 'none');
  hostEl.append(
    add('focusHost', 'tk-focus-host'),
    add('toolbar', 'tk-stage2-bar'),
    add('breadcrumbHost', 'tk-breadcrumb-host'),
    add('overrideHost', 'tk-override-host'),
    add('inkControlHost', 'tk-ink-control-host'),
    add('timelineHost', 'tk-timeline-host'),
    add('stageBody', 'tk-stage2-body'),
  );
  ui.stageBody.append(add('treeHost', 'tk-tree-host'), ui.inkSvg, add('minimapHost', 'tk-minimap-host'));
  const ctx = {
    doc,
    hostEl,
    ui,
    local,
    inspectorEl,
    api,
    setStatus,
    getZone,
    getTopic,
    getStepInSetting,
    onBackToIdeate,
    coreBase: () => `/api/core/${encodeURIComponent(getZone())}`,
    inkController: null,
    slashPalette: null,
    quickLook: null,
    loadStage: () => loadStage(ctx),
    renderStage: () => renderStage(ctx),
    renderInspector: (nodesById, activeNode) => renderInspectorPanel(ctx, nodesById, activeNode),
    onFilterByTag: (tag) => (
      (local.focusFilter = {
        ...normalizeFocusFilter(local.focusFilter),
        tags: [...new Set([...normalizeFocusFilter(local.focusFilter).tags, tag])],
      }),
      renderStage(ctx)
    ),
    setOverride: (next) => (local.activeContainerId ? ((local.activeOverride = next), renderStage(ctx)) : undefined),
    applyTemporaryOverride: (patch) =>
      ctx.setOverride({
        ...(local.activeOverride || { target_container_id: local.activeContainerId, owner_id: 'reader', name: '' }),
        ...patch,
      }),
    toggleCalmMode: () => {
      const eff = resolveEffectiveView(
        local.nodes.find((n) => n.id === local.activeContainerId),
        local.activeOverride,
      );
      ctx.setOverride(eff.calmMode ? null : createCalmModeOverride(local.activeContainerId));
    },
  };
  ctx.inkController = createGlobalInkController({
    onCommitStroke: (p) =>
      commitObjectInk(api, ctx.coreBase(), p)
        .then(() => loadStage(ctx))
        .catch((err) => setStatus(`Ink save failed: ${err.message}`)),
  });
  bindInkSurfacePointers({
    surfaceEl: ui.stageBody,
    inkController: ctx.inkController,
    getContainerId: () => local.activeContainerId || local.rootNodeId,
  });
  ctx.slashPalette = createSlashPalette({ doc, hostEl, onExecute: (cmd) => void runSlash(ctx, cmd) });
  ctx.quickLook = createQuickLookController({
    doc,
    hostEl,
    resolvePreview: (targetType, nodeId) => {
      const { nodesById, placementsByParent: rawP } = buildMaps(local);
      const placementsByParent = withRootFallbackPlacements(local, nodesById, rawP);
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
  const toggleInkDrawMode = (force) => {
    const next = ctx.inkController.toggleDrawMode(force);
    return (renderStage(ctx), next);
  };
  return {
    load: () => loadStage(ctx),
    focusContainer: (id) => ((local.pendingFocusContainerId = id ? String(id) : null), loadStage(ctx)),
    render: () => renderStage(ctx),
    openSlashPalette: () => ctx.slashPalette.open('/'),
    setFocusFilter: (f) => void (local.focusFilter = f),
    setSearchQuery: (q) => (void (local.searchQuery = q), renderStage(ctx)),
    toggleInkDrawMode,
    getRootNodeId: () => local.rootNodeId,
    getActiveContainerId: () => local.activeContainerId,
    getNodes: () => local.nodes,
    getPlacements: () => local.placements,
    loadTargetInk: (id, space = null) => fetchInkForTarget(api, ctx.coreBase(), id, space),
    updateNodeBlocks: (nodeId, body) => updateNodeBlocks(api, ctx.coreBase(), nodeId, body),
  };
}
