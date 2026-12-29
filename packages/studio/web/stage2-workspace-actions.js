// Stage 2 Workspace actions: auto-layout, slash commands, timeline wiring, drop-to-capture & tab tear-off (#3115 Slices 4-5).

import { findDerivedNodesForMedia } from './altitude-and-media-ui.js';
import { ensureChildSlot, evaluateFocusFilter, normalizeFocusFilter, renderFocusFilterRibbon } from './focus-filter.js';
import { computeAutoLayout } from './layout-registry.js';
import { getGroupingMemberSet, listGroupingsFromState, renderResearchGroupingsBar } from './research-groupings-ui.js';
import { evaluateClientSearch, normalizeSearchParams, renderSearchFilterBar } from './search-filter-ui.js';
import { executeSlashCommand } from './slash-commands.js';
import { TimelinePlayer, applyTimelineOverridesToDom, computeStepDiffCues } from './timeline-engine.js';
import { renderTimelineBar } from './timeline-ui.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

function safePropsObj(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const p = JSON.parse(raw || '{}');
    return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
  } catch {
    return {};
  }
}

function renderGroupingsSection(ctx, groupings, activeGrouping, targetEl = ctx.ui.focusHost) {
  const { doc, local, api, coreBase, setStatus, loadStage, renderStage } = ctx;
  const selectedNode = local.nodes.find((n) => n.id === local.selectedNodeId) || null;
  if (targetEl) targetEl.textContent = '';
  renderResearchGroupingsBar({
    doc,
    targetEl,
    groupings,
    activeGroupingId: activeGrouping?.id || null,
    selectedNode,
    callbacks: {
      onSelectGrouping: (gid) => {
        local.activeGroupingId = gid;
        local.activeContainerId = gid || local.rootNodeId;
        renderStage();
      },
      onCreateGrouping: async (payload) => {
        const out = await api(`${coreBase()}/groupings`, { method: 'POST', body: payload });
        local.activeGroupingId = out.grouping?.id || null;
        local.activeContainerId = local.activeGroupingId || local.rootNodeId;
        await loadStage();
        setStatus(`Created research grouping "${payload.title}".`);
      },
      onSaveGrouping: async (grp) => {
        await api(`${coreBase()}/groupings/${encodeURIComponent(grp.id)}/save`, {
          method: 'POST',
          body: { expected_rev: grp.rev },
        });
        await loadStage();
        setStatus(`Saved grouping "${grp.title}" (bundled ephemeral surfaces protected).`);
      },
      onAddMember: async (gid, memberId) => {
        await api(`${coreBase()}/groupings/${encodeURIComponent(gid)}/members`, {
          method: 'POST',
          body: { member_ids: [memberId] },
        });
        await loadStage();
      },
      onRemoveMember: async (gid, memberId) => {
        await api(`${coreBase()}/groupings/${encodeURIComponent(gid)}/members/${encodeURIComponent(memberId)}`, {
          method: 'DELETE',
        });
        await loadStage();
      },
      onAnnotateGrouping: async (gid, text) => {
        await api(`${coreBase()}/groupings/${encodeURIComponent(gid)}/annotations`, { method: 'POST', body: { text } });
        await loadStage();
        setStatus('Added annotation to research grouping.');
      },
    },
  });
}

export function renderFocusSection(ctx) {
  const { doc, ui, local, renderStage } = ctx;
  const groupings = listGroupingsFromState(local.nodes, local.placements);
  const activeGrouping = groupings.find((g) => g.id === local.activeGroupingId) || null;
  const groupingMemberIds = getGroupingMemberSet(activeGrouping?.id || null, local.placements);
  const scopedNodes = groupingMemberIds
    ? local.nodes.filter((n) => n.id === activeGrouping.id || groupingMemberIds.has(n.id))
    : local.nodes;

  const focusEval = evaluateFocusFilter({
    nodes: scopedNodes,
    edges: local.edges,
    placements: local.placements,
    filter: local.focusFilter,
  });
  const ribbonHost = ensureChildSlot(doc, ui.focusHost, 'tk-focus-ribbon-slot');
  const searchHost = ensureChildSlot(doc, ui.focusHost, 'tk-search-bar-slot');
  const groupingsHost = ensureChildSlot(doc, ui.focusHost, 'tk-groupings-bar-slot');
  renderFocusFilterRibbon({
    doc,
    targetEl: ribbonHost,
    evaluation: focusEval,
    topics: scopedNodes.map((n) => n.topic),
    allTags: local.tags,
    peekingAll: local.peekingAll,
    callbacks: {
      onChangeFilter: (next) => {
        local.focusFilter = normalizeFocusFilter(next);
        renderStage();
      },
      onClearFilter: () => {
        local.focusFilter = null;
        local.peekingAll = false;
        renderStage();
      },
      onTogglePeekAll: () => {
        local.peekingAll = !local.peekingAll;
        renderStage();
      },
    },
  });

  const searchEval = evaluateClientSearch({
    nodes: local.nodes,
    params: local.searchParams || { q: local.searchQuery || '' },
    focusEvaluation: focusEval,
    groupingMemberIds,
  });
  renderSearchFilterBar({
    doc,
    targetEl: searchHost,
    params: searchEval.params,
    evaluation: searchEval,
    activeGrouping,
    callbacks: {
      onChangeParams: (next) => {
        local.searchParams = normalizeSearchParams(next);
        local.searchQuery = local.searchParams.q;
        renderStage();
      },
      onJumpToNode: (id) => {
        local.selectedNodeId = id;
        renderStage();
      },
    },
  });

  renderGroupingsSection(ctx, groupings, activeGrouping, groupingsHost);
  return focusEval;
}

export function buildMaps(local) {
  const nodesById = new Map(local.nodes.map((n) => [n.id, n]));
  const placementsByParent = new Map();
  for (const p of local.placements) {
    if (!placementsByParent.has(p.parent_id)) placementsByParent.set(p.parent_id, []);
    placementsByParent.get(p.parent_id).push(p);
  }
  return { nodesById, placementsByParent };
}

export async function applyAutoLayout(ctx, kind) {
  const { local, api, coreBase, setStatus, loadStage } = ctx;
  const cid = local.activeContainerId;
  if (!cid) return;
  const { nodesById, placementsByParent } = buildMaps(local);
  const childPlacements = placementsByParent.get(cid) || [];
  const { placementPatches } = computeAutoLayout(kind, { placements: childPlacements, edges: local.edges, nodesById });
  for (const patch of placementPatches) {
    const existing = childPlacements.find((p) => p.id === patch.id);
    if (!existing) continue;
    await api(`${coreBase()}/placements/${encodeURIComponent(existing.id)}`, {
      method: 'PATCH',
      body: { expected_rev: existing.rev, patch: { x: patch.x, y: patch.y, w: patch.w, h: patch.h } },
    });
  }
  await loadStage();
  setStatus(`Applied 1-click "${kind}" auto-layout to ${placementPatches.length} placement(s).`);
}

export async function runSlash(ctx, cmd) {
  const { local, api, coreBase, setStatus, loadStage, renderStage, applyTemporaryOverride, toggleCalmMode } = ctx;
  const activeNode = () => local.nodes.find((n) => n.id === (local.selectedNodeId || local.activeContainerId));
  await executeSlashCommand(cmd, {
    set_layout: (a) => applyTemporaryOverride({ layout_mode: a.layout_mode }),
    set_chrome: (a) => applyTemporaryOverride({ chrome: a.chrome }),
    set_nesting: (a) => applyTemporaryOverride({ nesting_style: a.nesting_style }),
    auto_layout: (a) => applyAutoLayout(ctx, a.kind),
    toggle_calm: () => toggleCalmMode(),
    toggle_ink: () => {
      local.inkVisibility.globalVisible = !local.inkVisibility.globalVisible;
      renderStage();
    },
    freeze_snapshot: async () => {
      if (!local.activeContainerId) return;
      await api(`${coreBase()}/snapshots`, {
        method: 'POST',
        body: { freeze: true, root_node_id: local.activeContainerId },
      });
      setStatus(`Frozen as-at snapshot for ${local.activeContainerId}.`);
    },
    promote_surface: async () => {
      const n = activeNode();
      if (!n) return;
      await api(`${coreBase()}/surfaces/promote`, {
        method: 'POST',
        body: { table: 'nodes', id: n.id, expected_rev: n.rev },
      });
      await loadStage();
    },
    close_surface: async () => {
      const n = activeNode();
      if (!n) return;
      await api(`${coreBase()}/surfaces/close`, { method: 'POST', body: { table: 'nodes', id: n.id } });
      await loadStage();
    },
  });
}

export function renderTimelineSection(ctx, activeNode, nodesById) {
  const { doc, ui, local, api, coreBase, setStatus, loadStage } = ctx;
  const track = local.timelines.find((t) => t.container_id === activeNode.id) || null;
  const cues = track ? local.timelineCues.filter((c) => c.track_id === track.id) : [];
  if (!local.player || local.player.track?.id !== track?.id) {
    local.player?.destroy();
    local.player = track ? new TimelinePlayer({ track, cues }) : null;
    local.player?.subscribe((snap) => {
      applyTimelineOverridesToDom(ui.treeHost, snap.evaluation);
    });
  } else if (local.player) {
    local.player.cues = cues;
  }
  const transcriptSegments = track?.audio_node_id
    ? findDerivedNodesForMedia(track.audio_node_id, nodesById, local.edges)
    : [];
  const rerender = () => renderTimelineSection(ctx, activeNode, nodesById);
  renderTimelineBar({
    doc,
    targetEl: ui.timelineHost,
    track,
    cues,
    player: local.player,
    transcriptSegments,
    drawerOpen: local.timelineDrawerOpen,
    callbacks: {
      onCreateTrack: async () => {
        await api(`${coreBase()}/timelines`, {
          method: 'POST',
          body: {
            container_id: activeNode.id,
            name: `${activeNode.title || activeNode.id} Timeline`,
            duration_ms: 4000,
          },
        });
        await loadStage();
      },
      onRecordStep: async (tr) => {
        const nextStep = cues.reduce((m, c) => Math.max(m, Number(c.step_idx ?? -1)), -1) + 1;
        const targetId = local.selectedNodeId || activeNode.id;
        const prev = local.lastRecordedState || new Map();
        const next = new Map([[`node:${targetId}`, { target_node_id: targetId, highlight: true, opacity: 1 }]]);
        const diffCues = computeStepDiffCues({
          trackId: tr.id,
          stepIdx: nextStep,
          atMs: nextStep * 1000,
          prevState: prev,
          nextState: next,
        });
        local.lastRecordedState = next;
        for (const c of diffCues) await api(`${coreBase()}/timeline-cues`, { method: 'POST', body: c });
        await loadStage();
        setStatus(`Recorded Step ${nextStep + 1} (${diffCues.length} cue change(s)).`);
      },
      onDeleteCue: async (cue) => {
        await api(`${coreBase()}/timeline-cues/${encodeURIComponent(cue.id)}`, { method: 'DELETE' });
        await loadStage();
      },
      onToggleDrawer: () => {
        local.timelineDrawerOpen = !local.timelineDrawerOpen;
        rerender();
      },
      onTogglePlay: rerender,
      onSelectStep: rerender,
    },
  });
}

async function handleDropCapture(ctx, plan) {
  const { doc, hostEl, api, coreBase, loadStage } = ctx;
  const createdIds = [];
  for (const item of plan) {
    const { node } = await api(`${coreBase()}/nodes`, { method: 'POST', body: item.nodePayload });
    createdIds.push(node.id);
    if (Array.isArray(item.inheritedTags) && item.inheritedTags.length > 0) {
      await api(`${coreBase()}/nodes/${encodeURIComponent(node.id)}/tags`, {
        method: 'POST',
        body: { tags: item.inheritedTags },
      });
    }
    await api(`${coreBase()}/placements`, { method: 'POST', body: { ...item.placementPayload, child_id: node.id } });
    if (item.derivedPayload) {
      await api(`${coreBase()}/nodes/${encodeURIComponent(node.id)}/derived`, {
        method: 'POST',
        body: item.derivedPayload,
      });
    }
  }
  await loadStage();
  showUndoToast({
    doc,
    hostEl,
    message: `Captured ${createdIds.length} item(s).`,
    onUndo: async () => {
      for (const id of createdIds) await api(`${coreBase()}/nodes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadStage();
    },
  });
}

export function makeTreeCallbacks(ctx, nodesById, activeNode) {
  const { local, api, coreBase, setStatus, loadStage, renderStage, renderInspector } = ctx;
  const toggleSet = (set, key) => {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    renderStage();
  };
  const selectAndInspect = (id) => {
    local.selectedNodeId = id;
    if (nodesById.get(id)?.role === 'container' && id !== local.activeContainerId) {
      local.activeContainerId = id;
      renderStage();
      return;
    }
    renderInspector(nodesById, activeNode);
  };
  const patchNode = async (id, patch) => {
    const n = nodesById.get(id);
    if (!n) return;
    await api(`${coreBase()}/nodes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { expected_rev: n.rev, patch },
    });
    await loadStage();
  };
  return {
    onSelect: selectAndInspect,
    onJumpToNode: selectAndInspect,
    onSelectTab: (cid, tabId) => {
      local.activeTabByContainer.set(cid, tabId);
      renderStage();
    },
    onToggleCollapse: (p) => toggleSet(local.collapsedIds, p),
    onToggleMirror: (p) => toggleSet(local.unrolledMirrorPaths, p),
    onStepIn: (id) => {
      local.steppedInIds.add(id);
      renderStage();
    },
    onEditTitle: (id, title) => patchNode(id, { title }),
    onEditCell: (id, field, value) => {
      const n = nodesById.get(id);
      if (!n) return;
      const patch =
        field === 'title'
          ? { title: value }
          : { properties_json: { ...safePropsObj(n.properties_json), [field]: value } };
      return patchNode(id, patch);
    },
    onFreezeSnapshot: async ({ rootNodeId: mapId, placement }) => {
      await api(`${coreBase()}/snapshots`, {
        method: 'POST',
        body: { freeze: true, root_node_id: mapId, placement_id: placement.id, expected_placement_rev: placement.rev },
      });
      await loadStage();
      setStatus(`Frozen as-at snapshot for embedded Map ${mapId}.`);
    },
    onSeekTimestamp: (ms) => local.player?.seek(ms),
    onFilterByTag: (tag) => ctx.onFilterByTag?.(tag),
    getFocusFilter: () => local.focusFilter,
    onDropCapture: (plan) => handleDropCapture(ctx, plan),
    onTearOffTab: async (plan) => {
      await api(`${coreBase()}/placements/${encodeURIComponent(plan.placementId)}`, {
        method: 'PATCH',
        body: { expected_rev: plan.expectedRev, patch: plan.placementPatch },
      });
      await loadStage();
      setStatus('Tore off tab into side-by-side layout.');
    },
    onDropCardToTab: async (plan) => {
      await api(`${coreBase()}/placements`, { method: 'POST', body: plan.newPlacementPayload });
      await loadStage();
      setStatus('Added card to tab strip.');
    },
  };
}
