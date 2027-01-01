// Change shape, worked out (#3402): the lines of a part turn into a ready shape, or into other lines. The rules are in
// docs/design/ink-effects.md, "Morph". No line is ever changed. This gives other points to draw in its place.

import { between, far, farWith, longOf, sampled, turnsOf } from './ink-moves.js';
import { timeFor } from './ink-passes.js';

const { PI, abs, ceil, cos, floor, hypot, max, min, sin } = Math;
/** A part that is very small still gets a shape that can be seen. */
const LEAST = 40;
/** Ends that are this near each other, as a part of the length, close a line. */
const GAP = 0.06;
/** A closed line is tried from every so many points. */
const TRIES = 4;

const round = (n, make) => Array.from({ length: n + 1 }, (_, i) => make((i / n) * 2 * PI));
/** Each goes from -1 to 1. */
export const SHAPES = Object.freeze({
  circle: round(64, (a) => [sin(a), -cos(a)]),
  square: [[-0.85, -0.85], [0.85, -0.85], [0.85, 0.85], [-0.85, 0.85], [-0.85, -0.85]], // prettier-ignore
  star: Array.from({ length: 11 }, (_, i) => {
    const [a, far] = [(i * PI) / 5, i % 2 ? 0.45 : 1.05];
    return [sin(a) * far, -cos(a) * far];
  }),
  heart: round(64, (a) => [sin(a) ** 3, -(13 * cos(a) - 5 * cos(2 * a) - 2 * cos(3 * a) - cos(4 * a)) / 16]),
  tick: [[-0.8, 0.05], [-0.25, 0.65], [0.9, -0.7]], // prettier-ignore
});

function boxOf(points) {
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  const [left, right, top, bottom] = [min(...xs), max(...xs), min(...ys), max(...ys)];
  return { middle: [(left + right) / 2, (top + bottom) / 2], size: max(right - left, bottom - top) };
}
const isClosed = (points) => far(points[0], points.at(-1)) <= longOf(points) * GAP;

/** The same line from the end or the start that moves the ink least, so that shapes don't twist inside out. */
function nearest(from, to, isRound) {
  const [a, b] = [boxOf(from).middle, boxOf(to).middle];
  const cost = (points) =>
    points.reduce((sum, [x, y], i) => sum + hypot(x - b[0] - from[i][0] + a[0], y - b[1] - from[i][1] + a[1]), 0);
  const last = to.length - 1;
  let best = { points: to, cost: cost(to) };
  for (const way of [to, [...to].reverse()]) {
    for (let k = 0; k < (isRound ? last : 1); k += TRIES) {
      const points = k ? [...way.slice(k, last), ...way.slice(0, k + 1)] : way;
      const its = cost(points);
      if (its < best.cost - 1e-6) best = { points, cost: its };
    }
  }
  return best.points;
}

/** What a part turns into: a list of lines, each with its colour when that is another one. */
function goalsOf({ shape, here, goal }, box) {
  const { middle, size } = box;
  if (shape !== 'lines') {
    const by = max(size, LEAST) / 2;
    return [{ points: SHAPES[shape].map(([x, y]) => [middle[0] + x * by, middle[1] + y * by]), color: null }];
  }
  if (!goal?.length) return [];
  const at = boxOf(goal.flatMap(({ points }) => points)).middle;
  const [dx, dy] = here ? [middle[0] - at[0], middle[1] - at[1]] : [0, 0];
  return goal.map(({ points, color }) => ({ points: points.map(([x, y]) => [x + dx, y + dy]), color }));
}

/** Pairs what there is with what it turns into. The side with fewer is shared, each taking a stretch. */
function pairs(pieces, goals) {
  const [n, m] = [pieces.length, goals.length];
  if (n >= m) {
    const nth = pieces.map((_, k) => floor((k * m) / n));
    return pieces.map((piece, k) => {
      const mates = nth.filter((j) => j === nth[k]).length;
      const first = nth.indexOf(nth[k]);
      return [piece, [{ ...goals[nth[k]], from: (k - first) / mates, to: (k - first + 1) / mates }]];
    });
  }
  return pieces.map((piece, k) => [
    piece,
    goals.filter((_, j) => floor((j * n) / m) === k).map((goal) => ({ ...goal, from: 0, to: 1 })),
  ]);
}

/**
 * Works out the changes of shape of some lines once. `points` and `lengths` are by the id of a line, and `goal` of an
 * effect has the lines it turns into. The next one goes on from where the last one ended.
 */
export function planMorphs(effects, lengths, points) {
  const lines = new Map();
  const mine = effects
    .map((one) => ({ order: 'once', pace: 'smooth', ...one, strokes: one.strokes.filter((id) => points.has(id)) }))
    .filter(({ kind, length, strokes }) => kind === 'morph' && length > 0 && strokes.length > 0);
  for (const effect of mine.sort((a, b) => a.at - b.at)) {
    const ids = effect.strokes;
    const goals = goalsOf(effect, boxOf(ids.flatMap((id) => points.get(id))));
    if (goals.length === 0) continue;
    const one = { effect, turns: turnsOf(effect, lengths) };
    for (const id of ids) if (!lines.has(id)) lines.set(id, [{ from: 0, to: 1, steps: [] }]);
    const now = ({ id, piece }, from, to) =>
      piece.steps.length > 0
        ? sampled(piece.steps.at(-1).points, from, to)
        : sampled(
            points.get(id),
            piece.from + (piece.to - piece.from) * from,
            piece.from + (piece.to - piece.from) * to,
          );
    const next = new Map(ids.map((id) => [id, []]));
    const all = ids.flatMap((id) => lines.get(id).map((piece) => ({ id, piece })));
    for (const [its, targets] of pairs(all, goals)) {
      const { id, piece } = its;
      targets.forEach((goal, i) => {
        const [a, b] = [i / targets.length, (i + 1) / targets.length];
        const wide = piece.to - piece.from;
        const was = now(its, a, b);
        const goes = sampled(goal.points, goal.from, goal.to);
        const isRound = targets.length === 1 && isClosed(was) && isClosed(goes);
        next.get(id).push({
          from: piece.from + wide * a,
          to: piece.from + wide * b,
          steps: [
            ...piece.steps.map((step) => ({ ...step, points: sampled(step.points, a, b) })),
            { one, points: nearest(was, goes, isRound), color: goal.color },
          ],
        });
      });
    }
    for (const [id, pieces] of next) lines.set(id, pieces);
  }
  return new Map([...lines].map(([id, pieces]) => [id, pieces.map((piece) => ({ ...piece, first: sampled(points.get(id), piece.from, piece.to) }))])); // prettier-ignore
}

/**
 * What to draw for a line at a time: stretches of it, `from` and `to` along it, with the `points` they have now, and the
 * colours they are on their way to. Null while the line is as it was drawn.
 */
export function shapeNow(plan, id, ms, isCalm = false) {
  const pieces = plan.get(id);
  if (!pieces) return null;
  let isOn = false;
  const out = pieces.map(({ from, to, first, steps }) => {
    let points = first;
    const tints = [];
    for (const step of steps) {
      if (timeFor(step.one.effect, ms) < step.one.effect.at) continue;
      const by = farWith(step.one, id, ms, isCalm);
      if (abs(by) < 1e-6) continue;
      isOn = true;
      points = points.map((at, i) => between(at, step.points[i], by));
      if (step.color) tints.push([step.color, min(1, max(0, by))]);
    }
    return { from, to, points, tints };
  });
  return isOn ? out : null;
}

/** The numbers for each cell of a stretch, from those of the whole line. */
export const cellsOf = (all, { from, to }) =>
  all.length === 1 ? all : all.map((_, i) => all[min(all.length - 1, ceil((from + ((to - from) * (i + 0.5)) / all.length) * all.length) - 1)]); // prettier-ignore
