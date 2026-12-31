import assert from 'node:assert/strict';
import { test } from 'node:test';
import { carrier, gripAt, poseAt, pulled, readFrame, wentTogether } from '../web/ink-frames.js';

const flip = (more = {}) => ({ at: 1000, length: 400, ...more });
const at = (one, ms, count = 4, isCalm = false) => poseAt([one].flat(), count, ms, isCalm);

test('a flip shows each frame for the same time, and holds the last one', () => {
  assert.deepEqual([0, 999, 1000, 1099, 1100, 1399, 1400, 9000].map((ms) => at(flip(), ms).at), [0, 0, 0, 0, 1, 3, 3, 3]); // prettier-ignore
  assert.deepEqual(
    [1000, 1350, 1400, 1450, 1800].map((ms) => at(flip({ repeat: 2 }), ms).at),
    [0, 3, 0, 0, 3],
  );
});

test('it can go back, or there and back', () => {
  assert.deepEqual(
    [999, 1050, 1350, 1400].map((ms) => at(flip({ way: 'back' }), ms).at),
    [0, 3, 0, 0],
  );
  const both = flip({ isBack: true });
  assert.deepEqual(
    [1050, 1350, 1450, 1750, 1800].map((ms) => at(both, ms).at),
    [0, 3, 3, 0, 0],
  );
});

test('smooth goes on to the next frame, and round to the first only when it runs again', () => {
  const near = ({ at: k, by, next }) => [k, Math.round(by * 100) / 100, next];
  assert.deepEqual(near(at(flip({ smooth: true }), 1150)), [1, 0.5, 2]);
  assert.deepEqual(near(at(flip({ smooth: true }), 1350)), [3, 0, null]);
  assert.deepEqual(near(at(flip({ smooth: true, repeat: 2 }), 1350)), [3, 0.5, 0]);
});

test('with less motion it is at its end at once, and a later flip counts over an earlier one', () => {
  assert.equal(at(flip(), 1001, 4, true).at, 3);
  assert.equal(at([flip(), flip({ at: 1200, way: 'back' })], 1250).at, 3);
  assert.equal(at({ ...flip(), clock: 'g' }, (clock) => (clock === 'g' ? 1100 : 0)).at, 1);
});

test('later frames go where the part goes, and stay when only one line of it moves', () => {
  const was = new Map([['a', [[0, 0], [10, 0], [10, 10]]], ['b', [[20, 0], [20, 30]]]]); // prettier-ignore
  const all = (how) => new Map([...was].map(([id, points]) => [id, points.map(how)]));
  const twice = all(([x, y]) => [x * 2 + 5, y * 2 - 1]);
  assert.ok(wentTogether(was, twice));
  assert.deepEqual(carrier(was, twice)([3, 4]).map(Math.round), [11, 7]);
  assert.ok(
    wentTogether(
      was,
      all(([x, y]) => [-y, x]),
    ),
    'a turn',
  );
  assert.ok(!wentTogether(was, new Map([...was, ['b', [[25, 0], [25, 30]]]]))); // prettier-ignore
});

test('a hold near an end moves that end, and the other end stays', () => {
  const line = [[0, 0], [50, 0], [100, 0]]; // prettier-ignore
  assert.deepEqual([[2, 1], [50, 0], [99, 0]].map((one) => gripAt(line, one)), ['start', 'all', 'end']); // prettier-ignore
  assert.deepEqual(pulled(line, 'end', [0, 10]), [[0, 0], [50, 5], [100, 10]]); // prettier-ignore
  assert.deepEqual(pulled(line, 'start', [4, 0])[2], [100, 0]);
  const ring = [[0, 0], [50, 0], [50, 50], [0, 50], [0, 1]]; // prettier-ignore
  assert.equal(gripAt(ring, [0, 0]), 'all');
});

test('a frame that can’t be read is no frame', () => {
  const line = { id: 'x', limb: 'a', points: [[0, 0], [1, 1]], width: 3, color: '#112233', pen: null }; // prettier-ignore
  const row = (lines, name = 'frame/f1') => ({ id: 'r', rev: 2, name, target_container_id: 'd', deltas_json: JSON.stringify({ lines }) }); // prettier-ignore
  assert.deepEqual(readFrame(row([line])), { id: 'f1', row: 'r', rev: 2, drawing: 'd', lines: [line] });
  assert.equal(readFrame(row([line], 'a-line')), null);
  assert.equal(readFrame(row([{ ...line, pen: { tone: 'nope' } }])), null);
  assert.equal(readFrame(row([{ ...line, points: [[0, 0]] }])), null);
  assert.equal(readFrame({ ...row([]), deltas_json: '{' }), null);
});
