// Stage 2 Core Workspace surface for /api/core/:zone/* (#3115 Slices 4-5).
// Integrates Layouts, Chrome/Overrides, Inspector, Slash, Ink, Timelines, UXIN A/B/C/E, Altitude & Derived Media.

import { showsOwnInk } from './container-render-views.js';
import { renderContainerTree } from './container-renderer.js';
import {
  applyFocusFilterVisuals,
  bindPeekAllKeyboard,
  isFocusFilterActive,
  normalizeFocusFilter,
} from './focus-filter.js';
import {
  bindInkSurfacePointers,
  createGlobalInkController,
  fetchInkForTarget,
  renderWorkspaceInk,
  updateNodeBlocks,
} from './ink-anywhere.js';
import { renderLinkedInspector } from './linked-inspector.js';
import { createSlashPalette } from './slash-commands.js';
import {
  createStage2LocalState,
  isStage2UnavailableError,
  renderStage2Unavailable,
  setStage2ChromeHidden,
} from './stage2-fallback.js';
import { buildScopedMaps, syncRootForTopicAndFocus } from './stage2-slash-actions.js';
import { ALL_AREAS, isAllAreas } from './research-scope.js';
import { clearFilter, listAreas } from './stage2-scope.js';
import { acceptDrops, arrive, backTo, canHoldItems, openNote, renderNothingHere, saveTitle } from './note-page.js';
import { createNoteScreen, renderNoteScreen } from './note-screen.js';
import { holdField } from './note-fields.js';
import { isTyping } from './note-screen-edit.js';
import { readMarks } from './note-screen-highlights.js';
import { hiddenWordInk, looseLinks, placeOnWords, saveInk } from './note-screen-ink.js';
import { placeItemBar } from './note-screen-item.js';
import { mk } from './note-screen-menus.js';
import { createDoors } from './note-screen-undo.js';
import {
  buildMaps,
  handleDropCapture,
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
  renderSpatialMinimap,
} from './uxin-nav-and-preview.js';
import {
  buildUpdateDefaultPatch,
  createCalmModeOverride,
  renderViewOverrideBar,
  resolveEffectiveView,
} from './view-overrides.js';

function renderInspectorPanel(ctx, nodesById, activeNode) {
  if (!ctx.inspectorEl) return;
  const saveTags = async (at, opts) => {
    await ctx.asStep(() => ctx.api(`${ctx.coreBase()}/nodes/${at}`, opts));
    await ctx.loadStage();
  };
  renderLinkedInspector({
    doc: ctx.doc,
    targetEl: ctx.inspectorEl,
    selectedNode: nodesById.get(ctx.local.selectedNodeId) || (activeNode?._virtual ? null : activeNode) || null,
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
      onAddTag: (id, tag) => saveTags(`${encodeURIComponent(id)}/tags`, { method: 'POST', body: { tags: [tag] } }),
      onRemoveTag: (id, tag) =>
        saveTags(`${encodeURIComponent(id)}/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' }),
    },
  });
}

/** The bars with no note in them, for an empty vault and until the first notes arrive. */
function renderEmptyScreen(ctx) {
  const activeNode = { id: ALL_AREAS, title: 'Notes', _virtual: true };
  renderNoteScreen(ctx, ctx.screen, { activeNode, trail: [], eff: resolveEffectiveView(activeNode, null) });
}

function renderStage(ctx) {
  const { doc, hostEl, ui, local, api, coreBase, setStatus, getStepInSetting } = ctx;
  if (isTyping(ctx)) return;
  setStage2ChromeHidden(ui, false);
  holdField(ctx);
  local.renderer?.cancel();
  const { nodesById, placementsByParent, shown } = renderFocusSection(ctx);
  const activeNode = nodesById.get(local.activeContainerId) || nodesById.get(local.rootNodeId);
  if (!activeNode) {
    renderEmptyScreen(ctx);
    ui.treeHost.textContent = '';
    ui.treeHost.appendChild(mk(doc, 'p', 'muted', 'No notes here yet.'));
    return;
  }
  const trail = computeBreadcrumbTrail(
    local.rootNodeId,
    activeNode.id,
    [...placementsByParent.values()].flat(),
    nodesById,
  );
  const savedOverrides = local.viewOverrides.filter((v) => v.target_container_id === activeNode.id);
  renderViewOverrideBar({
    doc,
    targetEl: ui.overrideHost,
    container: activeNode,
    activeOverride: local.activeOverride,
    savedOverrides,
    canEditDefault: !activeNode._virtual,
    callbacks: {
      onReset: () => ctx.setOverride(null),
      onSelectSaved: (id) => ctx.setOverride(savedOverrides.find((v) => v.id === id) || null),
      onSaveMyView: async (payload) => {
        if (activeNode._virtual) return void setStatus('Open an area or a note first to save a view of it.');
        await api(`${coreBase()}/view-overrides`, { method: 'POST', body: payload });
        await loadStage(ctx);
        setStatus(`Saved the view "${payload.name}".`);
      },
      onUpdateDefault: (patch) => saveDefaultView(ctx, activeNode, patch),
    },
  });
  const eff = resolveEffectiveView(activeNode, local.activeOverride);
  const childPlacements = placementsByParent.get(activeNode.id) || [];
  renderSpatialMinimap({
    doc,
    targetEl: ui.minimapHost,
    model: computeMinimapModel({ placements: childPlacements, nodesById }),
    visible: eff.layout_mode === 'spatial' && trail.length > 1,
    onPanTo: (pt) => setStatus(`Moved to ${pt.x}, ${pt.y}.`),
  });
  const edges = looseLinks(local);
  const inkSummary = renderWorkspaceInk({
    doc,
    ui,
    local: { ...local, edges },
    activeNode,
    eff,
    childPlacements,
    inkController: ctx.inkController,
    hasOwnInk: (id) => showsOwnInk(nodesById.get(id), eff.layout_mode),
  });
  renderNoteScreen(ctx, ctx.screen, {
    activeNode,
    trail,
    eff,
    shown,
    areaName: areaNameOf(ctx),
    hiddenInk: inkSummary.preservedHiddenCount + hiddenWordInk(local, activeNode.id, childPlacements, eff.layout_mode),
    onNavigate: (id) => ctx.openNote(id, { back: true }),
    onEditTitle: (id, title) => void ctx.saveTitle(id, title),
    onClearFilter: () => clearFilter(ctx),
    onKeepView: () => void saveDefaultView(ctx, activeNode, buildUpdateDefaultPatch(activeNode, local.activeOverride)),
  });
  if (!activeNode._virtual) renderTimelineSection(ctx, activeNode, nodesById);
  local.renderer = renderContainerTree({
    doc,
    targetEl: ui.treeHost,
    rootNodeId: activeNode.id,
    nodesById,
    placementsByParent,
    edges,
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
    callbacks: {
      ...makeTreeCallbacks(ctx, nodesById, activeNode),
      // Long containers are drawn in several steps, so mark the items once they are all there.
      onDone: () => {
        renderNothingHere(ctx, {
          activeNode,
          shown,
          isEmpty: !(placementsByParent.get(activeNode.id) || []).some((p) => !p.deleted_at),
          onClearFilter: () => clearFilter(ctx),
        });
        applyFocusFilterVisuals({ hostEl, treeHost: ui.treeHost, evaluation: shown, peekingAll: local.peekingAll });
        placeItemBar(ctx, ctx.screen);
        arrive(ctx);
      },
    },
  });
  renderInspectorPanel(ctx, nodesById, activeNode);
}

async function saveDefaultView(ctx, node, patch) {
  await ctx.api(`${ctx.coreBase()}/nodes/${encodeURIComponent(node.id)}`, {
    method: 'PATCH',
    body: { expected_rev: node.rev, patch },
  });
  ctx.local.activeOverride = null;
  await loadStage(ctx);
  ctx.setStatus(`"${node.title || 'This note'}" now opens this way.`);
}

function areaNameOf(ctx) {
  const topic = normalizeFocusFilter(ctx.local.focusFilter).topic;
  return topic ? listAreas(ctx.local.nodes).find((a) => a.id === topic)?.label || '' : '';
}

async function loadStage(ctx) {
  const { local, api, coreBase, setStatus } = ctx;
  try {
    const [n, p, e, v, i, t, c, tg, f, marks] = await Promise.all([
      api(`${coreBase()}/nodes?limit=1000&fingerprints=true`),
      api(`${coreBase()}/placements?limit=2000`),
      api(`${coreBase()}/edges?limit=1000`),
      api(`${coreBase()}/view-overrides?limit=200`),
      api(`${coreBase()}/ink-strokes?limit=1000`),
      api(`${coreBase()}/timelines?limit=200`),
      api(`${coreBase()}/timeline-cues?limit=1000`),
      api(`${coreBase()}/tags?limit=200`),
      api(`${coreBase()}/fields`),
      readMarks(ctx),
      ctx.readSteps(ctx),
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
      fields: f?.fields || [],
      marks,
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
    setStatus(`Your notes could not be opened: ${err.message}`);
  }
}

export function createStage2Workspace({
  doc = globalThis.document,
  hostEl,
  inspectorEl,
  getZone,
  getTopic = () => '',
  onAreaChange = null,
  api,
  setStatus,
  getStepInSetting = () => false,
  onBackToIdeate = null,
  host = {},
}) {
  const local = createStage2LocalState();
  const ui = {};
  const ctx = {
    doc,
    hostEl,
    ui,
    local,
    inspectorEl,
    setStatus,
    getZone,
    getTopic,
    onAreaChange,
    getStepInSetting,
    onBackToIdeate,
    coreBase: () => `/api/core/${encodeURIComponent(getZone())}`,
    ...createDoors({ api, userApi: host.userApi || (() => api) }),
    checkUrl: host.checkUrl || (() => ''),
    onChecked: host.onChecked || (async () => {}),
    inkController: null,
    slashPalette: null,
    quickLook: null,
    loadStage: () => loadStage(ctx),
    renderStage: () => renderStage(ctx),
    renderInspector: (nodesById, activeNode) => {
      renderInspectorPanel(ctx, nodesById, activeNode);
      placeItemBar(ctx, ctx.screen);
    },
    openNote: (id, { back = false } = {}) => openNote(ctx, id, back),
    backTo: () => backTo(ctx),
    saveTitle: (id, title) => saveTitle(ctx, id, title),
    toggleDraw: () => (ctx.inkController.toggleDrawMode(), renderStage(ctx)),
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
  ctx.screen = createNoteScreen(ctx, hostEl, host);
  ctx.inkController = createGlobalInkController({
    onCommitStroke: (p) => saveInk(ctx, p),
    placeOnWords: (points) => placeOnWords(ctx, points),
  });
  bindInkSurfacePointers({
    surfaceEl: ui.stageBody,
    inkController: ctx.inkController,
    getContainerId: () => local.activeContainerId || local.rootNodeId,
    // A plain note has no layout that could move its words, so a drawing on it always shows.
    getSpace: () => (canHoldItems(local.nodes.find((n) => n.id === local.activeContainerId)) ? 'container' : 'element'),
    // All research is not a stored record, so ink needs a card, a page or an area to belong to.
    canStart: (ev) => {
      const id = ev.target?.closest?.('[data-node-id]')?.dataset?.nodeId || local.activeContainerId;
      if (!isAllAreas(id)) return true;
      ctx.setStatus('Open a note or an area to draw. All research can not hold drawings.');
      return false;
    },
  });
  ctx.slashPalette = createSlashPalette({ doc, hostEl, onExecute: (cmd) => void ctx.asStep(() => runSlash(ctx, cmd)) });
  ctx.quickLook = createQuickLookController({
    doc,
    hostEl,
    resolvePreview: (targetType, nodeId) => {
      const raw = buildMaps(local);
      const { nodesById, placementsByParent } = buildScopedMaps(local, raw.nodesById, raw.placementsByParent);
      return buildQuickLookSummary({ targetType, node: nodesById.get(nodeId), nodesById, placementsByParent });
    },
  });
  ctx.quickLook.bindHost(ui.treeHost);
  acceptDrops(ctx, (plan) => ctx.asStep(() => handleDropCapture(ctx, plan)));
  bindPeekAllKeyboard({
    isActive: () => isFocusFilterActive(local.focusFilter),
    onPeekChange: (peeking) => {
      if (local.peekingAll === peeking) return;
      local.peekingAll = peeking;
      renderStage(ctx);
    },
  });
  renderEmptyScreen(ctx);
  return {
    load: () => loadStage(ctx),
    focusContainer: (id) => ((local.pendingFocusContainerId = id ? String(id) : null), loadStage(ctx)),
    render: () => renderStage(ctx),
    setDetails: (open) => ctx.setDetails(open),
    openSlashPalette: () => ctx.slashPalette.open('/'),
    setFocusFilter: (f) => void (local.focusFilter = f),
    setSearchQuery: (q) => (void (local.searchQuery = q), renderStage(ctx)),
    toggleInkDrawMode: (force) => [ctx.inkController.toggleDrawMode(force), renderStage(ctx)][0],
    api: ctx.api,
    getRootNodeId: () => local.rootNodeId,
    getActiveContainerId: () => local.activeContainerId,
    getNodes: () => local.nodes,
    getPlacements: () => local.placements,
    loadTargetInk: (id, space = null) => fetchInkForTarget(api, ctx.coreBase(), id, space),
    updateNodeBlocks: (nodeId, body) => updateNodeBlocks(api, ctx.coreBase(), nodeId, body),
  };
}
