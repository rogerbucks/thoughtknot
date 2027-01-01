// Makes a rough drawing neat (#3400). Every line keeps its id, its place in the order, the way it was drawn and its number
// of points, so whatever belongs to a line still fits. Rules: docs/design/ink-effects.md, "Tidying".

import { holed, ringsOf } from './ink-rings.js';
import { lengthOf } from './ink-style.js';

/** The options, each with how much of it there is at first. */
export const TIDY = Object.freeze({ smooth: 1, straighten: 0.9, shape: 0.9, join: 1, lineUp: 1, evenPen: 1 });

const LEVEL = (14 * Math.PI) / 180;
const SIDES = 8;
const BENDS = 0.3;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const within = (n, least, most) => Math.min(most, Math.max(least, n));
const middleOf = (all) => [...all].sort((a, b) => a - b)[all.length >> 1];
const farFrom = (points, from) => points.reduce((far, p) => (apart(p, from) > apart(far, from) ? p : far));

function boxOf(points) {
  const [xs, ys] = [0, 1].map((n) => points.map((p) => p[n]));
  const [least, most] = [Math.min, Math.max].map((fn) => (all) => all.reduce((a, b) => fn(a, b)));
  const [left, top, right, bottom] = [least(xs), least(ys), most(xs), most(ys)];
  const [width, height] = [right - left, bottom - top];
  return { left, top, right, bottom, width, height, x: left + width / 2, y: top + height / 2 };
}
const sizeOf = (points) => {
  const { width, height } = boxOf(points);
  return Math.hypot(width, height) || 1;
};

/**
 * Whether a line comes back to where it began. The gap can be as large as `most` of its size, so a dash or an open letter
 * is not closed, however small it is.
 */
export const isClosed = (points, most = 1 / 3) =>
  points.length > 6 &&
  apart(points[0], points.at(-1)) < Math.min(Math.max(14, lengthOf(points) * 0.15), sizeOf(points) * most);
/** The largest gap that counts as none, and the largest that is closed without asking for a shape. */
const [NO_GAP, SMALL_GAP] = [0.06, 0.15];

/** The place on a path that is nearest to a point, and how far that is. */
function nearestOn(path, point) {
  let best = { far: Infinity, at: path[0] };
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const [x, y] = [b[0] - a[0], b[1] - a[1]];
    const part = within(((point[0] - a[0]) * x + (point[1] - a[1]) * y) / (x * x + y * y || 1), 0, 1);
    const at = [a[0] + x * part, a[1] + y * part];
    if (apart(at, point) < best.far) best = { far: apart(at, point), at };
  }
  return best;
}

/** How far a point is from the straight line through two others. */
function offLine(a, b, p) {
  const long = apart(a, b);
  if (long < 1e-6) return apart(p, a);
  return Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / long;
}

/** The corners of a line. What is off by less than `slack` is not one. */
function cornersOf(points, slack) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  let [far, at] = [0, 0];
  points.forEach((p, i) => {
    const off = offLine(a, b, p);
    if (off > far) [far, at] = [off, i];
  });
  if (far <= slack) return [a, b];
  return [...cornersOf(points.slice(0, at + 1), slack).slice(0, -1), ...cornersOf(points.slice(at), slack)];
}

/** Sides that are nearly level or upright become so. The ends of a shape that is closed are one corner, and stay that. */
function levelled(corners, isShut = false) {
  const out = corners.map(([x, y]) => [x, y]);
  if (isShut) out[0] = out[out.length - 1] = [0, 1].map((n) => (corners[0][n] + corners.at(-1)[n]) / 2);
  for (let i = 1; i < out.length; i++) {
    const [a, b] = [out[i - 1], out[i]];
    const way = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]));
    if (way < LEVEL || way > Math.PI - LEVEL) a[1] = b[1] = (a[1] + b[1]) / 2;
    else if (Math.abs(way - Math.PI / 2) < LEVEL) a[0] = b[0] = (a[0] + b[0]) / 2;
  }
  return out;
}

/** How far along a path each of its points is, from 0 to 1. */
function sharesOf(path) {
  const long = lengthOf(path) || 1;
  let gone = 0;
  return path.map((p, i) => (i > 0 ? (gone += apart(p, path[i - 1])) / long : 0));
}

/** The points of a line spread along other corners. One lands on each corner, so that it stays sharp. */
function onto(points, corners) {
  const [shares, ends] = [sharesOf(points), sharesOf(corners)];
  const out = shares.map((share) => {
    const i = Math.max(
      1,
      ends.findIndex((end) => end >= share - 1e-9),
    );
    const [a, b] = [corners[i - 1], corners[i]];
    const part = within((share - ends[i - 1]) / (ends[i] - ends[i - 1] || 1), 0, 1);
    return [a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part];
  });
  out[0] = [...corners[0]];
  out[out.length - 1] = [...corners.at(-1)];
  if (points.length <= corners.length) return out;
  let last = 0;
  for (let j = 1; j < corners.length - 1; j++) {
    // There have to be points left for the corners that follow.
    const most = points.length - 1 - (corners.length - 1 - j);
    let best = last + 1;
    for (let i = best; i <= most; i++) if (Math.abs(shares[i] - ends[j]) < Math.abs(shares[best] - ends[j])) best = i;
    out[best] = [...corners[j]];
    last = best;
  }
  return out;
}

function smooth(points) {
  // It only evens out, so ends that do not meet stay apart.
  const [closed, last] = [isClosed(points, NO_GAP), points.length - 1];
  let out = points;
  for (let turn = 0; turn < Math.min(24, points.length / 2); turn++) {
    const was = out;
    out = was.map((p, i) => {
      if (!closed && (i === 0 || i === last)) return p;
      const [a, b] = [was[i > 0 ? i - 1 : last - 1], was[i < last ? i + 1 : 1]];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4];
    });
  }
  if (!closed) return out;
  // It gets smaller each time, so it gets its own size back.
  const [was, now] = [boxOf(points), boxOf(out)];
  const [wide, high] = [was.width / (now.width || 1), was.height / (now.height || 1)];
  return out.map(([x, y]) => [was.x + (x - now.x) * wide, was.y + (y - now.y) * high]);
}

function straighten(points) {
  const slack = Math.max(4, sizeOf(points) * 0.07);
  const far = points.indexOf(farFrom(points, points[0]));
  const corners = isClosed(points)
    ? [...cornersOf(points.slice(0, far + 1), slack).slice(0, -1), ...cornersOf(points.slice(far), slack)]
    : cornersOf(points, slack);
  return corners.length > SIDES + 1 ? points : onto(points, levelled(corners, isClosed(points, NO_GAP)));
}

const turnOf = (points) =>
  Math.sign(
    points.reduce((sum, p, i) => {
      const next = points[(i + 1) % points.length];
      return sum + p[0] * next[1] - next[0] * p[1];
    }, 0),
  ) || 1;

/** The clean shape that is nearest to a line: its name, and the points on it. An open line gets straight sides. */
export function shapeOf(points) {
  if (!isClosed(points)) {
    const corners = levelled(cornersOf(points, Math.max(5, lengthOf(points) * 0.08)));
    const off = points.reduce((most, p) => Math.max(most, offLine(points[0], points.at(-1), p)), 0);
    return { name: corners.length === 2 ? 'line' : 'lines', off, points: onto(points, corners) };
  }
  const { left, top, right, bottom, width, height, x, y } = boxOf(points);
  const isEven = Math.abs(width - height) < 0.2 * Math.max(width, height);
  const [wide, high] = (isEven ? [(width + height) / 2, (width + height) / 2] : [width, height]).map((n) => n / 2 || 1);
  const way = turnOf(points);
  const from = Math.atan2((points[0][1] - y) / high, (points[0][0] - x) / wide);
  const round = points.map((_, i) => {
    const angle = from + (way * i * 2 * Math.PI) / (points.length - 1);
    return [x + Math.cos(angle) * wide, y + Math.sin(angle) * high];
  });
  /** It starts at the corner nearest to where the line began, and goes the same way round. */
  const sides = (corners) => {
    const first = corners.reduce((best, p, i) => (apart(p, points[0]) < apart(corners[best], points[0]) ? i : best), 0);
    const [start, ...rest] = [...corners.slice(first), ...corners.slice(0, first)];
    return [start, ...(turnOf(corners) === way ? rest : rest.reverse()), start];
  };
  const box = sides([
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]);
  const a = farFrom(points, [x, y]);
  const b = farFrom(points, a);
  const c = points.reduce((far, p) => (offLine(a, b, p) > offLine(a, b, far) ? p : far));
  const three = sides(levelled([a, b, c]));
  const off = (path) => points.reduce((sum, p) => sum + nearestOn(path, p).far, 0) / points.length;
  return [
    { name: isEven ? 'circle' : 'oval', off: off(round), points: round },
    { name: 'box', off: off(box), points: onto(points, box) },
    { name: 'triangle', off: off(three), points: onto(points, three) },
  ].reduce((best, one) => (one.off < best.off ? one : best));
}

/** What a pen can do to each line as it is drawn. The first one leaves it as it was drawn. */
export const WAYS = Object.freeze(['free', 'smooth', 'shapes', 'straight']);
/** A shape that is smaller than this is writing, in pixels. */
const WRITING = 40;

/**
 * A line as the pen makes it, or the same points when there is nothing to do. Shapes changes only what is clearly a shape,
 * so that writing and sketches stay as they are.
 */
export function drawnAs(way, points) {
  const size = points.length < 3 ? 0 : sizeOf(points);
  if (way === 'smooth') return size > 0 ? smooth(points) : points;
  if (way === 'straight') return size > 8 ? onto(points, levelled([points[0], points.at(-1)])) : points;
  if (way !== 'shapes' || size < WRITING || points.length < 8) return points;
  if (isClosed(points) && !isClosed(points, SMALL_GAP)) return points;
  const { name, off, points: made } = shapeOf(points);
  const isClear = name === 'line' ? size > 60 && off / size < 0.05 : name !== 'lines' && off / size < 0.045;
  return isClear ? made : points;
}

/** Takes one end to a place. Only the last part of the line bends. */
function pullEnd(points, isLast, to) {
  const most = points.length - 1;
  const end = points[isLast ? most : 0];
  return points.map((p, i) => {
    const near = isLast ? i / most : 1 - i / most;
    const part = within((near - (1 - BENDS)) / BENDS, 0, 1);
    return [p[0] + (to[0] - end[0]) * part, p[1] + (to[1] - end[1]) * part];
  });
}
const half = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The largest gap that is closed when a fill asks for it, as a part of the size. A half circle is more open than that. */
const WIDE_GAP = 0.6;

function join(line, picked, all, isWide) {
  const { points } = line;
  const [first, last] = [points[0], points.at(-1)];
  if (isClosed(points, 0.2) || (isWide && points.length > 6 && apart(first, last) < sizeOf(points) * WIDE_GAP)) {
    const to = half(first, last);
    return pullEnd(pullEnd(points, true, to), false, to);
  }
  // Lines of small writing, such as the two of an equals sign, are near each other and stay apart.
  const near = Math.min(24, sizeOf(points) / 4);
  let out = points;
  for (const [end, isLast] of [
    [first, false],
    [last, true],
  ]) {
    const found = all
      .filter((one) => one.id !== line.id)
      .map((one) => ({ one, ...nearestOn(one.points, end) }))
      .reduce((best, now) => (now.far < best.far ? now : best), { far: near });
    if (!found.one) continue;
    // Two loose ends meet halfway, when both can move.
    const loose = [found.one.points[0], found.one.points.at(-1)].find((p) => apart(p, found.at) < 6);
    out = pullEnd(out, isLast, loose && picked.includes(found.one) ? half(loose, end) : found.at);
  }
  return out;
}

/** The same height and even gaps, along the way that they run. The first and last stay where they are. */
function lineUp(lines) {
  const boxes = lines.map((line) => ({ line, ...boxOf(line.points) }));
  const most = (key) => middleOf(boxes.map((one) => one[key])) * 2.5 + 12;
  const [widest, highest] = [most('width'), most('height')];
  const its = boxes.filter((one) => one.width < widest && one.height < highest);
  const out = new Map();
  if (its.length < 2) return out;
  const reach = (key) => Math.max(...its.map((one) => one[key])) - Math.min(...its.map((one) => one[key]));
  const isAcross = reach('x') >= reach('y');
  const [along, side, size] = isAcross ? ['x', 'y', 'height'] : ['y', 'x', 'width'];
  its.sort((a, b) => a[along] - b[along]);
  const [from, to] = [its[0][along], its.at(-1)[along]];
  const [middle, same] = [middleOf(its.map((one) => one[side])), middleOf(its.map((one) => one[size]))];
  its.forEach((one, i) => {
    const at = from + ((to - from) * i) / (its.length - 1);
    const by = one[size] > 8 ? same / one[size] : 1;
    const place = isAcross
      ? ([x, y]) => [x - one.x + at, (y - one.y) * by + middle]
      : ([x, y]) => [(x - one.x) * by + middle, y - one.y + at];
    out.set(one.line.id, one.line.points.map(place));
  });
  return out;
}

/** Of a shape with holes, each ring is made neat by itself, and still ends where it starts. */
const eachRing =
  (make) =>
  ({ points, pen }) => {
    const rings = ringsOf(points, pen);
    if (rings.length === 1) return make(points);
    return holed(rings.map((ring) => make(ring).map((at, i, all) => (i === all.length - 1 ? all[0] : at))));
  };

/**
 * The picked lines after one option. Each has an `id`, `points` and `width`, in pixels. `all` are the lines around them,
 * which can be joined to. `amount` goes from 0, which changes nothing, to 1.
 * `isWide` lets Join up close a gap that it leaves alone by itself.
 */
export function tidy(option, picked, { all = picked, amount = TIDY[option], isWide = false } = {}) {
  if (!(amount > 0) || picked.length === 0) return picked;
  if (option === 'evenPen') {
    const same = middleOf(picked.map((line) => line.width));
    return picked.map((line) => ({ ...line, width: line.width + (same - line.width) * amount }));
  }
  const placed = option === 'lineUp' ? lineUp(picked) : null;
  const make = {
    smooth: eachRing(smooth),
    straighten: eachRing(straighten),
    shape: eachRing((points) => shapeOf(points).points),
    join: (line) => join(line, picked, all, isWide),
    lineUp: (line) => placed.get(line.id) ?? line.points,
  }[option];
  return picked.map((line) => {
    if (line.points.length < 2) return line;
    const to = make(line);
    if (to === line.points) return line;
    const points = line.points.map(([x, y, ...rest], i) => [
      x + (to[i][0] - x) * amount,
      y + (to[i][1] - y) * amount,
      ...rest,
    ]);
    return { ...line, points };
  });
}
