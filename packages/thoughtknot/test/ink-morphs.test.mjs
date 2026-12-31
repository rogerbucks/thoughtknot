// Requirements: container_layouts
// Change shape (#3402): how lines find what they turn into, in milliseconds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isInkEffect, readInkEffect } from '../web/ink-effect.js';
import { cellsOf, planMorphs, shapeNow } from '../web/ink-morphs.js';
import { sampled } from '../web/ink-moves.js';

const LINES = new Map([
  ['A', [[0, 0], [100, 0]]],
  ['B', [[0, 100], [300, 100]]],
]); // prettier-ignore
const LONG = new Map([['A', 100], ['B', 300]]); // prettier-ignore
const plan = (...effects) =>
  planMorphs(
    effects.map((one) => ({
      kind: 'morph',
      shape: 'lines',
      strokes: ['A'],
      pace: 'steady',
      at: 0,
      length: 1000,
      ...one,
    })),
    LONG,
    LINES,
  );
const RED = [255, 0, 0];
const goal = (...lines) => lines.map((points) => ({ points, color: RED }));
const whole = (points) => points.map((n) => Math.round(n) + 0);
const ends = ({ points }) => [whole(points[0]), whole(points.at(-1))];

test('a line goes to another one the way that moves it least, and is as it was drawn before and after', () => {
  const its = plan({ goal: goal([[200, 50], [100, 50]]), isBack: true, at: 100 }); // prettier-ignore
  const at = (ms) => shapeNow(its, 'A', ms);
  assert.deepEqual([at(50), at(100), at(2100), shapeNow(its, 'B', 600)], [null, null, null, null]);
  // It was drawn from right to left, and is taken from left to right.
  assert.deepEqual([ends(at(600)[0]), ends(at(1100)[0])], [[[50, 25], [150, 25]], [[100, 50], [200, 50]]]); // prettier-ignore
  assert.deepEqual(at(600)[0].tints, [[RED, 0.5]]);
  const here = plan({ goal: goal([[200, 50], [200, 150]]), here: true }); // prettier-ignore
  assert.deepEqual(ends(shapeNow(here, 'A', 2000)[0]), [[50, -50], [50, 50]]); // prettier-ignore
});

test('too few lines are split, and too many share one', () => {
  const split = shapeNow(plan({ goal: goal([[0, 10], [50, 10]], [[50, 20], [100, 20]]) }), 'A', 1000); // prettier-ignore
  assert.deepEqual(split.map(({ from, to }) => [from, to]), [[0, 0.5], [0.5, 1]]); // prettier-ignore
  assert.deepEqual(split.map(ends), [[[0, 10], [50, 10]], [[50, 20], [100, 20]]]); // prettier-ignore
  const shared = plan({ strokes: ['A', 'B'], goal: goal([[0, 40], [200, 40]]) }); // prettier-ignore
  const now = ['A', 'B'].flatMap((id) => shapeNow(shared, id, 1000).map(ends));
  assert.deepEqual(now, [[[0, 40], [100, 40]], [[100, 40], [200, 40]]]); // prettier-ignore
});

test('a ready shape is as large as the part and at its middle, and the next one goes on from there', () => {
  const its = plan({ shape: 'square' }, { at: 2000, goal: goal([[0, 0], [100, 0]]) }); // prettier-ignore
  const { points } = shapeNow(its, 'A', 1500)[0];
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  const box = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(Math.round);
  assert.deepEqual(box, [8, 93, -42, 43]);
  assert.deepEqual(ends(shapeNow(its, 'A', 3000)[0]), [[0, 0], [100, 0]]); // prettier-ignore
  // With less motion it is there at once.
  assert.deepEqual(shapeNow(its, 'A', 10, true)[0].points, points);
  assert.equal(plan({ goal: [] }).size, 0, 'lines that are gone do nothing');
});

test('a stretch has the looks of its own piece of the line', () => {
  assert.deepEqual(cellsOf([1, 1, 0, 0], { from: 0.5, to: 1 }), [0, 0, 0, 0]);
  assert.deepEqual(cellsOf([1, 1, 0, 0], { from: 0, to: 1 }), [1, 1, 0, 0]);
  assert.equal(sampled([[5, 5]]).length, 97);
});

test('only what it has can be stored with it', () => {
  const morph = (more) => isInkEffect({ v: 1, kind: 'morph', ...more });
  assert.ok(morph({ shape: 'lines', to: 'p', here: true, pace: 'springy', back: true }));
  assert.deepEqual([{ shape: 'cat' }, { to: 4 }, { edge: 'even' }, { dx: 3 }, { here: 1 }].filter(morph), []);
  assert.equal(isInkEffect({ v: 1, kind: 'on', shape: 'star' }), false);
  const now = readInkEffect({ v: 1, kind: 'morph' });
  assert.deepEqual([now.shape, now.order, now.pace], ['circle', 'once', 'smooth']);
});
