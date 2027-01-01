// Move, worked out (#3402): a part of a drawing slides, changes size or turns. The rules are in docs/design/ink-effects.md,
// "Move". Nothing here changes a line. It gives what a picture of the line is put through.

import { MOST_PAUSED, inOrder, phaseAt, timeFor } from './ink-passes.js';

const { atan2, cos, hypot, max, min, sin, PI } = Math;
/** Something without any size can't be drawn. */
const SMALLEST = 0.02;
const NOWHERE = Object.freeze([1, 0, 0, 1, 0, 0]);

/** One after the other, and so the last one first. Each is [a, b, c, d, e, f], as in a picture. */
export const joined = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
  ...[a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j],
  ...[a * k + c * l + e, b * k + d * l + f],
];
export const moved = ([a, b, c, d, e, f], [x, y]) => [a * x + c * y + e, b * x + d * y + f];

/** As many points as a line has that is compared with another one. */
const POINTS = 97;
export const far = ([ax, ay], [bx, by]) => hypot(bx - ax, by - ay);
export const longOf = (points) => points.reduce((sum, at, i) => (i ? sum + far(points[i - 1], at) : 0), 0);
export const between = (a, b, by) => a.map((n, i) => n + (b[i] - n) * by);

/** A stretch of a line, from 0 to 1 along it, as points that are as far apart. */
export function sampled(points, from = 0, to = 1, count = POINTS) {
  const all = longOf(points);
  let [i, done] = [1, 0];
  return Array.from({ length: count }, (_, n) => {
    const want = all * (from + ((to - from) * n) / max(1, count - 1));
    while (i < points.length - 1 && done + far(points[i - 1], points[i]) < want) {
      done += far(points[i - 1], points[i]);
      i += 1;
    }
    if (points.length < 2) return [...points[0]];
    const step = far(points[i - 1], points[i]);
    return between(points[i - 1], points[i], step ? min(1, max(0, (want - done) / step)) : 0);
  });
}

const angleOf = ([ax, ay], [bx, by]) => (atan2(by - ay, bx - ax) * 180) / PI;
/** How much of a way its direction is measured over, so that a small wobble doesn't turn the ink. */
const LOOKS = 0.04;
/** How far ink is along a drawn way, from its start, and how much the way has turned since. */
export function alongWay(path, by) {
  const at = max(0, min(1, by));
  const [[x, y]] = sampled(path, at, at, 1);
  const facing = (from) => angleOf(...sampled(path, from, from + LOOKS, 2));
  return { dx: x - path[0][0], dy: y - path[0][1], turn: facing(min(1 - LOOKS, at)) - facing(0) };
}

const roundBox = (boxes) => [
  ...[0, 1].map((n) => min(...boxes.map((box) => box[n]))),
  ...[2, 3].map((n) => max(...boxes.map((box) => box[n]))),
];

/** When each line goes, from the start of a run. In turn, a long line gets more of the time, as when it is drawn. */
export function turnsOf(effect, lengths) {
  const { strokes, order, length, pause = 0 } = effect;
  if (order === 'once') return new Map(strokes.map((id) => [id, { start: 0, takes: length }]));
  const ids = inOrder(effect);
  const gap = ids.length > 1 ? min(pause, (length * MOST_PAUSED) / (ids.length - 1)) : 0;
  const run = length - gap * (ids.length - 1);
  const all = ids.reduce((sum, id) => sum + lengths.get(id), 0);
  let start = 0;
  return new Map(
    ids.map((id) => {
      const its = { start, takes: (run * lengths.get(id)) / all };
      start += its.takes + gap;
      return [id, its];
    }),
  );
}

/**
 * Works out the moves of some lines once. `lengths` gives how long each line is and `boxes` the box round it, both by its
 * id. `holds` is how much is in the whole group of an effect. Effects with the same `group` are on the same part. They go round the middle of it, as it was drawn.
 */
export function planMoves(effects, lengths, boxes) {
  const parts = Map.groupBy(
    effects
      .map((one) => ({ order: 'once', pace: 'smooth', ...one, strokes: one.strokes.filter((id) => lengths.has(id)) }))
      .filter(({ kind, length, strokes }) => kind === 'move' && length > 0 && strokes.length > 0),
    ({ group = '' }) => group,
  );
  const all = [...parts.values()].map((its) => {
    const ids = [...new Set(its.flatMap(({ strokes }) => strokes))];
    // A group has a box in the pixels of each picture that it is in.
    const { about = null, holds = 0 } = its[0];
    const box = about?.get(ids[0]) ?? roundBox(ids.map((id) => boxes.get(id)));
    const [left, top, right, bottom] = box;
    const effectsOf = its.map((effect) => ({ effect, turns: turnsOf(effect, lengths) }));
    return { ids, box, about, holds, middle: [(left + right) / 2, (top + bottom) / 2], effects: effectsOf };
  });
  // What is larger goes round what is in it.
  return all.sort((a, b) => Boolean(b.about) - Boolean(a.about) || b.holds - a.holds || b.ids.length - a.ids.length);
}

/** How far a line is with one move: 0 is where it was drawn, and 1 is where it goes to. */
export function farWith({ effect, turns }, id, ms, isCalm) {
  const by = phaseAt(effect, ms, isCalm);
  if (effect.wave) return sin(2 * PI * by);
  const { start, takes } = turns.get(id);
  const past = by > 1 ? by - 1 : 0;
  return by > 0 ? max(0, min(1, (by * effect.length - start) / takes)) + past : by;
}

const middleIn = ([left, top, right, bottom]) => [(left + right) / 2, (top + bottom) / 2];

/** What a picture of this line is put through at a time, or null while it is where it was drawn. */
export function moveAt(parts, id, ms, isCalm = false) {
  let all = NOWHERE;
  for (const { middle, about, effects } of parts) {
    const now = { x: 0, y: 0, size: 1, turn: 0 };
    for (const one of effects) {
      const { effect, turns } = one;
      if (!turns.has(id) || timeFor(effect, ms) < effect.at) continue;
      const { dx = 0, dy = 0, size = 1, turn = 0, grow = false, path, faces } = effect;
      const by = farWith(one, id, ms, isCalm);
      const way = path ? alongWay(path, by) : { dx: 0, dy: 0, turn: 0 };
      now.x += way.dx + dx * by;
      now.y += way.dy + dy * by;
      now.turn += (faces ? way.turn : 0) + turn * by;
      now.size *= max(SMALLEST, grow ? size * by : 1 + (size - 1) * by);
    }
    const [s, c] = [sin((now.turn * PI) / 180) * now.size, cos((now.turn * PI) / 180) * now.size];
    const [x, y] = about?.has(id) ? middleIn(about.get(id)) : middle;
    all = joined(all, [c, s, -s, c, x + now.x - c * x + s * y, y + now.y - s * x - c * y]);
  }
  const out = all.map((n) => Number(n.toFixed(4)) + 0);
  return out.every((n, i) => Math.abs(n - NOWHERE[i]) < 1e-3) ? null : out;
}
