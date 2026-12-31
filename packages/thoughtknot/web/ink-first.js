// The first version of a line that was tidied, so that the user's own drawing always comes back (#3400). It is kept as it
// was drawn, next to how the line was after tidying. What happened to the line since, such as a move, a turn or another
// size, is read from the two, and is then done to the first version as well.

const middleOf = (points) => [0, 1].map((n) => points.reduce((sum, p) => sum + p[n], 0) / points.length);
const isAt = ([x, y], [a, b]) => Math.abs(x - a) < 1e-3 && Math.abs(y - b) < 1e-3;

/** What takes the points `was` to where they are `now`, for any other points. Both have the same number of them. */
export function placer(was, now) {
  if (was.length !== now.length || was.every((p, i) => isAt(p, now[i]))) return (p) => p;
  const [from, to] = [middleOf(was), middleOf(now)];
  let [xx, xy, yy, ux, uy, vx, vy] = [0, 0, 0, 0, 0, 0, 0];
  was.forEach(([a, b], i) => {
    const [x, y] = [a - from[0], b - from[1]];
    const [u, v] = [now[i][0] - to[0], now[i][1] - to[1]];
    xx += x * x;
    xy += x * y;
    yy += y * y;
    ux += u * x;
    uy += u * y;
    vx += v * x;
    vy += v * y;
  });
  const flat = xx * yy - xy * xy;
  let by = [1, 0, 0, 1];
  // A straight line does not say how it was stretched to its side, so there it is a turn and one size.
  if (flat > 1e-4 * (xx + yy) ** 2) {
    by = [ux * yy - uy * xy, uy * xx - ux * xy, vx * yy - vy * xy, vy * xx - vx * xy].map((n) => n / flat);
  } else if (xx + yy > 1e-9) {
    const [cos, sin] = [(ux + vy) / (xx + yy), (vx - uy) / (xx + yy)];
    by = [cos, -sin, sin, cos];
  }
  return ([x, y, ...rest]) => [
    to[0] + by[0] * (x - from[0]) + by[1] * (y - from[1]),
    to[1] + by[2] * (x - from[0]) + by[3] * (y - from[1]),
    ...rest,
  ];
}

/** A stored line in the pixels it was drawn in. */
export function pointsOf({ path_json: raw, ref_w: width, ref_h: height }) {
  const path = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return path.map(([x, y, ...rest]) => [x * (width || 1), y * (height || 1), ...rest]);
}

/** Where the first version of a line is now, and how thick, for a line with these points and this width. */
export function firstNow({ first, tidied }, { points, width }) {
  return {
    points: first.points.map(placer(tidied.points, points)),
    width: tidied.width > 0 ? (first.width * width) / tidied.width : width,
  };
}

const isPath = (path) =>
  Array.isArray(path) &&
  path.length > 1 &&
  path.every((p) => Array.isArray(p) && p.length > 1 && p.every(Number.isFinite));
const isLine = (one) => isPath(one?.points) && Number.isFinite(one.width);

/** The two versions in a stored row, or nothing when it can't be read. */
export function readFirst(row) {
  try {
    const { first, tidied } = JSON.parse(row.deltas_json);
    return isLine(first) && isLine(tidied) ? { first, tidied } : null;
  } catch {
    return null;
  }
}

/** The first versions of the lines of a drawing, by the id of the line, from its rows. */
export const readFirsts = (rows) => new Map(rows.map((row) => [row.name, readFirst(row)]).filter(([, both]) => both));
