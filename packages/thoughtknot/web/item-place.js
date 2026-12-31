// Where the items of a map are on the screen (#3398). What is stored is where the user put them. When one has grown, or a
// new one has no place yet, those that would be under another make way downwards, and are kept there with the next change.

import { MAP, boxAt, settle } from './item-map.js';

/** An item that has no height of its own is this high at most, and opens for reading when it is pointed at. */
export const SHORT = 110;
const PAD = 40;
const { max } = Math;

const starts = new WeakMap();
const boxes = new WeakMap();
const blocks = new WeakMap();
const followers = new WeakMap();
const isNumber = (n) => typeof n === 'number';

/** Where an item of a map shows, in the map's own pixels. */
export const spotOf = (slot) => boxes.get(slot) ?? null;

/** How wide and high an item of a map is. The height is null for a short one, and `fit` for all of its contents. */
export const mapSizeOf = (place, look) => ({
  w: place?.w > 0 ? place.w : MAP.width,
  h: look.fit ? 'fit' : place?.h > 0 ? place.h : null,
});

/** Gives an item of a map its size. It gets its place once all of them have one. */
export function sizeOnMap(slot, { w, h }, isShut) {
  const px = !isShut && isNumber(h) ? h : null;
  slot.style.width = `${w}px`;
  slot.style.setProperty?.('--tk-slot-h', `${px ?? SHORT}px`);
  slot.classList.toggle('is-fit', h === 'fit' || isShut);
  return px;
}

/** Says which items of a map make way together: lists of their boxes. An item can be in two, and then all of those do. */
export function holdBlocks(note, lists) {
  const all = new Map();
  lists.forEach((list, i) => {
    const same = new Set(list.map((slot) => all.get(slot)).filter((n) => n !== undefined));
    for (const [slot, n] of all) if (same.has(n)) all.set(slot, i);
    for (const slot of list) all.set(slot, i);
  });
  blocks.set(note, all);
}

/** Runs each time the items of this note got their places on a map. */
export const whenPlaced = (note, run) => followers.set(note, run);

/** Puts every item in its place. All are measured before any is moved. `first` are being changed, and stay. */
export function placeOnMap(body, slots, placeOf, first = []) {
  const block = blocks.get(body.parentElement);
  const all = slots.map((slot) => {
    const { x, y } = placeOf(slot);
    if (!starts.has(slot))
      starts.set(
        slot,
        [slot.style.left, slot.style.top].map((at) => parseFloat(at) || 0),
      );
    const [left, top] = starts.get(slot);
    const isOpen = !slot.classList.contains('has-height') && !slot.classList.contains('is-fit');
    // One that is pointed at is open for reading, which is not its height.
    const natural = slot.firstElementChild?.offsetHeight || slot.offsetHeight || 0;
    const height = isOpen ? Math.min(natural, SHORT) : slot.offsetHeight || 0;
    const box = boxAt(isNumber(x) ? x : left, isNumber(y) ? y : top, slot.offsetWidth || MAP.width, height);
    return { ...box, isPlaced: isNumber(x) && isNumber(y), isFirst: first.includes(slot), block: block?.get(slot) };
  });
  const at = settle(all);
  slots.forEach((slot, i) => {
    boxes.set(slot, at[i]);
    slot.style.left = `${at[i].l}px`;
    slot.style.top = `${at[i].t}px`;
  });
  // The items are placed freely, so they give the note no size of their own.
  body.parentElement.style.minWidth = `${max(0, ...at.map((box) => box.r)) + PAD}px`;
  body.style.minHeight = `${max(360, ...at.map((box) => box.b + PAD))}px`;
  followers.get(body.parentElement)?.();
}
