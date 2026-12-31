// What is inside the Layout, Options, More and item panels of the note screen (#3352).

import { embedRows } from './note-embed-menu.js';
import { layoutName, renderLayoutPicker } from './layout-picker.js';
import { allMiniRows, miniRows } from './note-screen-mini.js';
import { copyRow } from './note-copy.js';
import { openExport } from './note-export.js';
import { remindRow } from './note-remind.js';
import { sizeRow } from './note-screen-size.js';
import { slideRow } from './note-slide-choices.js';
import { magnetRow } from './note-screen-map.js';
import { spaceRow } from './note-screen-space.js';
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
import { reviewRow } from './note-review.js';
import { renderUndoRows, undoThis } from './note-screen-undo.js';
import { usedRow } from './note-screen-used.js';
import { openTimeline } from './note-timeline.js';
import { themeRow } from './note-theme-panel.js';
import { wayRows } from './note-way.js';
import { isAllAreas } from './research-scope.js';
import { createThing } from './note-screen-add.js';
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

export { layoutName };

export function renderLayoutPanel(ctx, body, { eff, activeNode, run }) {
  const { doc, local } = ctx;
  const inside = new Set(
    local.placements.filter((p) => p.parent_id === activeNode.id && !p.deleted_at).map((p) => p.child_id),
  );
  const more = renderLayoutPicker(ctx, body, {
    mode: eff.layout_mode,
    nodes: local.nodes.filter((node) => inside.has(node.id)),
    choose: (mode) => pickLayout(ctx, mode),
  });
  more.textContent = '';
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
          run: () => ctx.applyTemporaryOverride({ [field]: value }),
        }),
      );
    }
    body.appendChild(seg);
  };
  group('Borders', 'chrome', [
    ['unbounded', 'None'],
    ['whisper', 'Light'],
    ['boxed', 'Boxed'],
  ]);
  group('Notes inside', 'nesting_style', [
    ['indented', 'Indented'],
    ['flush', 'Full width'],
  ]);
  body.appendChild(
    menuRow(doc, {
      key: 'look-calm',
      label: 'Calm view',
      hint: 'just the words',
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
    message: `Archived "${node.title || 'Untitled'}".`,
    onUndo: undoThis(ctx),
  });
}

function historyRows(ctx, body, { node, target, run }) {
  const { doc } = ctx;
  const row = (key, label, fn, hint = null) =>
    body.appendChild(menuRow(doc, { key: `${target}-${key}`, label, hint, run: () => run(fn) }));
  const canBeUser = Boolean(ctx.userApi());
  historyRow(ctx, body, { key: `${target}-history`, node });
  if (canBeUser) row('earlier', 'Go back to the version before', () => actOn(ctx, target, 'revert_revision'));
  if (node.lifecycle_status !== 'archived') row('archive', 'Archive', () => archive(ctx, target, node));
  if (node.persistence === 'ephemeral') {
    if (canBeUser) row('keep', 'Keep this', () => actOn(ctx, target, 'promote_surface'), 'it is temporary');
    row('close', 'Close this', () => actOn(ctx, target, 'close_surface'), 'kept for 30 days');
  }
}

export function renderMoreTop(ctx, body, view) {
  const { doc, local } = ctx;
  const { run, activeNode, nav, commands } = view;
  body.textContent = '';
  const toggle = (key, label, checked, fn, hint = null) =>
    body.appendChild(menuRow(doc, { key, label, hint, checked, run: fn }));
  renderUndoRows(ctx, body, run);
  reviewRow(ctx, body);
  historyRow(ctx, body, { key: 'more-history' });
  toggle('more-details', 'Details', local.detailsOpen, () => run(() => ctx.setDetails(!local.detailsOpen)));
  whereRow(ctx, body);
  if (!activeNode._virtual && canHoldItems(activeNode)) {
    const isOpen = Boolean(local.timelineOpen && ctx.timeline?.data);
    const hint = ctx.timeline?.data ? null : 'change how items look over time';
    toggle('more-timeline', 'Timeline', isOpen, () => run(() => openTimeline(ctx, !isOpen)), hint);
  }
  const ink = local.inkVisibility;
  toggle('more-ink-all', 'Show all drawings', ink.globalVisible, () => {
    ink.globalVisible = !ink.globalVisible;
    ctx.renderStage();
  });
  const here = ink.containerVisible[activeNode.id] !== false;
  const unseen = view.hiddenInk > 0 ? `${view.hiddenInk} hidden for now` : null;
  const flip = () => {
    ink.containerVisible[activeNode.id] = !here;
    ctx.renderStage();
  };
  toggle('more-ink-here', 'Show drawings in this note', here, flip, unseen);

  const isCanvas = ctx.screen.lastView?.eff.layout_mode === 'spatial';
  const zoom = mk(doc, 'div', 'tk-nm-seg');
  zoom.setAttribute('role', 'group');
  zoom.setAttribute('aria-label', 'Zoom');
  for (const [key, label, name] of [
    ['zoomOut', '−', 'Zoom out'],
    ['zoomPct', nav?.buttons.zoomPct.textContent, 'Zoom options'],
    ['zoomIn', '+', 'Zoom in'],
    ['fit', 'Fit', isCanvas ? 'See all of it' : 'Fit everything'],
    ['fullscreen', '⤢', 'Full screen'],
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
  body.append(menuHeading(doc, 'Zoom'), zoom);

  if (!isAllAreas(activeNode.id)) {
    body.appendChild(menuHeading(doc, 'This note'));
    if (ctx.canEditWords(activeNode)) {
      const write = () => run(() => ctx.editWords(activeNode.id));
      body.appendChild(menuRow(doc, { key: 'note-edit', label: 'Edit the words', run: write }));
    }
    spaceRow(ctx, body, { note: activeNode, key: 'note-space', button: ctx.screen.moreButton });
    magnetRow(ctx, body, { note: activeNode, key: 'note-magnets' });
    wayRows(ctx, body, { note: activeNode, key: 'note-way' });
    allMiniRows(ctx, body, { note: activeNode, run });
    reasonRow(ctx, body, { node: activeNode, key: 'note-reason' });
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
          label: 'Freeze a copy',
          hint: 'as it is now',
          run: () => run(() => actOn(ctx, 'note', 'freeze_snapshot')),
        }),
      );
    }
    copyRow(ctx, body);
    if (ctx.userApi() && view.layoutMode === 'table' && local.shownTable?.note.id === activeNode.id) {
      const open = () => openExport(ctx, ctx.screen.moreButton());
      const label = 'Save the table as a file';
      body.appendChild(menuRow(doc, { key: 'more-export', label, hint: 'CSV', run: open }));
    }
    const { place, placedIn } = view;
    const places = place ? [place] : [];
    moveRows(ctx, body, { nodes: [activeNode], places, from: placedIn?.id, target: 'note', run });
    groupRow(ctx, body, { node: activeNode, target: 'note', run });
    historyRows(ctx, body, { node: activeNode, target: 'note', run });
    removeRows(ctx, body, { node: activeNode, place, from: placedIn, target: 'note', run });
  }
  body.appendChild(menuHeading(doc, 'Everything else'));
  body.appendChild(
    menuRow(doc, { key: 'more-to-do', label: 'Still to do', hint: 'in all notes', run: () => ctx.openToDos() }),
  );
  body.appendChild(menuRow(doc, { key: 'more-loose', label: 'Not in any note', run: () => ctx.openList('loose') }));
  body.appendChild(menuRow(doc, { key: 'more-bin', label: 'Bin', run: () => ctx.openList('bin') }));
  body.appendChild(menuRow(doc, { key: 'more-commands', label: 'Commands', hint: '/', run: () => run(commands) }));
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
      menuRow(doc, { key: 'item-check', label: 'Checked', checked, run: () => run(() => toggleOne(ctx, node)) }),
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
        label: 'Move this tab beside the others',
        run: () => run(() => actOn(ctx, 'item', 'tab_tearoff')),
      }),
    );
  }
  if (pick) {
    const hint = 'then press others';
    body.appendChild(menuRow(doc, { key: 'item-pick', label: 'Select', hint, run: () => run(pick) }));
  }
  reasonRow(ctx, body, { node, key: 'item-reason' });
  const remarks = commentsRow(ctx, node, 'item-comments');
  if (remarks) body.appendChild(menuRow(doc, remarks));
  marksRow(ctx, body, node, 'item-marks');
  shapeRow(ctx, body, { node, as: 'card', key: 'item-shape', run });
  remindRow(ctx, body, { node, key: 'item-remind', run });
  if (!node._virtual) body.appendChild(usedRow(ctx, node, 'item-used'));
  linkRow(ctx, body, { node, key: 'item-link', run });
  const inNote = place?.parent_id || ctx.local.activeContainerId;
  // It is a line of the words, so moving or deleting it here would do that to the original.
  if (!inWords) {
    const el = ctx.ui.treeHost.querySelector?.('.is-selected');
    hillRows(ctx, body, { el, node, from: inNote, run });
    linkRows(ctx, body, { el, node, from: inNote, run });
    treeRows(ctx, body, { el, node, from: inNote, run, create: createThing });
    moveRows(ctx, body, { nodes: [node], places: place ? [place] : [], from: inNote, target: 'item', run });
    groupRow(ctx, body, { node, target: 'item', run });
    historyRows(ctx, body, { node, target: 'item', run });
    removeRows(ctx, body, { node, place, from, target: 'item', run });
  }
}
