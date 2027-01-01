// Where items go on a map (#3398): the magnets that line them up, a place that nothing else is on, and more or less room
// between them. A box is `{ l, t, r, b }`, in the map's own pixels.

const { abs, max, min, hypot, round } = Math;

/** The room left beside an item that had to make way for another. */
const GAP = 16;
/** How large an item can be, and how far away. */
export const MAP = Object.freeze({ width: 230, least: 60, narrow: 140, most: 4000, far: 100_000 });

export const boxAt = (x, y, w, h) => ({ l: x, t: y, r: x + w, b: y + h });
const clash = (a, b, gap = 0) => a.l < b.r + gap && b.l < a.r + gap && a.t < b.b + gap && b.t < a.b + gap;
export const isFree = (box, others) => !others.some((o) => clash(box, o));

const ACROSS = { lo: 'l', hi: 'r', lo2: 't', hi2: 'b' };
const DOWN = { lo: 't', hi: 'b', lo2: 'l', hi2: 'r' };
const overlaps = (a, b, { lo2, hi2 }) => min(a[hi2], b[hi2]) > max(a[lo2], b[lo2]);

/**
 * Gives for an item, one by one, those that can be in one row with it and start at `from` or after it, in that order, and
 * some that are not in its row. They are dealt out over strips as wide as an item is on average, so that not every item
 * is held against every other one.
 */
function rowsOf(ordered, { lo, lo2, hi2 }) {
  const wide = max(1, ordered.reduce((sum, o) => sum + o[hi2] - o[lo2], 0) / ordered.length);
  const strips = new Map();
  const ends = (o) => [Math.floor(o[lo2] / wide), Math.floor(o[hi2] / wide)];
  ordered.forEach((o, i) => {
    const [first, last] = ends(o);
    for (let n = first; n <= last; n += 1) {
      if (!strips.has(n)) strips.set(n, []);
      strips.get(n).push(i);
    }
  });
  return (a, from) => {
    const [first, last] = ends(a);
    const rows = [];
    for (let n = first; n <= last; n += 1) {
      const row = strips.get(n);
      if (row) rows.push({ row, at: firstFrom(row, (i) => ordered[i][lo] >= from) });
    }
    return () => {
      let next = Infinity;
      for (const { row, at } of rows) if (at < row.length && row[at] < next) next = row[at];
      // One that is in several strips comes once.
      for (const one of rows) if (one.row[one.at] === next) one.at += 1;
      return ordered[next] ?? null;
    };
  };
}

/** The place of the first one in a list that `isIt`, when all after it are as well. */
function firstFrom(list, isIt) {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (isIt(list[middle])) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** Whether these hide all of one side of an item, so that nothing further on is right beside it. */
function isCovered(a, beside, { lo2, hi2 }) {
  let to = a[lo2];
  for (let was = null; to < a[hi2] && was !== to;) {
    was = to;
    for (const o of beside) if (o[lo2] <= to) to = max(to, o[hi2]);
  }
  return to >= a[hi2];
}

/**
 * Items beside each other with nothing between them, in one direction. They are the same for as long as an item is
 * dragged, so they are looked for once.
 */
const known = new WeakMap();
function pairsOf(others, way) {
  const both = known.get(others) ?? new Map();
  known.set(others, both);
  if (both.has(way)) return both.get(way);
  const { lo, hi } = way;
  const ordered = [...others].sort((a, b) => a[lo] - b[lo]);
  const longest = ordered.reduce((most, o) => max(most, o[hi] - o[lo]), 0);
  const inRowWith = rowsOf(ordered, way);
  const pairs = [];
  for (const a of others) {
    // One that starts further back than the longest one is long ends before this one does.
    const next = inRowWith(a, a[hi] - longest);
    const beside = [];
    let last = Infinity;
    for (let b = next(); b && b[lo] <= last; b = next()) {
      if (b[hi] <= a[hi] || !overlaps(b, a, way)) continue;
      const isBetween = b[lo] <= a[hi] || beside.some((c) => c[lo] < b[lo] && overlaps(c, b, way));
      if (!isBetween) pairs.push([a, b]);
      beside.push(b);
      if (isCovered(a, beside, way)) last = b[lo];
    }
  }
  both.set(way, pairs);
  return pairs;
}

/**
 * What an item can line up with in one direction, from no further than `near`. A lower rank goes first, and nearer things
 * before those far away.
 */
function pullsOf(me, others, way, page, near) {
  const { lo, hi, lo2, hi2 } = way;
  const size = me[hi] - me[lo];
  const found = [];
  const isNear = (to) => abs(to - me[lo]) <= near;
  const add = (to, line, rank, refs = [], gaps = []) => isNear(to) && found.push({ to, line, rank, refs, gaps });
  for (const o of others) {
    // Most are nowhere near it, and this runs at every step.
    if (o[lo] - size - near > me[lo] || o[hi] + near < me[lo]) continue;
    const far = max(0, o[lo2] - me[hi2], me[lo2] - o[hi2]) / 1e5;
    const middle = (o[lo] + o[hi]) / 2;
    add(o[lo], o[lo], 2 + far, [o]);
    add(o[hi] - size, o[hi], 2 + far, [o]);
    add(middle - size / 2, middle, 1.5 + far, [o]);
    add(o[hi], o[hi], 4 + far, [o]);
    add(o[lo] - size, o[lo], 4 + far, [o]);
  }
  if (page) add((page - size) / 2, page / 2, 1.8);
  for (const [a, b] of pairsOf(others, way)) {
    const gap = b[lo] - a[hi];
    const middle = (a[hi] + b[lo]) / 2;
    const isInRow = overlaps(me, a, way) || overlaps(me, b, way);
    if (!isInRow || gap >= size) {
      const sides = [
        [a[hi], middle - size / 2],
        [middle + size / 2, b[lo]],
      ];
      add(middle - size / 2, middle, 1, [a, b], isInRow ? sides : []);
    }
    if (!isInRow) {
      const both = (a[lo] + b[hi]) / 2;
      add(both - size / 2, both, 1.1, [a, b]);
      continue;
    }
    const same = [a[hi], b[lo]];
    add(b[hi] + gap, b[hi] + gap, 1.3, [a, b], [same, [b[hi], b[hi] + gap]]);
    add(a[lo] - gap - size, a[lo] - gap, 1.3, [a, b], [[a[lo] - gap, a[lo]], same]);
  }
  return found;
}

const nearest = (pulls, now) =>
  pulls.map((one) => ({ ...one, off: abs(one.to - now) })).sort((a, b) => a.rank - b.rank || a.off - b.off)[0] ?? null;

/** The line that shows what an item lined up with, and the gaps that are the same. */
function linesFor(pull, me, way) {
  if (!pull) return [];
  const { lo2, hi2 } = way;
  const all = [me, ...pull.refs];
  const point = (along, over) => (way === ACROSS ? [along, over] : [over, along]);
  const line = (a, b, kind) => ({ from: a, to: b, kind });
  const ends = [min(...all.map((o) => o[lo2])) - 8, max(...all.map((o) => o[hi2])) + 8];
  const over = max(...pull.refs.map((o) => o[lo2])) + 16;
  return [
    line(point(pull.line, ends[0]), point(pull.line, ends[1]), 'line'),
    ...pull.gaps.map(([from, to]) => line(point(from, over), point(to, over), 'gap')),
  ];
}

/**
 * Lines up an item that is being moved. `page` is how wide the map shows, for its centre, and `near` how close a line
 * has to be.
 */
export function pullTo(me, others, { page = 0, near = 6 } = {}) {
  const x = nearest(pullsOf(me, others, ACROSS, page, near), me.l);
  const y = nearest(pullsOf(me, others, DOWN, 0, near), me.t);
  const at = boxAt(x?.to ?? me.l, y?.to ?? me.t, me.r - me.l, me.b - me.t);
  return { box: at, lines: [...linesFor(x, at, ACROSS), ...linesFor(y, at, DOWN)] };
}

/** Lines up the right and bottom of an item that is being made larger or smaller, or makes it as large as another. */
export function pullSize(me, others, near = 6) {
  const fit = (way, least) => {
    const { lo, hi } = way;
    const pulls = others.flatMap((o) => [
      { to: o[hi], isSame: false, o },
      { to: o[lo], isSame: false, o },
      { to: me[lo] + o[hi] - o[lo], isSame: true, o },
    ]);
    return (
      pulls
        .map((one) => ({ ...one, off: abs(one.to - me[hi]) }))
        .filter(({ off, to }) => off <= near && to - me[lo] >= least)
        .sort((a, b) => a.off - b.off || b.isSame - a.isSame)[0] ?? null
    );
  };
  const [x, y] = [fit(ACROSS, MAP.narrow), fit(DOWN, MAP.least)];
  const at = { ...me, r: x?.to ?? me.r, b: y?.to ?? me.b };
  const lines = [];
  if (x?.isSame) lines.push({ from: [x.o.l, x.o.b + 7], to: [x.o.r, x.o.b + 7], kind: 'gap' });
  else if (x) lines.push(...linesFor({ line: x.to, refs: [x.o], gaps: [] }, at, ACROSS));
  if (y?.isSame) lines.push({ from: [y.o.r + 7, y.o.t], to: [y.o.r + 7, y.o.b], kind: 'gap' });
  else if (y) lines.push(...linesFor({ line: y.to, refs: [y.o], gaps: [] }, at, DOWN));
  return { box: at, lines };
}

/** The free place nearest to where items were let go. Several stay as they are to each other. */
export function freeSpots(boxes, others) {
  const by = ([x, y]) => boxes.map(({ l, t, r, b }) => ({ l: l + x, t: t + y, r: r + x, b: b + y }));
  const isClear = (now) => now.every((box) => isFree(box, others));
  if (isClear(boxes)) return boxes;
  const pairs = boxes.flatMap((box) => others.map((o) => [box, o]));
  const xs = [...new Set(pairs.flatMap(([box, o]) => [o.r + GAP - box.l, o.l - GAP - box.r]))];
  const ys = [...new Set(pairs.flatMap(([box, o]) => [o.b + GAP - box.t, o.t - GAP - box.b]))];
  const best = (list) =>
    list
      .sort((a, b) => hypot(...a) - hypot(...b))
      .map(by)
      .find(isClear);
  // Beside one and below another is only tried where one step aside is not enough. Further down is always free.
  const corners = () => best(pairs.length > 60 ? [] : xs.flatMap((x) => ys.map((y) => [x, y])));
  return best([...xs.map((x) => [x, 0]), ...ys.map((y) => [0, y])]) ?? corners() ?? makeWay(boxes, others);
}

export const freeSpot = (box, others) => freeSpots([box], others)[0];

/** Items that go together are moved down as far as they have to, so that none is on top of another. */
export function makeWay(boxes, others) {
  const down = (by) => boxes.map(({ l, t, r, b }) => ({ l, t: t + by, r, b: b + by }));
  let by = 0;
  for (;;) {
    const now = down(by);
    const more = max(0, ...now.flatMap((box) => others.filter((o) => clash(box, o)).map((o) => o.b + GAP - box.t)));
    if (more === 0) return now;
    by += more;
  }
}

/** The same to the right, for items that were lined up above each other. */
export function makeWayAcross(boxes, others) {
  const turn = ({ l, t, r, b }) => ({ l: t, t: l, r: b, b: r });
  return makeWay(boxes.map(turn), others.map(turn)).map(turn);
}

/** One step in a direction, for items that go together. What is in the way is passed. Null when there is no room. */
export function stepTo(boxes, others, dx, dy) {
  for (let n = 1; n <= 500; n += 1) {
    const [x, y] = [dx * n, dy * n];
    const now = boxes.map(({ l, t, r, b }) => ({ l: l + x, t: t + y, r: r + x, b: b + y }));
    if (now.every((box) => isFree(box, others))) return now;
  }
  return null;
}

const rankOf = ({ isFirst, isPlaced }) => (isFirst ? 2 : isPlaced ? 1 : 0);

/**
 * Items that would be on top of each other make way downwards. Those with a place of their own come before the ones
 * without, and the one that is being changed, `isFirst`, before all others. Those with the same `block` are under one
 * drawing. They make way for each other first, and then for the rest as one, so that they stay as they are together.
 */
export function settle(boxes) {
  const groups = new Map();
  boxes.forEach((box, i) => {
    const key = box.block === undefined ? `one-${i}` : `block-${box.block}`;
    groups.set(key, [...(groups.get(key) ?? []), { ...box, block: undefined, i }]);
  });
  const all = [...groups.values()].map((list) => ({
    ...{ list, rank: max(...list.map(rankOf)), i: list[0].i },
    ...{ t: min(...list.map((o) => o.t)), l: min(...list.map((o) => o.l)) },
  }));
  all.sort((a, b) => b.rank - a.rank || a.t - b.t || a.l - b.l || a.i - b.i);
  // An item that is over one under a drawing, and above it, stays, and the drawing with its items makes way.
  const isOver = ({ list: [c], rank }, block) =>
    c.block === undefined && rank >= block.rank && block.list.some((o) => clash(c, o) && c.t < o.t);
  const singles = all.filter(({ list }) => list.length === 1);
  for (const one of all) one.waits = one.list.length > 1 ? singles.filter((c) => isOver(c, one)) : [];
  const done = [];
  const out = [];
  while (all.length > 0) {
    const [{ list }] = all.splice(
      all.findIndex(({ waits }) => !waits.some((one) => all.includes(one))),
      1,
    );
    const own = list.length > 1 ? settle(list) : list.map(({ l, t, r, b }) => ({ l, t, r, b }));
    const now = makeWay(own, done);
    list.forEach(({ i }, n) => (out[i] = now[n]));
    done.push(...now);
  }
  return out;
}

/**
 * The same as `settle`, for when it was done before: `was` has the boxes that went in then, where none had to make way.
 * With none of the changed ones over another that is so again, and it is known without looking at all pairs (#3962).
 */
export function isSettled(boxes, was) {
  if (was?.length !== boxes.length) return false;
  const moved = boxes.filter((box, i) => ['l', 't', 'r', 'b'].some((side) => box[side] !== was[i][side]));
  return moved.length < 100 && moved.every((box) => boxes.every((o) => o === box || !clash(box, o)));
}

/** Makes the gaps between items `by` times as large. The items keep their sizes, and those in a line stay in it. */
export function spread(boxes, by) {
  const along = (lo, hi) => {
    const order = [...boxes].sort((a, b) => a[lo] - b[lo]);
    const now = new Map();
    for (const one of order) {
      const before = order.filter((o) => o !== one && o[hi] <= one[lo] && now.has(o));
      // Those with another one between them and this one are kept clear of by that one.
      const near = max(...before.map((o) => o[lo]));
      const clear = before
        .filter((o) => o[hi] > near)
        .map((o) => now.get(o) + o[hi] - o[lo] + max(GAP / 2, (one[lo] - o[hi]) * by));
      now.set(one, before.length > 0 ? max(...clear) : one[lo]);
    }
    return now;
  };
  const [xs, ys] = [along('l', 'r'), along('t', 'b')];
  return boxes.map((one) => boxAt(round(xs.get(one)), round(ys.get(one)), one.r - one.l, one.b - one.t));
}
