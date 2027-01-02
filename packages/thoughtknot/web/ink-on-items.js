// A drawing over the items of a note remembers which items it is on and where they were (#3436). When those go somewhere
// else, in any layout, the drawing goes along. What is stored of its lines stays as it was drawn.

import { canvasOf, insetOf, roomBefore, spotOf, versionOf } from './item-place.js';
import { placeFor } from './item-size.js';

const ITEM = '[data-node-id]';
/** More are not kept, here and on the server. The first that is still there says where the drawing goes. */
const MOST = 50;

const boxOn = (el) => (el.parentElement?.classList?.contains('tk-slot') ? el.parentElement : el);

/** The id of the place that an element shows, because an item can be in a note twice. Null when it has none. */
function placeIdOf(el) {
  const place = placeFor(boxOn(el));
  return place?.rev ? place.id : null;
}

/**
 * Where an element is in the open note, in the note's own pixels. A glide or a zoom changes nothing. Null when hidden. For
 * one that is turned it is the box round it, and `corner` is where it would have its corner if it stood upright. That
 * stays when it turns on the spot, so drawings go by it.
 */
export function placeIn(root, el) {
  const box = boxOn(el);
  // A map says where its items are and how large, also before they are drawn there.
  const spot = spotOf(box);
  let [x, y] = spot ? [spot.l, spot.t] : [0, 0];
  let at = box;
  if (spot) {
    at = box.parentElement;
  } else if (box.offsetParent === null) return null;
  for (; at && at !== root; at = at.offsetParent) {
    x += (at.offsetLeft || 0) + (at === box ? 0 : at.clientLeft || 0);
    y += (at.offsetTop || 0) + (at === box ? 0 : at.clientTop || 0);
  }
  x += root.clientLeft || 0;
  y += root.clientTop || 0;
  const [dx, dy] = spot ? insetOf(spot) : [0, 0];
  return {
    ...{ x, y, corner: [x + dx, y + dy] },
    w: spot ? spot.r - spot.l : box.offsetWidth || 0,
    h: spot ? spot.b - spot.t : box.offsetHeight || 0,
  };
}

/** The elements of the items of a note, without what is inside those. A row of a table is none. */
const elementsIn = (root) =>
  [...root.querySelectorAll(ITEM)].filter((el) => el.tagName !== 'TR' && el.parentElement?.closest(ITEM) === root);

const named = (el) => ({ el, slot: boxOn(el), id: el.dataset.nodeId, place: placeIdOf(el) });

/** The items of a note, each with its box. */
export const itemsIn = (root) =>
  elementsIn(root).flatMap((el) => {
    const at = placeIn(root, el);
    if (!at) return [];
    const { x, y, w, h, corner } = at;
    return [{ ...named(el), at: { left: x, right: x + w, top: y, bottom: y + h, corner } }];
  });

const known = new WeakMap();
let times = 0;

/** For when rows that were read are changed in place, because what was worked out from them can't tell. */
export const forgetCanvases = () => void (times += 1);

/** The same items where they are now, without looking for them again. Null when one of them is gone. */
function movedOn(body, items) {
  if (!items.every(({ el, slot }) => slot.parentElement === body && slot.contains?.(el) !== false && spotOf(slot)))
    return null;
  return items.map((item) => {
    const spot = spotOf(item.slot);
    if (spot === item.spot) return item;
    const [left, top] = [item.at.left + spot.l - item.spot.l, item.at.top + spot.t - item.spot.t];
    const [dx, dy] = insetOf(spot);
    const [right, bottom] = [left + spot.r - spot.l, top + spot.b - spot.t];
    return { ...item, spot, at: { left, right, top, bottom, corner: [left + dx, top + dy] } };
  });
}

/**
 * The items of a canvas as `itemsIn` gives them, and what else was worked out from them, in `found`. Both are kept until
 * something got another place (#3962). Null where the page has to be measured, because not all items are on the canvas.
 */
export function canvasIn(root) {
  const body = canvasOf(root);
  if (!body) return null;
  const now = [body, root.querySelectorAll(ITEM).length, ...startOf(root), ...roomBefore(body)];
  const was = known.get(root);
  const version = versionOf(body);
  const isThere = was && now.every((n, i) => n === was.now[i]);
  if (isThere && was.version === version && was.times === times) return was.canvas;
  let items = isThere && was.canvas ? movedOn(body, was.canvas.items) : null;
  if (!items) {
    const isWhole = elementsIn(root).every((el) => spotOf(boxOn(el)));
    items = isWhole ? itemsIn(root).map((item) => ({ ...item, spot: spotOf(item.slot) })) : null;
  }
  const canvas = items && { items, found: new Map() };
  known.set(root, { now, version, times, canvas });
  return canvas;
}

/** The item that was remembered: in the same place, or else the same item. */
const matchOf = ({ id, place }, items) =>
  items.find((one) => place && one.place === place) ?? items.find((one) => one.id === id) ?? null;

/** The items that a drawing remembers and that are there now. */
export const heldOf = (anchors, items) => [...new Set(anchors.map((one) => matchOf(one, items)).filter(Boolean))];

/** What is stored of these items with a drawing that has gone `shift` along with them. `by` is for one that stretches. */
export const anchorsOf = (items, [dx, dy] = [0, 0], [byX, byY] = [1, 1]) =>
  items.slice(0, MOST).map(({ id, place, at }) => {
    const [x, y] = at.corner ?? [at.left, at.top];
    return {
      ...{ id, ...(place ? { place } : {}) },
      ...{ x: Math.round((x - dx) * byX), y: Math.round((y - dy) * byY) },
    };
  });

/**
 * What to remember for a drawing after a line was added. An item that it now goes over as well is taken along, but not
 * one that came under it by itself.
 */
export function anchorsAdded(anchors, items, { before, after }, shift, by) {
  if (!anchors) return anchorsOf(after, shift, by);
  const held = heldOf(anchors, items);
  const comes = after.filter((one) => !held.includes(one) && !before.includes(one));
  return withGone(anchors, items, anchorsOf([...held, ...comes], shift, by));
}

/**
 * What to remember after some of it was rubbed out. One that is no longer under it is let go of. None is ever added,
 * though the open end of a ring goes over items that the ring itself was only round.
 */
export function anchorsRubbed(anchors, items, { before, after }, shift, by) {
  const held = anchors ? heldOf(anchors, items) : before;
  const stays = held.filter((one) => after.includes(one) || !before.includes(one));
  // Over none of them any more, it still stays by the first, and holds nothing together.
  return withGone(anchors ?? [], items, anchorsOf(stays.length > 0 ? stays : held.slice(0, 1), shift, by));
}

/** Those that are not on the screen now can come back, so they are kept, after the ones that are. */
const withGone = (anchors, items, now) => [...now, ...anchors.filter((one) => !matchOf(one, items))].slice(0, MOST);

const sizeOf = (el) => ({
  ...{ left: el.clientLeft, top: el.clientTop },
  size: { width: el.offsetWidth, height: el.offsetHeight },
});
const startNow = (body) => [body.offsetLeft || 0, body.offsetTop || 0].map(Math.round);
/** What was measured of the canvas that only gets other places now. */
let still = null;

/**
 * Runs `run`, in which the items of this canvas get other places while nothing above it changes. So where it starts is
 * measured only before that: in between, the browser would have to lay out the page for it (#3962).
 */
export function whileStill(root, run) {
  const body = canvasOf(root);
  const room = roomBefore(body);
  still = { root, body, base: startNow(body).map((n, i) => n - room[i]), at: sizeOf(root) };
  try {
    return run();
  } finally {
    still = null;
  }
}

/** The border of what is drawn on, and its size. For a canvas with drawings that are not `isFree` only the first counts. */
export const edgeAndSize = (el, isFree) => (still?.root === el && !isFree ? still.at : sizeOf(el));

/** Where the start of a canvas is in its note, or null where the note is none. */
export function startOf(root) {
  const body = canvasOf(root);
  if (body && still?.body === body) return roomBefore(body).map((n, i) => still.base[i] + n);
  return body && startNow(body);
}

/**
 * A drawing on an empty part of a canvas stays where it is on that, also when there comes something on the left of it or
 * above it. `at` is where the canvas started when it was drawn. One from before canvases had no edge has none.
 */
function shiftOnCanvas(root, at) {
  const start = startOf(root);
  if (!start) return [0, 0];
  return at ? start.map((n, i) => n - at[i]) : roomBefore(canvasOf(root));
}

/**
 * How far a drawing goes with its items, in pixels: as far as the top left corner of all that are there, so two that
 * change places leave it where it is. Where they are `isLoose`, one of them can go away alone, so the first says it.
 * `size` is how large the note was when it was drawn and `now` how large it counts as now, which is only another size
 * when the drawing changes shape with the note. `start` is where the canvas started then, for one that has no items.
 */
export function shiftOf(root, anchors, size, { now = size, isLoose = false, start = null } = {}) {
  if (!Array.isArray(anchors) || anchors.length === 0) return shiftOnCanvas(root, start);
  const all = canvasIn(root)?.items ?? elementsIn(root).map(named);
  const inner = ({ id }) => {
    const el = [...root.querySelectorAll(ITEM)].find((one) => one.dataset.nodeId === id && one.tagName !== 'TR');
    return el && named(el);
  };
  // One that went into a group or another note on the screen is still there.
  for (const find of [(anchor) => matchOf(anchor, all), inner]) {
    const found = anchors.flatMap((anchor) => {
      const one = find(anchor);
      const at = one && (one.at ? { corner: one.at.corner } : placeIn(root, one.el));
      return at
        ? [{ at: at.corner, was: [(anchor.x * now.width) / size.width, (anchor.y * now.height) / size.height] }]
        : [];
    });
    if (found.length === 0) continue;
    const count = isLoose ? found.slice(0, 1) : found;
    const by = (way) => Math.min(...count.map(({ at }) => at[way])) - Math.min(...count.map(({ was }) => was[way]));
    return [by(0), by(1)].map(Math.round);
  }
  return shiftOnCanvas(root, start);
}
