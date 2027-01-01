// Requirements: container_layouts
// The joints of a flip-book (#3402): bends and pins, dragging with them, and swinging between two poses.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dotsOf,
  foundIn,
  isJoints,
  jointAt,
  longOf,
  movedAll,
  nearestOn,
  NONE,
  posed,
  swung,
  without,
} from '../web/ink-joints.js';

const near = (a, b, by = 0.1) => a.flat().forEach((n, i) => assert.ok(Math.abs(n - b.flat()[i]) <= by, JSON.stringify([a, b]))); // prettier-ignore
const LIMB = [[0, 0], [50, 0], [100, 0]]; // prettier-ignore
const bent = (id) => ({ bends: { [id]: [0.5] }, pins: [] });

test('the worked examples of the design rules: a limb reaches, bends one way, and never stretches', () => {
  const drag = (dx, frames) => posed(bent('a'), new Map([['a', LIMB]]), 'a', 1, [dx, 0], frames).get('a');
  near(drag(-40), [[0, 0], [30, 40], [60, 0]]); // prettier-ignore
  const up = new Map([['a', [[0, 0], [30, -40], [60, 0]]]]); // prettier-ignore
  near(drag(-40, [up]), [[0, 0], [30, -40], [60, 0]]); // prettier-ignore
  near(drag(100), LIMB);
  // One with only two points gets one where it bends.
  const two = posed(bent('a'), new Map([['a', [LIMB[0], LIMB[2]]]]), 'a', 1, [-40, 0]).get('a');
  near(two, [[0, 0], [30, 40], [60, 0]]); // prettier-ignore
  assert.ok(Math.abs(longOf(drag(-73)) - 100) < 0.1);
});

/** A body with an arm on it, that has a hand, and a head. */
const RING = Array.from({ length: 17 }, (_, i) => [100 + 10 * Math.cos((i * Math.PI) / 8), 10 * Math.sin((i * Math.PI) / 8)]); // prettier-ignore
const MAN = new Map([
  ['body', [[100, 10], [100, 110]]],
  ['arm', [[100, 30], [130, 30], [160, 30]]],
  ['ring', [[160, 30], [170, 30]]],
  ['head', RING],
]); // prettier-ignore

test('ends that meet are pinned to the line that carries most, and what is pinned goes along', () => {
  const found = foundIn([MAN], MAN);
  assert.deepEqual(found.pins.map(({ of, to }) => [of, to]).sort(), [['arm', 'body'], ['head', 'body'], ['ring', 'arm']]); // prettier-ignore
  assert.ok(isJoints(found));
  const joints = { ...found, bends: { arm: [0.5] } };
  // The hand is dragged: the shoulder stays, and the ring on the hand goes along.
  const went = posed(joints, MAN, 'arm', 1, [-20, 30]);
  near([went.get('arm')[0], went.get('arm')[2], went.get('ring')[0]], [[100, 30], [140, 60], [140, 60]]); // prettier-ignore
  assert.deepEqual([...went.keys()].sort(), ['arm', 'ring']);
  // The middle of the body, and the head, take or lean all of it.
  assert.equal(posed(joints, MAN, 'body', 0.5, [5, 5]).size, 4);
  assert.equal(movedAll(joints, MAN, 'ring', [1, 0]).size, 4);
  const lean = posed(joints, MAN, 'head', 0, [30, 0]);
  near([lean.get('body')[1]], [[100, 110]]);
  assert.ok(lean.get('head')[0][0] > 130 && lean.get('arm')[0][0] > 110);
});

test('half way between two poses a limb with joints keeps its length, and stays on what carries it', () => {
  const joints = { bends: {}, pins: [{ of: 'arm', end: 0, to: 'body', at: 0.2 }] };
  const other = new Map([...MAN].map(([id, points]) => [id, points.map(([x, y]) => [x + 40, y])]));
  other.set('arm', [[140, 30], [140, 60], [140, 90]]); // prettier-ignore
  const half = swung(joints, MAN, other, 'arm', 0.5);
  assert.ok(Math.abs(longOf(half) - 60) < 0.1);
  near([half[0], half[2]], [[120, 30], [120 + 60 * Math.SQRT1_2, 30 + 60 * Math.SQRT1_2]]); // prettier-ignore
  near(swung(joints, MAN, other, 'arm', 1), other.get('arm'));
});

test('it swings to a pose of another size, and ends as exactly that', () => {
  const joints = { bends: { arm: [0.5] }, pins: [{ of: 'arm', end: 0, to: 'body', at: 0.2 }, { of: 'head', end: 0, to: 'body', at: 0 }] }; // prettier-ignore
  const big = new Map([...MAN].map(([id, points]) => [id, points.map(([x, y]) => [x * 2, y * 2])]));
  for (const id of ['body', 'arm', 'head']) {
    near(swung(joints, MAN, big, id, 0), MAN.get(id), 0.01);
    near(swung(joints, MAN, big, id, 1), big.get(id), 0.01);
  }
  assert.ok(Math.abs(longOf(swung(joints, MAN, big, 'body', 0.5)) - 150) < 0.1);
  assert.ok(Math.abs(longOf(swung(joints, MAN, big, 'arm', 0.5)) - 90) < 0.1);
  // One that is curved, and drawn in another way there.
  const curve = new Map([['a', [[0, 0], [20, 15], [50, 0], [80, -15], [100, 0]]]]); // prettier-ignore
  const other = new Map([['a', [[0, 0], [0, 100], [40, 130], [100, 100]]]]); // prettier-ignore
  const last = swung(bent('a'), curve, other, 'a', 1);
  near(
    [last[0], last.at(-1)],
    [
      [0, 0],
      [100, 100],
    ],
  );
  for (const at of last) assert.ok(nearestOn(other.get('a'), at).far < 0.5, String(at));
});

test('looking for joints adds to the ones that are there', () => {
  const by = { bends: { arm: [0.5] }, pins: [{ of: 'ring', end: 1, to: 'body', at: 0.9 }] };
  const found = foundIn([MAN], MAN, by);
  assert.deepEqual([found.bends, found.pins[0], found.pins.length], [by.bends, by.pins[0], 3]);
  assert.deepEqual(foundIn([MAN], MAN, found), found);
});

test('a pin to a line that is gone makes way for a new one', () => {
  const old = { bends: {}, pins: [{ of: 'arm', end: 0, to: 'gone', at: 0.2 }] };
  const want = [{ of: 'arm', end: 0, to: 'body', at: 0.2 }];
  const two = new Map([...MAN].slice(0, 2));
  assert.deepEqual(jointAt(old, two, [100, 30], 5).pins, want);
  assert.deepEqual(foundIn([two], two, old).pins, want);
  const other = new Map([...two, ['gone', MAN.get('body')]]);
  assert.deepEqual(foundIn([two, other], two, old).pins, old.pins, 'another pose has it');
  assert.deepEqual(jointAt(old, two, [100, 30], 5, [two, other]).pins, old.pins);
});

test('a press adds or takes off a joint, and corners are found in any frame', () => {
  const frame = new Map([['a', LIMB], ['b', [[0, 0], [0, 40]]]]); // prettier-ignore
  const one = jointAt(NONE, frame, [51, 2], 10);
  assert.ok(Math.abs(one.bends.a[0] - 0.51) < 0.01);
  const both = jointAt(one, frame, [1, 1], 10);
  assert.deepEqual(both.pins, [{ of: 'b', end: 0, to: 'a', at: 0 }]);
  assert.equal(jointAt(both, frame, [99, 1], 10), both, 'nothing meets that end');
  assert.equal(jointAt(both, frame, [50, 80], 10), both);
  const dots = dotsOf(both, frame);
  assert.equal(dots.length, 2);
  assert.deepEqual(dots.reduce(without, both), { bends: { a: [] }, pins: [] });
  const found = foundIn([frame, new Map([['a', [[0, 0], [50, 0], [50, 50]]]])], frame); // prettier-ignore
  assert.deepEqual([found.bends.a.length, Math.round(found.bends.a[0] * 10), found.bends.b], [1, 5, undefined]);
});

test('joints that make no sense are refused', () => {
  const pin = (of, to) => ({ of, end: 0, to, at: 0.5 });
  assert.ok(isJoints(NONE) && isJoints({ bends: {}, pins: [pin('a', 'b'), pin('b', 'c')] }));
  for (const wrong of [
    { bends: {}, pins: [pin('a', 'b'), pin('b', 'a')] },
    { bends: {}, pins: [pin('a', 'a')] },
    { bends: {}, pins: [pin('a', 'b'), pin('a', 'c')] },
    { bends: { a: [1] }, pins: [] },
    { bends: {}, pins: [], more: 1 },
    null,
  ]) {
    assert.equal(isJoints(wrong), false, JSON.stringify(wrong));
  }
});
