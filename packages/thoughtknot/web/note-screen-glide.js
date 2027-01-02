// Items glide to where they go when their order changes, and back when that is undone (#3398). With reduced motion on,
// they are simply there.

import { canvasOf, roomBefore, spotOf } from './item-place.js';
import { boxOf, slotOf } from './item-size.js';
import { turnOfBox, turnedStep } from './item-turn.js';

const ITEM = '[data-node-id]';
const GLIDE_MS = 220;
const keyOf = (el) => `${el.parentElement.closest(ITEM)?.dataset.nodeId}>${el.dataset.nodeId}`;
const isStill = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== false;

/**
 * Says of an item of the canvas that it is well outside the view, without measuring it. What is inside it is not far by
 * this, but that is near only when it is. One that is open for reading can be higher than its place.
 */
function farFrom(ui, canvas, zoom, view) {
  if (!canvas) return () => false;
  const { top } = canvas.getBoundingClientRect();
  const slack = view.height + 600;
  return (el) => {
    const slot = el.parentElement;
    const spot = slot?.parentElement === canvas ? spotOf(slot) : null;
    return Boolean(spot) && (top + spot.b * zoom < view.top - slack || top + spot.t * zoom > view.bottom + slack);
  };
}

/** Where the items are now, measured in the note, so that scrolling does not count. */
function placesNow({ ui }) {
  const root = ui.treeHost.getBoundingClientRect();
  const view = ui.scroll.getBoundingClientRect();
  // A canvas that got room on the left or above it is not a move of its items. The view goes along with it.
  const canvas = canvasOf(ui.treeHost.querySelector('.is-root'));
  const zoom = Number(ui.treeHost.style.zoom) || 1;
  const [dx, dy] = canvas ? roomBefore(canvas).map((n) => n * zoom) : [0, 0];
  const at = new Map();
  const isFar = farFrom(ui, canvas, zoom, view);
  for (const el of ui.treeHost.querySelectorAll(ITEM)) {
    if (isFar(el)) continue;
    const { left, top, bottom, height } = boxOf(el);
    const isNear = bottom > view.top - view.height && top < view.bottom + view.height;
    if (isNear && height > 0 && el.tagName !== 'TR')
      at.set(keyOf(el), { el, x: left - root.left - dx, y: top - root.top - dy });
  }
  return at;
}

/** Remembers where the items are, just before they change. `from` is where those that were dragged are let go. */
export function holdPlaces(ctx, from = null) {
  if (isStill() || !ctx.ui.treeHost.animate) return;
  if (ctx.local.glide && !from && !ctx.local.glide.started) return;
  const at = placesNow(ctx);
  ctx.local.glide = { at, from, started: null };
}

/** Lets the items glide from where they were, after they are drawn. A second drawing carries on where the first was. */
export function glide(ctx) {
  const { local, ui } = ctx;
  const { glide: held } = local;
  if (!held) return;
  held.started ??= performance.now();
  const gone = performance.now() - held.started;
  if (gone >= GLIDE_MS) {
    local.glide = null;
    return;
  }
  const root = ui.treeHost.getBoundingClientRect();
  // The page can be zoomed, and then what is measured is not what is moved.
  const zoom = Number(ui.treeHost.style.zoom) || 1;
  // Measured on its way, the bar of an item would stay where the item only passed by.
  clearTimeout(held.timer);
  held.timer = setTimeout(() => ctx.followItem?.(), GLIDE_MS - gone + 20);
  held.timer.unref?.();
  const moved = new Map();
  for (const [key, { el, x, y }] of placesNow(ctx)) {
    const lifted = held.from?.get(el.dataset.nodeId);
    const was = lifted ? { x: lifted.x - root.left, y: lifted.y - root.top } : held.at.get(key);
    if (!was) continue;
    const by = [was.x - x, was.y - y];
    moved.set(el, by);
    // What is inside an item goes along with it.
    const [outX, outY] = moved.get(el.parentElement.closest(ITEM)) ?? [0, 0];
    const [dx, dy] = [(by[0] - outX) / zoom, (by[1] - outY) / zoom];
    if (Math.hypot(dx, dy) < 1) continue;
    // The box around an item with a height of its own would cut it off.
    const box = slotOf(el)?.classList.contains('has-height') ? slotOf(el) : el;
    // In one that is turned, right is not to the right.
    const [from, to] = turnOfBox(slotOf(el)) ? turnedStep([dx, dy], -turnOfBox(slotOf(el))) : [dx, dy];
    const run = box.animate([{ transform: `translate(${from}px, ${to}px)` }, { transform: 'none' }], {
      duration: GLIDE_MS,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    });
    run.currentTime = gone;
  }
}
