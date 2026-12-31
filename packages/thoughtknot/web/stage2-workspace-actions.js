// Stage 2 Workspace actions: auto-layout, slash commands, timeline wiring, drop-to-capture & tab tear-off (#3115 Slices 4-5).

import { findDerivedNodesForMedia } from './altitude-and-media-ui.js';
import { ensureChildSlot, normalizeFocusFilter, renderFocusFilterRibbon } from './focus-filter.js';
import { computeAutoLayout } from './layout-registry.js';
import { nameFields } from './note-fields-data.js';
import { arranged, itemsIn, leaveNew } from './note-options.js';
import { renderFieldRow } from './note-fields.js';
import { renderNoteTable } from './note-table.js';
import { canHoldItems } from './note-page.js';
import { isAllAreas } from './research-scope.js';
import { getGroupingMemberSet, listGroupingsFromState, renderResearchGroupingsBar } from './research-groupings-ui.js';
import { evaluateClientSearch, normalizeSearchParams, renderSearchFilterBar } from './search-filter-ui.js';
import { executeSlashCommand } from './slash-commands.js';
import { buildMaps, changeFilter, clearFilter, listAreas, scopeActiveContainer } from './stage2-scope.js';
import { createSlashHandlers } from './stage2-slash-actions.js';
import { TimelinePlayer, applyTimelineOverridesToDom, computeStepDiffCues } from './timeline-engine.js';
import { renderTimelineBar } from './timeline-ui.js';
import { undoThis } from './note-screen-undo.js';
import { canTakeItems, holdersOf, isGroup, reveal, tellApartIfNeeded, whereItIs } from './note-screen-used.js';
import { ONLY_THE_NAME, ONLY_THE_NAMES, showUndoToast } from './uxin-capture-and-tabs.js';

/**
 * Goes to what was found, and closes the panel. A piece is shown in the note it was found through. An item that is not on
 * the screen is shown in the note that holds it. Any other note opens, and so does an item that no note holds.
 */
function goTo(ctx, id, foundIn = null) {
  const { local, ui, screen } = ctx;
  const node = local.nodes.find((n) => n.id === id);
  const isHere = () =>
    id !== local.activeContainerId &&
    [...(ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].some((el) => el.dataset.nodeId === id);
  const isItem = node?.role === 'element' || isGroup(node);
  const holder = foundIn ?? (isHere() ? null : isItem ? (holdersOf(local, id)[0]?.id ?? id) : id);
  if (holder && holder !== local.activeContainerId) ctx.openNote(holder);
  // A drawing has no box of its own, so its note opens.
  const isShown = holder !== id && node?.kind !== 'ink';
  if (isShown) reveal(ctx, holder ?? local.activeContainerId, id);
  if (isShown) Object.assign(local, { selectedNodeId: id, bringIntoView: id, returnTop: null });
  screen?.panels.close({ refocus: false });
  ctx.renderStage();
}

function renderGroupingsSection(ctx, groupings, activeGrouping, targetEl = ctx.ui.groupingsHost) {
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
        setStatus(`Saved the grouping "${grp.title}".`);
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
        setStatus('Added your comment to the grouping.');
      },
    },
  });
}

export function renderFocusSection(ctx) {
  const { doc, ui, local, renderStage } = ctx;
  if (ctx.onAreaChange) {
    const area = ctx.getTopic();
    local.focusFilter = {
      ...normalizeFocusFilter(local.focusFilter),
      topic: area && !isAllAreas(area) ? area : null,
    };
  }
  const groupings = listGroupingsFromState(local.nodes, local.placements);
  const activeGrouping = groupings.find((g) => g.id === local.activeGroupingId) || null;
  const groupingMemberIds = getGroupingMemberSet(activeGrouping?.id || null, local.placements);
  const scoped = scopeActiveContainer(ctx);
  const ribbonHost = ensureChildSlot(doc, ui.filterHost, 'tk-focus-ribbon-slot');
  const searchHost = ensureChildSlot(doc, ui.searchHost, 'tk-search-bar-slot');
  const groupingsHost = ensureChildSlot(doc, ui.groupingsHost, 'tk-groupings-bar-slot');
  renderFocusFilterRibbon({
    doc,
    targetEl: ribbonHost,
    evaluation: scoped.shown,
    topics: listAreas(local.nodes),
    allTags: local.tags,
    peekingAll: local.peekingAll,
    callbacks: {
      onChangeFilter: (next) => changeFilter(ctx, next),
      onClearFilter: () => clearFilter(ctx),
      onTogglePeekAll: () => {
        local.peekingAll = !local.peekingAll;
        renderStage();
      },
    },
  });

  const searchEval = evaluateClientSearch({
    nodes: local.nodes,
    placements: local.placements,
    edges: local.edges,
    params: local.searchParams || { q: local.searchQuery || '' },
    focusEvaluation: scoped.evaluation,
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
      isCut: () => Boolean(local.isCut?.nodes),
      onJumpToNode: (id, holderId) => goTo(ctx, id, holderId),
      tellApart: (node) => tellApartIfNeeded(local, node) || whereItIs(local, node.id),
    },
  });

  renderGroupingsSection(ctx, groupings, activeGrouping, groupingsHost);
  return { ...scoped, placementsByParent: arranged(ctx, scoped) };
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
  setStatus(`Tidied up ${placementPatches.length} item${placementPatches.length === 1 ? '' : 's'}.`);
}

const ADDS = new Set(['create_element', 'create_container', 'tab_add']);
const NEEDS_ITEMS = new Set(
  'tab_tearoff set_layout set_chrome set_nesting set_span auto_layout toggle_calm'.split(' '),
);

export async function runSlash(ctx, cmd) {
  try {
    // Some commands add to the open note, and some arrange what is in it.
    const open = ctx.local.nodes.find((n) => n.id === ctx.local.activeContainerId);
    const type = cmd?.action?.type;
    if (!canHoldItems(open) && ADDS.has(type) && !canTakeItems(ctx, open)) {
      return void ctx.setStatus?.("This can't hold other items.");
    }
    if (!canHoldItems(open) && NEEDS_ITEMS.has(type)) {
      return void ctx.setStatus?.('Nothing is inside this note yet, so there is nothing to arrange.');
    }
    await executeSlashCommand(cmd, createSlashHandlers(ctx, applyAutoLayout));
  } catch (err) {
    ctx.setStatus?.(`Slash command failed: ${err.message}`);
  }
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
        await ctx.asStep(async () => {
          for (const c of diffCues) await api(`${coreBase()}/timeline-cues`, { method: 'POST', body: c });
        });
        await loadStage();
        setStatus(`Recorded step ${nextStep + 1}.`);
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

export async function handleDropCapture(ctx, plan) {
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
  const names = plan.filter(({ nodePayload: { content_json: held } }) => held?.filename && !held.src).length;
  for (const id of createdIds) ctx.local?.newItems?.add(id);
  await loadStage();
  showUndoToast({
    doc,
    hostEl,
    message: names > 0 ? (names > 1 ? ONLY_THE_NAMES : ONLY_THE_NAME) : `Captured ${createdIds.length} item(s).`,
    onUndo: undoThis(ctx),
    durationMs: names > 0 ? 30_000 : 6000,
  });
}

export function makeTreeCallbacks(ctx, nodesById, activeNode) {
  const { local, api, coreBase, setStatus, loadStage, renderStage, renderInspector } = ctx;
  const toggleSet = (set, key) => {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    renderStage();
  };
  ctx.selectItem = (id) => {
    local.selectedNodeId = id;
    renderInspector(nodesById, activeNode);
    leaveNew(ctx, id);
  };
  const selectAndInspect = (id, { open = true } = {}) => {
    const node = nodesById.get(id);
    if (node?._virtual || ctx.inkController?.getState().drawMode) return;
    // A group is part of the note it is in, so pressing it selects it as any item does.
    const opens = node?.role === 'container' && (open || !isGroup(node));
    if (opens && id !== local.activeContainerId) return void ctx.openNote(id);
    ctx.selectItem(id);
  };
  return {
    renderFields: (node) => renderFieldRow(ctx, node),
    nameFields: (node, values, how) => nameFields(ctx, node, values, how),
    onSelect: (id) => selectAndInspect(id, { open: false }),
    // A map inside a note shows closed, so one press selects it and a second one opens it.
    onPick: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.selectItem(id);
    },
    countIn: (id) => itemsIn(ctx, id).length,
    onOpen: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.openNote(id);
    },
    onJumpToNode: (id) => selectAndInspect(id),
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
    onEditTitle: (...title) => ctx.saveTitle(...title),
    renderTable: (node, data, how) => renderNoteTable(ctx, node, data, how),
    // Only the user can keep a copy, so an assistant's window does not offer it.
    onFreezeSnapshot:
      ctx.userApi?.() &&
      (async ({ rootNodeId: mapId, placement }) => {
        await ctx.userApi()(`${coreBase()}/snapshots`, {
          method: 'POST',
          body: {
            freeze: true,
            root_node_id: mapId,
            placement_id: placement.id,
            expected_placement_rev: placement.rev,
          },
        });
        await loadStage();
        setStatus('The map in this note will stay as it is now.');
      }),
    onSeekTimestamp: (ms) => local.player?.seek(ms),
    onFilterByTag: (tag) => ctx.onFilterByTag?.(tag),
    getFocusFilter: () => local.focusFilter,
    onDropCapture: (plan) => ctx.asStep(() => handleDropCapture(ctx, plan)),
    onTearOffTab: async (plan) => {
      if (String(plan.placementId || '').startsWith('virtual-root-')) return;
      await ctx.asStep(() =>
        api(`${coreBase()}/placements/${encodeURIComponent(plan.placementId)}`, {
          method: 'PATCH',
          body: { expected_rev: plan.expectedRev, patch: plan.placementPatch },
        }),
      );
      await loadStage();
      setStatus('The tab is now beside the others.');
    },
    onDropCardToTab: async (plan) => {
      const body = plan.newPlacementPayload;
      await ctx.asStep(() => api(`${coreBase()}/placements`, { method: 'POST', body }));
      await loadStage();
      setStatus('Added it as a tab.');
    },
  };
}

export { buildMaps };
