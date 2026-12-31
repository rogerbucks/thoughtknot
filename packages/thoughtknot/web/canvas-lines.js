// Finds the way of the lines between linked items on a canvas (#3609): square corners, round every item and through none.
// All of it is worked out from where the items are, and nothing here touches the screen.

const { abs, max, min, round } = Math;
/** How far a line stays from the items, and how far where they stand closer than that. */
const CLEAR = Object.freeze([7, 2]);
/** What a line would rather go round for, in pixels. */
const COST = Object.freeze({ turn: 40, cross: 120, along: 400 });
/** So far around the two ends it looks for a way first. */
const NEAR = 240;
/** Lines that a way can follow are at least so far apart, unless there is no way then. */
const APART = 16;
const RIGHT = 0;
const DOWN = 1;
const LEFT = 2;
const UP = 3;
const STEP = Object.freeze([
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
]);

/** Where a line leaves an item: `at` from 0 to 1 along one of its sides. */
function portOf(box, side, at = 0.5) {
  const x = round(box.l + (box.r - box.l) * at);
  const y = round(box.t + (box.b - box.t) * at);
  return [
    [box.r, y],
    [x, box.b],
    [box.l, y],
    [x, box.t],
  ][side];
}

const isIn = ([x, y], box, by) => x > box.l - by && x < box.r + by && y > box.t - by && y < box.b + by;

/** Whether a straight piece goes through a box, or closer to it than `by`. */
export const isThrough = ([ax, ay], [bx, by_], box, by = 0) =>
  max(ax, bx) > box.l - by && min(ax, bx) < box.r + by && max(ay, by_) > box.t - by && min(ay, by_) < box.b + by;

/** Leaves out the points that a line only passes. */
function straight(points) {
  const out = [];
  for (const at of points) {
    const [a, b] = [out.at(-2), out.at(-1)];
    if (b && b[0] === at[0] && b[1] === at[1]) continue;
    if (a && ((a[0] === b[0] && b[0] === at[0]) || (a[1] === b[1] && b[1] === at[1]))) out.pop();
    out.push(at);
  }
  return out;
}

const longOf = (points) =>
  points.slice(1).reduce((sum, [x, y], i) => sum + abs(x - points[i][0]) + abs(y - points[i][1]), 0);

/** A small heap, with the cheapest on top. */
function heap() {
  const all = [];
  const swap = (i, j) => ([all[i], all[j]] = [all[j], all[i]]);
  return {
    push(cost, value) {
      let i = all.push([cost, value]) - 1;
      for (; i > 0 && all[(i - 1) >> 1][0] > cost; i = (i - 1) >> 1) swap(i, (i - 1) >> 1);
    },
    pop() {
      if (all.length === 0) return null;
      swap(0, all.length - 1);
      const top = all.pop();
      let i = 0;
      while (true) {
        const [a, b] = [2 * i + 1, 2 * i + 2];
        let least = i;
        if (a < all.length && all[a][0] < all[least][0]) least = a;
        if (b < all.length && all[b][0] < all[least][0]) least = b;
        if (least === i) return top;
        swap(i, least);
        i = least;
      }
    },
  };
}

/**
 * The lines that a way can follow, sorted, and for each piece of them whether an item is in the way. With `apart`, lines
 * that are closer together than that are left out, which is faster and finds nearly every way.
 */
function gridOf(boxes, points, by, apart) {
  const linesOf = (sides, own) => {
    const kept = [];
    for (const n of [...new Set(sides)].sort((a, b) => a - b))
      if (!kept.length || n - kept.at(-1) >= apart) kept.push(n);
    return [...new Set([...kept, ...own])].sort((a, b) => a - b);
  };
  const xs = linesOf(boxes.flatMap(({ l, r }) => [l - by, r + by]), points.map(([x]) => x)); // prettier-ignore
  const ys = linesOf(boxes.flatMap(({ t, b }) => [t - by, b + by]), points.map(([, y]) => y)); // prettier-ignore
  const wide = xs.length;
  const across = new Uint8Array(wide * ys.length);
  const down = new Uint8Array(wide * ys.length);
  for (const { l, t, r, b } of boxes) {
    // The first and last line that is in the item, and one before that, whose piece goes into it.
    const [x0, x1] = [firstOver(xs, l - by), firstFrom(xs, r + by)];
    const [y0, y1] = [firstOver(ys, t - by), firstFrom(ys, b + by)];
    for (let y = y0; y < y1; y += 1) across.fill(1, y * wide + max(0, x0 - 1), y * wide + min(x1, wide - 1));
    for (let y = max(0, y0 - 1); y < min(y1, ys.length - 1); y += 1) down.fill(1, y * wide + x0, y * wide + x1);
  }
  const canGo = (x, y, way) => {
    if (way === RIGHT) return x + 1 < wide && !across[y * wide + x];
    if (way === LEFT) return x > 0 && !across[y * wide + x - 1];
    if (way === DOWN) return y + 1 < ys.length && !down[y * wide + x];
    return y > 0 && !down[(y - 1) * wide + x];
  };
  return { xs, ys, wide, canGo, node: ([x, y]) => firstFrom(ys, y) * wide + firstFrom(xs, x) };
}

/** The place of the first number in a sorted list that is `n` or more, and of the first that is more. */
function firstFrom(list, n) {
  let [lo, hi] = [0, list.length];
  while (lo < hi) {
    const at = (lo + hi) >> 1;
    if (list[at] < n) lo = at + 1;
    else hi = at;
  }
  return lo;
}
const firstOver = (list, n) => {
  const at = firstFrom(list, n);
  return list[at] === n ? at + 1 : at;
};

/**
 * The cheapest way from one of `starts` to one of `ends`, each `{ at, way, cost }` with the way that the line goes there.
 * A way of null is any. It never turns back on itself.
 */
function search({ xs, ys, wide, canGo, node }, starts, ends) {
  const goals = new Map(ends.map((end) => [node(end.at), end]));
  const best = new Float64Array(wide * ys.length * 4).fill(Infinity);
  const from = new Int32Array(best.length).fill(-1);
  const open = heap();
  // No way is shorter than the straight one, so what goes towards an end is looked at first.
  const left = (x, y) => min(...ends.map(({ at }) => abs(at[0] - x) + abs(at[1] - y)));
  const reach = (state, x, y, cost, before) => {
    if (cost >= best[state]) return;
    best[state] = cost;
    from[state] = before;
    open.push(cost + left(xs[x], ys[y]), state);
  };
  for (const { at, way, cost } of starts) {
    const one = node(at);
    for (const to of way === null ? [RIGHT, DOWN, LEFT, UP] : [way])
      reach(one * 4 + to, one % wide, Math.floor(one / wide), cost, -1);
  }
  let done = null;
  for (let next = open.pop(); next; next = open.pop()) {
    const [least, state] = next;
    if (done && least >= done.cost) break;
    const at = state >> 2;
    const way = state & 3;
    const [x, y] = [at % wide, Math.floor(at / wide)];
    const cost = best[state];
    if (least > cost + left(xs[x], ys[y]) + 0.001) continue;
    const goal = goals.get(at);
    if (goal && (goal.way === null || (goal.way + 2) % 4 !== way)) {
      const all = cost + goal.cost + (goal.way === null || goal.way === way ? 0 : COST.turn);
      if (!done || all < done.cost) done = { cost: all, state };
    }
    for (let to = 0; to < 4; to += 1) {
      if ((to + 2) % 4 === way || !canGo(x, y, to)) continue;
      const [nx, ny] = [x + STEP[to][0], y + STEP[to][1]];
      const far = abs(xs[nx] - xs[x]) + abs(ys[ny] - ys[y]);
      reach((ny * wide + nx) * 4 + to, nx, ny, cost + far + (to === way ? 0 : COST.turn), state);
    }
  }
  if (!done) return null;
  const points = [];
  for (let state = done.state; state >= 0; state = from[state]) {
    const at = state >> 2;
    points.unshift([xs[at % wide], ys[Math.floor(at / wide)]]);
  }
  return { points, way: done.state & 3 };
}

/** Where a line can start or end: just outside each side of an item, or at a point that the user set. */
function doorsOf(end, by, boxes) {
  if (end.point) return [{ at: end.point, way: null, cost: 0, port: null }];
  return [RIGHT, DOWN, LEFT, UP].flatMap((side) => {
    const port = end.ports?.[side] ?? portOf(end.box, side);
    const at = [port[0] + STEP[side][0] * by, port[1] + STEP[side][1] * by];
    const isShut = boxes.some((box) => box !== end.box && isIn(at, box, by));
    return isShut ? [] : [{ at, way: side, cost: end.side === undefined || end.side === side ? 0 : COST.turn, port }];
  });
}

/** The way from one end to the other round all items, or null when an end is shut in. */
function wayRound(a, b, boxes, start = null) {
  const reachOf = (end) =>
    end.point ? { l: end.point[0], t: end.point[1], r: end.point[0], b: end.point[1] } : end.box;
  const [p, q] = [reachOf(a), reachOf(b)];
  const around = { l: min(p.l, q.l), t: min(p.t, q.t), r: max(p.r, q.r), b: max(p.b, q.b) };
  const near = boxes.filter((box) => isThrough([around.l, around.t], [around.r, around.b], box, NEAR));
  for (const by of CLEAR) {
    for (const among of near.length < boxes.length ? [near, boxes] : [boxes]) {
      const starts = doorsOf(a, by, among);
      // After a point that the user set, the line goes on, and not back.
      if (start !== null) for (const one of starts) one.way = start;
      const ends = doorsOf(b, by, among);
      if (starts.length === 0 || ends.length === 0) break;
      const goals = ends.map((one) => ({ ...one, way: one.way === null ? null : (one.way + 2) % 4 }));
      const doors = [...starts, ...goals].map(({ at }) => at);
      const found = search(gridOf(among, doors, by, APART), starts, goals) ?? search(gridOf(among, doors, by, 0), starts, goals); // prettier-ignore
      if (!found) continue;
      const portAt = (list, at) => list.find((one) => one.at[0] === at[0] && one.at[1] === at[1])?.port;
      const [first, last] = [portAt(starts, found.points[0]), portAt(ends, found.points.at(-1))];
      const points = [...(first ? [first] : []), ...found.points, ...(last ? [last] : [])];
      // Those left out can still be in the way of one that goes far round.
      if (among !== boxes && !isClear(points, boxes, by - 1)) continue;
      return { points, way: found.way };
    }
  }
  return null;
}

/** Whether a line goes through no item. Its first and last piece can touch the item that they are on. */
function isClear(points, boxes, by) {
  return points.slice(1).every((at, i) =>
    boxes.every((box) => {
      const isEnd = (i === 0 && touches(points[0], box)) || (i === points.length - 2 && touches(points.at(-1), box));
      return !isThrough(points[i], at, box, isEnd ? 0 : by);
    }),
  );
}
const touches = ([x, y], { l, t, r, b }) => x >= l && x <= r && y >= t && y <= b;

/** The simple ways between two sides: straight, with one corner, or with two and a choice of where the middle goes. */
function simpleWays([px, py], side, [qx, qy], other) {
  const isFlat = side === RIGHT || side === LEFT;
  const isFlatToo = other === RIGHT || other === LEFT;
  const [p, q] = [[px, py], [qx, qy]]; // prettier-ignore
  if (isFlat !== isFlatToo) return [[p, isFlat ? [qx, py] : [px, qy], q]];
  const [from, to] = isFlat ? [px, qx] : [py, qy];
  const at = (n) => (isFlat ? [p, [n, py], [n, qy], q] : [p, [px, n], [qx, n], q]);
  if (side === other) {
    const far = side === RIGHT || side === DOWN ? max(from, to) : min(from, to);
    const out = side === RIGHT || side === DOWN ? 1 : -1;
    return [16, 28, 40, 52].map((by) => at(far + by * out));
  }
  const middle = round((from + to) / 2);
  const room = abs(to - from) / 2 - CLEAR[0];
  return [0, 12, -12, 24, -24, 36, -36].filter((by) => abs(by) <= max(0, room)).map((by) => at(middle + by));
}

/** Whether each end of a line goes away from its item and not back over it. */
const goesOut = ([x, y], [nx, ny], side) => (nx - x) * STEP[side][0] + (ny - y) * STEP[side][1] > 0;

const piecesOf = (points) => points.slice(1).map((b, i) => [points[i], b]);

/** What it costs a line to cross the others, or worse, to lie on them. */
function costAmong(points, others) {
  let cost = 0;
  for (const [a, b] of piecesOf(points)) {
    const isFlat = a[1] === b[1];
    for (const [c, d] of others) {
      if (max(a[0], b[0]) < min(c[0], d[0]) || max(c[0], d[0]) < min(a[0], b[0])) continue;
      if (max(a[1], b[1]) < min(c[1], d[1]) || max(c[1], d[1]) < min(a[1], b[1])) continue;
      if (isFlat === (c[1] === d[1])) {
        const n = isFlat ? 0 : 1;
        const shared = min(max(a[n], b[n]), max(c[n], d[n])) - max(min(a[n], b[n]), min(c[n], d[n]));
        if (shared > 0) cost += COST.along;
      } else cost += COST.cross;
    }
  }
  return cost;
}

/** The best simple way between two items that goes through none, or null. */
function simplest(a, b, boxes, others) {
  let best = null;
  for (const side of a.sides) {
    for (const other of b.sides) {
      const [p, q] = [a.ports?.[side] ?? portOf(a.box, side), b.ports?.[other] ?? portOf(b.box, other)];
      for (const way of simpleWays(p, side, q, other)) {
        const points = straight(way);
        if (points.length < 2 || !goesOut(points[0], points[1], side) || !goesOut(points.at(-1), points.at(-2), other))
          continue;
        const least = longOf(points) + (points.length - 2) * COST.turn;
        if (best && least >= best.cost) continue;
        const cost = least + costAmong(points, others);
        if ((best && cost >= best.cost) || !isClear(points, boxes, CLEAR[0] - 1)) continue;
        best = { points, cost, sides: [side, other] };
      }
    }
  }
  return best;
}

const ALL = Object.freeze([RIGHT, DOWN, LEFT, UP]);
const middleOf = ({ l, t, r, b }) => [(l + r) / 2, (t + b) / 2];

/** Spreads the lines that leave one side of an item along it, in the order of where they go, so that they do not cross. */
function spreadPorts(plans) {
  const sides = new Map();
  for (const plan of plans) {
    plan.ends.forEach((end, n) => {
      const key = `${end.id}/${end.side}`;
      const [x, y] = plan.toward[n];
      const along = end.side === RIGHT || end.side === LEFT ? y : x;
      sides.set(key, [...(sides.get(key) ?? []), { end, along }]);
    });
  }
  for (const list of sides.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.along - b.along);
    list.forEach(({ end }, i) => {
      end.ports = ALL.map((side) => portOf(end.box, side, side === end.side ? (i + 1) / (list.length + 1) : 0.5));
    });
  }
}

/** The way of a line past the points that the user set. One that an item stands on is left out for as long as it does. */
function byHand({ ends: [a, b], via }, boxes) {
  const free = via.filter((at) => !boxes.some((box) => isIn(at, box, CLEAR[0])));
  const stops = [a, ...free.map((point) => ({ point })), b];
  const legs = [];
  let way = null;
  for (const [i, to] of stops.slice(1).entries()) {
    const found = wayRound(stops[i], to, boxes, i === 0 ? null : way) ?? (i > 0 ? wayRound(stops[i], to, boxes) : null);
    if (!found) return null;
    legs.push(found.points);
    way = found.way;
  }
  return { points: straight(legs.flat()), isRound: free.length < via.length };
}

/**
 * The lines between the items. `boxes` says where each is, by its id, and `links` which are linked: `{ key, from, to, via }`,
 * with the points the user led that line past. Gives for each key its `points`, `isRound` when an item stands on the way
 * the user chose, and `isShut` when there is no way out, so that it can only go straight, under the items. It stops after
 * each line, so that a screen with many can do something else in between.
 */
export function* routeLines(boxes, links) {
  const all = [...boxes.values()];
  const plans = links
    .filter(({ from, to }) => from !== to && boxes.has(from) && boxes.has(to))
    .map(({ key, from, to, via = [] }) => {
      const ends = [from, to].map((id) => ({ id, box: boxes.get(id), sides: ALL }));
      return { key, via, ends, toward: [middleOf(boxes.get(to)), middleOf(boxes.get(from))] };
    });
  for (const plan of plans) {
    const [a, b] = plan.ends;
    const sides = simplest(a, b, all, [])?.sides ?? facing(a.box, b.box);
    sides.forEach((side, n) => (plan.ends[n].side = side));
    plan.long = longOf([middleOf(a.box), middleOf(b.box)]);
    yield null;
  }
  spreadPorts(plans);
  const out = new Map();
  const drawn = [];
  // Short ones first, because a long one has more ways to go.
  for (const plan of [...plans].sort((a, b) => b.via.length - a.via.length || a.long - b.long)) {
    const [a, b] = plan.ends.map((end) => ({ ...end, sides: [end.side] }));
    const hand = plan.via.length > 0 ? byHand({ ...plan, ends: [a, b] }, all) : null;
    const found = hand ?? simplest(a, b, all, drawn) ?? wayRound(a, b, all);
    const line = found
      ? { points: straight(found.points), isRound: found.isRound === true, isShut: false }
      : { points: plan.toward.toReversed(), isRound: false, isShut: true };
    out.set(plan.key, line);
    if (found) drawn.push(...piecesOf(line.points));
    yield null;
  }
  return out;
}

/** The same for lines that go along with a drag. Those that take longer than `most` milliseconds go straight for now. */
export function linesQuickly(boxes, links, most, now = () => performance.now()) {
  const until = now() + most;
  const all = routeLines(boxes, links);
  let next = all.next();
  while (!next.done && now() < until) next = all.next();
  if (next.done) return next.value;
  const ends = links.filter(({ from, to }) => boxes.has(from) && boxes.has(to));
  return new Map(
    ends.map(({ key, from, to }) => [key, { points: [from, to].map((id) => middleOf(boxes.get(id))), isShut: true }]),
  );
}

/** The same, all at once. */
export function linesBetween(boxes, links) {
  const all = routeLines(boxes, links);
  let next = all.next();
  while (!next.done) next = all.next();
  return next.value;
}

/** The sides of two items that look at each other. */
function facing(a, b) {
  const [across, down] = [max(b.l - a.r, a.l - b.r), max(b.t - a.b, a.t - b.b)];
  if (across > down) return b.l > a.r ? [RIGHT, LEFT] : [LEFT, RIGHT];
  return b.t > a.b ? [DOWN, UP] : [UP, DOWN];
}

/**
 * Leads a line past another place. `nth` is the straight piece that is moved, and `to` where. A point near it that the
 * user set before goes along, and otherwise a new one comes between those that are there.
 */
export function ledPast({ points, via }, nth, to) {
  const [a, b] = [points[nth], points[nth + 1]];
  const isOn = ([x, y]) => x >= min(a[0], b[0]) && x <= max(a[0], b[0]) && y >= min(a[1], b[1]) && y <= max(a[1], b[1]);
  const isFlat = a[1] === b[1];
  const moved = ([x, y]) => (isFlat ? [x, round(to[1])] : [round(to[0]), y]);
  if (via.some(isOn)) return via.map((at) => (isOn(at) ? moved(at) : at));
  const nthOf = (at) => points.findIndex((p, i) => i < points.length - 1 && isThrough(p, points[i + 1], { l: at[0], t: at[1], r: at[0], b: at[1] }, 1)); // prettier-ignore
  const before = via.filter((at) => nthOf(at) <= nth);
  const middle = moved([round((a[0] + b[0]) / 2), round((a[1] + b[1]) / 2)]);
  return [...before, middle, ...via.slice(before.length)];
}
