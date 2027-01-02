// The bar for a highlight or for selected words, and the two handles at the ends of a highlight (#3377).

import { dragTo, placeOfSpot, spotAt, stepBy } from './drawn-words.js';
import {
  bindMarks,
  drawAllMarks,
  highlightChosen,
  leaveMark,
  markBy,
  moveMark,
  saveMarks,
  shownMark,
  wordsAround,
} from './note-screen-highlights.js';
import { commentButton, commentOnChosen, drawPins } from './note-screen-comments.js';
import { copyLink, copyWordsLink, linkButton } from './note-link.js';
import { free, hold } from './note-screen-hold.js';
import { drawInkOn, inkIn } from './note-screen-ink.js';
import { inkButtons } from './note-screen-ink-bar.js';
import { markColourName } from './note-screen-ink-dots.js';
import { drawPickedInk } from './note-screen-ink-pick.js';
import { barButton, isMac, keepFocus, mk, placeBeside, withKeys } from './note-screen-menus.js';
import { ITEM } from './note-screen-pick.js';
import { offerTicks } from './note-screen-to-do.js';
import { showWays } from './note-way.js';
import { plainWords } from './note-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenHighlightBar', {
  startEarlier: 'Start one word earlier',
  startLater: 'Start one word later',
  endEarlier: 'End one word earlier',
  endLater: 'End one word later',
  drawingRemoved: 'Drawing removed.',
  highlightRemoved: 'Highlight removed.',
  removeDrawing: 'Remove the drawing',
  removeHighlight: 'Remove the highlight',
  highlightNow: 'Colour of the highlight: {colour}.',
  done: 'Done',
  longerShorter: 'Longer or shorter',
  unselect: 'Unselect',
  selectWhereBelongs: 'Select where this belongs: "{words}"',
  placeHere: 'Place it here',
  placeShort: 'Place here',
  drawingPlaced: 'Drawing placed.',
  highlightPlaced: 'Highlight placed.',
  notNow: 'Not now',
  highlight: 'Highlight',
  copyLink: 'Copy link',
  startHandle: 'Start of the highlight. Left and Right move it.',
  endHandle: 'End of the highlight. Left and Right move it.',
  drawing: 'Drawing',
  selectedWords: 'Selected words',
});

/** Below the words, the bar leaves room for the handles, or for those of the device. */
const UNDER = 28;
const COLORS = Object.freeze(['yellow', 'green', 'blue', 'pink', 'orange']);
const STEPS = Object.freeze([
  ['start', -1, 'startEarlier', 'M11 6l-6 6 6 6M5 12h9M19 5v14'],
  ['start', 1, 'startLater', 'M8 6l6 6-6 6M14 12H5M19 5v14'],
  ['end', -1, 'endEarlier', 'M16 6l-6 6 6 6M10 12h9M5 5v14'],
  ['end', 1, 'endLater', 'M13 6l6 6-6 6M19 12h-9M5 5v14'],
]);

const step = (ctx, id, side, by) =>
  moveMark(ctx, id, (mark) => {
    const next = mark.place && stepBy(wordsAround(ctx, mark), mark.place, side, by);
    return next && { part: mark.place.part, ...next };
  });

const closeButton = (ctx, label) =>
  barButton(ctx.doc, { key: 'hl-close', label, iconName: 'close', run: () => leaveMark(ctx) });

function removeButton(ctx, mark) {
  const remove = () =>
    saveMarks(
      ctx,
      mark.node_id,
      (marks) => {
        const now = marks.find((one) => one.id === mark.id);
        return now && { remove: [{ id: now.id, seen: now.seen }] };
      },
      mark.drawing ? say('drawingRemoved') : say('highlightRemoved'),
    );
  return barButton(ctx.doc, {
    key: 'hl-remove',
    label: mark.drawing ? say('removeDrawing') : say('removeHighlight'),
    iconName: 'bin',
    run: remove,
  });
}

function colorButtons(ctx, mark) {
  return COLORS.map((color) => {
    const paint = () => {
      ctx.local.hl.color = color;
      const make = (marks) => {
        const now = marks.find((one) => one.id === mark.id);
        if (!now?.place || now.color === color) return null;
        return { change: [{ id: now.id, seen: now.seen, words: now.words, ...now.place, color }] };
      };
      return saveMarks(ctx, mark.node_id, make, say('highlightNow', { colour: markColourName(color) }));
    };
    const label = markColourName(color);
    const button = barButton(ctx.doc, { key: `hl-${color}`, label, pressed: mark.color === color, run: paint });
    button.append(mk(ctx.doc, 'span', 'tk-hl-dot'));
    button.dataset.color = color;
    return button;
  });
}

function pickedButtons(ctx, mark) {
  const { doc, local } = ctx;
  const { hl } = local;
  const size = (isSizing) => () => {
    hl.isSizing = isSizing;
    ctx.drawMarks();
    ctx.ui.markBar.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
  };
  if (hl.isSizing) {
    const words = wordsAround(ctx, mark);
    const steps = STEPS.map(([side, by, key, path]) => {
      const run = () => step(ctx, mark.id, side, by);
      const button = barButton(doc, { key: `hl-${side}${by}`, label: say(key), iconName: 'close', run });
      button.querySelector('path')?.setAttribute('d', path);
      button.disabled = !stepBy(words, mark.place, side, by);
      return button;
    });
    return [...steps, barButton(doc, { key: 'hl-sized', label: say('done'), text: say('done'), run: size(false) })];
  }
  const isDrawn = shownMark(ctx, mark.id).length > 0;
  return [
    ...colorButtons(ctx, mark),
    ...(isDrawn
      ? [barButton(doc, { key: 'hl-size', label: say('longerShorter'), iconName: 'size', run: size(true) })]
      : []),
    ...linkButton(ctx, 'hl-link', () => copyLink(ctx, mark.node_id, mark.id)),
    removeButton(ctx, mark),
    closeButton(ctx, say('unselect')),
  ];
}

function placingButtons(ctx, mark) {
  const { doc, local } = ctx;
  const { chosen } = local.hl;
  const status = mk(doc, 'span', 'tk-hl-say', say('selectWhereBelongs', { words: plainWords(mark.words, 60) }));
  status.setAttribute('role', 'status');
  const place = barButton(doc, {
    key: 'hl-place',
    label: say('placeHere'),
    text: say('placeShort'),
    iconName: 'check',
    run: () => {
      const [to] = local.hl.chosen.parts;
      Object.assign(local.hl, { placing: null, chosen: null, picked: mark.drawing ? null : mark.id });
      doc.getSelection?.()?.removeAllRanges();
      return moveMark(ctx, mark.id, () => to, mark.drawing ? say('drawingPlaced') : say('highlightPlaced'));
    },
  });
  place.disabled = chosen?.id !== mark.node_id;
  return [status, place, removeButton(ctx, mark), closeButton(ctx, say('notNow'))];
}

function chosenButtons(ctx) {
  const { doc, local } = ctx;
  const node = local.nodes.find((n) => n.id === local.hl.chosen.id);
  const comment = ctx.canComment(node) ? [commentButton(ctx, () => commentOnChosen(ctx))] : [];
  if (!ctx.canEditWords(node)) return [...comment, closeButton(ctx, say('unselect'))];
  const props = { key: 'hl-make', label: say('highlight'), text: say('highlight'), iconName: 'highlight' };
  const make = barButton(doc, { ...props, run: () => highlightChosen(ctx) });
  const keys = isMac() ? '⇧⌘H' : 'Ctrl+Shift+H';
  const link = linkButton(ctx, 'hl-link', () => copyWordsLink(ctx), say('copyLink'));
  return [withKeys(make, 'Control+Shift+H Meta+Shift+H', keys), ...comment, ...link, closeButton(ctx, say('unselect'))];
}

/** Where one end of some words is on the screen. */
function endOf(its, side) {
  const rects = its.at(side === 'start' ? 0 : -1)?.getClientRects?.() || [];
  const rect = side === 'start' ? rects[0] : rects[rects.length - 1];
  return rect ? { x: side === 'start' ? rect.left : rect.right, bottom: rect.bottom, height: rect.height } : null;
}

/** Keeps the bar and the handles where the highlight is, while the note is scrolled or zoomed. */
function follow(ctx) {
  const { hostEl, local, ui } = ctx;
  const { hl } = local;
  if (ui.markBar.hidden) return;
  const its = hl.picked ? shownMark(ctx, hl.picked) : [];
  if (local.ink.picked && !local.ink.draft) drawPickedInk(ctx);
  const at = local.ink.picked ? ui.inkBox : hl.chosen && !hl.placing ? hl.chosen.range : its[0];
  // On a touch screen the device's own menu for selected words is above them.
  const isBelow = Boolean(hl.chosen) && Boolean(globalThis.matchMedia?.('(pointer: coarse)').matches);
  ui.markBar.classList.toggle('is-foot', !at);
  if (at) placeBeside(ctx, at, ui.markBar, { isBelow, gap: UNDER });
  else Object.assign(ui.markBar.style, { top: '', left: '', visibility: '' });
  if (local.ink.picked) {
    // The handle that turns a drawing is on the side where the bar is not.
    const [bar, its] = [ui.markBar, ui.inkBox].map((el) => el.getBoundingClientRect?.() ?? {});
    ui.inkBox.classList.toggle('is-bar-under', bar.top >= its.bottom);
  }
  const box = hostEl.getBoundingClientRect?.();
  const view = ui.scroll.getBoundingClientRect?.();
  for (const [side, handle] of Object.entries(ui.markEnds)) {
    const end = endOf(its, side);
    handle.hidden = !end || end.bottom - end.height < view.top - 4 || end.bottom > view.bottom + 4;
    if (!handle.hidden)
      Object.assign(handle.style, { left: `${end.x - box.left}px`, top: `${end.bottom - box.top}px` });
  }
}

/** Dragging a handle, or the arrow keys while it has the focus, makes a highlight longer or shorter by whole words. */
function makeHandle(ctx, side) {
  const { doc, local, hostEl } = ctx;
  const { hl } = local;
  const handle = mk(doc, 'button', `tk-hl-end is-${side}`);
  handle.type = 'button';
  handle.hidden = true;
  handle.dataset.k = `hl-end-${side}`;
  handle.setAttribute('aria-label', side === 'start' ? say('startHandle') : say('endHandle'));
  let drag = null;
  const show = ({ start, end }) => {
    const [a, b] = [spotAt(drag.body, start), spotAt(drag.body, end)];
    if (a && b) doc.getSelection()?.setBaseAndExtent(a.node, a.offset, b.node, b.offset);
  };
  const stop = () => {
    const was = drag;
    drag = null;
    hl.isHeld = false;
    doc.getSelection?.()?.removeAllRanges();
    hostEl.classList.remove('is-sizing');
    return was;
  };
  handle.addEventListener('pointerdown', (ev) => {
    const mark = markBy(local, hl.picked);
    const its = mark ? shownMark(ctx, mark.id) : [];
    if (its.length === 0 || ev.button) return;
    ev.preventDefault();
    ev.stopPropagation();
    hl.isHeld = true;
    hold(ctx);
    // The handle hangs under the words, so what counts is the place it is the end of.
    const end = endOf(its, side);
    const by = { x: ev.clientX - end.x, y: ev.clientY - (end.bottom - end.height / 2) };
    drag = { mark, words: wordsAround(ctx, mark), body: its[0].closest('[data-words]'), by, to: null };
    handle.setPointerCapture?.(ev.pointerId);
    // The words under the finger have to be found, and not the handles or the bar.
    hostEl.classList.add('is-sizing');
  });
  handle.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const [x, y] = [ev.clientX - drag.by.x, ev.clientY - drag.by.y];
    const spot = doc.caretPositionFromPoint?.(x, y);
    const old = spot ? null : doc.caretRangeFromPoint?.(x, y);
    const at = placeOfSpot(drag.body, spot?.offsetNode ?? old?.startContainer, spot?.offset ?? old?.startOffset);
    if (at === null) return;
    drag.to = dragTo(drag.words, drag.mark.place, side, at);
    show(drag.to);
    const end = doc.getSelection()?.rangeCount ? endOf([doc.getSelection().getRangeAt(0)], side) : null;
    const box = hostEl.getBoundingClientRect();
    if (end) Object.assign(handle.style, { left: `${end.x - box.left}px`, top: `${end.bottom - box.top}px` });
  });
  handle.addEventListener('pointerup', () => {
    if (!drag) return;
    const { mark, to } = stop();
    const isNew = to && (to.start !== mark.place.start || to.end !== mark.place.end);
    if (!isNew) follow(ctx);
    void free(ctx, isNew ? () => moveMark(ctx, mark.id, () => ({ part: mark.place.part, ...to })) : null);
  });
  const giveUp = () => {
    if (drag) stop();
    follow(ctx);
    void free(ctx);
  };
  handle.addEventListener('pointercancel', giveUp);
  // Nothing else may act on Escape while the handle is held.
  const onEscape = (ev) => {
    if (!drag || ev.key !== 'Escape') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    giveUp();
  };
  doc.addEventListener?.('keydown', onEscape, true);
  handle.addEventListener('keydown', (ev) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (!by || !hl.picked) return;
    ev.preventDefault();
    ev.stopPropagation();
    void step(ctx, hl.picked, side, by);
  });
  hostEl.appendChild(handle);
  return handle;
}

/** Draws the highlights, and the bar for the one that is picked. */
function draw(ctx, done, onlyMoved) {
  const { doc, local, ui, hostEl } = ctx;
  const { hl } = local;
  offerTicks(ctx);
  if (!onlyMoved) showWays(ctx);
  drawPins(ctx);
  ctx.drawReasons();
  drawAllMarks(ctx, done, (el, id, part) => drawInkOn(ctx, el, inkIn(local, id, part)));
  for (const el of ui.treeHost.querySelectorAll?.('.tk-hl.is-on') || []) el.classList.remove('is-on');
  const usable = (mark) => mark && ctx.canEditWords(local.nodes.find((n) => n.id === mark.node_id)) && mark;
  const placing = usable(markBy(local, hl.placing));
  const isOpen = placing && placing.node_id === local.activeContainerId;
  let picked = usable(markBy(local, hl.picked));
  // Another note was opened, so it is not on the screen any more.
  const isHere = (id) => [...(ui.treeHost.querySelectorAll?.(ITEM) || [])].some((el) => el.dataset.nodeId === id);
  if (picked && !isHere(picked.node_id)) picked = hl.picked = null;
  // While it is being saved it is not in the list yet, and then it stays picked.
  if (!isOpen) hl.placing = null;
  let buttons = [];
  const isInk = drawPickedInk(ctx);
  ctx.timeline?.afterInk();
  if (isInk) buttons = inkButtons(ctx);
  else if (isOpen) buttons = placingButtons(ctx, placing);
  else if (picked?.place) buttons = pickedButtons(ctx, picked);
  else if (hl.chosen) buttons = chosenButtons(ctx);
  for (const el of picked ? shownMark(ctx, picked.id) : []) el.classList.add('is-on');
  keepFocus(doc, ui.markBar, () => {
    ui.markBar.textContent = '';
    ui.markBar.append(...buttons);
  });
  ui.markBar.hidden = buttons.length === 0;
  ui.markBar.setAttribute(
    'aria-label',
    isInk ? say('drawing') : hl.chosen && !isOpen ? say('selectedWords') : say('highlight'),
  );
  hostEl.classList?.toggle('has-mark', buttons.length > 0);
  // On a phone a message goes above the bar, however many rows that has.
  // A hidden one has no height, and asking for it would make the browser lay out the whole note (#3942).
  const high = (!ui.markBar.hidden && ui.markBar.offsetHeight) || 74;
  hostEl.style.setProperty?.('--note-mark-bar', `${high}px`);
  for (const handle of Object.values(ui.markEnds)) handle.hidden = true;
  follow(ctx);
}

export function bindHighlights(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  local.hl = { picked: null, chosen: null, placing: null, isSizing: false, isHeld: false, color: COLORS[0] };
  ui.markBar = mk(doc, 'div', 'tk-note-item tk-mark-bar');
  ui.markBar.hidden = true;
  ui.markBar.setAttribute('role', 'toolbar');
  // The selected words stay selected while a button is pressed.
  ui.markBar.addEventListener('mousedown', (ev) => ev.preventDefault());
  hostEl.appendChild(ui.markBar);
  ui.markEnds = { start: makeHandle(ctx, 'start'), end: makeHandle(ctx, 'end') };
  const done = new WeakSet();
  // After items only moved, each is read from the same side as before.
  ctx.drawMarks = ({ onlyMoved = false } = {}) => draw(ctx, done, onlyMoved);
  ctx.followMark = () => follow(ctx);
  bindMarks(ctx);
}
