// What is inside the Layout, Options, More and item panels of the note screen (#3352).

import { embedRows } from './note-embed-menu.js';
import { TABLE_LAYOUTS } from './layout-list.js';
import { layoutName, renderLayoutPicker } from './layout-picker.js';
import { allMiniRows, miniRows } from './note-screen-mini.js';
import { copyRow } from './note-copy.js';
import { dataExportRow, openExport } from './note-export.js';
import { replaceRow } from './note-files.js';
import { remindRow } from './note-remind.js';
import { sizeRow } from './note-screen-size.js';
import { slideRow } from './note-slide-choices.js';
import { magnetRow } from './note-screen-map.js';
import { spaceRow } from './note-screen-space.js';
import { fieldsRow } from './note-fields-shown.js';
import { canHoldItems } from './note-page.js';
import { toggleOne } from './note-screen-check.js';
import { reasonRow } from './note-reasons.js';
import { whereRow } from './note-reasons-view.js';
import { commentsRow } from './note-screen-comments.js';
import { groupRow } from './note-screen-group.js';
import { linkRow } from './note-link.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { marksRow } from './note-screen-highlights.js';
import { moveRows } from './note-screen-move.js';
import { shapeRow } from './note-screen-pictures.js';
import { removeRows } from './note-screen-remove.js';
import { historyRow } from './note-history.js';
import { researchRow } from './note-research.js';
import { reviewRow } from './note-review.js';
import { renderUndoRows, undoThis } from './note-screen-undo.js';
import { undoListRow } from './note-screen-undo-list.js';
import { usedRow } from './note-used-list.js';
import { openTimeline } from './note-timeline.js';
import { groundRow } from './note-ground.js';
import { themeRow } from './note-theme-panel.js';
import { wayRows } from './note-way.js';
import { isAllAreas } from './research-scope.js';
import { saveRow } from './save-this.js';
import { isOthers } from './other-records.js';
import { createThing } from './note-screen-add.js';
import { laneRows } from './note-lane-rows.js';
import { pickLayout } from './note-layout-keep.js';
import { canvasRows } from './note-screen-canvas.js';
import { boxRows, causeRows, funnelRows, matrixRows } from './note-boxes-panel.js';
import { overlapRows } from './note-overlap.js';
import { documentRows } from './note-document.js';
import { compareRows } from './note-compare.js';
import { hillRows, isMeasured, measureRows } from './note-measures.js';
import { isLinked, linkRows, linkWays } from './note-links.js';
import { treeRows, treeWays } from './note-tree.js';
import { createSlashHandlers } from './stage2-slash-actions.js';
import { linesSwitch } from './note-screen-line-panel.js';
import { tidyMap, tidyWays } from './note-screen-map-tidy.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { quoted } from './common-words.js';
import { placesShown, showsRows } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenPanels', {
  borders: 'Borders',
  none: 'None',
  light: 'Light',
  boxed: 'Boxed',
  notesInside: 'Notes inside',
  indented: 'Indented',
  fullWidth: 'Full width',
  calmView: 'Calm view',
  justWords: 'just the words',
  archived: 'Archived {name}.',
  goBackVersion: 'Go back to the version before',
  archive: 'Archive',
  keep: 'Keep this',
  temporary: 'it is temporary',
  close: 'Close this',
  keptDays: 'kept for 30 days',
  details: 'Details',
  changeHowItems: 'change how items look over time',
  timeline: 'Timeline',
  showAllDrawings: 'Show all drawings',
  hiddenNow: '{count} hidden for now',
  showDrawingsNote: 'Show drawings in this note',
  zoom: 'Zoom',
  zoomOut: 'Zoom out',
  zoomOptions: 'Zoom options',
  zoom2: 'Zoom in',
  fit: 'Fit',
  seeAll: 'See all of it',
  fitEverything: 'Fit everything',
  fullScreen: 'Full screen',
  note: 'This note',
  editWords: 'Edit the words',
  freezeCopy: 'Freeze a copy',
  now: 'as it is now',
  saveTableFile: 'Save the table as a file',
  everythingElse: 'Everything else',
  stillDo: 'Still to do',
  allNotes: 'in all notes',
  notAnyNote: 'Not in any note',
  bin: 'Bin',
  commands: 'Commands',
  checked: 'Checked',
  moveTabBeside: 'Move this tab beside the others',
  thenPressOthers: 'then press others',
  select: 'Select',
});

export { layoutName };

export function renderLayoutPanel(ctx, body, { eff, activeNode, run }) {
  const { doc, local } = ctx;
  const inside = new Set(placesShown(local, activeNode.id).map((p) => p.child_id));
  const more = renderLayoutPicker(ctx, body, {
    mode: eff.layout_mode,
    only: showsRows(ctx, activeNode) ? TABLE_LAYOUTS : null,
    nodes: local.nodes.filter((node) => inside.has(node.id)),
    choose: (mode) => pickLayout(ctx, mode),
  });
  more.textContent = '';
  // What a table shows is chosen above its rows.
  if (showsRows(ctx, activeNode)) return;
  if (eff.layout_mode === 'hierarchy') treeWays(ctx, more, activeNode);
  if (isMeasured(eff.layout_mode)) measureRows(ctx, more, activeNode, eff.layout_mode);
  if (eff.layout_mode === 'compare') compareRows(ctx, more, activeNode);
  if (isLinked(eff.layout_mode)) linkWays(ctx, more, activeNode, eff.layout_mode);
  if (eff.layout_mode === 'boxes') boxRows(ctx, more, activeNode);
  if (eff.layout_mode === 'matrix') matrixRows(ctx, more, activeNode);
  if (eff.layout_mode === 'pyramid') funnelRows(ctx, more, activeNode);
  if (eff.layout_mode === 'fishbone') causeRows(ctx, more, activeNode);
  if (eff.layout_mode === 'overlap') overlapRows(ctx, more, activeNode);
  if (eff.layout_mode === 'document') documentRows(ctx, more, activeNode);
  if (eff.layout_mode === 'spatial') {
    canvasRows(ctx, more, activeNode);
    linesSwitch(ctx, more, activeNode);
  }
  // Only what shows as a canvas has places to tidy up.
  if (eff.layout_mode !== 'spatial' || !ctx.userApi()) return;
  const { title, ways } = tidyWays(ctx, activeNode.id);
  more.appendChild(menuHeading(doc, title));
  for (const { kind, label, hint } of ways) {
    more.appendChild(menuRow(doc, { key: `tidy-${kind}`, label, hint, run: () => run(() => tidyMap(ctx, kind)) }));
  }
}

export function renderLookSection(ctx, body, { eff }) {
  const { doc } = ctx;
  body.textContent = '';
  themeRow(ctx, body);
  groundRow(ctx, body);
  const group = (title, field, options) => {
    body.appendChild(menuHeading(doc, title));
    const seg = mk(doc, 'div', 'tk-nm-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', title);
    for (const [value, label] of options) {
      seg.appendChild(
        menuRow(doc, {
          key: `look-${value}`,
          label,
          checked: eff[field] === value,
          run: () => void ctx.changeLook({ [field]: value }),
        }),
      );
    }
    body.appendChild(seg);
  };
  group(say('borders'), 'chrome', [
    ['unbounded', say('none')],
    ['whisper', say('light')],
    ['boxed', say('boxed')],
  ]);
  group(say('notesInside'), 'nesting_style', [
    ['indented', say('indented')],
    ['flush', say('fullWidth')],
  ]);
  body.appendChild(
    menuRow(doc, {
      key: 'look-calm',
      label: say('calmView'),
      hint: say('justWords'),
      checked: Boolean(eff.calmMode),
      run: () => ctx.toggleCalmMode(),
    }),
  );
}

/** Commands that act on one item take the selected one, or the open note when `target` is the note itself. */
function actOn(ctx, target, type, action = {}) {
  const { local } = ctx;
  const before = local.selectedNodeId;
  if (target === 'note') local.selectedNodeId = null;
  const done = createSlashHandlers(ctx, tidyMap)[type](action);
  if (target === 'note') local.selectedNodeId = before;
  return done;
}

async function archive(ctx, target, node) {
  const { doc, hostEl } = ctx;
  await actOn(ctx, target, 'set_lifecycle', { lifecycle_status: 'archived' });
  showUndoToast({
    doc,
    hostEl,
    message: say('archived', { name: quoted(node) }),
    onUndo: undoThis(ctx),
  });
}

function historyRows(ctx, body, { node, target, run }) {
  const { doc } = ctx;
  const row = (key, label, fn, hint = null) =>
    body.appendChild(menuRow(doc, { key: `${target}-${key}`, label, hint, run: () => run(fn) }));
  const canBeUser = Boolean(ctx.userApi());
  replaceRow(ctx, body, { node, key: `${target}-replace-file`, run });
  historyRow(ctx, body, { key: `${target}-history`, node });
  if (canBeUser) row('earlier', say('goBackVersion'), () => actOn(ctx, target, 'revert_revision'));
  if (node.lifecycle_status !== 'archived') row('archive', say('archive'), () => archive(ctx, target, node));
  if (node.persistence === 'ephemeral') {
    if (canBeUser) row('keep', say('keep'), () => actOn(ctx, target, 'promote_surface'), say('temporary'));
    row('close', say('close'), () => actOn(ctx, target, 'close_surface'), say('keptDays'));
  }
}

export function renderMoreTop(ctx, body, view) {
  const { doc, local } = ctx;
  ctx.screen.isMoreOld = false;
  const { run, activeNode, nav, commands } = view;
  body.textContent = '';
  const toggle = (key, label, checked, fn, hint = null) =>
    body.appendChild(menuRow(doc, { key, label, hint, checked, run: fn }));
  renderUndoRows(ctx, body, run);
  undoListRow(ctx, body);
  reviewRow(ctx, body);
  historyRow(ctx, body, { key: 'more-history' });
  toggle('more-details', say('details'), local.detailsOpen, () => run(() => ctx.setDetails(!local.detailsOpen)));
  fieldsRow(ctx, body, activeNode);
  whereRow(ctx, body);
  if (!activeNode._virtual && canHoldItems(activeNode)) {
    const isOpen = Boolean(local.timelineOpen && ctx.timeline?.data);
    const hint = ctx.timeline?.data ? null : say('changeHowItems');
    toggle('more-timeline', say('timeline'), isOpen, () => run(() => openTimeline(ctx, !isOpen)), hint);
  }
  const ink = local.inkVisibility;
  toggle('more-ink-all', say('showAllDrawings'), ink.globalVisible, () => {
    ink.globalVisible = !ink.globalVisible;
    ctx.renderStage();
  });
  const here = ink.containerVisible[activeNode.id] !== false;
  const unseen = view.hiddenInk > 0 ? say('hiddenNow', { count: view.hiddenInk }) : null;
  const flip = () => {
    ink.containerVisible[activeNode.id] = !here;
    ctx.renderStage();
  };
  toggle('more-ink-here', say('showDrawingsNote'), here, flip, unseen);

  const isCanvas = ctx.screen.lastView?.eff.layout_mode === 'spatial';
  const zoom = mk(doc, 'div', 'tk-nm-seg');
  zoom.setAttribute('role', 'group');
  zoom.setAttribute('aria-label', say('zoom'));
  for (const [key, label, name] of [
    ['zoomOut', '−', say('zoomOut')],
    ['zoomPct', nav?.buttons.zoomPct.textContent, say('zoomOptions')],
    ['zoomIn', '+', say('zoom2')],
    ['fit', say('fit'), isCanvas ? say('seeAll') : say('fitEverything')],
    ['fullscreen', '⤢', say('fullScreen')],
  ]) {
    const press = () =>
      key === 'zoomPct'
        ? ctx.screen.panels.open('zoom', ctx.screen.moreButton())
        : nav?.buttons[key].onclick?.({ stopPropagation() {} });
    // Full screen closes this menu, so the next Escape leaves full screen.
    const b = menuRow(doc, { key: `more-${key}`, label, run: () => (key === 'fullscreen' ? run(press) : press()) });
    b.setAttribute('aria-label', name);
    zoom.appendChild(b);
  }
  body.append(menuHeading(doc, say('zoom')), zoom);

  if (!isAllAreas(activeNode.id) && !isOthers(activeNode.id)) {
    body.appendChild(menuHeading(doc, say('note')));
    if (ctx.canEditWords(activeNode)) {
      const write = () => run(() => ctx.editWords(activeNode.id));
      body.appendChild(menuRow(doc, { key: 'note-edit', label: say('editWords'), run: write }));
    }
    spaceRow(ctx, body, { note: activeNode, key: 'note-space', button: ctx.screen.moreButton });
    magnetRow(ctx, body, { note: activeNode, key: 'note-magnets' });
    wayRows(ctx, body, { note: activeNode, key: 'note-way' });
    allMiniRows(ctx, body, { note: activeNode, run });
    reasonRow(ctx, body, { node: activeNode, key: 'note-reason' });
    researchRow(ctx, body, activeNode);
    const remarks = commentsRow(ctx, activeNode, 'note-comments');
    if (remarks) body.appendChild(menuRow(doc, remarks));
    marksRow(ctx, body, activeNode, 'note-marks');
    shapeRow(ctx, body, { node: activeNode, as: 'page', key: 'note-shape', layoutMode: view.layoutMode, run });
    remindRow(ctx, body, { node: activeNode, key: 'note-remind', run });
    if (!activeNode._virtual) body.appendChild(usedRow(ctx, activeNode, 'note-used'));
    linkRow(ctx, body, { node: activeNode, key: 'note-link', run });
    // Only the user can keep a copy, so an assistant's window does not offer it.
    if (ctx.userApi()) {
      body.appendChild(
        menuRow(doc, {
          key: 'more-freeze',
          label: say('freezeCopy'),
          hint: say('now'),
          run: () => run(() => actOn(ctx, 'note', 'freeze_snapshot')),
        }),
      );
    }
    copyRow(ctx, body);
    dataExportRow(ctx, body, { node: activeNode, key: 'more-export', button: ctx.screen.moreButton });
    if (ctx.userApi() && view.layoutMode === 'table' && local.shownTable?.note.id === activeNode.id) {
      const open = () => openExport(ctx, ctx.screen.moreButton());
      const label = say('saveTableFile');
      body.appendChild(menuRow(doc, { key: 'more-export', label, hint: 'CSV', run: open }));
    }
    const { place, placedIn } = view;
    const places = place ? [place] : [];
    moveRows(ctx, body, { nodes: [activeNode], places, from: placedIn?.id, target: 'note', run });
    groupRow(ctx, body, { node: activeNode, target: 'note', run });
    historyRows(ctx, body, { node: activeNode, target: 'note', run });
    removeRows(ctx, body, { node: activeNode, place, from: placedIn, target: 'note', run });
  }
  body.appendChild(menuHeading(doc, say('everythingElse')));
  body.appendChild(
    menuRow(doc, { key: 'more-to-do', label: say('stillDo'), hint: say('allNotes'), run: () => ctx.openToDos() }),
  );
  body.appendChild(menuRow(doc, { key: 'more-loose', label: say('notAnyNote'), run: () => ctx.openList('loose') }));
  body.appendChild(menuRow(doc, { key: 'more-bin', label: say('bin'), run: () => ctx.openList('bin') }));
  body.appendChild(menuRow(doc, { key: 'more-commands', label: say('commands'), hint: '/', run: () => run(commands) }));
}

export function renderItemPanel(
  ctx,
  body,
  { node, placement, place = placement, from = null, pick = null, eff, run, inWords = false },
) {
  const { doc } = ctx;
  body.textContent = '';
  if (inWords) embedRows(ctx, body, { el: ctx.ui.treeHost.querySelector?.('.is-selected'), node, run });
  // A note that holds others has its own tick box once it is open.
  if (node.role !== 'container' && node.kind !== 'ink' && ctx.userApi()) {
    const checked = node.trust_status === 'official';
    body.appendChild(
      menuRow(doc, { key: 'item-check', label: say('checked'), checked, run: () => run(() => toggleOne(ctx, node)) }),
    );
  }
  if (!inWords) {
    sizeRow(ctx, body, 'item');
    miniRows(ctx, body, { el: ctx.ui.treeHost.querySelector?.('.is-selected'), key: 'item', run });
  }
  const button = () => ctx.ui.itemBar.querySelector('[aria-expanded="true"]');
  if (node.role === 'container') spaceRow(ctx, body, { note: node, key: 'item-space', button });
  magnetRow(ctx, body, { note: node, key: 'item-magnets' });
  wayRows(ctx, body, { note: node, key: 'item-way' });
  slideRow(ctx, body, { node, from: place?.parent_id, button });
  if (placement && eff.layout_mode === 'tabs') {
    body.appendChild(
      menuRow(doc, {
        key: 'item-tab',
        label: say('moveTabBeside'),
        run: () => run(() => actOn(ctx, 'item', 'tab_tearoff')),
      }),
    );
  }
  const others = { label: say('select'), hint: say('thenPressOthers'), run: () => run(pick) };
  if (pick) body.append(menuRow(doc, { key: 'item-pick', ...others }));
  reasonRow(ctx, body, { node, key: 'item-reason' });
  const remarks = commentsRow(ctx, node, 'item-comments');
  if (remarks) body.appendChild(menuRow(doc, remarks));
  marksRow(ctx, body, node, 'item-marks');
  shapeRow(ctx, body, { node, as: 'card', key: 'item-shape', run });
  remindRow(ctx, body, { node, key: 'item-remind', run });
  if (!node._virtual) body.appendChild(usedRow(ctx, node, 'item-used'));
  saveRow(ctx, body, { node, from: ctx.local.activeContainerId });
  linkRow(ctx, body, { node, key: 'item-link', run });
  // A frozen place saves what it shows.
  const kept = inWords ? ctx.ui.treeHost.querySelector?.('.is-selected')?.parentElement?.dataset.embedKept : null;
  dataExportRow(ctx, body, { node, key: 'item-export', button, kept });
  const inNote = place?.parent_id || ctx.local.activeContainerId;
  // It is a line of the words, so moving or deleting it here would do that to the original.
  if (!inWords) {
    const el = ctx.ui.treeHost.querySelector?.('.is-selected');
    hillRows(ctx, body, { el, node, from: inNote, run });
    linkRows(ctx, body, { el, node, from: inNote, run });
    treeRows(ctx, body, { el, node, from: inNote, run, create: createThing });
    laneRows(ctx, body, { el, node, from: inNote, run });
    moveRows(ctx, body, { nodes: [node], places: place ? [place] : [], from: inNote, target: 'item', run });
    groupRow(ctx, body, { node, target: 'item', run });
    historyRows(ctx, body, { node, target: 'item', run });
    removeRows(ctx, body, { node, place, from, target: 'item', run });
  }
}
