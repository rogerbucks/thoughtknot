// The note screen: one toolbar, a bar for the selected item, and a bottom bar on a phone (#3352).
// Every control of the old stacked bars lives in one of the panels here.

import { attachContainerNav } from './container-nav-bar.js';
import { computeContainerFitScale, measureContentSize } from './container-nav-bar-core.js';
import { buildOptions, fillOptions } from './note-options-panel.js';
import { createThing, renderAddPanel } from './note-screen-add.js';
import { openList } from './note-screen-bin.js';
import { backTo, canHoldItems, renderUnsaved } from './note-page.js';
import { followItem, placeItemBar } from './note-screen-item.js';
import { bindWork } from './note-screen-bind.js';
import { lostMarks } from './note-screen-highlights.js';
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
import { picturesElsewhere } from './note-screen-pictures.js';
import { bindUndoKeys } from './note-screen-undo.js';
import { canTakeItems, placesOf, warnShared } from './note-screen-used.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createZoom(ctx, ui, hostEl) {
  let zoom = 1;
  const content = () => ui.treeHost.querySelector?.('.tk-container-body') || null;
  const apply = () => {
    ui.treeHost.style.zoom = zoom === 1 ? '' : String(zoom);
  };
  const setZoom = (z) => {
    zoom = z;
    apply();
    followItem(ctx);
  };
  const nav = attachContainerNav(hostEl, {
    doc: ctx.doc,
    placement: 'inline',
    mountEl: ui.zoomHost,
    viewportEl: ui.scroll,
    contentEl: ui.treeHost,
    label: 'Note',
    onZoomChange: setZoom,
    onFit: () => {
      const vp = ui.scroll.getBoundingClientRect?.() || { width: 0, height: 0 };
      const size = measureContentSize(content());
      const fit = computeContainerFitScale({
        viewportWidth: vp.width,
        viewportHeight: vp.height,
        contentWidth: size.width,
        contentHeight: size.height,
      });
      ui.scroll.scrollLeft = 0;
      ui.scroll.scrollTop = 0;
      setZoom(fit);
      nav.setZoom(fit);
    },
    hints: [
      '⌘/Ctrl and scroll to zoom',
      'Press the % to go back to 100%',
      'Fit shows the whole note',
      '/ opens the commands',
      'Esc leaves full screen',
    ],
  });
  return nav;
}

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
  add('timelineHost', 'tk-timeline-host');
  add('scroll', 'tk-note-scroll').tabIndex = -1;
  // When the screen opens in a window, the note gets the focus and not the first small button.
  ui.scroll.setAttribute('autofocus', '');
  add('stageBody', 'tk-stage2-body', ui.scroll);
  add('treeHost', 'tk-tree-host', ui.stageBody);
  bindWork(ctx);
  ui.stageBody.appendChild(ui.inkSvg);
  ui.scroll.addEventListener?.('scroll', () => followItem(ctx), { passive: true });
  add('itemBar', 'tk-note-item');
  add('minimapHost', 'tk-minimap-host');
  add('zoomHost', 'tk-note-zoom');
  add('floats', 'tk-note-floats');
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
  const onChange = (key) => screen.fill[key]?.();
  const panels = createPanels({ doc, hostEl, onChange });
  const body = {
    layout: panels.add('layout', 'Layout'),
    options: panels.add('options', 'Options'),
    more: panels.add('more', 'More'),
    add: panels.add('add', 'Add'),
    search: panels.add('search', 'Search'),
    item: panels.add('item', 'This item'),
    menu: panels.add('menu', 'Menu'),
    check: panels.add('check', 'Check'),
    remove: panels.add('remove', 'Delete'),
    bin: panels.add('bin', 'Bin'),
    loose: panels.add('loose', 'Not in any note'),
    changes: panels.add('changes', 'Recent changes'),
    pick: panels.add('pick', 'Changed since'),
    used: panels.add('used', 'Where it is used'),
    marks: panels.add('marks', 'Highlights and drawings'),
    'add-field': panels.add('add-field', 'Add a field'),
    field: panels.add('field', 'Field'),
    column: panels.add('column', 'Column'),
  };
  buildOptions(ctx, body.options, add);
  add('searchHost', 'tk-focus-host', body.search);
  add('phoneMore', 'tk-nm-part tk-only-phone', body.more);
  add('moreTop', 'tk-nm-part', body.more);
  body.more.appendChild(menuHeading(doc, 'Research groupings'));
  add('groupingsHost', 'tk-focus-host', body.more);
  add('hostMenu', 'tk-nm-part tk-only-wide', body.more);

  ui.nav = createZoom(ctx, ui, hostEl);

  /** Closes the open panel, then does the job. A failure is shown in words. */
  const run = async (fn) => {
    panels.close();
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
  ctx.drawItemBar = () => placeItemBar(ctx, screen);
  ctx.openList = (key) => openList(ctx, screen, key);
  ctx.setDetails = (open) => {
    local.detailsOpen = Boolean(open);
    host.onToggleDetails?.(local.detailsOpen);
    if (screen.lastView) ctx.renderStage();
  };
  bindUndoKeys(ctx);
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
  editTitle(title, activeNode.title || 'Untitled', (next) => onEditTitle(activeNode.id, next));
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
  const right = mk(doc, 'div', 'tk-note-tools');
  const holds = canHoldItems(view.activeNode);
  const forItems = [
    panelButton(screen, doc, 'layout', 'layout', {
      label: `Layout: ${layoutName(eff.layout_mode)}`,
      text: layoutName(eff.layout_mode),
      iconName: 'layout',
    }),
    panelButton(screen, doc, 'options', 'options', { label: 'Options', text: 'Options', iconName: 'options' }),
  ];
  right.append(
    ...(holds ? forItems : []),
    panelButton(screen, doc, 'more', 'more', { label: 'More', iconName: 'more' }),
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

/** The line under the toolbar. It shows only while a filter is on or the view is not the saved one. */
function renderSubline(ctx, view) {
  const { doc, ui } = ctx;
  const { shown, eff, onClearFilter, onKeepView, activeNode } = view;
  ui.subline.textContent = '';
  const parts = [...renderUnsaved(ctx), ...lostMarks(ctx, activeNode), ...picturesElsewhere(ctx, view, layoutName)];
  if (shown?.active) {
    const f = shown.filter || {};
    const tags = (f.tags || []).map((t) => `#${t}`).join(' ');
    // A plain note holds nothing to count, but a tag pressed on it still sets the filter, so say that it is on.
    const what = canHoldItems(activeNode) ? `Showing ${shown.visibleCount} of ${shown.totalCount}` : 'Filter on';
    const text = [what, view.areaName, tags].filter(Boolean).join(' · ');
    parts.push(mk(doc, 'span', 'tk-note-filter', text));
    if (shown.canClear !== false) {
      parts.push(barButton(doc, { key: 'clear-filter', label: 'Clear the filter', text: 'Clear', run: onClearFilter }));
    }
  }
  if (eff.isOverridden) {
    parts.push(mk(doc, 'span', 'tk-note-changed', `Shown as ${layoutName(eff.layout_mode)} for now`));
    if (!activeNode._virtual) {
      parts.push(barButton(doc, { key: 'keep-view', label: 'Keep this view', text: 'Keep it', run: onKeepView }));
    }
    parts.push(
      barButton(doc, {
        key: 'reset-view',
        label: 'Go back to the saved view',
        text: 'Undo',
        run: () => ctx.setOverride(null),
      }),
    );
  }
  ui.subline.hidden = parts.length === 0;
  ui.subline.append(...parts);
}

function renderFloats(ctx, screen) {
  const { doc, ui } = ctx;
  const drawing = Boolean(ctx.inkController?.getState().drawMode);
  const pen = {
    label: drawing ? 'Stop drawing' : 'Draw',
    iconName: 'pen',
    pressed: drawing,
    run: () => ctx.toggleDraw(),
  };
  ui.floats.textContent = '';
  ui.floats.append(
    barButton(doc, { key: 'pen', cls: 'tk-nb-round', ...pen }),
    panelButton(screen, doc, 'search', 'search', { label: 'Search', iconName: 'search', cls: 'tk-nb-round' }),
  );
  ui.phoneBar.textContent = '';
  ui.phoneBar.append(
    ...(screen.host.menu
      ? [panelButton(screen, doc, 'p-menu', 'menu', { label: 'Menu', text: 'Menu', iconName: 'menu' })]
      : []),
    barButton(doc, { key: 'p-pen', text: drawing ? 'Stop' : 'Draw', ...pen }),
    ...(screen.canHoldHere()
      ? [panelButton(screen, doc, 'p-add', 'add', { label: 'Add', text: 'Add', iconName: 'add', cls: 'is-main' })]
      : []),
    panelButton(screen, doc, 'p-search', 'search', { label: 'Search', text: 'Search', iconName: 'search' }),
    panelButton(screen, doc, 'p-more', 'more', { label: 'Tools', text: 'Tools', iconName: 'tools' }),
  );
}

function renderMenu(ctx, screen, view) {
  const { doc, ui } = ctx;
  const items = screen.host.menu?.() || [];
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
    menuRow(doc, { key: 'p-options', label: 'Options', hint: 'fields, sort, filter and look', run: from('options') }),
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
      more: () => renderMoreTop(ctx, ui.moreTop, { ...more, commands: () => ctx.slashPalette.open('/') }),
    });
    screen.fill.more();
    if (['options', 'column'].includes(screen.panels.current())) screen.fill[screen.panels.current()]();
    if (screen.panels.current() !== 'add') screen.fill.add();
    renderMenu(ctx, screen, view);
  });
  ui.timelineHost.hidden = !local.timelineOpen || Boolean(view.activeNode._virtual) || !canHoldItems(view.activeNode);
  screen.panels.syncButtons();
  screen.panels.holdFocus();
}
