// Stage 2 Core Workspace surface for /api/core/:zone/* (#3115 Slices 4-5).
import { isTitlesOnly, keepView } from './all-notes.js';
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
import { noteOpen } from './app-screens.js';
import { ALL_AREAS } from './research-scope.js';
import { unsavedIn } from './unsaved-words.js';
import { clearFilter, listAreas } from './stage2-scope.js';
import { acceptDrops, canHoldItems, openNote, renderNothingHere, saveTitle } from './note-page.js';
import { backTo } from './note-steps.js';
import { bindSideBar, createSideBar, drawSideBar } from './side-bar.js';
import { beginAt } from './start-page.js';
import { capture } from './note-files.js';
import { renderInspectorPanel } from './note-details.js';
import { createNoteScreen, renderNoteScreen } from './note-screen.js';
import { drawInNotes, renderRowsAs } from './note-embed.js';
import { holdField } from './note-fields.js';
import { wayToOthers } from './other-records.js';
import { layoutsNow, shutIn } from './note-screen-mini.js';
import { isTyping } from './note-screen-edit.js';
import { viewNow } from './note-screen-canvas.js';
import { lineChanged, openLine } from './note-screen-line-panel.js';
import { linesOfChosen } from './note-screen-lines.js';
import { bindInk, drawAllPictures, hiddenInk, looseLinks, waitsForPen } from './note-screen-ink.js';
import { endLine, keepPenFor, stopDrawing } from './note-pen-off.js';
import { readPlacesAgain } from './note-embed-places.js';
import { readEverything } from './note-load.js';
import { createSaveState, isOffline } from './save-state.js';
import { placeItemBar } from './note-screen-item.js';
import { catchUp } from './note-screen-keep.js';
import { mk } from './note-screen-menus.js';
import { afterPlaces, drawMoved } from './note-after-places.js';
import { beginDrawn, endDrawn, onlyMoved } from './note-moved.js';
import { sayNotOpened, showNoNote, vaultChange } from './note-vault-change.js';
import { setOptions } from './note-options.js';
import { holdOthers } from './note-views-held.js';
import { drawLeftOut } from './note-left-out.js';
import { canHaveViews, calcHere, shownNote } from './note-views.js';
import { clearCalcState, renderCalcView } from './note-calc.js';
import { watchTables } from './data-table-model.js';
import { followLinks } from './note-link.js';
import { afterDrops } from './note-screen-hold.js';
import { createDoors } from './note-screen-undo.js';
import { afterChoosing, showTimeline } from './note-timeline.js';
import { buildMaps, makeTreeCallbacks, renderFocusSection, runSlash } from './stage2-workspace-actions.js';
import { buildQuickLookSummary, computeBreadcrumbTrail, createQuickLookController } from './uxin-nav-and-preview.js';
import { createCalmModeOverride, resolveEffectiveView } from './view-overrides.js';
import { say } from './stage2-workspace-words.js';

/** The bars with no note in them, for an empty vault and until the first notes arrive. */
function renderEmptyScreen(ctx) {
  const activeNode = { id: ALL_AREAS, title: say('notes'), _virtual: true };
  renderNoteScreen(ctx, ctx.screen, { activeNode, trail: [], eff: resolveEffectiveView(activeNode, null) });
  drawSideBar(ctx);
}

function afterStageTreeDone(ctx, { activeNode, shown, placementsByParent, eff, drawn }) {
  const { hostEl, ui, local } = ctx;
  local.lookFor.clear();
  const isEmpty = !(placementsByParent.get(activeNode.id) || []).some((p) => !p.deleted_at);
  renderNothingHere(ctx, { activeNode, shown, isEmpty, onClearFilter: () => clearFilter(ctx) });
  applyFocusFilterVisuals({ hostEl, treeHost: ui.treeHost, evaluation: shown, peekingAll: local.peekingAll });
  for (const fn of [drawInNotes, drawLeftOut]) fn(ctx);
  drawAllPictures(ctx, eff.layout_mode);
  afterPlaces(ctx);
  if (calcHere(local, activeNode.id))
    void renderCalcView(ctx, activeNode, ui.treeHost.querySelector?.('.tk-container-body') || ui.treeHost);
  endDrawn(ctx, drawn);
}

/** Draws the open note. `moved` is what moved on it when nothing else changed, and then its items stay (#3942). */
function renderStage(ctx, moved = null) {
  const { doc, ui, local, getStepInSetting } = ctx;
  // What is not drawn now is not drawn by a move either.
  const was = local.drawn;
  local.drawn = null;
  if (isTyping(ctx) || waitsForPen(ctx)) return;
  const stays = Boolean(moved) && was?.note === local.activeContainerId;
  if (!stays) {
    ctx.readsItself = false;
    setStage2ChromeHidden(ui, false);
  }
  ctx.quickLook?.hide();
  // A field that stays on the screen still saves when the user leaves it.
  if (!stays || !was.frame.contains(doc.activeElement)) holdField(ctx);
  local.renderer?.cancel();
  if (stays) return drawMoved(ctx, was, moved);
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
  const eff = resolveEffectiveView(shownNote(ctx, activeNode), local.activeOverride);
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
  });
  drawSideBar(ctx);
  showTimeline(ctx, activeNode, canHoldItems(activeNode));
  local.viewWas = viewNow(ctx);
  const showDetails = () => renderInspectorPanel(ctx, nodesById, activeNode);
  const drawn = beginDrawn(ctx, ctx.lists ?? [], { note: activeNode.id, showDetails });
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
      onDone: () => afterStageTreeDone(ctx, { activeNode, shown, placementsByParent, eff, drawn }),
    },
  });
  local.viewWas = null;
  showDetails();
}

function areaNameOf(ctx) {
  const topic = normalizeFocusFilter(ctx.local.focusFilter).topic;
  return topic ? listAreas(ctx.local.nodes).find((a) => a.id === topic)?.label || '' : '';
}

/** Reads everything and draws it. After a change that only moves things, `moved` leaves the items where they are. */
async function loadStage(ctx, { moved = false } = {}) {
  const { local, setStatus } = ctx;
  // Until all of it is drawn, also by another one that is ready sooner.
  if (!moved) {
    local.drawn = null;
    clearCalcState(local);
  }
  const turn = (ctx.asked = (ctx.asked ?? 0) + 1);
  const base = ctx.coreBase();
  // One that was asked for later has shown newer notes already, or the user has gone to the other vault.
  const isLate = () => turn < ctx.shown || base !== ctx.coreBase();
  try {
    const all = await readEverything(ctx);
    Object.assign(all, await readPlacesAgain(ctx));
    if (isLate()) return;
    ctx.shown = turn;
    holdOthers(ctx, all);
    const only = moved ? onlyMoved(ctx, all) : null;
    ctx.lists = Object.keys(all);
    Object.assign(local, all);
    beginAt(ctx);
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
      local.drawn = null;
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
  hostEl: frameEl,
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
  if (host.isFinanceLeftOut !== undefined) local.isFinanceLeftOut = host.isFinanceLeftOut;
  const ui = {};
  const { main: hostEl, parts } = createSideBar(doc, frameEl);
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
    startsWith: host.startsWith,
    onChecked: host.onChecked || (async () => {}),
    ...{ inkController: null, slashPalette: null, quickLook: null },
    loadStage: (how) => loadStage(ctx, { moved: how?.moved === true }),
    renderStage: () => renderStage(ctx),
    renderInspector: (nodesById, activeNode) => {
      renderInspectorPanel(ctx, nodesById, activeNode);
      linesOfChosen(ctx);
      placeItemBar(ctx, ctx.screen);
      afterChoosing(ctx);
    },
    openNote: (id, { back = false, zoomed, at } = {}) => (
      endLine(ctx),
      afterDrops(ctx, () => {
        // The spot to go to in it, which a draw of the note before it would take.
        if (at !== undefined) local.wantSpot = at;
        openNote(ctx, id, back, zoomed);
      })
    ),
    backTo: (trail) => backTo(ctx, trail),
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
    /** Changes how the open note looks. What nobody can keep, such as all topics together, only shows that way for now. */
    changeLook: (patch) => {
      const { activeContainerId: id } = local;
      if (ctx.userApi() && canHaveViews(ctx, id)) return setOptions(ctx, id, () => patch);
      const { layout, ...rest } = patch;
      return ctx.applyTemporaryOverride({ ...rest, ...(layout ? { layout_mode: layout } : {}) });
    },
    toggleCalmMode: () => {
      const eff = resolveEffectiveView(shownNote(ctx, noteOpen(local)), local.activeOverride);
      const { activeContainerId: id, activeOverride: now, beforeCalm: was } = local;
      if (eff.calmMode) return ctx.setOverride(was?.id === id ? was.now : null);
      local.beforeCalm = { id, now };
      ctx.setOverride(createCalmModeOverride(id));
    },
  };
  bindSideBar(ctx, parts);
  ctx.screen = createNoteScreen(ctx, hostEl, host);
  // What draws the notes can't import this, because a place in the words draws notes too.
  ctx.drawRowsAs = (node, as) => renderRowsAs(ctx, node, as);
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
  followLinks(ctx);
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
  // An address of a note that was pasted in words shows the name that the note has now.
  const markdown = globalThis.window?.__TK_MARKDOWN__;
  if (markdown) markdown.titleOfNote = (id) => local.nodes.find((n) => n.id === id && !n.deleted_at)?.title || null;
  return {
    load: () => loadStage(ctx),
    /** Something was changed in another window, on another device or by an assistant. `by` is the browser it came from. */
    changedElsewhere: watchTables(ctx),
    ...vaultChange(ctx, () => renderEmptyScreen(ctx)),
    /** Opens a note, and with `at` goes to that spot in it. `from` is the screen it was opened from: its name, and `run`. */
    focusContainer(id, at = null, from = null) {
      const go = () => {
        Object.assign(local, { cameFrom: from && { ...from, id: String(id) }, steps: from ? [] : local.steps });
        Object.assign(local, { pendingFocusContainerId: id ? String(id) : null, wantSpot: at });
        return loadStage(ctx);
      };
      return local.drops > 0 ? new Promise((done) => afterDrops(ctx, () => done(go()))) : go();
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
