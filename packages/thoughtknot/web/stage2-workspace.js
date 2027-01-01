// Stage 2 Core Workspace surface for /api/core/:zone/* (#3115 Slices 4-5).
import { focusKept, isTitlesOnly, keepView } from './all-notes.js';
import { showsOwnInk } from './container-render-views.js';
import { renderContainerTree } from './container-renderer.js';
import {
  applyFocusFilterVisuals,
  bindPeekAllKeyboard,
  isFocusFilterActive,
  normalizeFocusFilter,
} from './focus-filter.js';
import { fetchInkForTarget, renderWorkspaceInk, updateNodeBlocks } from './ink-anywhere.js';
import { createSlashPalette } from './slash-commands.js';
import {
  createStage2LocalState,
  isStage2UnavailableError,
  renderStage2Unavailable,
  setStage2ChromeHidden,
} from './stage2-fallback.js';
import { buildScopedMaps, sayIfNotOpen, syncRootForTopicAndFocus } from './stage2-slash-actions.js';
import { privateClosed } from './note-research-private.js';
import { ALL_AREAS } from './research-scope.js';
import { unsavedIn } from './unsaved-words.js';
import { clearFilter, listAreas } from './stage2-scope.js';
import { acceptDrops, arrive, backTo, canHoldItems, openNote, renderNothingHere, saveTitle } from './note-page.js';
import { capture } from './note-files.js';
import { renderDetails } from './note-details.js';
import { createNoteScreen, renderNoteScreen } from './note-screen.js';
import { arriveAtSpot } from './note-link.js';
import { drawInNotes } from './note-embed.js';
import { holdField } from './note-fields.js';
import { wayToOthers } from './other-records.js';
import { layoutsNow, shutIn } from './note-screen-mini.js';
import { showSizes } from './note-screen-space.js';
import { isTyping } from './note-screen-edit.js';
import { glide } from './note-screen-glide.js';
import { drawMinimap, holdView, showOrder, viewNow } from './note-screen-canvas.js';
import { lineChanged, openLine } from './note-screen-line-panel.js';
import { linesOfChosen, showLinks } from './note-screen-lines.js';
import { bindInk, drawAllPictures, hiddenInk, looseLinks, waitsForPen } from './note-screen-ink.js';
import { endLine, keepPenFor, stopDrawing } from './note-pen-off.js';
import { readPlacesAgain } from './note-embed-places.js';
import { readEverything } from './note-load.js';
import { createSaveState, isOffline } from './save-state.js';
import { placeItemBar } from './note-screen-item.js';
import { catchUp } from './note-screen-keep.js';
import { mk } from './note-screen-menus.js';
import { beginDrawn, endDrawn, onlyMoved, takeMoved } from './note-moved.js';
import { drawThese } from './note-screen-pictures.js';
import { sayNotOpened, showNoNote, vaultChange } from './note-vault-change.js';
import { createDoors } from './note-screen-undo.js';
import { afterChoosing, afterItems, showTimeline } from './note-timeline.js';
import { buildMaps, makeTreeCallbacks, renderFocusSection, runSlash } from './stage2-workspace-actions.js';
import { buildQuickLookSummary, computeBreadcrumbTrail, createQuickLookController } from './uxin-nav-and-preview.js';
import {
  buildUpdateDefaultPatch,
  createCalmModeOverride,
  renderViewOverrideBar,
  resolveEffectiveView,
} from './view-overrides.js';
import { say } from './stage2-workspace-words.js';

function renderInspectorPanel(ctx, nodesById, activeNode) {
  if (!ctx.inspectorEl || ctx.screen.host.isPanelTaken?.()) return;
  const saveTags = async (at, opts) => {
    await ctx.asStep(() => ctx.api(`${ctx.coreBase()}/nodes/${at}`, opts));
    await ctx.loadStage();
  };
  const node = nodesById.get(ctx.local.selectedNodeId) || (activeNode?._virtual ? null : activeNode) || null;
  renderDetails(ctx, ctx.inspectorEl, node, {
    onFilterByTag: (tag) => ctx.onFilterByTag(tag),
    onAddTag: (id, tag) => saveTags(`${encodeURIComponent(id)}/tags`, { method: 'POST', body: { tags: [tag] } }),
    onRemoveTag: (id, tag) =>
      saveTags(`${encodeURIComponent(id)}/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' }),
  });
}

/** The bars with no note in them, for an empty vault and until the first notes arrive. */
function renderEmptyScreen(ctx) {
  const activeNode = { id: ALL_AREAS, title: say('notes'), _virtual: true };
  renderNoteScreen(ctx, ctx.screen, { activeNode, trail: [], eff: resolveEffectiveView(activeNode, null) });
}

/** What goes by where the items are, once all of them are there or went somewhere else. */
function afterPlaces(ctx) {
  showSizes(ctx);
  // Lines can need room before the start as well, so the view is held after them.
  showLinks(ctx);
  holdView(ctx);
  showOrder(ctx);
  drawMinimap(ctx);
  afterItems(ctx);
  placeItemBar(ctx, ctx.screen);
  arrive(ctx);
  arriveAtSpot(ctx);
  glide(ctx);
  focusKept(ctx);
  ctx.lookForMotion?.();
}

/** Draws the open note. `moved` is what moved on it when nothing else changed, and then its items stay (#3942). */
function renderStage(ctx, moved = null) {
  const { doc, hostEl, ui, local, api, coreBase, setStatus, getStepInSetting } = ctx;
  // What is not drawn now is not drawn by a move either.
  const was = local.drawn;
  local.drawn = null;
  if (isTyping(ctx) || waitsForPen(ctx)) return;
  const stays = Boolean(moved) && was?.note === local.activeContainerId;
  if (!stays) ctx.readsItself = false;
  setStage2ChromeHidden(ui, false);
  ctx.quickLook?.hide();
  holdField(ctx);
  local.renderer?.cancel();
  const { nodesById, placementsByParent, shown } = renderFocusSection(ctx);
  const activeNode = nodesById.get(local.activeContainerId) || nodesById.get(local.rootNodeId);
  if (!activeNode) {
    renderEmptyScreen(ctx);
    return showNoNote(ctx, mk(doc, 'p', 'muted', say('none')));
  }
  const trail = computeBreadcrumbTrail(
    local.rootNodeId,
    activeNode.id,
    [...[...placementsByParent.values()].flat(), ...wayToOthers(nodesById)],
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
        if (activeNode._virtual) return void setStatus(say('openFirst'));
        await api(`${coreBase()}/view-overrides`, { method: 'POST', body: payload });
        await loadStage(ctx);
        setStatus(say('savedView', { name: payload.name }));
      },
      onUpdateDefault: (patch) => saveDefaultView(ctx, activeNode, patch),
    },
  });
  const eff = resolveEffectiveView(activeNode, local.activeOverride);
  const childPlacements = placementsByParent.get(activeNode.id) || [];
  const edges = looseLinks(local);
  keepPenFor(ctx, activeNode, eff);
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
    hiddenInk: inkSummary.preservedHiddenCount + hiddenInk(local, activeNode.id, childPlacements, eff.layout_mode),
    onNavigate: (id) => ctx.openNote(id, { back: true }),
    onEditTitle: (...title) => void ctx.saveTitle(...title),
    onClearFilter: () => clearFilter(ctx),
    onKeepView: () => void saveDefaultView(ctx, activeNode, buildUpdateDefaultPatch(activeNode, local.activeOverride)),
  });
  showTimeline(ctx, activeNode, canHoldItems(activeNode));
  local.viewWas = viewNow(ctx);
  if (stays) {
    drawThese(ctx, moved.pictures);
    takeMoved(ctx, was, moved);
    afterPlaces(ctx);
    Object.assign(local, { viewWas: null, drawn: was });
    return renderInspectorPanel(ctx, nodesById, activeNode);
  }
  const drawn = beginDrawn(ctx, ctx.lists ?? [], { note: activeNode.id });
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
    overridesByContainer: layoutsNow(ctx, activeNode, nodesById),
    activeTabByContainer: local.activeTabByContainer,
    collapsedIds: shutIn(ctx, activeNode, eff, {
      nodesById,
      placementsByParent,
      isFiltered: shown.canClear && shown.active,
    }),
    unrolledMirrorPaths: local.unrolledMirrorPaths,
    steppedInIds: local.steppedInIds,
    stepInOnDoubleClick: Boolean(getStepInSetting()),
    searchQuery: local.searchQuery,
    isTitles: ctx.show?.how !== 'slides' && isTitlesOnly(local),
    callbacks: {
      ...makeTreeCallbacks(ctx, nodesById, activeNode),
      // Long containers are drawn in several steps, so mark the items once they are all there.
      onDone: () => {
        // Only a calendar that is drawn right after it turns to what is looked for.
        local.lookFor.clear();
        renderNothingHere(ctx, {
          activeNode,
          shown,
          isEmpty: !(placementsByParent.get(activeNode.id) || []).some((p) => !p.deleted_at),
          onClearFilter: () => clearFilter(ctx),
        });
        applyFocusFilterVisuals({ hostEl, treeHost: ui.treeHost, evaluation: shown, peekingAll: local.peekingAll });
        drawInNotes(ctx);
        drawAllPictures(ctx, eff.layout_mode);
        afterPlaces(ctx);
        endDrawn(ctx, drawn);
      },
    },
  });
  local.viewWas = null;
  renderInspectorPanel(ctx, nodesById, activeNode);
}

async function saveDefaultView(ctx, node, patch) {
  await ctx.api(`${ctx.coreBase()}/nodes/${encodeURIComponent(node.id)}`, {
    method: 'PATCH',
    body: { expected_rev: node.rev, patch },
  });
  ctx.local.activeOverride = null;
  await loadStage(ctx);
  ctx.setStatus(say('opensThisWay', { name: node.title || say('thisNote') }));
}

function areaNameOf(ctx) {
  const topic = normalizeFocusFilter(ctx.local.focusFilter).topic;
  return topic ? listAreas(ctx.local.nodes).find((a) => a.id === topic)?.label || '' : '';
}

/** Reads everything and draws it. After a change that only moves things, `moved` leaves the items where they are. */
async function loadStage(ctx, { moved = false } = {}) {
  const { local, setStatus } = ctx;
  // Until all of it is drawn, also by another one that is ready sooner.
  if (!moved) local.drawn = null;
  const turn = (ctx.asked = (ctx.asked ?? 0) + 1);
  const base = ctx.coreBase();
  // One that was asked for later has shown newer notes already, or the user has gone to the other vault.
  const isLate = () => turn < ctx.shown || base !== ctx.coreBase();
  try {
    const all = await readEverything(ctx);
    Object.assign(all, await readPlacesAgain(ctx));
    if (isLate()) return;
    ctx.shown = turn;
    const only = moved ? onlyMoved(ctx, all) : null;
    ctx.lists = Object.keys(all);
    Object.assign(local, all);
    syncRootForTopicAndFocus(local, typeof ctx.getTopic === 'function' ? ctx.getTopic() : '');
    renderStage(ctx, only);
    sayIfNotOpen(ctx);
    void catchUp(ctx);
  } catch (err) {
    if (isLate()) return;
    // The sign says so, and the notes that were read before are still here.
    if (isOffline(err) && local.nodes.length > 0) return;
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
    } else if (local.nodes.length === 0) return sayNotOpened(ctx, err, () => void loadStage(ctx));
    setStatus(say('notOpened', { reason: err.message }));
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
  const findUser = host.userApi || (() => api);
  // Anything small will do, to see whether there is an answer.
  const ping = () => (findUser() ?? api)(`/api/core/${encodeURIComponent(getZone())}/tags?limit=1`);
  const saving = host.saving ?? createSaveState({ ping });
  const listened = saving.listen(api);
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
    saving,
    ...createDoors({ api: listened, userApi: () => saving.listen(findUser()), getZone, saving }),
    checkUrl: host.checkUrl || (() => ''),
    onChecked: host.onChecked || (async () => {}),
    inkController: null,
    slashPalette: null,
    quickLook: null,
    loadStage: (how) => loadStage(ctx, { moved: how?.moved === true }),
    renderStage: () => renderStage(ctx),
    renderInspector: (nodesById, activeNode) => {
      renderInspectorPanel(ctx, nodesById, activeNode);
      linesOfChosen(ctx);
      placeItemBar(ctx, ctx.screen);
      afterChoosing(ctx);
    },
    openNote: (id, { back = false } = {}) => (endLine(ctx), openNote(ctx, id, back)),
    backTo: () => backTo(ctx),
    saveTitle: (...title) => saveTitle(ctx, ...title),
    toggleDraw: () => (ctx.inkController.toggleDrawMode(), renderStage(ctx)),
    onFilterByTag: (tag) => (
      (local.focusFilter = {
        ...normalizeFocusFilter(local.focusFilter),
        tags: [...new Set([...normalizeFocusFilter(local.focusFilter).tags, tag])],
      }),
      renderStage(ctx)
    ),
    setOverride: (next) =>
      local.activeContainerId
        ? (endLine(ctx), keepView(local, next), (local.activeOverride = next), renderStage(ctx))
        : undefined,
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
      const { activeContainerId: id, activeOverride: now, beforeCalm: was } = local;
      if (eff.calmMode) return ctx.setOverride(was?.id === id ? was.now : null);
      local.beforeCalm = { id, now };
      ctx.setOverride(createCalmModeOverride(id));
    },
  };
  ctx.screen = createNoteScreen(ctx, hostEl, host);
  ctx.lines = { open: (key, anchor) => openLine(ctx, key, anchor), changed: () => lineChanged(ctx) };
  bindInk(ctx);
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
  acceptDrops(ctx, (plan, more) => capture(ctx, plan, undefined, more));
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
    ...vaultChange(ctx, () => renderEmptyScreen(ctx)),
    /** Opens a note, and with `at` goes to that spot in it. `from` is the screen it was opened from: its name, and `run`. */
    focusContainer(id, at = null, from = null) {
      Object.assign(local, { cameFrom: from && { ...from, id: String(id) }, steps: from ? [] : local.steps });
      Object.assign(local, { pendingFocusContainerId: id ? String(id) : null, wantSpot: at });
      return loadStage(ctx);
    },
    /** The notes were left, so the next time they open there is no screen to go back to. */
    forgetWay: () => void (local.cameFrom = null),
    render: () => renderStage(ctx),
    inner: () => ctx,
    privateClosed: () => privateClosed(ctx),
    /** For a vault that was just locked: its key must not stay in memory. */
    forgetKey: (zone) => ctx.kept.forget(zone),
    /** A long note is drawn in several steps. */
    isDrawn: () => !local.renderer?._queue.length,
    setDetails: (open) => ctx.setDetails(open),
    setFocusFilter: (f) => void (local.focusFilter = f),
    setSearchQuery: (q) => (void (local.searchQuery = q), renderStage(ctx)),
    toggleInkDrawMode: (force) => [ctx.inkController.toggleDrawMode(force), renderStage(ctx)][0],
    stopDrawing: () => stopDrawing(ctx),
    api: ctx.api,
    unsavedIn: (base, part) => unsavedIn(local, base, part),
    getRootNodeId: () => local.rootNodeId,
    getActiveContainerId: () => local.activeContainerId,
    getNodes: () => local.nodes,
    getPlacements: () => local.placements,
    loadTargetInk: (id, space = null) => fetchInkForTarget(api, ctx.coreBase(), id, space),
    updateNodeBlocks: (nodeId, body) => updateNodeBlocks(api, ctx.coreBase(), nodeId, body),
  };
}
