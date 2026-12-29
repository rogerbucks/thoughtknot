// Stage 2 Core Workspace surface for /api/core/:zone/* (#3115 Slice 4).
// Integrates Layout Registry, Chrome/Nesting, View Overrides, Linked Inspector, Slash Commands, and Ink.

import { renderContainerTree } from './container-renderer.js';
import { renderInkControls, renderInkOverlay, resolveVisibleInk } from './ink-anywhere.js';
import { computeAutoLayout, listLayouts } from './layout-registry.js';
import { renderLinkedInspector } from './linked-inspector.js';
import { createSlashPalette, executeSlashCommand } from './slash-commands.js';
import { createCalmModeOverride, renderViewOverrideBar, resolveEffectiveView } from './view-overrides.js';

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function buildMaps(local) {
  const nodesById = new Map(local.nodes.map((n) => [n.id, n]));
  const placementsByParent = new Map();
  for (const p of local.placements) {
    if (!placementsByParent.has(p.parent_id)) placementsByParent.set(p.parent_id, []);
    placementsByParent.get(p.parent_id).push(p);
  }
  return { nodesById, placementsByParent };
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
    local.nodes.find((n) => n.id === local.rootNodeId),
    local.activeOverride,
  );
  layoutSel.value = eff.layout_mode;
  layoutSel.onchange = () => applyTemporaryOverride(ctx, { layout_mode: layoutSel.value });

  const autoSel = mk(doc, 'select', 'tk-stage2-select');
  autoSel.setAttribute('aria-label', '1-click auto-layout');
  const autoItems = [
    ['', 'Auto-Layout (1-click)…'],
    ['hierarchy', 'Top-Down Hierarchy'],
    ['cluster', 'Force / Cluster'],
    ['tidy_grid', 'Tidy Grid'],
    ['align_distribute', 'Align & Distribute'],
  ];
  addOptions(autoSel, autoItems);
  autoSel.onchange = async () => {
    const kind = autoSel.value;
    autoSel.value = '';
    if (kind) await applyAutoLayout(ctx, kind);
  };

  const btnCalm = mk(doc, 'button', `btn-tiny${eff.calmMode ? ' active' : ''}`, '/calm');
  btnCalm.type = 'button';
  btnCalm.onclick = () => toggleCalmMode(ctx);
  const btnSlash = mk(doc, 'button', 'btn-tiny', '/ Commands');
  btnSlash.type = 'button';
  btnSlash.onclick = () => slashPalette.open('/');
  ui.toolbar.append(layoutSel, autoSel, btnCalm, btnSlash);
}

function setOverride(ctx, next) {
  if (!ctx.local.rootNodeId) return;
  ctx.local.activeOverride = next;
  renderStage(ctx);
}

function applyTemporaryOverride(ctx, patch) {
  setOverride(ctx, {
    ...(ctx.local.activeOverride || { target_container_id: ctx.local.rootNodeId, owner_id: 'reader', name: '' }),
    ...patch,
  });
}

function toggleCalmMode(ctx) {
  const eff = resolveEffectiveView(
    ctx.local.nodes.find((n) => n.id === ctx.local.rootNodeId),
    ctx.local.activeOverride,
  );
  setOverride(ctx, eff.calmMode ? null : createCalmModeOverride(ctx.local.rootNodeId));
}

async function applyAutoLayout(ctx, kind) {
  const { local, api, coreBase, setStatus } = ctx;
  if (!local.rootNodeId) return;
  const { nodesById, placementsByParent } = buildMaps(local);
  const childPlacements = placementsByParent.get(local.rootNodeId) || [];
  const { placementPatches } = computeAutoLayout(kind, { placements: childPlacements, edges: local.edges, nodesById });
  for (const patch of placementPatches) {
    const existing = childPlacements.find((p) => p.id === patch.id);
    if (!existing) continue;
    await api(`${coreBase()}/placements/${encodeURIComponent(existing.id)}`, {
      method: 'PATCH',
      body: { expected_rev: existing.rev, patch: { x: patch.x, y: patch.y, w: patch.w, h: patch.h } },
    });
  }
  await loadStage(ctx);
  setStatus(`Applied 1-click "${kind}" auto-layout to ${placementPatches.length} placement(s).`);
}

async function runSlash(ctx, cmd) {
  const { local, api, coreBase, setStatus } = ctx;
  const activeNode = () => local.nodes.find((n) => n.id === (local.selectedNodeId || local.rootNodeId));
  await executeSlashCommand(cmd, {
    set_layout: (a) => applyTemporaryOverride(ctx, { layout_mode: a.layout_mode }),
    set_chrome: (a) => applyTemporaryOverride(ctx, { chrome: a.chrome }),
    set_nesting: (a) => applyTemporaryOverride(ctx, { nesting_style: a.nesting_style }),
    auto_layout: (a) => applyAutoLayout(ctx, a.kind),
    toggle_calm: () => toggleCalmMode(ctx),
    toggle_ink: () => {
      local.inkVisibility.globalVisible = !local.inkVisibility.globalVisible;
      renderStage(ctx);
    },
    freeze_snapshot: async () => {
      if (!local.rootNodeId) return;
      await api(`${coreBase()}/snapshots`, { method: 'POST', body: { freeze: true, root_node_id: local.rootNodeId } });
      setStatus(`Frozen as-at snapshot for ${local.rootNodeId}.`);
    },
    promote_surface: async () => {
      const n = activeNode();
      if (!n) return;
      await api(`${coreBase()}/surfaces/promote`, {
        method: 'POST',
        body: { table: 'nodes', id: n.id, expected_rev: n.rev },
      });
      await loadStage(ctx);
    },
    close_surface: async () => {
      const n = activeNode();
      if (!n) return;
      await api(`${coreBase()}/surfaces/close`, { method: 'POST', body: { table: 'nodes', id: n.id } });
      await loadStage(ctx);
    },
  });
}

function renderInspectorPanel(ctx, nodesById, rootNode) {
  if (!ctx.inspectorEl) return;
  renderLinkedInspector({
    doc: ctx.doc,
    targetEl: ctx.inspectorEl,
    selectedNode: nodesById.get(ctx.local.selectedNodeId) || null,
    activeContainer: rootNode,
    nodesById,
    placements: ctx.local.placements,
    edges: ctx.local.edges,
    activeTab: ctx.local.inspectorTab,
    callbacks: {
      onSwitchTab: (tab) => {
        ctx.local.inspectorTab = tab;
        renderInspectorPanel(ctx, nodesById, rootNode);
      },
    },
  });
}

function makeTreeCallbacks(ctx, nodesById, rootNode) {
  const { local, api, coreBase, setStatus } = ctx;
  const toggleSet = (set, key) => {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    renderStage(ctx);
  };
  const selectAndInspect = (id) => {
    local.selectedNodeId = id;
    renderInspectorPanel(ctx, nodesById, rootNode);
  };
  const patchNode = async (id, patch) => {
    const n = nodesById.get(id);
    if (!n) return;
    await api(`${coreBase()}/nodes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { expected_rev: n.rev, patch },
    });
    await loadStage(ctx);
  };
  return {
    onSelect: selectAndInspect,
    onJumpToNode: selectAndInspect,
    onSelectTab: (cid, tabId) => {
      local.activeTabByContainer.set(cid, tabId);
      renderStage(ctx);
    },
    onToggleCollapse: (p) => toggleSet(local.collapsedIds, p),
    onToggleMirror: (p) => toggleSet(local.unrolledMirrorPaths, p),
    onStepIn: (id) => {
      local.steppedInIds.add(id);
      renderStage(ctx);
    },
    onEditTitle: (id, title) => patchNode(id, { title }),
    onEditCell: (id, field, value) => {
      const n = nodesById.get(id);
      if (!n) return;
      const patch =
        field === 'title'
          ? { title: value }
          : { properties_json: { ...JSON.parse(n.properties_json || '{}'), [field]: value } };
      return patchNode(id, patch);
    },
    onFreezeSnapshot: async ({ rootNodeId: mapId, placement }) => {
      await api(`${coreBase()}/snapshots`, {
        method: 'POST',
        body: { freeze: true, root_node_id: mapId, placement_id: placement.id, expected_placement_rev: placement.rev },
      });
      await loadStage(ctx);
      setStatus(`Frozen as-at snapshot for embedded Map ${mapId}.`);
    },
  };
}

function renderStage(ctx) {
  const { doc, ui, local, api, coreBase, setStatus, getStepInSetting } = ctx;
  local.renderer?.cancel();
  renderStageToolbar(ctx);
  const { nodesById, placementsByParent } = buildMaps(local);
  const rootNode = nodesById.get(local.rootNodeId);
  if (!rootNode) {
    ui.treeHost.textContent = '';
    ui.treeHost.appendChild(mk(doc, 'p', 'muted', 'No Stage 2 containers yet in this zone.'));
    return;
  }

  const savedOverrides = local.viewOverrides.filter((v) => v.target_container_id === rootNode.id);
  const overrideCbs = {
    onReset: () => setOverride(ctx, null),
    onSelectSaved: (id) => setOverride(ctx, savedOverrides.find((v) => v.id === id) || null),
    onSaveMyView: async (payload) => {
      await api(`${coreBase()}/view-overrides`, { method: 'POST', body: payload });
      await loadStage(ctx);
      setStatus(`Saved "${payload.name}" view override.`);
    },
    onUpdateDefault: async (patch) => {
      await api(`${coreBase()}/nodes/${encodeURIComponent(rootNode.id)}`, {
        method: 'PATCH',
        body: { expected_rev: rootNode.rev, patch },
      });
      local.activeOverride = null;
      await loadStage(ctx);
      setStatus(`Updated default layout/chrome for "${rootNode.title || rootNode.id}".`);
    },
  };
  renderViewOverrideBar({
    doc,
    targetEl: ui.overrideHost,
    container: rootNode,
    activeOverride: local.activeOverride,
    savedOverrides,
    canEditDefault: true,
    callbacks: overrideCbs,
  });

  const eff = resolveEffectiveView(rootNode, local.activeOverride);
  const elementIds = new Set((placementsByParent.get(rootNode.id) || []).map((p) => p.child_id));
  const inkSummary = resolveVisibleInk({
    containerId: rootNode.id,
    layoutMode: eff.layout_mode,
    strokes: local.inkStrokes,
    annotatesEdges: local.edges,
    visibilityState: local.inkVisibility,
    elementIdsInContainer: elementIds,
  });
  const toggleGlobal = () => {
    local.inkVisibility.globalVisible = !local.inkVisibility.globalVisible;
    renderStage(ctx);
  };
  const toggleContainer = (cid) => {
    local.inkVisibility.containerVisible[cid] = local.inkVisibility.containerVisible[cid] === false;
    renderStage(ctx);
  };
  renderInkControls({
    doc,
    targetEl: ui.inkControlHost,
    containerId: rootNode.id,
    inkSummary,
    callbacks: { onToggleGlobal: toggleGlobal, onToggleContainer: toggleContainer },
  });
  renderInkOverlay({ doc, svgEl: ui.inkSvg, visibleStrokes: inkSummary.visibleStrokes });
  local.renderer = renderContainerTree({
    doc,
    targetEl: ui.treeHost,
    rootNodeId: rootNode.id,
    nodesById,
    placementsByParent,
    overridesByContainer: local.activeOverride ? new Map([[rootNode.id, local.activeOverride]]) : new Map(),
    activeTabByContainer: local.activeTabByContainer,
    collapsedIds: local.collapsedIds,
    unrolledMirrorPaths: local.unrolledMirrorPaths,
    steppedInIds: local.steppedInIds,
    stepInOnDoubleClick: Boolean(getStepInSetting()),
    searchQuery: local.searchQuery,
    callbacks: makeTreeCallbacks(ctx, nodesById, rootNode),
  });
  renderInspectorPanel(ctx, nodesById, rootNode);
}

async function loadStage(ctx) {
  const { local, api, coreBase, setStatus } = ctx;
  try {
    const [n, p, e, v, i] = await Promise.all([
      api(`${coreBase()}/nodes?limit=500`),
      api(`${coreBase()}/placements?limit=1000`),
      api(`${coreBase()}/edges?limit=1000`),
      api(`${coreBase()}/view-overrides?limit=200`),
      api(`${coreBase()}/ink-strokes?limit=1000`),
    ]);
    Object.assign(local, {
      nodes: n.nodes || [],
      placements: p.placements || [],
      edges: e.edges || [],
      viewOverrides: v.view_overrides || [],
      inkStrokes: i.ink_strokes || [],
    });
    if (!local.rootNodeId || !local.nodes.some((x) => x.id === local.rootNodeId)) {
      local.rootNodeId = (local.nodes.find((x) => x.role === 'container') || local.nodes[0])?.id || null;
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
    rootNodeId: null,
    selectedNodeId: null,
    activeOverride: null,
    activeTabByContainer: new Map(),
    collapsedIds: new Set(),
    unrolledMirrorPaths: new Set(),
    steppedInIds: new Set(),
    inspectorTab: 'auto',
    inkVisibility: { globalVisible: true, containerVisible: {} },
    searchQuery: '',
    renderer: null,
  };
  hostEl.textContent = '';
  const ui = {
    toolbar: mk(doc, 'div', 'tk-stage2-bar'),
    overrideHost: mk(doc, 'div', 'tk-override-host'),
    inkControlHost: mk(doc, 'div', 'tk-ink-control-host'),
    stageBody: mk(doc, 'div', 'tk-stage2-body'),
    treeHost: mk(doc, 'div', 'tk-tree-host'),
    inkSvg: doc.createElementNS('http://www.w3.org/2000/svg', 'svg'),
  };
  ui.inkSvg.setAttribute('class', 'tk-ink-overlay');
  ui.stageBody.append(ui.treeHost, ui.inkSvg);
  hostEl.append(ui.toolbar, ui.overrideHost, ui.inkControlHost, ui.stageBody);
  const ctx = {
    doc,
    ui,
    local,
    inspectorEl,
    api,
    setStatus,
    getStepInSetting,
    coreBase: () => `/api/core/${encodeURIComponent(getZone())}`,
    slashPalette: null,
  };
  ctx.slashPalette = createSlashPalette({
    doc,
    hostEl,
    onExecute: (cmd) => {
      void runSlash(ctx, cmd);
    },
  });
  return {
    load: () => loadStage(ctx),
    render: () => renderStage(ctx),
    openSlashPalette: () => ctx.slashPalette.open('/'),
    setSearchQuery: (q) => {
      local.searchQuery = q;
      renderStage(ctx);
    },
  };
}
