// Merge shapes (#3495): one shape from several, their overlap, or the pieces they cut each other into. All edges are cut
// where they meet, which leaves a map of faces. Going over an edge says which shapes the next face is in, so what is in
// what comes from the map itself and never from how near two lines are. Places are in pixels.

import { HOLED, holed, ringsOf } from './ink-rings.js';

/** What can be made, in the order that it is offered. */
export const MERGES = Object.freeze(['union', 'fragment', 'overlap', 'cut', 'exclude']);

const { abs, ceil, hypot, max, min, round } = Math;
/** Places are on a grid of this many to a pixel, so that two that are the same really are. */
const GRID = 1024;
/** An end that is this near to another edge is on it. */
const ON = 2 / GRID;
/** Room between the points of what is made. */
const STEP = 3;
/** A piece, or a hole, that is smaller or thinner than this is a slip of the hand. */
const SMALL = Object.freeze({ piece: 12, hole: 6, thin: 0.8 });

const snap = (n) => round(n * GRID) / GRID;
const keyOf = ([x, y]) => `${x},${y}`;
const areaOf = (ring) => ring.reduce((sum, [x, y], i) => sum + ring.at(i - 1)[0] * y - x * ring.at(i - 1)[1], 0) / 2;
const roundOf = (ring) => ring.reduce((sum, [x, y], i) => sum + hypot(x - ring.at(i - 1)[0], y - ring.at(i - 1)[1]), 0);

/** The edges of all rings. Each knows its ring. */
function edgesOf(rings) {
  return rings.flatMap(({ points }, ring) => {
    const all = points.map(([x, y]) => [snap(x), snap(y)]);
    return all.map((to, i) => ({ a: all.at(i - 1), b: to, ring })).filter(({ a, b }) => keyOf(a) !== keyOf(b));
  });
}

/** How far along an edge a place is when it is on it, or null. */
function partOn([x, y], { a, b }) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = hypot(dx, dy);
  const part = ((x - a[0]) * dx + (y - a[1]) * dy) / (long * long);
  return abs((x - a[0]) * dy - (y - a[1]) * dx) / long <= ON && part > 0 && part < 1 ? part : null;
}

/** Where two edges cross, or nothing. */
function crossing(one, other) {
  const [dx, dy] = [one.b[0] - one.a[0], one.b[1] - one.a[1]];
  const [ex, ey] = [other.b[0] - other.a[0], other.b[1] - other.a[1]];
  const flat = dx * ey - dy * ex;
  if (flat === 0) return null;
  const [px, py] = [other.a[0] - one.a[0], other.a[1] - one.a[1]];
  const [t, u] = [(px * ey - py * ex) / flat, (px * dy - py * dx) / flat];
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [snap(one.a[0] + dx * t), snap(one.a[1] + dy * t)] : null;
}

/** Cuts every edge where another one meets it. Gives null once there is nothing to cut. */
function cutOnce(edges) {
  const its = edges.map((edge) => ({
    ...{ edge, cuts: [] },
    ...{ left: min(edge.a[0], edge.b[0]) - ON, right: max(edge.a[0], edge.b[0]) + ON },
    ...{ top: min(edge.a[1], edge.b[1]) - ON, bottom: max(edge.a[1], edge.b[1]) + ON },
  }));
  its.sort((p, q) => p.left - q.left);
  const cut = (it, at) => {
    if (keyOf(at) !== keyOf(it.edge.a) && keyOf(at) !== keyOf(it.edge.b)) it.cuts.push(at);
  };
  let active = [];
  for (const it of its) {
    active = active.filter((one) => one.right >= it.left);
    for (const one of active) {
      if (one.top > it.bottom || one.bottom < it.top) continue;
      const ends = [
        [one, it.edge.a],
        [one, it.edge.b],
        [it, one.edge.a],
        [it, one.edge.b],
      ].filter(([to, at]) => partOn(at, to.edge) !== null);
      for (const [to, at] of ends) cut(to, at);
      const at = ends.length > 0 ? null : crossing(one.edge, it.edge);
      if (at) for (const to of [one, it]) cut(to, at);
    }
    active.push(it);
  }
  if (its.every(({ cuts }) => cuts.length === 0)) return null;
  return its.flatMap(({ edge, cuts }) => {
    const far = ([x, y]) => hypot(x - edge.a[0], y - edge.a[1]);
    const all = [edge.a, ...cuts.sort((p, q) => far(p) - far(q)), edge.b];
    return all
      .slice(1)
      .map((b, i) => ({ a: all[i], b, ring: edge.ring }))
      .filter(({ a, b }) => keyOf(a) !== keyOf(b));
  });
}

/** Cutting moves an edge by a hair, and then it can meet another one, so it is done until nothing is left to cut. */
function cutAll(edges) {
  let all = edges;
  for (let i = 0; i < 12; i += 1) {
    const next = cutOnce(all);
    if (!next) return all;
    all = next;
  }
  return null;
}

/**
 * Both sides of each edge, as half edges: `{ from, to, twin, by, face }`. `by` says how the turns round each ring change
 * from its right to its left. Edges of several rings in one place are one.
 */
function halvesOf(edges) {
  const all = new Map();
  for (const { a, b, ring } of edges) {
    const isBack = a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
    const [from, to] = isBack ? [b, a] : [a, b];
    const key = `${keyOf(from)} ${keyOf(to)}`;
    const one = all.get(key) ?? { from, to, by: new Map() };
    one.by.set(ring, (one.by.get(ring) ?? 0) + (isBack ? -1 : 1));
    all.set(key, one);
  }
  const halves = [];
  for (const { from, to, by } of all.values()) {
    const there = { from, to, by };
    const back = { from: to, to: from, by: new Map([...by].map(([ring, n]) => [ring, -n])), twin: there };
    there.twin = back;
    halves.push(there, back);
  }
  return halves;
}

const wayOf = ({ from, to }) => Math.atan2(to[1] - from[1], to[0] - from[0]);

/** Joins half edges into rings that have the same side on their left. Gives each ring as a list of half edges. */
function trace(halves) {
  const out = new Map();
  for (const half of halves) {
    const key = keyOf(half.from);
    out.set(key, [...(out.get(key) ?? []), half]);
  }
  for (const its of out.values()) its.sort((p, q) => wayOf(p) - wayOf(q));
  const turn = 2 * Math.PI;
  const next = (half) => {
    const back = wayOf(half.twin);
    // The first one to the right of where it came from.
    const right = (one) => (((back - wayOf(one)) % turn) + turn) % turn || turn;
    return out.get(keyOf(half.to)).reduce((best, one) => (right(one) < right(best) ? one : best));
  };
  const done = new Set();
  const rings = [];
  for (const half of halves) {
    if (done.has(half)) continue;
    const ring = [];
    for (let one = half; !done.has(one); one = next(one)) {
      done.add(one);
      ring.push(one);
    }
    rings.push(ring);
  }
  return rings;
}

/** How often a ring goes round a place that none of its edges is on. */
function turnsRound([x, y], edges) {
  let n = 0;
  for (const { a, b } of edges) {
    if (a[1] > y === b[1] > y || ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0] < x) continue;
    n += b[1] > a[1] ? 1 : -1;
  }
  return n;
}

/** Gives each half edge how often every ring goes round what is on its left. */
function windings(halves, edges, count) {
  const faces = trace(halves);
  const faceOf = new Map(faces.flatMap((ring, face) => ring.map((half) => [half, face])));
  const known = new Map();
  // What hangs together is looked at together. The face on its outside is the one that goes the other way round.
  for (const start of halves) {
    if (known.has(faceOf.get(start))) continue;
    const its = new Set([faceOf.get(start)]);
    for (const face of its) for (const half of faces[face]) its.add(faceOf.get(half.twin));
    const outer = [...its].reduce((best, face) =>
      areaOf(faces[face].map(({ from }) => from)) < areaOf(faces[best].map(({ from }) => from)) ? face : best,
    );
    const own = new Set([...its].flatMap((face) => faces[face]).map(({ from, to }) => `${keyOf(from)} ${keyOf(to)}`));
    const others = Map.groupBy(
      edges.filter(({ a, b }) => !own.has(`${keyOf(a)} ${keyOf(b)}`)),
      ({ ring }) => ring,
    );
    const at = faces[outer][0].from;
    known.set(
      outer,
      Array.from({ length: count }, (_, ring) => turnsRound(at, others.get(ring) ?? [])),
    );
    const todo = [outer];
    while (todo.length > 0) {
      const face = todo.pop();
      for (const half of faces[face]) {
        const other = faceOf.get(half.twin);
        if (known.has(other)) continue;
        const turns = [...known.get(face)];
        for (const [ring, n] of half.by) turns[ring] -= n;
        known.set(other, turns);
        todo.push(other);
      }
    }
  }
  return (half) => known.get(faceOf.get(half));
}

/** Whether a place on no edge is inside a ring. */
const isIn = (at, ring) => turnsRound(at, ring.map((b, i) => ({ a: ring.at(i - 1), b }))) !== 0; // prettier-ignore
const middleOf = ([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Points close together along a ring that starts and ends in the same place, with one on each corner. */
function dense(ring) {
  const out = [ring[0]];
  const add = (at) => hypot(at[0] - out.at(-1)[0], at[1] - out.at(-1)[1]) >= 0.5 && out.push(at);
  for (const [i, to] of [...ring.slice(1), ring[0]].entries()) {
    const from = ring[i];
    const n = max(1, ceil(hypot(to[0] - from[0], to[1] - from[1]) / STEP));
    for (let k = 1; k <= n; k += 1) add([from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n]);
  }
  out[max(1, out.length - 1)] = [...ring[0]];
  return out;
}

const isThin = (ring) => (2 * abs(areaOf(ring))) / roundOf(ring) < SMALL.thin;

/**
 * Merges shapes, which are `{ points, pen }` from the back to the front, in one of `MERGES`. Gives what is made as
 * `{ like, points, isHoled }`, where `like` is the number of the shape that it looks like. Nothing is left when the
 * list is empty. Null when it can't be worked out.
 */
export function mergeShapes(how, shapes) {
  const rings = shapes.flatMap(({ points, pen }, shape) =>
    ringsOf(points, pen).map((own, i) => ({ shape, isHole: i > 0, points: own })),
  );
  const edges = cutAll(edgesOf(rings));
  if (!edges) return null;
  const halves = halvesOf(edges);
  const turnsAt = windings(halves, edges, rings.length);
  const front = shapes.length - 1;
  /** Which shapes a face is in, as a list of yes and no. */
  const inside = (turns) => {
    const isInside = shapes.map(() => false);
    rings.forEach(({ shape, isHole }, i) => !isHole && turns[i] !== 0 && (isInside[shape] = true));
    rings.forEach(({ shape, isHole }, i) => isHole && turns[i] !== 0 && (isInside[shape] = false));
    return isInside;
  };
  /** What a face becomes a part of: the shape that it looks like, and for pieces also what it was cut from. */
  const partOf = {
    union: (its) => (its.includes(true) ? '0' : null),
    fragment: (its) => (its.includes(true) ? `${its.lastIndexOf(true)} ${its}` : null),
    overlap: (its) => (its.includes(false) ? null : String(front)),
    cut: (its) => (its[0] && its.indexOf(true, 1) < 0 ? '0' : null),
    exclude: (its) => (its.filter(Boolean).length % 2 === 1 ? '0' : null),
  }[how];
  const parts = new Map(halves.map((half) => [half, partOf(inside(turnsAt(half)))]));
  const border = halves.filter((half) => parts.get(half) !== null && parts.get(half) !== parts.get(half.twin));
  const made = [];
  for (const [part, its] of Map.groupBy(border, (half) => parts.get(half))) {
    const all = trace(its).map((ring) => ring.map(({ from }) => from));
    const outer = all.filter((ring) => areaOf(ring) > 0).map((ring) => ({ ring, holes: [] }));
    outer.sort((p, q) => areaOf(p.ring) - areaOf(q.ring));
    for (const hole of all.filter((ring) => areaOf(ring) < 0)) {
      outer.find(({ ring }) => areaOf(ring) > -areaOf(hole) && isIn(middleOf(hole), ring))?.holes.push(hole);
    }
    for (const { ring, holes } of outer) {
      if (areaOf(ring) < SMALL.piece || isThin(ring)) continue;
      const own = holes.filter((hole) => -areaOf(hole) >= SMALL.hole && !isThin(hole));
      made.push({
        like: Number.parseInt(part, 10),
        points: holed([ring, ...own].map(dense)),
        isHoled: own.length > 0,
      });
    }
  }
  return made;
}

/** The pen of what is made: that of the shape it looks like, with its holes. */
export const penFor = ({ isHoled }, { inside: _inside, ...pen }) => (isHoled ? { ...pen, inside: HOLED } : pen);
