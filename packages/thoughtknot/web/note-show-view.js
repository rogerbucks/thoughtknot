// What a presentation does to the page (#3337, section 12): it moves the note so that one item, or all of it, fills the
// screen, and dims the rest. The note itself is not changed, and gets its place back at the end.

import { isShownInWords } from './note-embed-line.js';
import { boxElOf, slotOf } from './item-size.js';
import { othersOf } from './note-timeline-look.js';

const ITEM = '[data-node-id]';
/** Below this width a screen is a phone, as in the stylesheet. */
const PHONE = 700;
/** How far words are made larger at most, and smaller for one item. */
const MOST = Object.freeze({ phone: 1.6, wide: 2.4 });
const LEAST = 0.8;
/** Room for the buttons at the foot, and for the title above the whole note. */
export const FOOT = 76;
export const TITLE = 84;

/** The items of the open note itself that can be seen, in the order they are on the page. */
export const itemsOfNote = ({ ui }) =>
  [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])].filter(
    (el) =>
      !el.classList.contains('is-root') &&
      !isShownInWords(el) &&
      el.parentElement?.closest(ITEM)?.classList.contains('is-root') &&
      el.getClientRects?.().length !== 0,
  );

/** Where these are in the note, whatever size the note is shown at. */
export function placesOf({ ui }, els) {
  const { stageBody } = ui;
  // Without the moves of a timeline, because this is about where the item belongs.
  stageBody.classList.add('is-measured');
  const all = stageBody.getBoundingClientRect();
  const boxes = els.map((el) => el.getBoundingClientRect());
  stageBody.classList.remove('is-measured');
  const by = all.width / (stageBody.offsetWidth || 1) || 1;
  return boxes.map((box) => ({
    ...{ x: (box.left - all.left) / by, y: (box.top - all.top) / by },
    ...{ w: box.width / by, h: box.height / by },
  }));
}

export const placeOf = (ctx, el) => placesOf(ctx, [el])[0];

/**
 * The size and place that shows `box` in the middle of `room`. An item that is much taller than the screen is as wide as
 * the screen, from its top, because words that are too small help nobody.
 */
export function fitIn(box, room, { isItem }) {
  const isPhone = room.w <= PHONE;
  const edge = isPhone ? 10 : 40;
  const top = isItem ? edge : TITLE;
  const [w, h] = [room.w - 2 * edge, room.h - top - FOOT];
  const most = isPhone ? MOST.phone : MOST.wide;
  const both = Math.min(most, w / (box.w || 1), h / (box.h || 1));
  const isLong = isItem && both < LEAST;
  const by = isLong ? Math.min(1, w / (box.w || 1)) : both;
  const down = isLong ? 0 : Math.max(0, (h - box.h * by) / 2);
  return { by, x: edge + (w - box.w * by) / 2 - box.x * by, y: top + (isItem ? down : 0) - box.y * by };
}

export const isPhone = ({ ui }) => ui.scroll.clientWidth <= PHONE;

/** Moves the note so that a slide is as large as fits under its title. One that goes on shows a page of it. */
export function moveTo({ ui, hostEl }, box, { page = null, both, least }) {
  const { scroll, stageBody } = ui;
  const small = isPhone({ ui });
  const edge = small ? 10 : 40;
  const [w, h] = [scroll.clientWidth - 2 * edge, scroll.clientHeight - TITLE - FOOT];
  const wide = w / (box.w || 1);
  const by = page === null ? Math.min(small ? MOST.phone : MOST.wide, wide, h / (box.h || 1)) : Math.min(wide, least);
  const down = page === null ? Math.max(0, (h - box.h * by) / 2) : -page * (h / least - both) * by;
  const [x, y] = [edge + (w - box.w * by) / 2 - box.x * by, TITLE + down - box.y * by];
  Object.assign(scroll, { scrollLeft: 0, scrollTop: 0 });
  hostEl.classList.add('is-show-quick');
  stageBody.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${by.toFixed(4)})`;
}

/** Where all of the note is. On a canvas its items can be outside the page. */
function wholeOf(ctx) {
  const boxes = [ctx.ui.treeHost, ...itemsOfNote(ctx).map((el) => slotOf(el) ?? el)]
    .map((el) => placeOf(ctx, el))
    .filter(({ w, h }) => w > 0 && h > 0);
  const [x, y] = ['x', 'y'].map((at) => Math.min(...boxes.map((box) => box[at])));
  const [right, bottom] = [
    ['x', 'w'],
    ['y', 'h'],
  ].map(([at, by]) => Math.max(...boxes.map((box) => box[at] + box[by])));
  return boxes.length > 0 ? { x, y, w: right - x, h: bottom - y } : { x: 0, y: 0, w: 0, h: 0 };
}

/** Whether the words are too small to read when the whole note is on the screen, such as a wide canvas on a phone. */
export function isSmallWhole(ctx) {
  const { clientWidth: w, clientHeight: h } = ctx.ui.scroll;
  if (!ctx.ui.stageBody.getBoundingClientRect) return false;
  return fitIn(wholeOf(ctx), { w, h }, { isItem: false }).by < LEAST;
}

/** Moves the note to an item, or to all of it. */
export function aimAt(ctx, el, { isQuick = false } = {}) {
  const { ui, hostEl } = ctx;
  const { scroll, stageBody } = ui;
  if (!stageBody.getBoundingClientRect) return;
  Object.assign(scroll, { scrollLeft: 0, scrollTop: 0 });
  const { by, x, y } = fitIn(
    el ? placeOf(ctx, slotOf(el) ?? el) : wholeOf(ctx),
    { w: scroll.clientWidth, h: scroll.clientHeight },
    { isItem: Boolean(el) },
  );
  hostEl.classList.toggle('is-show-quick', isQuick);
  stageBody.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${by.toFixed(4)})`;
}

/** Dims everything beside an item. Without one, nothing is dimmed. */
export function lightUp({ ui }, el) {
  const all = [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])].filter((one) => !one.classList.contains('is-root'));
  const dimmed = new Set(el ? othersOf(all, el) : []);
  for (const one of all) boxElOf(one).classList.toggle('is-show-dim', dimmed.has(one));
}

/** Leaves out the items of the note that are not checked, or shows them again. */
export function leaveOut({ ui, local }, isOnlyChecked) {
  const byId = new Map(local.nodes.map((n) => [n.id, n]));
  for (const el of ui.treeHost.querySelectorAll?.(ITEM) ?? []) {
    const isOut = isOnlyChecked && byId.get(el.dataset.nodeId)?.trust_status !== 'official';
    (slotOf(el) ?? el).classList.toggle('is-show-out', isOut && !el.classList.contains('is-root'));
  }
}

/** The note as it was. */
export function letGo(ctx) {
  const { ui, hostEl } = ctx;
  ui.stageBody.style.transform = '';
  hostEl.classList.remove('is-show', 'is-show-quick');
  for (const el of ui.treeHost.querySelectorAll?.('.is-show-dim, .is-show-out') ?? [])
    el.classList.remove('is-show-dim', 'is-show-out');
}
