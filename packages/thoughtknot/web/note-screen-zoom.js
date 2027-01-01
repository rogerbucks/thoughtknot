// Zoom on a note (#3398): in and out, to all of it, to its width, and to what is selected. Words wrap again when they get
// larger, so nothing runs off the side. A map, a table and a chart are one picture. Zooming out moves nothing. A note can
// be kept to open at a zoom, for each kind of screen. The wheel, fingers and keys are in `note-screen-zoom-moves.js`.

import { canvasOf } from './item-place.js';
import { attachContainerNav } from './container-nav-bar.js';
import { clampZoom, computeContainerFitScale, stepZoom } from './container-nav-bar-core.js';
import { endView, scrollCanvas } from './note-screen-canvas.js';
import { followItem } from './note-screen-item.js';
import { fillZoom, keptFor, percent, screenKind } from './note-screen-zoom-menu.js';
import { LEAST_OVERVIEW, overviewZoom } from './note-overview-zoom.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenZoom', {
  zoomNow: 'Zoom, now {percent}',
  note: 'Note',
  ctrlScrollPinch: '⌘/Ctrl and scroll, or pinch, to zoom',
  dragEmptySpace: 'Right-drag, or hold Space and drag, to move around. Drag empty space to select',
  zoom: '+ and - zoom, 0 is 100%',
  fitsEverythingWidth: '1 fits everything, 2 the width, 3 what is selected',
  slash: '/ opens the commands',
  escLeavesFull: 'Esc leaves full screen',
  zoomOptions: 'Zoom options',
  seeAll: 'See all of it',
  fitAll: 'Fit everything',
});

/** The layouts that are one picture, which is larger than the screen when it is zoomed in. */
const PICTURES = new Set(['spatial', 'table', 'chart']);
/** Room around a selected item. The bars go over the bottom. */
const AROUND = Object.freeze({ x: 60, y: 140 });
const ITEM = '[data-node-id]';
/** As small as a note gets. A very long one is still more than one screen then. */
const LEAST = 0.25;
/** A canvas has no edge, so it can take more than that to see all of it. */
const LEAST_CANVAS = 0.05;
const leastOf = (mode) => ({ spatial: LEAST_CANVAS, overview: LEAST_OVERVIEW })[mode] ?? LEAST;
const FULL = Object.freeze({ by: 1, how: null });
const { floor, max, min } = Math;

/** How large the note is without zoom, and the room there is for it. */
function measure({ ui }) {
  const { scroll, stageBody, treeHost } = ui;
  const [was, width] = [treeHost.style.zoom, treeHost.style.width];
  Object.assign(treeHost.style, { zoom: '', width: '' });
  const root = treeHost.querySelector(`.is-root${ITEM}`);
  const pad = globalThis.getComputedStyle?.(stageBody) ?? {};
  const both = (a, b) => (parseFloat(pad[a]) || 0) + (parseFloat(pad[b]) || 0);
  const isMap = root?.classList.contains('layout-spatial');
  const body = root && [...root.children].find((el) => el.classList.contains('tk-container-body'));
  // A map is as wide as the screen at least, so its own width is where its items end.
  const wide = (isMap && parseFloat(root.style.minWidth)) || max(treeHost.offsetWidth, body?.scrollWidth || 0);
  const size = {
    contentWidth: wide,
    contentHeight: treeHost.offsetHeight,
    viewportWidth: scroll.offsetWidth - both('paddingLeft', 'paddingRight'),
    viewportHeight: scroll.offsetHeight - both('paddingTop', 'paddingBottom'),
  };
  Object.assign(treeHost.style, { zoom: was, width });
  return size;
}

/** What is at a place on the screen, and where in it, to have it there again after the zoom. */
function holdAt(ctx, [x, y]) {
  const { doc, ui } = ctx;
  const { treeHost, scroll } = ui;
  const under = (doc.elementsFromPoint?.(x, y) ?? []).find((el) => treeHost.contains(el));
  const el = under?.closest(ITEM) ?? treeHost.querySelector(`.is-root${ITEM}`);
  const was = el?.getBoundingClientRect();
  if (!was?.width || !was.height) return () => {};
  const at = [(x - was.left) / was.width, (y - was.top) / was.height];
  return () => {
    const now = el.getBoundingClientRect();
    const left = (scroll.scrollLeft || 0) + now.left + at[0] * now.width - x;
    const top = (scroll.scrollTop || 0) + now.top + at[1] * now.height - y;
    // A canvas gets the room for that. Words wrap to the width there is, so other layouts don't.
    if (canvasOf(treeHost.querySelector(`.is-root${ITEM}`))) scrollCanvas(ctx, max(0, left), max(0, top));
    else Object.assign(scroll, { scrollLeft: left, scrollTop: top });
  };
}

/** The box around what is selected, on the screen. */
function boxOfPicked({ ui }) {
  const all = [...ui.treeHost.querySelectorAll('.is-picked, .is-selected')].map((el) => el.getBoundingClientRect());
  if (all.length === 0) return null;
  const [left, top] = ['left', 'top'].map((side) => min(...all.map((box) => box[side])));
  const [right, bottom] = ['right', 'bottom'].map((side) => max(...all.map((box) => box[side])));
  return { left, top, width: right - left, height: bottom - top };
}

/** The ways to zoom. `set` gives the note a zoom, and `how` says what for. */
function createJobs(ctx, { now, set, isPicture, least, levels }) {
  const { ui } = ctx;
  /** Zooms, and keeps what is at `at` on the screen where it is. That is the middle when nothing points at anything. */
  const to = (by, at = null) => {
    const { left, top, width, height } = ui.scroll.getBoundingClientRect();
    const back = holdAt(ctx, at ?? [left + width / 2, top + height / 3]);
    set(clampZoom(by, least(), levels()?.most()));
    back();
    followItem(ctx);
  };
  const step = (way) => {
    const { by } = now();
    if (!levels()?.press(way, by)) to(stepZoom(by, way, levels()?.factor, least()));
  };

  /** Shows all of the note, or all of its width. Words are never made larger for that. */
  const fit = (how = 'fit', { isAgain = false } = {}) => {
    endView(ctx);
    const box = measure(ctx);
    const isWide = how === 'wide';
    const by = computeContainerFitScale({
      ...{ ...box, contentHeight: isWide ? 1 : box.contentHeight, pad: 0, min: least(), max: isPicture() ? 2 : 1 },
    });
    // Rounded up, it would be a little too large.
    set(by < 1 ? max(least(), floor(by * 1000 - 1) / 1000) : by, how);
    // Small letters are not exactly as small as they should be, so some words can take another line.
    const { scroll } = ui;
    for (let i = 0; i < 8 && !isWide && now().by > least() && scroll.scrollHeight > scroll.clientHeight + 1; i += 1)
      set(max(least(), now().by * min(0.98, scroll.clientHeight / scroll.scrollHeight)), how);
    if (isAgain) return;
    Object.assign(ui.scroll, { scrollLeft: 0, ...(isWide ? {} : { scrollTop: 0 }) });
    followItem(ctx);
  };

  /** Makes what is selected as large as the screen has room for, and puts it in the middle. */
  const item = () => {
    if (!boxOfPicked(ctx)) return;
    // At 100% first, because words that had wrapped again take another place.
    set(1, 'item');
    const box = boxOfPicked(ctx);
    const { scroll } = ui;
    const by = min((scroll.clientWidth - AROUND.x) / box.width, (scroll.clientHeight - AROUND.y) / box.height);
    set(clampZoom(by, least()), 'item');
    const [on, view] = [boxOfPicked(ctx), scroll.getBoundingClientRect()];
    scroll.scrollLeft += on.left + on.width / 2 - view.left - scroll.clientWidth / 2;
    scroll.scrollTop += on.top + on.height / 2 - view.top - (scroll.clientHeight - AROUND.y / 2) / 2;
    followItem(ctx);
  };

  /** When all of it is drawn, or the screen has another size, a note that shows whole is fitted again. */
  const again = () => ['fit', 'wide'].includes(now().how) && fit(now().how, { isAgain: true });
  return { to, step, fit, item, again };
}

export function createZoom(ctx, screen) {
  const { doc, ui, hostEl } = ctx;
  /** The zoom of each note for as long as the app is open. The note keeps one only when the user says so. */
  const zooms = new Map();
  let key = null;
  let mode = 'flow';
  let size = '';
  let nav = null;
  const now = () => zooms.get(key) ?? FULL;

  const show = () => {
    const { by, how } = now();
    const { treeHost } = ui;
    // Without a width of its own the note takes the room there is, and its words wrap again.
    const isAsDrawn = (by < 1 && mode !== 'overview') || (mode !== 'spatial' && (how === 'item' || PICTURES.has(mode)));
    treeHost.style.zoom = by === 1 ? '' : String(by);
    treeHost.style.width = by !== 1 && isAsDrawn ? `${by * 100}%` : '';
    // A map can be wider than that, and in the middle it would go off the side.
    treeHost.style.marginInline = by < 1 && mode !== 'spatial' ? 'auto' : '';
    hostEl.classList?.toggle('is-note-zoomed', by !== 1);
    hostEl.classList?.toggle('is-overview', mode === 'overview');
    nav?.setZoom(by);
    const { zoomPct } = nav?.buttons ?? {};
    zoomPct?.setAttribute('aria-label', say('zoomNow', { percent: percent(by) }));
    for (const el of hostEl.querySelectorAll?.('[data-k="more-zoomPct"] .tk-nm-label') ?? [])
      el.textContent = percent(by);
    if (screen.panels.current() === 'zoom') screen.fill.zoom?.();
    followItem(ctx);
    ui.drawMinimap?.();
  };
  const set = (by, how = null) => {
    zooms.set(key, { by, how });
    show();
  };

  const ofOverview = overviewZoom(ctx);
  const levels = () => (mode === 'overview' ? ofOverview : null);
  const least = () => leastOf(mode);
  const jobs = createJobs(ctx, { now, set, isPicture: () => PICTURES.has(mode), least, levels });

  /** Before a note is drawn: it gets the zoom it had, or the one that it is kept to open at. */
  const start = ({ activeNode, eff }) => {
    mode = eff.layout_mode;
    const fit = nav?.buttons.fit;
    if (nav?.rename()) nameZoom();
    for (const name of fit ? ['aria-label', 'title'] : [])
      fit.setAttribute(name, say(mode === 'spatial' ? 'seeAll' : 'fitAll'));
    const next = [ctx.coreBase(), activeNode.id, screenKind(ctx), mode].join('/');
    const isNew = next !== key;
    key = next;
    if (isNew && !zooms.has(key)) {
      const kept = keptFor(ctx, activeNode.id);
      if (kept) zooms.set(key, kept === 'fit' ? { by: 1, how: 'fit' } : { by: max(kept, leastOf(mode)), how: null });
    }
    if (isNew) show();
  };
  /** The size opens a menu here, so its name is not the one that the bar gives it. */
  const nameZoom = () => {
    nav.buttons.zoomPct.title = say('zoomOptions');
    show();
  };
  nav = attachContainerNav(hostEl, {
    ...{
      doc,
      placement: 'inline',
      mountEl: ui.zoomHost,
      viewportEl: ui.scroll,
      contentEl: ui.treeHost,
    },
    onZoomIn: () => jobs.step('in'),
    onZoomOut: () => jobs.step('out'),
    onResetZoom: () => screen.panels.toggle('zoom', nav.buttons.zoomPct),
    onFit: () => jobs.fit(),
    words: () => ({
      label: say('note'),
      hints: [
        say('ctrlScrollPinch'),
        say('dragEmptySpace'),
        say('zoom'),
        say('fitsEverythingWidth'),
        say('slash'),
        say('escLeavesFull'),
      ],
    }),
  });
  const { zoomPct } = nav.buttons;
  Object.assign(zoomPct.dataset, { k: 'zoom', panel: 'zoom' });
  zoomPct.setAttribute('aria-haspopup', 'dialog');
  nameZoom();

  if (globalThis.ResizeObserver) {
    new ResizeObserver(() => {
      const is = `${ui.scroll.offsetWidth},${ui.scroll.offsetHeight}`;
      // A scrollbar that comes or goes is not another size, and fitting changes that.
      if (is === size) return;
      size = is;
      if (screen.lastView) start(screen.lastView);
      jobs.again();
    }).observe(ui.scroll);
  }
  ui.treeHost.addEventListener?.('load', jobs.again, true);
  const zoom = { ...jobs, nav, now, start, levels, within: (by) => clampZoom(by, least(), levels()?.most()) };
  screen.fill.zoom = () => fillZoom(ctx, screen, zoom);
  return zoom;
}
