// Stage 2 Workspace actions: auto-layout, slash commands, timeline wiring, drop-to-capture & tab tear-off (#3115 Slices 4-5).

import { isTitlesOnly, keepFocus, toggleInAll } from './all-notes.js';
import { ensureChildSlot, normalizeFocusFilter, renderFocusFilterRibbon } from './focus-filter.js';
import { tidyMap } from './note-screen-map-tidy.js';
import { nameFields } from './note-fields-data.js';
import { isDated, renderDates } from './note-dates.js';
import { renderCompare } from './note-compare.js';
import { isMeasured, renderMeasures } from './note-measures.js';
import { isLinked, renderLinks } from './note-links.js';
import { drawTile } from './note-overview.js';
import { treeOf } from './side-bar-tree.js';
import { renderTree } from './note-tree.js';
import { renderPivot } from './note-pivot.js';
import { arranged, itemsIn, leaveNew, optionsOf } from './note-options.js';
import { renderFieldRow } from './note-fields.js';
import { renderDataTable } from './data-table.js';
import { DATA_VIEWS } from './data-table-views.js';
import { optionsHome, shownNote } from './note-views.js';
import { resolveEffectiveView } from './view-overrides.js';
import { renderRowOf } from './data-table-note.js';
import { renderNoteTable } from './note-table.js';
import { isScreen } from './app-screens.js';
import { canHoldItems } from './note-page.js';
import { isAllAreas } from './research-scope.js';
import { getGroupingMemberSet, listGroupingsFromState, renderResearchGroupingsBar } from './research-groupings-ui.js';
import { evaluateClientSearch, normalizeSearchParams, renderSearchFilterBar } from './search-filter-ui.js';
import { executeSlashCommand } from './slash-commands.js';
import { buildMaps, changeFilter, clearFilter, listAreas, scopeActiveContainer } from './stage2-scope.js';
import { createSlashHandlers, whereToAdd } from './stage2-slash-actions.js';
import { capture, fileUrl } from './note-files.js';
import { canTakeItems, isGroup, noteAround, reveal, tellApartIfNeeded, whereItIs } from './note-screen-used.js';
import { wordsFor } from './words.js';

const say = wordsFor('workspaceActions', {
  madeGrouping: 'Created research grouping "{name}".',
  savedGrouping: 'Saved the grouping "{name}".',
  comment: 'Added your comment to the grouping.',
  cantHold: "This can't hold other items.",
  nothingInside: 'Nothing is inside this note yet, so there is nothing to arrange.',
  failed: 'Slash command failed: {reason}',
  tabBeside: 'The tab is now beside the others.',
  tabAdded: 'Added it as a tab.',
});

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
  const holder = foundIn ?? (isHere() ? null : isItem ? (noteAround(local, id)?.id ?? id) : id);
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
        setStatus(say('madeGrouping', { name: payload.title }));
      },
      onSaveGrouping: async (grp) => {
        await api(`${coreBase()}/groupings/${encodeURIComponent(grp.id)}/save`, {
          method: 'POST',
          body: { expected_rev: grp.rev },
        });
        await loadStage();
        setStatus(say('savedGrouping', { name: grp.title }));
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
        setStatus(say('comment'));
      },
    },
  });
}

const TYPING_MS = 300;

/** The search over all notes. A letter draws only this again, because what it finds is not part of the open note. */
function renderSearch(ctx, targetEl, about) {
  const { doc, local, ui, renderStage } = ctx;
  const evaluation = evaluateClientSearch({
    nodes: local.nodes,
    placements: local.placements,
    edges: local.edges,
    params: local.searchParams || { q: local.searchQuery || '' },
    focusEvaluation: about.scoped.evaluation,
    groupingMemberIds: about.groupingMemberIds,
  });
  renderSearchFilterBar({
    doc,
    targetEl,
    params: evaluation.params,
    evaluation,
    activeGrouping: about.activeGrouping,
    callbacks: {
      onChangeParams: (next) => {
        local.searchParams = normalizeSearchParams(next);
        local.searchQuery = local.searchParams.q;
        renderSearch(ctx, targetEl, about);
        clearTimeout(local.searchTimer);
        // Each tab says how many matches it has, once the typing stops.
        if (!ui.treeHost?.querySelector?.('.layout-tabs')) return;
        local.searchTimer = setTimeout(renderStage, TYPING_MS);
      },
      isCut: () => Boolean(local.isCut?.nodes),
      onJumpToNode: (id, holderId) => goTo(ctx, id, holderId),
      tellApart: (node) => tellApartIfNeeded(local, node) || whereItIs(local, node.id),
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

  renderSearch(ctx, searchHost, { scoped, activeGrouping, groupingMemberIds });
  renderGroupingsSection(ctx, groupings, activeGrouping, groupingsHost);
  return { ...scoped, placementsByParent: arranged(ctx, scoped) };
}

const ADDS = new Set(['create_element', 'create_container', 'tab_add']);
const NEEDS_ITEMS = new Set(
  'tab_tearoff set_layout set_chrome set_nesting set_span auto_layout toggle_calm'.split(' '),
);

export async function runSlash(ctx, cmd) {
  try {
    // Some commands add to the open note, and some arrange what is in it.
    const openId = ctx.local.activeContainerId;
    // A list that is not stored is known by its id only.
    const open = ctx.local.nodes.find((n) => n.id === openId) ?? { id: openId };
    const type = cmd?.action?.type;
    const holdsNone = isScreen(openId) || (!canHoldItems(open) && !canTakeItems(ctx, open));
    if (ADDS.has(type) && holdsNone) {
      return void ctx.setStatus?.(say('cantHold'));
    }
    if (!canHoldItems(open) && NEEDS_ITEMS.has(type)) {
      return void ctx.setStatus?.(say('nothingInside'));
    }
    await executeSlashCommand(cmd, createSlashHandlers(ctx, tidyMap));
  } catch (err) {
    ctx.setStatus?.(say('failed', { reason: err.message }));
  }
}

/** The layout that the open note shows with, also one that is only tried. */
const layoutNow = (ctx, node) => resolveEffectiveView(shownNote(ctx, node), ctx.local.activeOverride).layout_mode;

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
  // One press selects, and a double press or Enter opens. What goes somewhere, such as Jump, opens with one.
  const selectAndInspect = (id, { open = true } = {}) => {
    const node = nodesById.get(id);
    if (node?._virtual || ctx.inkController?.getState().drawMode) return;
    if (open && node?.role === 'container' && id !== local.activeContainerId) return void ctx.openNote(id);
    ctx.selectItem(id);
  };
  const callbacks = {
    renderFields: (node) => renderFieldRow(ctx, node),
    nameFields: (node, values, how) => nameFields(ctx, node, values, how),
    onSelect: (id) => selectAndInspect(id, { open: false }),
    // A map inside a note shows closed, so one press selects it and a second one opens it.
    onPick: (id) => {
      if (!ctx.inkController?.getState().drawMode) ctx.selectItem(id);
    },
    countIn: (id) => itemsIn(ctx, id).length,
    spaceIn: (id) => optionsOf(ctx, id).space,
    onOpen: (id, { isButton = false } = {}) => {
      // While several are picked, two quick presses pick one and let it go.
      if ((isButton || !local.picked) && !ctx.inkController?.getState().drawMode) ctx.openNote(id);
    },
    onJumpToNode: (id) => selectAndInspect(id),
    onSelectTab: (cid, tabId) => {
      local.activeTabByContainer.set(cid, tabId);
      renderStage();
    },
    onToggleCollapse: (p) => {
      keepFocus(ctx, `fold-${p.slice(p.lastIndexOf('/') + 1)}`);
      if (!isTitlesOnly(local)) return void toggleSet(local.collapsedIds, p);
      toggleInAll(local, p);
      renderStage();
    },
    onToggleMirror: (p) => toggleSet(local.unrolledMirrorPaths, p),
    onStepIn: (id) => {
      local.steppedInIds.add(id);
      renderStage();
    },
    onEditTitle: (...title) => ctx.saveTitle(...title),
    onTypeTitle: (id, from, words) => (words ? ctx.titleIsTyped(id, from, words) : ctx.titleIsLeft(id)),
    drawLayout: (node, data) => {
      if (data.mode === 'hierarchy') return renderTree(ctx, node, data, nodesById);
      if (isMeasured(data.mode)) return renderMeasures(ctx, node, data, nodesById);
      if (data.mode === 'compare') return renderCompare(ctx, node, data, nodesById);
      if (isLinked(data.mode)) return renderLinks(ctx, node, data, nodesById);
      if (data.mode === 'pivot') return renderPivot(ctx, node, data, nodesById);
      return isDated(data.mode) ? renderDates(ctx, node, data, nodesById) : null;
    },
    drawTile: (node) => drawTile(ctx, node, treeOf(ctx).kidsOf(node.id).length, callbacks),
    renderTable: (node, data, how) => renderNoteTable(ctx, node, data, how),
    renderData: (node, how) => {
      const isOpen = optionsHome(ctx, node.id) === local.activeContainerId;
      const as = isOpen ? layoutNow(ctx, nodesById.get(local.activeContainerId)) : null;
      return DATA_VIEWS.includes(as) ? ctx.drawRowsAs(node, as) : renderDataTable(ctx, node, how);
    },
    renderRowOf: (node) => renderRowOf(ctx, node),
    onSeekTimestamp: (ms) => ctx.timeline?.data && ctx.timeline.jump(ms),
    onFilterByTag: (tag) => ctx.onFilterByTag?.(tag),
    getFocusFilter: () => local.focusFilter,
    fileUrl: (node) => fileUrl(ctx, node),
    onDropCapture: (plan, more) => capture(ctx, plan, undefined, more),
    onTearOffTab: async (plan) => {
      if (String(plan.placementId || '').startsWith('virtual-root-')) return;
      await ctx.asStep(() =>
        api(`${coreBase()}/placements/${encodeURIComponent(plan.placementId)}`, {
          method: 'PATCH',
          body: { expected_rev: plan.expectedRev, patch: plan.placementPatch },
        }),
      );
      await loadStage();
      setStatus(say('tabBeside'));
    },
    onDropCardToTab: async (plan) => {
      const { parent_id: at, ...place } = plan.newPlacementPayload;
      const body = { ...place, parent_id: whereToAdd(local, at)?.id ?? at };
      await ctx.asStep(() => api(`${coreBase()}/placements`, { method: 'POST', body }));
      await loadStage();
      setStatus(say('tabAdded'));
    },
  };
  return callbacks;
}

export { buildMaps };
