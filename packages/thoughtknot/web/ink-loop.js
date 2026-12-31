// A loop round some of what is drawn, and where a line is cut (#3337, section 7). Points are places in one measure, and
// a point of a line that stays is the same object, so that it is stored just as it was.

const { hypot, max, min } = Math;
/** A piece shorter than this is not cut off by itself, in pixels. */
const LEAST = 4;

/** Whether a place is in the loop, which is closed from its last point to its first. */
export function isIn([x, y], loop) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i += 1) {
    const [[ax, ay], [bx, by]] = [loop[i], loop[j]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const boxOf = (points) => [
  ...[min, max].map((fn) => points.reduce((n, [x]) => fn(n, x), points[0][0])),
  ...[min, max].map((fn) => points.reduce((n, [, y]) => fn(n, y), points[0][1])),
];

/** Where the way from `a` to `b` goes over the edge of the loop, as parts of that way. */
function crossings(a, b, loop) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const found = [];
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i, i += 1) {
    const [p, q] = [loop[j], loop[i]];
    const [ex, ey] = [q[0] - p[0], q[1] - p[1]];
    const flat = dx * ey - dy * ex;
    if (flat === 0) continue;
    const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / flat;
    const u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / flat;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) found.push(t);
  }
  return [...new Set(found)].sort((one, two) => one - two);
}

export const lengthOf = (points) =>
  points.slice(1).reduce((sum, [x, y], i) => sum + hypot(x - points[i][0], y - points[i][1]), 0);

/**
 * The pieces of a line, in its own direction, each `{ points, isIn }`. A piece that is too short to see belongs to the one
 * before it, so a loop that only touches the end of a line does not cut it. `least` is how short that is.
 */
export function cutByLoop(points, loop, least = LEAST) {
  const [l, r, t, b] = boxOf(points);
  const [left, right, top, bottom] = boxOf(loop);
  if (l > right || r < left || t > bottom || b < top) return [{ points, isIn: false }];
  const pieces = [];
  for (let i = 1; i < points.length; i += 1) {
    const [a, to] = [points[i - 1], points[i]];
    const on = (part) => [0, 1].map((n) => a[n] + (to[n] - a[n]) * part);
    let [from, was] = [a, 0];
    for (const part of [...crossings(a, to, loop), 1]) {
      const end = part === 1 ? to : on(part);
      // The middle says it, because an end can be right on the edge.
      const inside = isIn(on((was + part) / 2), loop);
      if (pieces.at(-1)?.isIn === inside) pieces.at(-1).points.push(end);
      else pieces.push({ points: [from, end], isIn: inside });
      [from, was] = [end, part];
    }
  }
  const all = [];
  for (const piece of pieces) {
    const last = all.at(-1);
    const isSame = last && (last.isIn === piece.isIn || lengthOf(piece.points) < least);
    if (isSame) last.points.push(...piece.points.slice(1));
    else if (last && all.length === 1 && lengthOf(last.points) < least) {
      all[0] = { points: [...last.points, ...piece.points.slice(1)], isIn: piece.isIn };
    } else all.push(piece);
  }
  // A place where it was cut is no point of its own when both sides stay together.
  const own = new Set(points);
  return all.map((piece) => ({
    ...piece,
    points: piece.points.filter((at, i) => own.has(at) || i === 0 || i === piece.points.length - 1),
  }));
}

/** Whether most of some lines is in the loop. */
export function isMostlyIn(lines, loop) {
  let [inside, all] = [0, 0];
  for (const points of lines) {
    for (const piece of cutByLoop(points, loop, 0)) {
      const long = lengthOf(piece.points);
      all += long;
      if (piece.isIn) inside += long;
    }
  }
  return inside * 2 > all;
}

/** A line cut in two at the place nearest to `at`. Null when that is at one of its ends. */
export function cutAt(points, at, least = LEAST) {
  let best = null;
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const [dx, dy] = [bx - ax, by - ay];
    const part = max(0, min(1, ((at[0] - ax) * dx + (at[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    const spot = [ax + dx * part, ay + dy * part];
    const far = hypot(at[0] - spot[0], at[1] - spot[1]);
    if (!best || far < best.far) best = { far, i, part, spot };
  }
  const { i, part, spot } = best;
  const [first, second] =
    part === 0
      ? [points.slice(0, i), points.slice(i - 1)]
      : part === 1
        ? [points.slice(0, i + 1), points.slice(i)]
        : [
            [...points.slice(0, i), spot],
            [spot, ...points.slice(i)],
          ];
  const isLong = (some) => some.length > 1 && lengthOf(some) >= least;
  return isLong(first) && isLong(second) ? [first, second] : null;
}
