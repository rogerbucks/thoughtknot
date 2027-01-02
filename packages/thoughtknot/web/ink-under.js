// Which items a stroke goes over or round, and the box that it takes up. Everything here is numbers, and nothing is
// measured on the screen.

const { min, max, hypot } = Math;
/** How far a stroke has to go over an item to be on it, in pixels. A slip over an edge is not. */
const SLIP = 20;

function around(points) {
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (const [x, y] of points) {
    box.left = min(box.left, x);
    box.right = max(box.right, x);
    box.top = min(box.top, y);
    box.bottom = max(box.bottom, y);
  }
  return box;
}

const boxes = new WeakMap();
/** The same for the points of a line that is stored, which stay as they are, so it is worked out once (#3962). */
export function boxOf(points) {
  if (!boxes.has(points)) boxes.set(points, around(points));
  return boxes.get(points);
}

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
function under(points, items, size = around(points)) {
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
function isRing(points, { left, right, top, bottom }) {
  const [[ax, ay], [bx, by]] = [points[0], points.at(-1)];
  return points.length > 3 && hypot(bx - ax, by - ay) < max(right - left, bottom - top) / 3;
}

/** The items a line belongs to. A ring round some items also goes over the edges of those beside them. */
function belongsTo(points, items) {
  const size = boxOf(points);
  const all = under(points, items, size);
  const inside = all.length > 0 && isRing(points, size) ? all.filter(({ isRound }) => isRound) : [];
  return inside.length > 0 ? inside : all;
}

/** The items that a drawing of one or more lines is on. The lines stay as they are after this. */
export const onItems = (lines, items) => {
  const on = new Set(lines.flatMap((points) => belongsTo(points, items).map(({ item }) => item)));
  // Those of one line have the order of `items` already, and most drawings are one line, among hundreds of items.
  return lines.length > 1 && on.size > 1 ? items.filter((item) => on.has(item)) : [...on];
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
