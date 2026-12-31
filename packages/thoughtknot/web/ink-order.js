// What is in front of what among drawings, and among the lines of one (#3401). Each has a place from the back to the
// front: the time it came there, or its number in its drawing. One that the user put somewhere else has a place of its own
// between two others, kept with the drawing: `front` for the drawing, and `fronts` for its lines, by their id. So what is
// new comes on top by itself, and the order in which lines were drawn, that effects play in, never changes.

import { boxOf, farFrom, isInside } from './drawn-lines.js';
import { isFilled } from './ink-style.js';

const { max, min } = Math;
/** Further than any time or number of a line, and still told apart by less than one. */
const MOST = 1e13;
export const isPlace = (n) => Number.isFinite(n) && Math.abs(n) <= MOST;

function read(raw) {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
  } catch {
    return {};
  }
}

/** The places that the user gave a drawing and its lines, from what is stored with it. */
export function readFronts(properties) {
  const { front, fronts } = read(properties);
  const own = Object.entries(fronts && typeof fronts === 'object' ? fronts : {});
  return { front: isPlace(front) ? front : null, fronts: new Map(own.filter(([, n]) => isPlace(n))) };
}

/** What to store with a drawing when some places change. Null takes one away. `ids` are all of its lines. */
export function withFronts(properties, ids, { front, fronts = {} }) {
  const { front: _front, fronts: _fronts, ...others } = read(properties);
  const was = readFronts(properties);
  const now = front === undefined ? was.front : front;
  const all = new Map([...was.fronts, ...Object.entries(fronts)]);
  const own = [...all].filter(([id, n]) => n !== null && ids.includes(id));
  return {
    ...others,
    ...(now === null ? {} : { front: now }),
    ...(own.length > 0 ? { fronts: Object.fromEntries(own) } : {}),
  };
}

/** The place of a drawing that came `at` a time. */
export const placeOfDrawing = (properties, at) => readFronts(properties).front ?? (Date.parse(at) || 0);

/** From the back to the front. Those with the same place stay as they are. */
export const byPlace = (all, placeOf) =>
  all
    .map((one, i) => ({ one, i, at: placeOf(one) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ one }) => one);

/**
 * The lines of these drawings from the back to the front. Each of `drawings` has its `place` and its `lines` in the order
 * they were drawn. `nth` says when a line was drawn, where that is not the order they come in here.
 */
export function stacked(drawings) {
  const drawn = drawings.flatMap(({ lines }, i) => lines.map((line) => ({ i, line })));
  const nth = new Map(drawn.map(({ line }, n) => [line, n]));
  const all = byPlace(
    drawings.map(({ place = 0, lines }, i) => ({ i, place, lines })),
    ({ place }) => place,
  ).flatMap(({ i, lines }) => byPlace(lines, ({ place }) => place ?? 0).map((line) => ({ i, line })));
  const isMoved = all.some(({ line }, n) => nth.get(line) !== n);
  return isMoved ? all.map((one) => ({ ...one, nth: nth.get(one.line) })) : all;
}

/** Lines of the page in the order they were drawn. In each picture they come from the back to the front. */
export function asDrawn(lines) {
  const pictures = Map.groupBy(lines, (line) => line.parentNode);
  return [...pictures.values()].flatMap((its) =>
    its.some((line) => line.dataset.nth) ? its.toSorted((a, b) => a.dataset.nth - b.dataset.nth) : its,
  );
}

const crosses = ([a, b], [c, d]) => {
  const side = ([px, py], [qx, qy], [rx, ry]) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
};
const pairs = (points) => points.slice(1).map((to, i) => [points[i], to]);

/** Whether two lines cover some of the same place, so that it can be seen which one is in front. */
function overlaps(a, b) {
  const [p, q] = [boxOf([a]), boxOf([b])];
  const reach = (a.width * (a.scale ?? 1) + b.width * (b.scale ?? 1)) / 2;
  const isApart =
    p.left > q.right + reach || q.left > p.right + reach || p.top > q.bottom + reach || q.top > p.bottom + reach;
  if (isApart) return false;
  const fills = (one, other) => isFilled(one.points, one.pen) && other.points.some((at) => isInside(at, one.points));
  if (fills(a, b) || fills(b, a)) return true;
  const isBy = (one, other) =>
    one.points.some((at) => pairs(other.points).some(([from, to]) => farFrom(at, from, to) <= reach));
  return (
    pairs(a.points).some((one) => pairs(b.points).some((other) => crosses(one, other))) || isBy(a, b) || isBy(b, a)
  );
}
/** The same for lists of lines, which a drawing is. */
export const isOver = (some, others) => some.some((a) => others.some((b) => overlaps(a, b)));

function forward(order, isIts, meets, together) {
  const next = order.findIndex((id, i) => !isIts(id) && order.slice(0, i).some((own) => isIts(own) && meets(own, id)));
  if (next < 0) return null;
  // What belongs together is passed as one.
  const its = together(order[next]).filter((id) => !isIts(id));
  const end = max(next, ...its.map((id) => order.indexOf(id)));
  const [below, above] = [order.slice(0, end + 1), order.slice(end + 1)];
  return [...below.filter((id) => !isIts(id)), ...below.filter(isIts), ...above];
}

/**
 * The new places when `its` go to the `front` or the `back`, or `forward` or `backward` past the next one that they
 * `meet`. `all` has every one with its `id` and `place`, from the back to the front. `newest` is the place that something
 * new would get at the least. Null when there is nothing to pass.
 */
export function restack(all, its, way, { meets, newest, together = (id) => [id] }) {
  const was = all.map(({ id }) => id);
  const isIts = (id) => its.includes(id);
  const [own, rest] = [was.filter(isIts), was.filter((id) => !isIts(id))];
  const now =
    {
      front: () => [...rest, ...own],
      back: () => [...own, ...rest],
      forward: () => forward(was, isIts, meets, together),
      backward: () => forward(was.toReversed(), isIts, meets, together)?.toReversed(),
    }[way]() ?? was;
  if (now.every((id, i) => id === was[i])) return null;
  const places = new Map(all.map(({ id, place }) => [id, place]));
  const made = between(now, isIts, places, newest);
  return made.size > 0 ? made : null;
}

/** Places for those that moved, between the ones beside them. Where there is no room left, all get new ones. */
function between(now, isIts, places, newest) {
  const made = new Map();
  let isFull = false;
  for (let i = 0; i < now.length; i += 1) {
    if (!isIts(now[i])) continue;
    let end = i;
    while (end < now.length && isIts(now[end])) end += 1;
    const [before, after] = [places.get(now[i - 1]), places.get(now[end])];
    const high = after ?? max(newest(before), before);
    const low = before ?? high - 1;
    const step = (high - low) / (end - i + 1);
    let last = low;
    for (let n = i; n < end; n += 1) {
      const place = low + step * (n - i + 1);
      isFull ||= !(place > last && place < high);
      made.set(now[n], place);
      last = place;
    }
    i = end;
  }
  if (!isFull) return made;
  const all = [...places.values()];
  const low = all.reduce((a, b) => min(a, b)) - 1;
  const step = (all.reduce((a, b) => max(a, b)) - low) / now.length;
  return new Map(now.map((id, i) => [id, low + step * (i + 1)]));
}
