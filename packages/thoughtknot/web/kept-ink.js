// Pictures drawn on an item or over a whole note: arrows, sketches and big rings (#3382). They only make sense on what
// they were drawn on, so that keeps its shape. It is laid out as wide as it was then, and made smaller where there is
// less room. `kept` says how, and is stored with the drawing: `as` is 'card' for an item among others and 'page' for the
// open note, `w` is how wide that was, and `layout` is the layout that a page had. When `free` is set it can change shape.

import { openEdges } from './ink-edges.js';
import { addLineTo } from './ink-line.js';
import { stacked } from './ink-order.js';
import { shiftOf, startOf } from './ink-on-items.js';
import { canvasOf, reachOnMap, roomBefore, scaleOn, whenPlaced } from './item-place.js';

const SVG = 'http://www.w3.org/2000/svg';
const { min, max, hypot } = Math;
/** Words smaller than this, in pixels, can't be read. What would make them smaller scrolls sideways instead. */
const READABLE = 12;
const WORDS = '.tk-md';
const GROWS = ['load', 'loadedmetadata', 'toggle'];
/** The room under the lowest line of an item, in pixels. */
const UNDER = 8;
/** How far a stroke has to go over an item to be on it, in pixels. A slip over an edge is not. */
const SLIP = 20;
/** How far below a closed item a ring drawn round it can reach, in pixels. */
const ROUND = 32;

/** What is stored with a drawing about the shape of what it is on, or null for one from before that was kept. */
export function keptOf(node) {
  const raw = node?.properties_json;
  try {
    const { kept } = (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
    return ['card', 'page'].includes(kept?.as) && kept.w > 0 ? kept : null;
  } catch {
    return null;
  }
}

const around = (points) => {
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  const [least, most] = [min, max].map((fn) => (all) => all.reduce((a, b) => fn(a, b)));
  return { left: least(xs), right: most(xs), top: least(ys), bottom: most(ys) };
};

/** How much of a stroke is inside a box, in pixels. */
function lengthIn(points, { left, right, top, bottom }) {
  let long = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
    if (x > left && x < right && y > top && y < bottom) long += hypot(bx - ax, by - ay);
  }
  return long;
}

/** The items that a line goes over or round, and for how long it is on each. */
function under(points, items) {
  const size = around(points);
  const isRound = ({ left, right, top, bottom }) => {
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    return x > size.left && x < size.right && y > size.top && y < size.bottom;
  };
  // Most items are nowhere near it, and a line can have hundreds of points.
  const isNear = ({ left, right, top, bottom }) =>
    left < size.right && right > size.left && top < size.bottom && bottom > size.top;
  return items
    .filter(({ at }) => isNear(at))
    .map((item) => ({ item, long: lengthIn(points, item.at), isRound: isRound(item.at) }))
    .filter(({ long, isRound: is }) => is || long >= SLIP);
}

/** A ring ends about where it began. */
function isRing(points) {
  const { left, right, top, bottom } = around(points);
  const [[ax, ay], [bx, by]] = [points[0], points.at(-1)];
  return points.length > 3 && hypot(bx - ax, by - ay) < max(right - left, bottom - top) / 3;
}

/** The items a line belongs to. A ring round some items also goes over the edges of those beside them. */
function belongsTo(points, items) {
  const all = under(points, items);
  const inside = isRing(points) ? all.filter(({ isRound }) => isRound) : [];
  return inside.length > 0 ? inside : all;
}

/** The items that a drawing of one or more lines is on. */
export const onItems = (lines, items) => {
  const on = new Set(lines.flatMap((points) => belongsTo(points, items).map(({ item }) => item)));
  return items.filter((item) => on.has(item));
};

/**
 * The one item that a picture is on, or null when it is on the whole note: over two items or more, or on none. `items`
 * have their box in `at`, and what is inside another one comes after it.
 */
export function pictureItem(points, items) {
  const size = around(points);
  const isIn = ({ left, right, top, bottom }) =>
    size.left >= left && size.right <= right && size.top >= top && size.bottom <= bottom;
  const inside = items.filter(({ at }) => isIn(at)).at(-1);
  if (inside) return inside;
  const on = under(points, items);
  // A short one can be on an edge, with less than that on any item.
  if (on.length === 0 && max(size.right - size.left, size.bottom - size.top) < SLIP * 2) return mostlyOn(points, items);
  const outer = on.filter(({ item }) => !on.some((other) => other.item !== item && other.item.el?.contains(item.el)));
  if (outer.length !== 1) return null;
  // One that comes from outside it, such as from the words of the note, goes over the whole note.
  const [{ item, long, isRound: isIt }] = outer;
  return isIt || long * 2 >= lengthOf(points) ? item : null;
}

const lengthOf = (points) => lengthIn(points, { left: -Infinity, right: Infinity, top: -Infinity, bottom: Infinity });

/** The item that most of a stroke is on, for where nothing can be drawn on the whole. */
export function mostlyOn(points, items) {
  const all = items.map((item) => ({ item, long: lengthIn(points, item.at) }));
  // What is inside another one is as long there, and comes after it.
  return all.reduce((best, one) => (one.long > 0 && one.long >= (best?.long ?? 0) ? one : best), null)?.item ?? null;
}

/** Whether a stroke is close to the lines before it, all of them in the same measure. */
export function isBeside(points, box, gap) {
  const at = around(points);
  return (
    at.left < box.right + gap && at.right > box.left - gap && at.top < box.bottom + gap && at.bottom > box.top - gap
  );
}

/** The box round the points of a stroke, and of what was there before it. */
export function boxRound(points, box = null) {
  const at = around(points);
  if (!box) return at;
  return {
    left: min(at.left, box.left),
    right: max(at.right, box.right),
    top: min(at.top, box.top),
    bottom: max(at.bottom, box.bottom),
  };
}

/** What `el` has room in, in its own pixels. */
const roomOf = (el) => {
  const style = el.ownerDocument.defaultView.getComputedStyle(el);
  return el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
};

/** How small something can be made with its words still readable. */
function leastOf(el) {
  const words = el.querySelector?.(WORDS) ?? el;
  const size = parseFloat(el.ownerDocument.defaultView.getComputedStyle(words).fontSize) || READABLE;
  return min(1, READABLE / size);
}

const held = new WeakMap();
let watcher = null;

const pointsOf = (points, by, left, top) =>
  points.map(([x, y]) => `${(x * by.width - left).toFixed(1)},${(y * by.height - top).toFixed(1)}`).join(' ');

/** The lines of all drawings on `el`, in its own pixels. */
function picture(el, drawings, { left, top, size: now, shifts }) {
  const doc = el.ownerDocument;
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tk-kept-ink');
  svg.setAttribute('aria-hidden', 'true');
  for (const { i, line: own, nth } of stacked(drawings)) {
    const { id: part, points, size, place: _place, ...looks } = own;
    const { id, isFree } = drawings[i];
    const [dx, dy] = shifts[i];
    const line = addLineTo(svg, { ...looks, points: pointsOf(points, isFree ? now : size, left - dx, top - dy) });
    Object.assign(line.dataset, { drawing: id, line: part, ...(nth === undefined ? {} : { nth }) });
  }
  return svg;
}

/** What is wider than its room scrolls, which cuts off what is below it. So it is as high as its lowest line. */
function showWhole({ el, w, room, least, drawings }, shifts) {
  const slot = el.parentElement;
  const isWide = room / w < least;
  slot.classList.toggle('is-wide', isWide);
  if (!isWide) return;
  const lows = drawings.flatMap(({ isFree, lines }, i) =>
    lines.map(
      ({ points, size, width }) =>
        around(points).bottom * (isFree ? el.offsetHeight : size.height) + shifts[i][1] + width,
    ),
  );
  const style = el.ownerDocument.defaultView.getComputedStyle(slot);
  const more = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  slot.style.setProperty?.('--tk-ink-foot', `${Math.ceil(max(0, ...lows) * least + more)}px`);
}

/**
 * An item is as high as the lowest line on it, so that its border goes round its drawings (#3849). Only what shows is
 * higher, and nothing is stored. A drawing that changes shape with its item would get longer with it, so that one is left,
 * and so is an item with a height of its own (note-screen.css).
 */
function holdLines({ el, w, drawings }) {
  if (el.classList.contains('is-root')) return;
  const lows = drawings.flatMap(({ isFree, lines }) =>
    !w || isFree
      ? []
      : lines.map(({ points, size, width }) => around(points).bottom * size.height + (width || 0) + UNDER),
  );
  // Also when there is none, because it would take the one of the note around it.
  el.style.setProperty?.('--tk-ink-low', `${Math.ceil(max(0, ...lows))}px`);
}

/** Where the lines of what is held for one go, and how large it is. */
function measure(one) {
  const { el } = one;
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  const shifts = one.drawings.map(({ on, isFree, isLoose, start, lines }) =>
    on && lines[0] ? shiftOf(el, on, lines[0].size, { now: isFree ? size : undefined, isLoose, start }) : [0, 0],
  );
  return { one, left: el.clientLeft, top: el.clientTop, size, shifts };
}

/** Whether a line goes over the edge of what it is on, and not only by the width of the pen. */
const goesOver = ({ one: { drawings }, left, top, size, shifts }) =>
  drawings.some(({ lines, isFree }, i) =>
    lines.some(({ points, size: own }) => {
      const at = around(points);
      const by = isFree ? size : own;
      const [x, y] = [shifts[i][0] - left, shifts[i][1] - top];
      const { width: w, height: h } = size;
      return at.left * by.width + x < -2 || at.right * by.width + x > w || at.top * by.height + y < -2 || at.bottom * by.height + y > h; // prettier-ignore
    }),
  );

/**
 * A closed item shows no drawing below its border (#3849): what was drawn on it while it was open is cut off there. A ring
 * drawn round it closed reaches only a little further, and stays whole.
 */
function cutWhenShut({ one: { el, drawings, svg }, top, size, shifts }) {
  const isShut = el.classList.contains('is-folded') || Boolean(el.parentElement?.classList.contains('is-mini'));
  // With the height from before the drawing was added, or the page would be laid out again for it.
  const isFar = ({ lines, isFree }, i) =>
    lines.some(
      ({ points, size: own }) =>
        around(points).bottom * (isFree ? size : own).height + shifts[i][1] - top > size.height + ROUND,
    );
  svg?.classList.toggle('is-cut', isShut && drawings.some(isFar));
}

/** A canvas has no edge for drawings either. True when it had to move for one on the left of its start or above it. */
function makeReach({ el, drawings }, shifts) {
  const body = canvasOf(el);
  if (!body) return false;
  const [x, y] = startOf(el);
  const [roomX, roomY] = roomBefore(body);
  // Over the words of the note, above the canvas, there is room already.
  const out = (n, before) => (n < 0 ? min(0, n + before) : n);
  const boxes = drawings.flatMap(({ lines }, i) =>
    lines.map(({ points, size }) => {
      const { left, right, top, bottom } = around(points);
      const [dx, dy] = [shifts[i][0] - x, shifts[i][1] - y];
      return {
        ...{ l: out(left * size.width + dx, x - roomX), r: right * size.width + dx },
        ...{ t: out(top * size.height + dy, y - roomY), b: bottom * size.height + dy },
      };
    }),
  );
  return reachOnMap(body, boxes);
}

/**
 * Draws what is held for these. Everything is measured before anything is changed, and changed before it is measured
 * again, so that the page is laid out twice and not twice for each item.
 */
function draw(all) {
  // One that is not on the screen any more, or that has the room it had, is left as it is.
  const seen = all
    .filter(({ el }) => el.parentElement)
    .map((one) => {
      if (!one.w) return { one };
      // One that is scaled as a whole on a canvas is as large as it was made there, readable or not.
      const by = scaleOn(one.el.parentElement);
      // Nothing scrolls while presenting. The note is made larger as a whole there, so all of it has to fit.
      const isShown = Boolean(one.el.closest?.('.is-show'));
      return { one, by, isShown, room: roomOf(one.el.parentElement), least: isShown ? 0 : min(by, leastOf(one.el)) };
    });
  const moved = seen.filter(
    // One that is on another slide has no room now, and waits as it is until its own slide shows.
    ({ one, room, by, isShown }) =>
      one.w && !(isShown && room <= 0) && (room !== one.room || by !== one.by || isShown !== one.isShown),
  );
  for (const { one, room, least, by, isShown } of moved) {
    const { el, w } = one;
    Object.assign(one, { room, least, by, isShown });
    const fits = min(by, room / w);
    el.style.width = `${w}px`;
    el.style.zoom = String(max(least, fits));
  }
  let measured = seen.map(({ one }) => measure(one));
  const canvases = measured.filter(({ one, shifts }) => makeReach(one, shifts)).map(({ one }) => one);
  if (canvases.length > 0) measured = measured.map((at) => (canvases.includes(at.one) ? measure(at.one) : at));
  for (const { one, ...at } of measured) {
    const key = JSON.stringify(one.drawings.some(({ isFree }) => isFree) ? at : [at.left, at.top, at.shifts]);
    const isSame = key === one.key;
    // Its room can be another one while the drawing itself stays the same.
    if (one.w && (!isSame || moved.some((other) => other.one === one))) showWhole(one, at.shifts);
    if (isSame) continue;
    const next = picture(one.el, one.drawings, at);
    one.svg?.remove();
    one.el.append(next);
    Object.assign(one, { key, svg: next });
  }
  for (const at of measured) cutWhenShut(at);
  openEdges(measured.map((at) => ({ one: at.one, isOver: goesOver(at) })));
}

/** Draws them again, and says so where something changed. */
function redraw(all) {
  const was = all.map(({ svg }) => svg);
  draw(all);
  all.forEach((one, i) => one.svg !== was[i] && one.again?.());
}

/**
 * Draws pictures on items and on a note, in place, and again when those get another size. Each of `all` has its `el`,
 * its `drawings`, and `w`: the width it keeps, or null when it can change shape. `again` runs when they were drawn again.
 */
export function drawKeptInk(all, again = null) {
  const its = all.filter(({ el }) => el.parentElement);
  if (its.length === 0) return;
  watcher ??=
    globalThis.ResizeObserver &&
    new ResizeObserver((seen) => redraw(seen.map(({ target }) => held.get(target)).filter(Boolean)));
  for (const one of its) {
    const slot = one.el.parentElement;
    one.el.classList.add('has-kept-ink');
    if (one.w) slot.classList.add('holds-shape');
  }
  for (const one of its) holdLines(one);
  draw(its);
  for (const one of its) one.again = again;
  // What is in an item can get higher while the item doesn't. Then it scrolls, and has to cut off again.
  for (const one of its)
    if (!one.el.classList.contains('is-root')) {
      one.grew = () => one.opened?.length > 0 && redraw([one]);
      for (const type of GROWS) one.el.addEventListener?.(type, one.grew, true);
    }
  for (const one of its) {
    // What it is in says how much room there is, and the item itself how high it is.
    const watched = one.w ? one.el.parentElement : one.el;
    held.set(watched, one);
    watcher?.observe(watched);
    // When one of its items gets higher, those below it move.
    if (one.drawings.some(({ on }) => on)) {
      held.set(one.el, one);
      watcher?.observe(one.el);
      // On a map one can grow, and push others away, while the note keeps its size.
      whenPlaced(one.el, () => redraw([one]));
    }
  }
}

/** Takes away what is drawn on one element, to draw it from what is stored now. */
export function dropKept(el) {
  for (const key of [el, el.parentElement]) {
    const one = held.get(key);
    if (one?.el !== el) continue;
    openEdges([{ one, isOver: false }]);
    one.svg?.remove();
    if (one.grew) for (const type of GROWS) el.removeEventListener?.(type, one.grew, true);
    held.delete(key);
  }
}

/** Draws them again where their items are now, once those have their sizes. */
export function followItems(el) {
  const one = held.get(el) ?? held.get(el.querySelector?.('.is-root'));
  if (one) redraw([one]);
}

/** Fits everything that keeps its shape again, when presenting starts or ends. */
export function fitKept(host) {
  const all = [host, ...(host.querySelectorAll?.('.holds-shape') ?? [])].map((el) => held.get(el)).filter(Boolean);
  if (all.length > 0) redraw(all);
}

/** Takes away what the last note left on the element that every note is drawn in. */
export function letGo(slot) {
  slot.classList?.remove('holds-shape', 'is-wide');
  slot.style?.removeProperty?.('--tk-ink-foot');
  held.delete(slot);
}
