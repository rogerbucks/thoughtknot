// The note screen: one toolbar, a bar for the selected item, and a bottom bar on a phone (#3352).
// Every control of the old stacked bars lives in one of the panels here.

import { helpButton, helpItem } from './app-help.js';
import { openPalette } from './app-palette.js';
import { buildOptions, fillOptions } from './note-options-panel.js';
import { everythingButton } from './less-on-screen.js';
import { hintNoteKeys, offerNoteActions } from './note-screen-actions.js';
import { createThing, renderAddPanel } from './note-screen-add.js';
import { newNoteButton } from './note-new-button.js';
import { openList } from './note-screen-bin.js';
import { openReview, reviewButton } from './note-review.js';
import { backTo, canHoldItems } from './note-page.js';
import { recordWords } from './record-page.js';
import { bindSizer } from './note-screen-sizer.js';
import { miniRows } from './note-screen-mini.js';
import { createFind, searchButton } from './note-screen-find.js';
import { followItem, placeItemBar, watchBar } from './note-screen-item.js';
import { commentPin } from './note-screen-comments.js';
import { openToDos } from './note-screen-to-do.js';
import { bindWork } from './note-screen-bind.js';
import { renderCheckBox, toggleInTable } from './note-screen-check.js';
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
import { bindKeeping } from './note-screen-keep.js';
import { PANELS, panelTitle } from './note-screen-titles.js';
import { freshenMore, layoutName, renderLayoutPanel, renderLookSection, renderMoreTop } from './note-screen-panels.js';
import { renderSubline } from './note-screen-subline.js';
import { bindTabs, renderTabs } from './note-tabs.js';
import { bindViewPanels } from './note-view-panels.js';
import { bindUndoKeys } from './note-screen-undo.js';
import { createPresenting, presentButton } from './note-show.js';
import { bindTimeline } from './note-timeline.js';
import { canTakeItems, placesOf, warnShared } from './note-screen-used.js';
import { createZoom } from './note-screen-zoom.js';
import { bindZoom } from './note-screen-zoom-moves.js';
import { bindAlign } from './note-align.js';
import { bindReasons } from './note-reasons-view.js';
import { bindPens, drawPenBar } from './note-pens.js';
import { styleRow } from './note-theme-panel.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { spaceTag } from './space-name.js';
import { both, say } from './note-screen-words.js';
import { untitled } from './common-words.js';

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
  bindTabs(ctx, add);
  add('subline', 'tk-note-sub');
  add('middle', 'tk-note-middle');
  add('scroll', 'tk-note-scroll', ui.middle).tabIndex = -1;
  // When the screen opens in a window, the note gets the focus and not the first small button.
  ui.scroll.setAttribute('autofocus', '');
  add('stageBody', 'tk-stage2-body', ui.scroll);
  add('treeHost', 'tk-tree-host', ui.stageBody);
  add('leftOut', 'tk-hidden-items', ui.scroll).hidden = true;
  bindWork(ctx);
  ui.stageBody.appendChild(ui.inkSvg);
  bindReasons(ctx, add);
  add('timelineHost', 'tk-timeline-host').hidden = true;
  ui.scroll.addEventListener?.('scroll', () => followItem(ctx), { passive: true });
  doc.defaultView?.addEventListener?.('resize', () => (followItem(ctx), renderTabs(ctx), ctx.lookAgain()));
  add('pressHost', 'tk-tl-press').hidden = true;
  add('itemBar', 'tk-note-item');
  watchBar(ctx);
  bindSizer(ctx);
  // For the menu of several items, which that module needs itself.
  ctx.miniRows = (...given) => miniRows(ctx, ...given);
  ctx.styleRow = (...given) => styleRow(ctx, ...given);
  add('minimapHost', 'tk-minimap-host');
  add('zoomHost', 'tk-note-zoom');
  add('floats', 'tk-note-floats');
  add('findBar', 'tk-find');
  add('penBar', 'tk-pen-bar').setAttribute('role', 'toolbar');
  add('phoneBar', 'tk-note-phone').setAttribute('role', 'toolbar');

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
    if (key || ['item', 'more', 'line'].includes(closed)) screen.fill[key ?? closed]?.();
    if (!key) screen.onClosed?.();
    if (closed === 'sounds') ctx.timeline.saveGone();
    hintNoteKeys(ctx);
    ctx.show?.resume();
  };
  const panels = (ctx.panels = createPanels({ doc, hostEl, onChange, isBusy: () => Boolean(ctx.timeline?.letGo) }));
  const body = Object.fromEntries(Object.keys(PANELS).map((key) => [key, panels.add(key, panelTitle(key))]));
  buildOptions(ctx, body.options, add);
  add('searchHost', 'tk-focus-host', body.search);
  add('phoneMore', 'tk-nm-part tk-only-phone', body.more);
  add('moreTop', 'tk-nm-part', body.more);
  const groupings = body.more.appendChild(menuHeading(doc, say('groupings')));
  add('groupingsHost', 'tk-focus-host', body.more);
  add('hostMenu', 'tk-nm-part tk-only-wide', body.more);

  /** The names of the parts that stay, on every draw, because the user can choose another language. */
  const nameParts = () => {
    for (const [part, key] of Object.entries({ toolbar: 'note', penBar: 'pens', phoneBar: 'tools' }))
      ui[part].setAttribute('aria-label', say(key));
    groupings.textContent = say('groupings');
    panels.rename(panelTitle);
  };

  /** Closes the open panel, unless it `stays`, then does the job. A failure is shown in words. */
  const run = async (fn, { stays = false } = {}) => {
    if (!stays) panels.close();
    try {
      await ctx.asStep(fn);
    } catch (err) {
      ctx.setStatus?.(say('failed', { reason: err.message }));
    }
  };
  // On a phone the toolbar has no More button, so its panels open from Tools.
  const moreButton = () => {
    const find = (bar, key) => bar.querySelector?.(`[data-k="${key}"]`);
    const wide = find(ui.toolbar, 'more');
    return wide?.offsetParent ? wide : find(ui.phoneBar, 'p-more') || wide;
  };
  const canHoldHere = () => [canHoldItems, (n) => canTakeItems(ctx, n)].some((can) => can(screen.lastView?.activeNode));
  Object.assign(screen, { panels, body, run, moreButton, canHoldHere, nameParts });
  // A table asks for this here, because it can't import what draws the note that it is in.
  ctx.toggleRow = (node) => toggleInTable(ctx, node);
  screen.zoom = createZoom(ctx, screen);
  // The one on show, because a phone has its own.
  const finders = () => [...(hostEl.querySelectorAll?.('[data-k="search"], [data-k="p-search"]') ?? [])];
  screen.findButton = () => finders().find((b) => b.offsetParent) ?? finders()[0] ?? null;
  screen.showFinding = () => {
    for (const b of finders())
      if (b.dataset.k === 'search') b.setAttribute('aria-pressed', String(screen.find.isOpen()));
    ctx.followItem?.();
  };
  screen.find = createFind(ctx, screen);
  ui.nav = screen.zoom.nav;
  bindZoom(ctx, screen.zoom);
  ctx.drawItemBar = () => placeItemBar(ctx, screen);
  ctx.openList = (key) => openList(ctx, screen, key);
  ctx.openToDos = () => openToDos(ctx, screen);
  ctx.showReview = (given) => openReview(ctx, given);
  ctx.setDetails = (open) => {
    local.detailsOpen = Boolean(open);
    host.onToggleDetails?.(local.detailsOpen);
    if (screen.lastView) ctx.renderStage();
  };
  bindViewPanels(ctx, screen);
  bindKeeping(ctx, host);
  bindUndoKeys(ctx);
  bindTimeline(ctx);
  createPresenting(ctx, screen, add);
  ctx.followItem = () => followItem(ctx);
  bindPens(ctx, screen);
  bindAlign(ctx, screen);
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
  const title = mk(doc, 'h2', 'tk-note-title', activeNode.title || untitled());
  title.dataset.k = 'title';
  if (activeNode._virtual) return title;
  title.setAttribute('role', 'textbox');
  title.setAttribute('aria-label', say('title'));
  // Another note is open now, so the warning is given again when the user comes back.
  if (ctx.local.warnedAbout !== activeNode.id) ctx.local.warnedAbout = null;
  title.onfocus = () => warnShared(ctx, activeNode);
  const { id, title: from } = activeNode;
  const onType = (words) => (words ? ctx.titleIsTyped(id, from ?? '', words) : ctx.titleIsLeft(id));
  editTitle(title, from || untitled(), (next, was = from ?? '') => onEditTitle(id, next, was), onType);
  return title;
}

const addButton = (screen, doc, key) =>
  panelButton(screen, doc, key, 'add', { ...both('add'), iconName: 'add', cls: 'is-main' });

function renderTopBar(ctx, screen, view) {
  const { doc, ui } = ctx;
  const { trail, eff, onNavigate } = view;
  const { host } = screen;
  ui.toolbar.textContent = '';
  const up = backTo(ctx, trail);
  if (up) {
    const run = up.run ? () => leaving(ctx, up.run) : () => onNavigate(up.id);
    const label = recordWords('backTo', { title: up.title });
    ui.toolbar.appendChild(barButton(doc, { key: 'back', label, iconName: 'back', run }));
  }
  const where = mk(doc, 'div', 'tk-note-where');
  ui.breadcrumbHost = mk(doc, 'nav', 'tk-note-path');
  ui.breadcrumbHost.setAttribute('aria-label', say('where'));
  for (const crumb of trail.slice(0, -1)) {
    const b = mk(doc, 'button', 'tk-crumb', crumb.title);
    b.type = 'button';
    b.dataset.k = `crumb-${crumb.id}`;
    b.onclick = () => onNavigate(crumb.id);
    ui.breadcrumbHost.append(b, mk(doc, 'span', 'tk-crumb-sep', '/'));
  }
  where.append(ui.breadcrumbHost, renderTitle(ctx, view), spaceTag(doc));
  if (!view.activeNode._virtual) where.append(renderCheckBox(ctx, screen, view.activeNode));
  const pin = commentPin(ctx, view.activeNode.id);
  if (pin) where.append(pin);
  const waiting = reviewButton(ctx);
  if (waiting) where.append(waiting);
  const right = mk(doc, 'div', 'tk-note-tools');
  const holds = canHoldItems(view.activeNode);
  const forItems = [
    panelButton(screen, doc, 'layout', 'layout', {
      label: say('layoutNow', { layout: layoutName(eff.layout_mode) }),
      text: layoutName(eff.layout_mode),
      iconName: 'layout',
    }),
    panelButton(screen, doc, 'options', 'options', {
      ...both('options'),
      iconName: 'options',
    }),
    presentButton(ctx, screen),
  ];
  right.append(
    ...(holds ? forItems : []),
    panelButton(screen, doc, 'more', 'more', { label: say('more'), iconName: 'more' }),
    everythingButton(doc, 'everything'),
    ...(screen.canHoldHere() ? [addButton(screen, doc, 'add')] : []),
  );
  ui.toolbar.append(where, ctx.saveSign, helpButton(doc), right);
  if (host.onClose) {
    ui.toolbar.appendChild(
      barButton(doc, {
        key: 'close',
        label: say('close'),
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
  if (drawing) screen.find.close({ refocus: false });
  const pen = {
    label: say(drawing ? 'stopDrawing' : 'draw'),
    iconName: 'pen',
    pressed: drawing,
    run: () => ctx.toggleDraw(undefined, { picks: true }),
  };
  ui.floats.textContent = '';
  ui.floats.append(
    barButton(doc, { key: 'pen', cls: 'tk-nb-round', ...pen }),
    ...(screen.canHoldHere() ? [newNoteButton(ctx, screen)] : []),
    searchButton(ctx, screen),
  );
  drawPenBar(ctx);
  ui.phoneBar.textContent = '';
  ui.phoneBar.append(
    ...(screen.host.menu ? [panelButton(screen, doc, 'p-menu', 'menu', { ...both('menu'), iconName: 'menu' })] : []),
    barButton(doc, { key: 'p-pen', text: say(drawing ? 'stop' : 'draw'), ...pen }),
    ...(screen.canHoldHere() ? [addButton(screen, doc, 'p-add')] : []),
    barButton(doc, {
      key: 'p-search',
      ...both('search'),
      iconName: 'search',
      run: () => openPalette() || screen.find.toggle(),
    }),
    panelButton(screen, doc, 'p-more', 'more', { ...both('tools'), iconName: 'tools' }),
    everythingButton(doc, 'p-everything'),
  );
}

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
    menuRow(doc, { key: 'p-layout', label: say('layout'), hint, run: from('layout') }),
    menuRow(doc, { key: 'p-options', label: say('options'), hint: say('optionsHave'), run: from('options') }),
    menuRow(doc, { key: 'p-present', label: say('present'), hint: say('presentHas'), run: from('present') }),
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
  screen.nameParts();
  keepFocus(doc, hostEl, () => {
    renderTopBar(ctx, screen, view);
    renderTabs(ctx);
    screen.drawSubline = () => keepFocus(doc, hostEl, () => renderSubline(ctx, view));
    renderSubline(ctx, view);
    renderFloats(ctx, screen);
    const drawLayouts = () => renderLayoutPanel(ctx, screen.body.layout, { ...view, run: screen.run });
    drawLayouts();
    renderLookSection(ctx, ui.lookHost, { eff: view.eff });
    const { activeNode, eff } = view;
    const more = { run: screen.run, activeNode, nav: ui.nav, place, placedIn, layoutMode: eff.layout_mode };
    Object.assign(screen.fill, {
      layout: drawLayouts,
      options: () => fillOptions(ctx, view),
      add: () => drawAdd(ctx, screen),
      more: () =>
        renderMoreTop(ctx, ui.moreTop, { ...more, commands: () => openPalette() || ctx.slashPalette.open('/') }),
    });
    freshenMore(screen, view);
    if (['options', 'column', 'total', 'space', 'zoom', 'theme', 'ground', 'views'].includes(screen.panels.current()))
      screen.fill[screen.panels.current()]();
    if (screen.panels.current() !== 'add') screen.fill.add();
    renderMenu(ctx, screen, view);
  });
  hintNoteKeys(ctx);
  screen.panels.syncButtons();
  screen.panels.holdFocus();
}
