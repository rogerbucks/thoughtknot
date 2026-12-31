// Requirements: container_layouts
// A loop round a part of a drawing, and where it cuts a line (#3337).
import assert from 'node:assert/strict';
import test from 'node:test';
import { cutAt, cutByLoop, isIn, isMostlyIn, lengthOf } from '../web/ink-loop.js';

const box = (l, t, r, b) => [[l, t], [r, t], [r, b], [l, b]]; // prettier-ignore
const flat = (from, to, step = 10) => Array.from({ length: (to - from) / step + 1 }, (_, i) => [from + i * step, 5]);

test('a loop with a bay is closed by itself, and only what is in it counts', () => {
  const bay = [[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]]; // prettier-ignore
  assert.deepEqual([[5, 20], [15, 20], [25, 20], [40, 5]].map((at) => isIn(at, bay)), [true, false, true, false]); // prettier-ignore
});

test('a line is cut where the loop goes over it, and keeps its own points and direction', () => {
  const line = flat(0, 100);
  const pieces = cutByLoop(line, box(25, 0, 65, 10));
  assert.deepEqual(
    pieces.map((one) => [one.isIn, one.points[0][0], one.points.at(-1)[0]]),
    [[false, 0, 25], [true, 25, 65], [false, 65, 100]], // prettier-ignore
  );
  assert.ok(pieces[1].points.slice(1, -1).every((at) => line.includes(at)));
  assert.equal(Math.round(pieces.reduce((sum, one) => sum + lengthOf(one.points), 0)), 100);
  assert.deepEqual(cutByLoop(line, box(200, 0, 300, 10)), [{ points: line, isIn: false }]);
  assert.deepEqual(cutByLoop(line, box(-10, 0, 300, 10)), [{ points: line, isIn: true }]);
});

test('a loop that only touches an end, or the side, does not cut', () => {
  const line = flat(0, 100);
  for (const loop of [box(98, 0, 120, 10), box(-20, 0, 2, 10), box(49, 0, 51, 10)]) {
    const pieces = cutByLoop(line, loop);
    assert.deepEqual(pieces, [{ points: line, isIn: false }]);
  }
  const [only] = cutByLoop(line, box(2, 0, 120, 10));
  assert.deepEqual([only.isIn, only.points], [true, line]);
});

test('most of a drawing has to be in it', () => {
  assert.equal(isMostlyIn([flat(0, 100)], box(0, 0, 60, 10)), true);
  assert.equal(isMostlyIn([flat(0, 100)], box(0, 0, 40, 10)), false);
  assert.equal(isMostlyIn([flat(0, 40), flat(200, 230)], box(-5, 0, 50, 10)), true);
});

test('a press cuts a line in two at the nearest place, and not at its ends', () => {
  const line = flat(0, 100);
  const [a, b] = cutAt(line, [33, 9]);
  assert.deepEqual([a.at(-1), b[0], a[0], b.at(-1)], [[33, 5], [33, 5], line[0], line.at(-1)]); // prettier-ignore
  const [c, d] = cutAt(line, [40, 5]);
  assert.ok(c.at(-1) === line[4] && d[0] === line[4]);
  assert.deepEqual([cutAt(line, [1, 5]), cutAt(line, [140, 5])], [null, null]);
});
