// The corner of the selected item (#3398). Dragging it changes the size, and a press shows the sizes to choose from.

import { isFromRight } from './note-way.js';
import {
  ACROSS,
  HEIGHT,
  acrossIn,
  boxOf,
  heightIn,
  isSmall,
  lookOf,
  naturalHeight,
  placeFor,
  sizePatch,
  slotOf,
  stopTrying,
  trySizes,
} from './item-size.js';
import { onScreen, turnOfBox, turnedAround } from './item-turn.js';
import { free, hold } from './note-screen-hold.js';
import { drawLines } from './note-screen-map-drag.js';
import { mapSizeAt } from './note-screen-map-size.js';
import { mk } from './note-screen-menus.js';
import { bindTurner, followTurner, showTurner } from './note-turn-map.js';
import {
  CHOICES,
  gapOf,
  openSizes,
  placeNow,
  saveSize,
  scaleOf,
  sizable,
  sizeRow,
  sizeShown,
} from './note-screen-size.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenSizer', {
  sizeOf: 'Size of {name}. Drag the corner, or press to choose',
  dragToSize: 'Drag to change the size, or press to choose',
});

/** How close to the height of the contents a drag goes back to fitting them, and how far a press may slip. */
const NEAR = 10;
const SLIP = 5;

/** Puts the corner on the selected item, or hides it. */
export function showSizer(ctx, el) {
  const { ui } = ctx;
  if (!ui.sizer) return;
  // In a note that is turned, a drag would go another way than the pointer.
  const it = turnedAround(slotOf(el)?.parentElement) ? null : sizable(ctx, el);
  ui.sizer.hidden = !it;
  ctx.local.sizing = it;
  showTurner(ctx, it);
  if (!it) return;
  const name = it.what.nodes[0].title || untitled();
  ui.sizer.setAttribute('aria-label', say('sizeOf', { name }));
  ui.sizer.title = say('dragToSize');
  ui.sizer.classList.toggle('is-down', !['grid', 'spatial'].includes(it.mode));
  followSizer(ctx);
}

/** Whether an item grows to the left: beside others, in a note that is read from the right. A map grows to the right. */
function endsLeft(el) {
  const note = el.parentElement?.closest('[data-node-id]');
  return isFromRight(note) && !note.classList.contains('layout-spatial');
}

/** Where the corner to drag is. On an item that is turned it is somewhere else than at the end of the box round it. */
function cornerOf(el) {
  const slot = slotOf(el);
  if (!turnOfBox(slot)) return boxOf(el);
  const [right, bottom] = onScreen(slot, [slot.offsetWidth / 2, slot.offsetHeight / 2]);
  return { left: right, right, bottom };
}

/** Keeps the corner on its item while the note is scrolled. */
export function followSizer(ctx) {
  followTurner(ctx);
  const { ui, hostEl, local } = ctx;
  if (!ui.sizer || ui.sizer.hidden || !local.sizing) return;
  const at = cornerOf(local.sizing.el);
  const view = ui.scroll.getBoundingClientRect();
  const host = hostEl.getBoundingClientRect();
  const isOut = at.bottom < view.top + 8 || at.bottom > view.bottom + 8;
  ui.sizer.style.visibility = isOut ? 'hidden' : '';
  // All of it stays on the screen, or a phone would scroll sideways.
  const isLeft = endsLeft(local.sizing.el);
  const x = isLeft
    ? Math.max(at.left - host.left - 20, 0)
    : Math.max(0, Math.min(at.right - host.left - 24, host.width - 44));
  ui.sizer.classList.toggle('is-left', isLeft);
  ui.sizer.style.left = `${Math.round(x)}px`;
  ui.sizer.style.top = `${Math.round(at.bottom - host.top - 24)}px`;
}

/** What a drag of the corner asks for. */
function sizeAt(ctx, drag, ev) {
  const { it, from, look } = drag;
  if (it.mode === 'spatial') return mapSizeAt(ctx, drag, ev);
  const { clientX: x, clientY: y } = ev;
  const { tier, mode, body } = it;
  const { scale, width, height, fits } = from;
  const change = {};
  if (mode === 'grid' && Math.abs(x - from.x) > SLIP) {
    const gap = gapOf(body);
    const part = (body.clientWidth + gap) / ACROSS;
    const want = (width + (x - from.x) * (endsLeft(it.el) ? -1 : 1)) / scale;
    const far = (n) => Math.abs(n * part - gap - want);
    const across = CHOICES[tier].reduce((best, n) => (far(n) < far(best) ? n : best));
    if (across !== acrossIn(look, tier)) change.across = across;
  }
  if (Math.abs(y - from.y) > SLIP && !isSmall(it.el)) {
    const want = Math.round(Math.max(HEIGHT.least, Math.min((height + (y - from.y)) / scale, HEIGHT.most)));
    const next = Math.abs(want - fits) < NEAR ? null : want;
    if (next !== heightIn(look, tier)) change.height = next;
  }
  return change;
}

/** The corner of the selected item. Dragging it changes the size, and a press shows the sizes to choose from. */
export function bindSizer(ctx) {
  const { doc, ui, hostEl, local } = ctx;
  const b = mk(doc, 'button', 'tk-sizer');
  Object.assign(b, { type: 'button', hidden: true });
  Object.assign(b.dataset, { k: 'item-size-corner', panel: 'size' });
  b.setAttribute('aria-haspopup', 'dialog');
  b.setAttribute('aria-expanded', 'false');
  ui.sizer = b;
  // For the menu of several items, which this module needs itself.
  ctx.sizeRow = (...given) => sizeRow(ctx, ...given);
  hostEl.appendChild(b);
  bindTurner(ctx);
  let drag = null;
  const show = (change) => {
    const { it, place } = drag;
    trySizes([[slotOf(it.el), { ...place, ...sizePatch(place, change, it.tier === 'narrow') }, change.by]]);
    followSizer(ctx);
  };
  const end = () => {
    const was = drag;
    drag = null;
    hostEl.classList.remove('is-sizing');
    drawLines(ctx, null);
    return was;
  };
  /** Nothing can be measured on an item that was drawn again meanwhile, so a drag of it ends without a change. */
  const isGone = () => {
    if (drag.it.el.isConnected !== false) return false;
    end();
    void free(ctx);
    return true;
  };
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    const it = sizable(ctx, local.sizing?.el);
    if (it && !b.wasDragged) openSizes(ctx, it, b);
    b.wasDragged = false;
  };
  b.addEventListener('pointerdown', (ev) => {
    // A window that was made larger or smaller since can have another amount of room.
    const it = !ev.button && !drag ? sizable(ctx, local.sizing?.el) : null;
    if (!it) return;
    // What an area only lists has no place that is stored, and its box still says which item it is.
    const own = placeFor(slotOf(it.el));
    // An item can be in the note twice, and then the one that is held is the one to change.
    const place = own?.rev ? own : { ...own, ...placeNow(ctx, it.what.from, it.what.nodes[0].id) };
    hold(ctx);
    const { width, height } = sizeShown(it.el);
    const from = { x: ev.clientX, y: ev.clientY, width, height, scale: scaleOf(it.el), fits: naturalHeight(it.el) };
    b.wasDragged = false;
    drag = { id: ev.pointerId, it, place, look: lookOf(place), from, change: {} };
    b.setPointerCapture?.(ev.pointerId);
  });
  b.addEventListener('pointermove', (ev) => {
    if (drag?.id !== ev.pointerId || isGone()) return;
    if (!b.wasDragged && Math.hypot(ev.clientX - drag.from.x, ev.clientY - drag.from.y) <= SLIP) return;
    b.wasDragged = true;
    hostEl.classList.add('is-sizing');
    drag.change = sizeAt(ctx, drag, ev);
    show(drag.change);
  });
  b.addEventListener('pointerup', (ev) => {
    if (drag?.id !== ev.pointerId || isGone()) return;
    const { it, change } = end();
    const isNew = Object.keys(change).length > 0;
    void free(ctx, isNew ? () => ctx.screen.run(() => saveSize(ctx, it, change)) : null);
  });
  const stop = () => {
    if (!drag) return;
    stopTrying(slotOf(drag.it.el), drag.place);
    followSizer(ctx);
    end();
    void free(ctx);
  };
  b.addEventListener('pointercancel', (ev) => drag?.id === ev.pointerId && stop());
  // Nothing else may act on Escape while the corner is held, such as closing the screen.
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (!drag || ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      stop();
    },
    true,
  );
}
