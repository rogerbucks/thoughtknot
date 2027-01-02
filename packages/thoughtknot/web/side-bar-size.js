// How wide the side bar is, and folding it away (#3851). Its edge can be dragged or moved with the arrow keys. Folded away, a
// slim strip stays, with the button that brings it back, and with Search, Back and Up.

import { openPalette } from './app-palette.js';
import { barButton, isMac, withKeys } from './note-screen-menus.js';
import { isBehind } from './note-screen-undo.js';
import { isFromRight } from './note-way.js';
import { WIDTH, keepSide } from './side-bar-keep.js';
import { wayButton, wayButtons } from './side-bar-way-rows.js';
import { wordsFor } from './words.js';

const say = wordsFor('sideSize', {
  fold: 'Fold the side bar away',
  unfold: 'Show the side bar',
  search: 'Search',
  edge: 'Width of the side bar',
  mac: '⌘ \\',
  other: 'Ctrl \\',
  hint: 'Drag to change the width. Press twice to put it back',
});

/** What is around the notes, such as the page of the browser app, hears how much room the bar takes. */
function showWidth(ctx, width = ctx.side.width) {
  const { side, screen } = ctx;
  // Until the user picks a width it is wider for larger text.
  if (width === WIDTH.start) side.frame.style.removeProperty?.('--side-width');
  else side.frame.style.setProperty?.('--side-width', `${width}px`);
  side.edge.setAttribute('aria-valuenow', String(Math.round(width)));
  const isBeside = !isAway(ctx) && !isOver(ctx);
  screen?.host.onSide?.(isBeside ? side.bar.offsetWidth + side.edge.offsetWidth : 0);
}

/** In a narrow window the bar lies over the note, and folding it there says nothing about wider ones. */
const isOver = ({ side }) => {
  const width = (el) => el?.getBoundingClientRect?.().width ?? 0;
  // The browser app lays the parts out in its own page, and then the frame itself has no size.
  return (width(side.frame) || width(side.frame.parentElement)) < 920;
};

function fold(ctx, isFolded) {
  const { side } = ctx;
  if (isOver(ctx)) side.isLaidOver = !isFolded;
  else keepSide(ctx, { isFolded });
}

/** Whether the strip shows in place of the bar. */
export const isAway = (ctx) => (isOver(ctx) ? !ctx.side.isLaidOver : ctx.side.isFolded);

function dragEdge(ctx, again, ev) {
  if (ev.button) return;
  ev.preventDefault();
  const { side } = ctx;
  const { edge, frame } = side;
  const turn = isFromRight(frame) ? -1 : 1;
  const start = { x: ev.clientX, width: side.bar.offsetWidth };
  let width = start.width;
  edge.setPointerCapture?.(ev.pointerId);
  frame.classList.add('is-sizing');
  edge.onpointermove = (move) => {
    width = start.width + (move.clientX - start.x) * turn;
    showWidth(ctx, Math.max(WIDTH.least, width));
    frame.classList.toggle('is-closing', width < WIDTH.least / 2);
  };
  const end = (isKept) => () => {
    Object.assign(edge, { onpointermove: null, onpointerup: null, onpointercancel: null });
    frame.classList.remove('is-sizing', 'is-closing');
    if (!isKept || width === start.width) return showWidth(ctx);
    // Pulled all the way in, it folds away and keeps its width for when it comes back.
    if (width < WIDTH.least / 2) fold(ctx, true);
    else keepSide(ctx, { width });
    again();
  };
  Object.assign(edge, { onpointerup: end(true), onpointercancel: end(false) });
}

export function bindEdge(ctx, again) {
  const { doc, side } = ctx;
  const { edge } = side;
  const size = (width) => (keepSide(ctx, { width }), again());
  edge.tabIndex = 0;
  const more = {
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-valuemin': WIDTH.least,
    'aria-valuemax': WIDTH.most,
  };
  for (const [name, value] of Object.entries(more)) edge.setAttribute(name, value);
  edge.addEventListener('pointerdown', (ev) => dragEdge(ctx, again, ev));
  edge.addEventListener('dblclick', () => size(WIDTH.start));
  edge.addEventListener('keydown', (ev) => {
    const turn = isFromRight(side.frame) ? -1 : 1;
    const by = { ArrowLeft: -WIDTH.step * turn, ArrowRight: WIDTH.step * turn }[ev.key];
    if (!by) return;
    ev.preventDefault();
    size(side.bar.offsetWidth + by);
  });
  const toggle = () => {
    const { bar, strip } = side;
    const had = [bar, strip].find((part) => part.contains(doc.activeElement));
    fold(ctx, !isAway(ctx));
    again();
    // The focus can't stay in the one that goes, so it is for the button that brings that one back.
    const goes = isAway(ctx) ? bar : strip;
    if (had !== goes) return;
    const key = had === bar ? 'side-unfold' : 'side-fold';
    [...(had === bar ? strip : bar).querySelectorAll('button')].find((el) => el.dataset.k === key)?.focus();
    // A phone has no strip. There it was opened from Navigate.
    if (had === bar && bar.contains(doc.activeElement) === false && !strip.contains(doc.activeElement))
      side.main.querySelector?.('[data-k="p-navigate"]')?.focus();
  };
  Object.assign(side, { toggle });
  side.main.addEventListener('pointerdown', () => {
    if (isOver(ctx) && side.isLaidOver) toggle();
  });
  doc.defaultView?.addEventListener?.('resize', again);
  doc.addEventListener?.('keydown', (ev) => {
    if (ev.key !== '\\' || !(isMac() ? ev.metaKey : ev.ctrlKey) || ev.altKey || ev.shiftKey) return;
    if (!side.main.getClientRects?.().length || isBehind(doc, side.frame)) return;
    ev.preventDefault();
    toggle();
  });
}

/** Opens the whole bar over the note, from a phone, which has no strip. */
export function showWhole(ctx) {
  const { side } = ctx;
  if (isAway(ctx)) side.toggle();
  [...side.bar.querySelectorAll('button')].find((el) => el.dataset.k === 'side-fold')?.focus();
}

const keys = () => (isMac() ? ['Meta+\\', say('mac')] : ['Control+\\', say('other')]);

/** The button in the bar that folds it away. */
export const foldButton = (ctx) =>
  withKeys(
    barButton(ctx.doc, { key: 'side-fold', label: say('fold'), iconName: 'fold', run: () => ctx.side.toggle() }),
    ...keys(),
  );

/** Shows the bar or the strip, and draws what is on the strip. */
export function drawFold(ctx) {
  const { doc, side } = ctx;
  const { frame, edge, strip, toggle } = side;
  const isFolded = isAway(ctx);
  frame.classList.toggle('is-side-away', isFolded);
  showWidth(ctx);
  edge.setAttribute('aria-label', say('edge'));
  edge.title = say('hint');
  strip.textContent = '';
  // In a narrow window the bar opens beside the strip, and not in place of it.
  if (!isFolded && !isOver(ctx)) return;
  // Which of two places is a choice, and the bar has the room to ask.
  const openPlaces = () => {
    Object.assign(side, { showsPlaces: true, listsFor: ctx.local.activeContainerId });
    toggle();
  };
  const { back, up } = wayButtons(ctx, { openPlaces });
  const search = () => openPalette() || ctx.screen.find.toggle();
  strip.append(
    withKeys(
      barButton(doc, {
        key: 'side-unfold',
        label: say(isFolded ? 'unfold' : 'fold'),
        iconName: isFolded ? 'unfold' : 'fold',
        run: toggle,
      }),
      ...keys(),
    ),
    barButton(doc, { key: 'strip-search', label: say('search'), iconName: 'search', run: search }),
    wayButton(doc, 'strip-back', 'back', back),
    wayButton(doc, 'strip-up', 'up', up),
  );
}
