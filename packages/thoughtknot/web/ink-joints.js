// Joints in a flip-book (#3402): a bend is a place along a limb, from 0 to 1, and a pin ties an end of one limb to a place on
// another. They belong to the limbs, so every frame has them, and they never change the ink by themselves. With them, a
// dragged hand bends the arm, and every piece keeps its length. The rules are in docs/design/ink-effects.md, "Joints".

const { PI, abs, atan2, cos, hypot, max, min, sin } = Math;
export const MOST_BENDS = 12;
const MOST_PINS = 400;
/** How near an end has to be to another line to be pinned to it by "Find them", in pixels. */
const TOUCHES = 16;
/** A turn sharper than this in a line is a joint, in radians. */
const SHARP = 0.6;
const CELLS = 96;

const isPlace = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
const isId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200;
export const NONE = Object.freeze({ bends: {}, pins: [] });

/** Whether these can be the joints of a part. A limb is carried by one other at most, and never in a circle. */
export function isJoints(raw) {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).some((key) => !['bends', 'pins'].includes(key))) return false;
  const { bends, pins } = raw;
  if (!bends || typeof bends !== 'object' || Array.isArray(bends) || !Array.isArray(pins)) return false;
  const isBend = ([id, all]) =>
    isId(id) && Array.isArray(all) && all.length <= MOST_BENDS && all.every((n) => isPlace(n) && n > 0 && n < 1);
  if (Object.keys(bends).length > MOST_PINS || !Object.entries(bends).every(isBend) || pins.length > MOST_PINS) return false; // prettier-ignore
  const isPin = (pin) => isId(pin?.of) && isId(pin.to) && [0, 1].includes(pin.end) && isPlace(pin.at);
  if (!pins.every(isPin) || new Set(pins.map(({ of }) => of)).size !== pins.length) return false;
  return pins.every(({ of, to }) => !isCarriedBy(pins, to, of));
}

export const readJoints = (raw) => (isJoints(raw) ? raw : NONE);

const pinOf = (pins, id) => pins.find(({ of }) => of === id);
/** Whether a limb is `other` itself, or goes along with it. */
function isCarriedBy(pins, id, other) {
  const seen = new Set();
  for (let now = id; now !== undefined && !seen.has(now); now = pinOf(pins, now)?.to) {
    if (now === other) return true;
    seen.add(now);
  }
  return false;
}
/** Whether a limb has a joint of any kind. */
export const isJointed = ({ bends, pins }, id) =>
  bends[id]?.length > 0 || pins.some(({ of, to }) => of === id || to === id);

const far = ([ax, ay], [bx, by]) => hypot(ax - bx, ay - by);
const angle = ([ax, ay], [bx, by]) => atan2(by - ay, bx - ax);
const lengthsOf = (points) => points.slice(1).map((at, i) => far(at, points[i]));
export const longOf = (points) => lengthsOf(points).reduce((sum, n) => sum + n, 0);
export const isClosed = (points) => far(points[0], points.at(-1)) <= longOf(points) * 0.06;

/** The place that is so far along a line. */
export function placeOn(points, at) {
  let left = longOf(points) * at;
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const long = hypot(bx - ax, by - ay);
    if (left <= long || i === points.length - 1) {
      const by1 = long ? min(1, left / long) : 0;
      return [ax + (bx - ax) * by1, ay + (by - ay) * by1];
    }
    left -= long;
  }
  return points[0].slice(0, 2);
}

/** How far a place is from a line, and how far along. Very near an end counts as that end. */
export function nearestOn(points, [x, y]) {
  let [best, done] = [{ far: Infinity, at: 0 }, 0];
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const long = hypot(bx - ax, by - ay);
    const part = long ? min(1, max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / long ** 2)) : 0;
    const off = hypot(ax + (bx - ax) * part - x, ay + (by - ay) * part - y);
    if (off < best.far) best = { far: off, at: done + long * part };
    done += long;
  }
  const at = done ? best.at / done : 0;
  return { far: best.far, at: at < 0.05 ? 0 : at > 0.95 ? 1 : at };
}

/** The ends and the bends of a limb, along it. */
const stopsOf = ({ bends }, id) => [0, ...(bends[id] ?? []).toSorted((a, b) => a - b), 1];

/** The points of a limb with one at each of its bends. A straight line has only its two ends, and could not bend. */
export function withBends(joints, id, points) {
  const long = longOf(points);
  const wants = stopsOf(joints, id).slice(1, -1).map((stop) => stop * long); // prettier-ignore
  const out = [points[0]];
  let done = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    const step = far(a, b);
    for (const want of wants) {
      if (want - done <= long * 0.002 || done + step - want <= long * 0.002) continue;
      out.push(a.map((n, k) => n + ((b[k] - n) * (want - done)) / step));
    }
    out.push(b);
    done += step;
  }
  return out;
}

const turned = ([x, y], [cx, cy], [tx, ty], by) => [
  tx + (x - cx) * cos(by) - (y - cy) * sin(by),
  ty + (x - cx) * sin(by) + (y - cy) * cos(by),
];

/**
 * Puts a limb with its joints in other places. Each bit of ink stays with its own piece, which turns. It never stretches,
 * unless `isSized`: then a piece gets as long as the way between its new places.
 */
function reshaped(points, stops, was, now, isSized = false) {
  const lengths = lengthsOf(points);
  const long = longOf(points) || 1;
  let done = 0;
  return points.map((at, i) => {
    if (i > 0) done += lengths[i - 1];
    let k = 0;
    while (k < stops.length - 2 && done / long > stops[k + 1] + 1e-6) k += 1;
    const span = far(was[k], was[k + 1]);
    if (span < 1) return [...turned(at, was[k], now[k], 0), ...at.slice(2)];
    const by = angle(now[k], now[k + 1]) - angle(was[k], was[k + 1]);
    const size = isSized ? far(now[k], now[k + 1]) / span : 1;
    const from = was[k];
    const sized = size === 1 ? at : [0, 1].map((n) => from[n] + (at[n] - from[n]) * size);
    return [...turned(sized, from, now[k], by), ...at.slice(2)];
  });
}

const towards = (from, to, long) => {
  const all = far(from, to) || 1e-6;
  return [0, 1].map((n) => from[n] + ((to[n] - from[n]) * long) / all);
};

/**
 * Bends a chain of joints so that the one with number `held` gets to a place. The first one stays put and every piece keeps
 * its length. `sides` says which way each joint bends when the chain is straight.
 */
export function reachTo(chain, held, to, sides = []) {
  const now = chain.map((at) => [...at]);
  const lengths = lengthsOf(chain);
  for (let i = 1; i < held; i += 1) {
    const [a, b] = [now[i - 1], now[i + 1]];
    const long = far(a, b) || 1;
    const off = ((b[0] - a[0]) * (now[i][1] - a[1]) - (b[1] - a[1]) * (now[i][0] - a[0])) / long;
    if (abs(off) >= 3) continue;
    const by = (3 * (sides[i] || 1)) / long;
    now[i] = [now[i][0] - (b[1] - a[1]) * by, now[i][1] + (b[0] - a[0]) * by];
  }
  for (let round = 0; round < 40; round += 1) {
    now[held] = [...to];
    for (let i = held - 1; i >= 0; i -= 1) now[i] = towards(now[i + 1], now[i], lengths[i]);
    now[0] = [...chain[0]];
    for (let i = 1; i <= held; i += 1) now[i] = towards(now[i - 1], now[i], lengths[i - 1]);
    if (far(now[held], to) < 0.05) break;
  }
  const by = angle(now[held - 1], now[held]) - angle(chain[held - 1], chain[held]);
  for (let i = held + 1; i < now.length; i += 1) now[i] = turned(chain[i], chain[held], now[held], by);
  return now;
}

/** Which way each joint of a limb mostly bends in these frames, 1 or -1. */
function sidesOf(frames, id, stops) {
  return stops.map((_, i) => {
    if (i === 0 || i === stops.length - 1) return 0;
    let sum = 0;
    for (const frame of frames) {
      const points = frame.get(id);
      if (!points) continue;
      const [a, m, b] = [stops[i - 1], stops[i], stops[i + 1]].map((at) => placeOn(points, at));
      sum += ((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0])) / (far(a, b) || 1);
    }
    return sum < 0 ? -1 : 1;
  });
}

/** Every limb that is pinned together with this one, by any number of pins. */
function togetherWith({ pins }, id) {
  const all = new Set([id]);
  // Each one that comes in is looked at too, because the set grows while it is read.
  for (const one of all) {
    for (const { of, to } of pins) {
      if (of === one) all.add(to);
      if (to === one) all.add(of);
    }
  }
  return all;
}

/** Moves a limb, and every one that is pinned together with it. */
export function movedAll(joints, now, id, [dx, dy]) {
  const its = [...togetherWith(joints, id)].filter((one) => now.has(one));
  return new Map(its.map((one) => [one, now.get(one).map(([x, y, ...more]) => [x + dx, y + dy, ...more])]));
}

/**
 * Drags a limb by the place `at` along it. `now` has the points of each limb in this frame, and `frames` those in all of
 * them. Gives the points of each limb that moved. What is pinned to a limb goes along.
 */
export function posed(joints, now, id, at, [dx, dy], frames = []) {
  const points = withBends(joints, id, now.get(id));
  const out = new Map();
  const pin = now.has(pinOf(joints.pins, id)?.to) ? pinOf(joints.pins, id) : null;
  const shut = isClosed(points);
  // A head that is pinned leans the body.
  if (pin && shut) return posed(joints, now, pin.to, pin.at, [dx, dy], frames);
  const stops = stopsOf(joints, id);
  const all = () => movedAll(joints, now, id, [dx, dy]);
  if (shut || (!pin && stops.length === 2 && at > 0.3 && at < 0.7)) return all();
  const last = stops.length - 1;
  const held = stops.reduce((best, stop, i) => (abs(stop - at) < abs(stops[best] - at) ? i : best), 0);
  const root = pin ? pin.end * last : held > last / 2 ? 0 : last;
  if (held === root) return pin ? posed(joints, now, pin.to, pin.at, [dx, dy], frames) : all();
  const was = stops.map((stop) => placeOn(points, stop));
  const sides = sidesOf(frames, id, stops);
  const isBack = root === last;
  const chain = isBack ? was.toReversed() : was;
  const grip = isBack ? last - held : held;
  const to = [chain[grip][0] + dx, chain[grip][1] + dy];
  const went = reachTo(chain, grip, to, isBack ? sides.toReversed().map((n) => -n) : sides);
  out.set(id, reshaped(points, stops, was, isBack ? went.toReversed() : went));
  const carry = (by) => {
    for (const one of joints.pins) {
      if (one.to !== by || !now.has(one.of) || out.has(one.of)) continue;
      const [[ax, ay], [bx, by1]] = [now, out].map((all) => placeOn(all.get(by), one.at));
      out.set(one.of, now.get(one.of).map(([x, y, ...more]) => [x + bx - ax, y + by1 - ay, ...more])); // prettier-ignore
      carry(one.of);
    }
  };
  carry(id);
  return out;
}

/** The places on a line that are as far along it as the points of another one are along theirs. */
function likeOn(other, points) {
  const [steps, want] = [lengthsOf(points), lengthsOf(other)];
  const size = longOf(points) / (longOf(other) || 1);
  let [i, done, left] = [0, 0, 0];
  return other.map((_, n) => {
    if (n === other.length - 1) return points.at(-1);
    if (n > 0) left += want[n - 1] * size;
    while (i < steps.length - 1 && done + steps[i] < left) {
      done += steps[i];
      i += 1;
    }
    const part = steps[i] ? min(1, max(0, (left - done) / steps[i])) : 0;
    return mix(points[i], points[i + 1], part);
  });
}

const mix = (a, b, by) => [0, 1].map((n) => a[n] + (b[n] - a[n]) * by);

/** A limb with joints on its way from one frame to another: its angles and lengths change, so it never gets shorter half way. */
export function swung(joints, from, to, id, by) {
  const [a, b] = [from, to].map((all) => all.has(id) && withBends(joints, id, all.get(id)));
  if (!a || !b) return from.get(id);
  const pin = pinOf(joints.pins, id);
  const stops = stopsOf(joints, id);
  const [was, will] = [a, b].map((points) => stops.map((stop) => placeOn(points, stop)));
  const last = stops.length - 1;
  const root = pin ? pin.end * last : 0;
  let start = mix(was[root], will[root], by);
  if (pin && from.has(pin.to) && to.has(pin.to)) {
    // It stays on what carries it, also where that swings itself.
    const [here, there] = [from, to].map((all) => placeOn(all.get(pin.to), pin.at));
    const now = placeOn(swung(joints, from, to, pin.to, by), pin.at);
    const off = (at, on) => [at[0] - on[0], at[1] - on[1]];
    const [x, y] = mix(off(was[root], here), off(will[root], there), by);
    start = [now[0] + x, now[1] + y];
  }
  /** The shape of the one pose passes into that of the other, so it ends as exactly that pose. */
  const passing = (here, there) => likeOn(here, there).map((at, i) => mix(here[i], at, by));
  if (isClosed(a) || isClosed(b)) {
    const from0 = ([x, y], [cx, cy]) => [x + start[0] - cx, y + start[1] - cy];
    return passing(a.map((at) => from0(at, was[root])), b.map((at) => from0(at, will[root]))); // prettier-ignore
  }
  const now = [];
  now[root] = start;
  const step = root === 0 ? 1 : -1;
  for (let i = root; i + step >= 0 && i + step <= last; i += step) {
    const next = i + step;
    const first = angle(was[i], was[next]);
    // The short way round.
    const turn = ((((angle(will[i], will[next]) - first + PI) % (2 * PI)) + 2 * PI) % (2 * PI)) - PI;
    const long = far(was[i], was[next]) * (1 - by) + far(will[i], will[next]) * by;
    now[next] = [now[i][0] + cos(first + turn * by) * long, now[i][1] + sin(first + turn * by) * long];
  }
  return passing(reshaped(a, stops, was, now, true), reshaped(b, stops, will, now, true));
}

/** Tells which limbs are in no frame at all. One that is not in this pose can still be in another. */
const goneFrom = (now, frames) => (id) => !now.has(id) && frames.every((frame) => !frame.has(id));

/**
 * Pins every limb that ends at a place to the one they share there: one that carries others already, else the one that most
 * of them touch, else the longest. Gives the same joints when there is nothing to pin. A pin to a limb that `isGone` makes
 * way for a new one.
 */
function pinnedAt(joints, now, place, reach, isGone) {
  const near = [...now].map(([id, points]) => ({ id, points, ...nearestOn(points, place) })).filter((one) => one.far < reach); // prettier-ignore
  if (near.length < 2) return joints;
  const touches = (id) =>
    [...now].filter(([other, points]) => other !== id && [0, -1].some((n) => nearestOn(now.get(id), points.at(n)).far < reach)).length; // prettier-ignore
  const worth = ({ id, points }) =>
    (joints.pins.some(({ to }) => to === id) ? 1e9 : 0) -
    (isClosed(points) ? 1e8 : 0) +
    touches(id) * 1e5 +
    min(9e4, longOf(points));
  const [first, ...rest] = near.map((one) => ({ ...one, worth: worth(one) })).toSorted((a, b) => b.worth - a.worth);
  let pins = joints.pins;
  for (const { id, points, at } of rest) {
    const isEnd = isClosed(points) || at === 0 || at === 1;
    const had = pinOf(pins, id);
    if (!isEnd || (had && !isGone(had.to)) || isCarriedBy(pins, first.id, id)) continue;
    pins = [...pins.filter((pin) => pin !== had), { of: id, end: isClosed(points) ? 0 : at, to: first.id, at: first.at }]; // prettier-ignore
  }
  return pins === joints.pins ? joints : { ...joints, pins };
}

/** The sharpest corners of a line, up to four. */
function cornersOf(points) {
  if (isClosed(points) || longOf(points) < 25) return [];
  const cells = Array.from({ length: CELLS + 1 }, (_, i) => placeOn(points, i / CELLS));
  const out = [];
  for (let i = 9; i <= CELLS - 9; i += 1) {
    const by = abs(angle(cells[i - 6], cells[i]) - angle(cells[i], cells[i + 6]));
    const turn = by > PI ? 2 * PI - by : by;
    if (turn > SHARP) out.push([turn, i / CELLS]);
  }
  return out;
}

/**
 * Looks for the joints: sharp corners in any frame, and in the one on the paper, ends that touch another line. They are
 * added to the ones that are there.
 */
export function foundIn(frames, now, had = NONE) {
  const bends = { ...had.bends };
  for (const id of new Set(frames.flatMap((frame) => [...frame.keys()]))) {
    const all = frames.flatMap((frame) => (frame.has(id) ? cornersOf(frame.get(id)) : []));
    const own = had.bends[id] ?? [];
    const got = [...own];
    for (const [, at] of all.toSorted((a, b) => b[0] - a[0])) if (got.every((n) => abs(n - at) > 0.12)) got.push(at);
    if (got.length > 0) bends[id] = got.slice(0, max(4, own.length));
  }
  const isGone = goneFrom(now, frames);
  let joints = { bends, pins: had.pins };
  for (const [id, points] of now) {
    for (const end of isClosed(points) ? [0] : [0, 1]) {
      const pin = pinOf(joints.pins, id);
      if (!pin || isGone(pin.to)) joints = pinnedAt(joints, now, placeOn(points, end), TOUCHES, isGone);
    }
  }
  return joints;
}

/** The pins that are in one and not in the other. */
export const newPins = (joints, had) => joints.pins.filter((pin) => !had.pins.includes(pin));

/** Where the dots go: `{ at, id, bend }` for a bend, and `{ at, of }` for a pin, with the limbs that are pinned there. */
export function dotsOf({ bends, pins }, now) {
  const out = [];
  for (const [id, all] of Object.entries(bends)) {
    if (now.has(id)) out.push(...all.map((bend) => ({ at: placeOn(now.get(id), bend), id, bend })));
  }
  for (const { of, to, at } of pins) {
    if (!now.has(of) || !now.has(to)) continue;
    const place = placeOn(now.get(to), at);
    const same = out.find((one) => one.of && far(one.at, place) < 1);
    if (same) same.of.push(of);
    else out.push({ at: place, of: [of] });
  }
  return out;
}

/** Takes off what a dot stands for. */
export const without = ({ bends, pins }, dot) =>
  dot.of
    ? { bends, pins: pins.filter(({ of }) => !dot.of.includes(of)) }
    : { bends: { ...bends, [dot.id]: bends[dot.id].filter((n) => n !== dot.bend) }, pins };

/** Adds a bend to the limb that is there, or pins the ends that meet there. The same joints when there is neither. */
export function jointAt(joints, now, place, reach, frames = []) {
  const pinned = pinnedAt(joints, now, place, reach, goneFrom(now, frames));
  if (pinned !== joints) return pinned;
  const [best] = [...now]
    .filter(([, points]) => !isClosed(points))
    .map(([id, points]) => ({ id, ...nearestOn(points, place) }))
    .toSorted((a, b) => a.far - b.far);
  const had = joints.bends[best?.id] ?? [];
  if (!best || best.far > reach || best.at === 0 || best.at === 1 || had.length >= MOST_BENDS) return joints;
  return { ...joints, bends: { ...joints.bends, [best.id]: [...had, best.at] } };
}
