// The note screen: one toolbar, a bar for the selected item, and a bottom bar on a phone (#3352).
// Every control of the old stacked bars lives in one of the panels here.

import { helpWords } from './app-help.js';
import { openPalette } from './app-palette.js';
import { buildOptions, fillOptions } from './note-options-panel.js';
import { everythingButton } from './less-on-screen.js';
import { hintNoteKeys, offerNoteActions } from './note-screen-actions.js';
import { createThing, renderAddPanel } from './note-screen-add.js';
import { openList } from './note-screen-bin.js';
import { backTo, canHoldItems } from './note-page.js';
import { bindSizer } from './note-screen-sizer.js';
import { miniRows } from './note-screen-mini.js';
import { createFind, findButton } from './note-screen-find.js';
import { followItem, placeItemBar } from './note-screen-item.js';
import { commentPin } from './note-screen-comments.js';
import { openToDos } from './note-screen-to-do.js';
import { bindWork } from './note-screen-bind.js';
import { renderCheckBox } from './note-screen-check.js';
import {
  barButton,
  createPanels,
  editTitle,
  keepFocus,
  menuHeading,
  menuRow,
  mk,
  panelButton,
} from './note-screen-menus.js';
import { layoutName, renderLayoutPanel, renderLookSection, renderMoreTop } from './note-screen-panels.js';
import { renderSubline } from './note-screen-subline.js';
import { bindUndoKeys } from './note-screen-undo.js';
import { createPresenting, presentButton } from './note-show.js';
import { bindTimeline } from './note-timeline.js';
import { canTakeItems, placesOf, warnShared } from './note-screen-used.js';
import { createZoom } from './note-screen-zoom.js';
import { bindZoom } from './note-screen-zoom-moves.js';
import { bindPens, drawPenBar } from './note-pens.js';
import { styleRow } from './note-theme-panel.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Builds the fixed parts of the screen once. The bars are drawn again on every change. */
export function createNoteScreen(ctx, hostEl, host = {}) {
  const { doc, ui, local } = ctx;
  hostEl.textContent = '';
  hostEl.classList?.add('tk-note-screen');
  const add = (key, cls, parent = hostEl) => {
    ui[key] = mk(doc, 'div', cls);
    parent.appendChild(ui[key]);
    return ui[key];
  };
  ui.inkSvg = doc.createElementNS(SVG_NS, 'svg');
  ui.inkSvg.setAttribute('class', 'tk-ink-overlay');
  ui.inkSvg.setAttribute('viewBox', '0 0 1 1');
  ui.inkSvg.setAttribute('preserveAspectRatio', 'none');
  add('toolbar', 'tk-stage2-bar tk-note-bar').setAttribute('role', 'toolbar');
  ui.toolbar.setAttribute('aria-label', 'Note');
  add('subline', 'tk-note-sub');
  add('scroll', 'tk-note-scroll').tabIndex = -1;
  // When the screen opens in a window, the note gets the focus and not the first small button.
  ui.scroll.setAttribute('autofocus', '');
  add('stageBody', 'tk-stage2-body', ui.scroll);
  add('treeHost', 'tk-tree-host', ui.stageBody);
  bindWork(ctx);
  ui.stageBody.appendChild(ui.inkSvg);
  add('timelineHost', 'tk-timeline-host').hidden = true;
  ui.scroll.addEventListener?.('scroll', () => followItem(ctx), { passive: true });
  doc.defaultView?.addEventListener?.('resize', () => followItem(ctx));
  add('itemBar', 'tk-note-item');
  bindSizer(ctx);
  // For the menu of several items, which that module needs itself.
  ctx.miniRows = (...given) => miniRows(ctx, ...given);
  ctx.styleRow = (...given) => styleRow(ctx, ...given);
  add('minimapHost', 'tk-minimap-host');
  add('zoomHost', 'tk-note-zoom');
  add('floats', 'tk-note-floats');
  add('findBar', 'tk-find');
  add('penBar', 'tk-pen-bar').setAttribute('role', 'toolbar');
  ui.penBar.setAttribute('aria-label', 'Pens');
  add('phoneBar', 'tk-note-phone').setAttribute('role', 'toolbar');
  ui.phoneBar.setAttribute('aria-label', 'Tools');

  // Messages also show here, because the line at the foot of the app can be behind this screen.
  const tell = ctx.setStatus;
  ctx.setStatus = (message) => {
    tell?.(message);
    showUndoToast({ doc, hostEl, message });
  };

  // A panel is filled again when it opens, because it may have been left on a list inside it, such as notes to choose.
  const screen = { run: null, host, lastView: null, fill: {} };
  // These two also when they close, because the actions of the app press the rows in them.
  const onChange = (key, closed) => {
    if (key || ['item', 'more'].includes(closed)) screen.fill[key ?? closed]?.();
    hintNoteKeys(ctx);
    ctx.show?.resume();
  };
  const panels = createPanels({ doc, hostEl, onChange });
  const body = {
    layout: panels.add('layout', 'Layout'),
    options: panels.add('options', 'Options'),
    more: panels.add('more', 'More'),
    add: panels.add('add', 'Add'),
    search: panels.add('search', 'Search all notes'),
    item: panels.add('item', 'This item'),
    menu: panels.add('menu', 'Menu'),
    check: panels.add('check', 'Check'),
    remove: panels.add('remove', 'Delete'),
    bin: panels.add('bin', 'Bin'),
    loose: panels.add('loose', 'Not in any note'),
    'to-do': panels.add('to-do', 'Still to do'),
    changes: panels.add('changes', 'Recent changes'),
    pick: panels.add('pick', 'Changed since'),
    used: panels.add('used', 'Where it is used'),
    comments: panels.add('comments', 'Comments'),
    marks: panels.add('marks', 'Highlights and drawings'),
    'add-field': panels.add('add-field', 'Add a field'),
    field: panels.add('field', 'Field'),
    size: panels.add('size', 'Size'),
    space: panels.add('space', 'Spacing'),
    style: panels.add('style', 'Style'),
    theme: panels.add('theme', 'Theme'),
    pen: panels.add('pen', 'Pen'),
    ink: panels.add('ink', 'Style of the line'),
    zoom: panels.add('zoom', 'Zoom'),
    column: panels.add('column', 'Column'),
    total: panels.add('total', 'Total'),
    set: panels.add('set', 'Set a field'),
    formula: panels.add('formula', 'Formula'),
    export: panels.add('export', 'Save the table'),
    timeline: panels.add('timeline', 'Timeline settings'),
    present: panels.add('present', 'Present'),
    slides: panels.add('slides', 'On slides'),
    copy: panels.add('copy', 'Print or save a copy'),
  };
  buildOptions(ctx, body.options, add);
  add('searchHost', 'tk-focus-host', body.search);
  add('phoneMore', 'tk-nm-part tk-only-phone', body.more);
  add('moreTop', 'tk-nm-part', body.more);
  body.more.appendChild(menuHeading(doc, 'Research groupings'));
  add('groupingsHost', 'tk-focus-host', body.more);
  add('hostMenu', 'tk-nm-part tk-only-wide', body.more);

  /** Closes the open panel, unless it `stays`, then does the job. A failure is shown in words. */
  const run = async (fn, { stays = false } = {}) => {
    if (!stays) panels.close();
    try {
      await ctx.asStep(fn);
    } catch (err) {
      ctx.setStatus?.(`That did not work: ${err.message}`);
    }
  };
  // On a phone the toolbar has no More button, so its panels open from Tools.
  const moreButton = () => {
    const find = (bar, key) => bar.querySelector?.(`[data-k="${key}"]`);
    const wide = find(ui.toolbar, 'more');
    return wide?.offsetParent ? wide : find(ui.phoneBar, 'p-more') || wide;
  };
  const canHoldHere = () => [canHoldItems, (n) => canTakeItems(ctx, n)].some((can) => can(screen.lastView?.activeNode));
  Object.assign(screen, { panels, body, run, moreButton, canHoldHere });
  screen.zoom = createZoom(ctx, screen);
  // The one on show, because a phone has its own.
  const finders = () => [...(hostEl.querySelectorAll?.('[data-k="search"], [data-k="p-search"]') ?? [])];
  screen.findButton = () => finders().find((b) => b.offsetParent) ?? finders()[0] ?? null;
  screen.showFinding = () => {
    for (const b of finders())
      if (b.dataset.k === 'search') b.setAttribute('aria-pressed', String(screen.find.isOpen()));
  };
  screen.find = createFind(ctx, screen);
  ui.nav = screen.zoom.nav;
  bindZoom(ctx, screen.zoom);
  ctx.drawItemBar = () => placeItemBar(ctx, screen);
  ctx.openList = (key) => openList(ctx, screen, key);
  ctx.openToDos = () => openToDos(ctx, screen);
  ctx.setDetails = (open) => {
    local.detailsOpen = Boolean(open);
    host.onToggleDetails?.(local.detailsOpen);
    if (screen.lastView) ctx.renderStage();
  };
  bindUndoKeys(ctx);
  bindTimeline(ctx);
  createPresenting(ctx, screen, add);
  ctx.followItem = () => followItem(ctx);
  bindPens(ctx, screen);
  offerNoteActions(ctx);
  ctx.addThing = (...thing) => createThing(ctx, ...thing);
  ctx.closeDetails = () => ctx.setDetails(false);
  return screen;
}

/** Full screen sits on top of everything, so leave it before going anywhere else. */
function leaving(ctx, go) {
  const button = ctx.ui.nav?.buttons.fullscreen;
  if (button?.getAttribute('aria-pressed') === 'true') button.onclick({ stopPropagation() {} });
  return go();
}

function renderTitle(ctx, view) {
  const { doc } = ctx;
  const { activeNode, onEditTitle } = view;
  const title = mk(doc, 'h2', 'tk-note-title', activeNode.title || 'Untitled');
  title.dataset.k = 'title';
  if (activeNode._virtual) return title;
  title.setAttribute('role', 'textbox');
  title.setAttribute('aria-label', 'Title');
  // Another note is open now, so the warning is given again when the user comes back.
  if (ctx.local.warnedAbout !== activeNode.id) ctx.local.warnedAbout = null;
  title.onfocus = () => warnShared(ctx, activeNode);
  editTitle(title, activeNode.title || 'Untitled', (next, was = activeNode.title ?? '') =>
    onEditTitle(activeNode.id, next, was),
  );
  return title;
}

function renderTopBar(ctx, screen, view) {
  const { doc, ui } = ctx;
  const { trail, eff, onNavigate } = view;
  const { host } = screen;
  ui.toolbar.textContent = '';
  const up = backTo(ctx, trail);
  if (up) {
    const label = `Back to ${up.title}`;
    ui.toolbar.appendChild(barButton(doc, { key: 'back', label, iconName: 'back', run: () => onNavigate(up.id) }));
  }
  const where = mk(doc, 'div', 'tk-note-where');
  ui.breadcrumbHost = mk(doc, 'nav', 'tk-note-path');
  ui.breadcrumbHost.setAttribute('aria-label', 'Where this note is');
  for (const crumb of trail.slice(0, -1)) {
    const b = mk(doc, 'button', 'tk-crumb', crumb.title);
    b.type = 'button';
    b.dataset.k = `crumb-${crumb.id}`;
    b.onclick = () => onNavigate(crumb.id);
    ui.breadcrumbHost.append(b, mk(doc, 'span', 'tk-crumb-sep', '/'));
  }
  where.append(ui.breadcrumbHost, renderTitle(ctx, view));
  if (!view.activeNode._virtual) where.append(renderCheckBox(ctx, screen, view.activeNode));
  const pin = commentPin(ctx, view.activeNode.id);
  if (pin) where.append(pin);
  const right = mk(doc, 'div', 'tk-note-tools');
  const holds = canHoldItems(view.activeNode);
  const forItems = [
    panelButton(screen, doc, 'layout', 'layout', {
      label: `Layout: ${layoutName(eff.layout_mode)}`,
      text: layoutName(eff.layout_mode),
      iconName: 'layout',
    }),
    panelButton(screen, doc, 'options', 'options', { label: 'Options', text: 'Options', iconName: 'options' }),
    presentButton(ctx, screen),
  ];
  right.append(
    ...(holds ? forItems : []),
    panelButton(screen, doc, 'more', 'more', { label: 'More', iconName: 'more' }),
    everythingButton(doc, 'everything'),
    ...(screen.canHoldHere()
      ? [panelButton(screen, doc, 'add', 'add', { label: 'Add', text: 'Add', iconName: 'add', cls: 'is-main' })]
      : []),
  );
  ui.toolbar.append(where, right);
  if (host.onClose) {
    ui.toolbar.appendChild(
      barButton(doc, {
        key: 'close',
        label: 'Close',
        iconName: 'close',
        cls: 'tk-nb-close',
        run: () => leaving(ctx, host.onClose),
      }),
    );
  }
}

function renderFloats(ctx, screen) {
  const { doc, ui } = ctx;
  const drawing = Boolean(ctx.inkController?.getState().drawMode);
  // One of the two is open at a time.
  if (drawing) screen.find.close({ refocus: false });
  const pen = {
    label: drawing ? 'Stop drawing' : 'Draw',
    iconName: 'pen',
    pressed: drawing,
    run: () => ctx.toggleDraw(undefined, { picks: true }),
  };
  ui.floats.textContent = '';
  ui.floats.append(
    barButton(doc, { key: 'pen', cls: 'tk-nb-round', ...pen }),
    findButton(ctx, screen, { key: 'search', cls: 'tk-nb-round' }),
  );
  drawPenBar(ctx);
  ui.phoneBar.textContent = '';
  ui.phoneBar.append(
    ...(screen.host.menu
      ? [panelButton(screen, doc, 'p-menu', 'menu', { label: 'Menu', text: 'Menu', iconName: 'menu' })]
      : []),
    barButton(doc, { key: 'p-pen', text: drawing ? 'Stop' : 'Draw', ...pen }),
    ...(screen.canHoldHere()
      ? [panelButton(screen, doc, 'p-add', 'add', { label: 'Add', text: 'Add', iconName: 'add', cls: 'is-main' })]
      : []),
    barButton(doc, {
      key: 'p-search',
      label: 'Search',
      text: 'Search',
      iconName: 'search',
      run: () => openPalette() || screen.find.toggle(),
    }),
    panelButton(screen, doc, 'p-more', 'more', { label: 'Tools', text: 'Tools', iconName: 'tools' }),
    everythingButton(doc, 'p-everything'),
  );
}

/** Help lies over the notes, so it is in their own menu too. */
const helpItem = () => {
  const help = globalThis.window?.__TK_HELP__;
  return help ? [{ label: helpWords().title, wide: true, run: () => help.open() }] : [];
};

function renderMenu(ctx, screen, view) {
  const { doc, ui } = ctx;
  const items = [...(screen.host.menu?.() || []), ...helpItem()];
  const fill = (target, prefix, list) => {
    for (const [i, it] of list.entries()) {
      target.appendChild(
        menuRow(doc, {
          key: `${prefix}-${i}`,
          label: it.label,
          checked: it.current || undefined,
          run: () => screen.run(() => leaving(ctx, it.run)),
        }),
      );
    }
  };
  ui.hostMenu.textContent = '';
  fill(
    ui.hostMenu,
    'host',
    items.filter((it) => it.wide),
  );
  screen.body.menu.textContent = '';
  fill(screen.body.menu, 'm-host', items);
  // On a phone the toolbar keeps only the title, so its two panels open from Tools.
  const from = (panel) => () => screen.panels.open(panel, ui.phoneBar.querySelector?.('[data-k="p-more"]'));
  const hint = layoutName(view.eff.layout_mode);
  ui.phoneMore.textContent = '';
  if (!canHoldItems(view.activeNode)) return;
  ui.phoneMore.append(
    menuRow(doc, { key: 'p-layout', label: 'Layout', hint, run: from('layout') }),
    menuRow(doc, { key: 'p-options', label: 'Options', hint: 'fields, sort, filter, colours', run: from('options') }),
    menuRow(doc, { key: 'p-present', label: 'Present', hint: 'moments or a tour', run: from('present') }),
  );
}

function drawAdd(ctx, screen) {
  const { onNewNote } = screen.host;
  renderAddPanel(ctx, screen.body.add, {
    run: screen.run,
    onNewNote: onNewNote ? () => leaving(ctx, () => onNewNote(screen.lastView.activeNode)) : null,
  });
}

export function renderNoteScreen(ctx, screen, view) {
  const { doc, ui, local, hostEl } = ctx;
  screen.lastView = view;
  screen.zoom.start(view);
  // The note it was opened from, when it is in that one, and otherwise the one above it.
  const above = [backTo(ctx, view.trail), view.trail.at(-2)].filter(Boolean);
  const placeIn = (note) => placesOf(local, view.activeNode.id).find((p) => p.parent_id === note.id);
  const placedIn = above.find(placeIn) || view.trail.at(-2) || null;
  const place = placedIn && placeIn(placedIn);
  keepFocus(doc, hostEl, () => {
    renderTopBar(ctx, screen, view);
    renderSubline(ctx, view);
    renderFloats(ctx, screen);
    renderLayoutPanel(ctx, screen.body.layout, { eff: view.eff, run: screen.run });
    renderLookSection(ctx, ui.lookHost, { eff: view.eff });
    const { activeNode, eff } = view;
    const more = { run: screen.run, activeNode, nav: ui.nav, place, placedIn, layoutMode: eff.layout_mode };
    Object.assign(screen.fill, {
      options: () => fillOptions(ctx, view),
      add: () => drawAdd(ctx, screen),
      more: () =>
        renderMoreTop(ctx, ui.moreTop, { ...more, commands: () => openPalette() || ctx.slashPalette.open('/') }),
    });
    screen.fill.more();
    if (['options', 'column', 'total', 'space', 'zoom', 'theme'].includes(screen.panels.current()))
      screen.fill[screen.panels.current()]();
    if (screen.panels.current() !== 'add') screen.fill.add();
    renderMenu(ctx, screen, view);
  });
  hintNoteKeys(ctx);
  screen.panels.syncButtons();
  screen.panels.holdFocus();
}
