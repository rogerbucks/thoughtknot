// Merging shapes (#3495): what is made from several, holes, and that a shape with holes stays one line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MERGES, mergeShapes, penFor } from '../web/ink-merge.js';
import { rubMore } from '../web/drawn-lines.js';
import { holed, ringsOf, withoutJumps } from '../web/ink-rings.js';
import { tidy } from '../web/ink-tidy.js';
import { isPen, partsOf } from '../web/ink-style.js';

const box = (x, y, w, h = w) => ({ points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], pen: {} }); // prettier-ignore
const circle = (x, y, r, n = 90) => ({
  points: Array.from({ length: n + 1 }, (_, i) => {
    const turn = ((i % n) * 2 * Math.PI) / n;
    return [x + r * Math.cos(turn), y + r * Math.sin(turn)];
  }),
  pen: {},
});
const size = (ring) => Math.abs(ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i][0] * y - x * ring[i][1], 0)) / 2;
/** How much a shape covers, without its holes. */
const covers = (one) => {
  const [outline, ...holes] = ringsOf(one.points, penFor(one, {})).map(size);
  return holes.reduce((sum, n) => sum - n, outline);
};
const sizes = (how, shapes) =>
  mergeShapes(how, shapes)
    .map((one) => Math.round(covers(one)))
    .sort((a, b) => a - b);

test('two boxes that overlap, in all five ways', () => {
  const two = [box(0, 0, 100), box(50, 50, 100)];
  assert.deepEqual(sizes('union', two), [17500]);
  assert.deepEqual(sizes('overlap', two), [2500]);
  assert.deepEqual(sizes('cut', two), [7500]);
  assert.deepEqual(sizes('cut', two.toReversed()), [7500]);
  assert.deepEqual(sizes('exclude', two), [7500, 7500]);
  assert.deepEqual(sizes('fragment', two), [2500, 7500, 7500]);
  // It looks like the one at the back, and an overlap like the one in front.
  const like = (how) => mergeShapes(how, two).map((one) => one.like);
  assert.deepEqual([like('union'), like('overlap'), like('cut')], [[0], [1], [0]]);
  assert.deepEqual(mergeShapes('fragment', two).map(({ like }) => like).sort(), [0, 1, 1]); // prettier-ignore
});

test('the way that a shape was drawn in makes no difference', () => {
  const back = ({ points }) => ({ points: points.toReversed(), pen: {} });
  const [a, b] = [box(0, 0, 100), circle(90, 50, 40)];
  for (const how of MERGES) assert.deepEqual(sizes(how, [a, back(b)]), sizes(how, [a, b]), how);
});

test('a shape inside another one leaves a hole, and stays one line', () => {
  const two = [box(0, 0, 100), box(20, 20, 30)];
  const [made, ...more] = mergeShapes('cut', two);
  assert.equal(more.length, 0);
  assert.equal(made.isHoled, true);
  assert.equal(Math.round(covers(made)), 9100);
  assert.ok(isPen(penFor(made, { fill: 'sky' })));
  // And that one can be merged again.
  const again = { points: made.points, pen: penFor(made, {}) };
  assert.deepEqual(sizes('cut', [again, box(60, 60, 20)]), [8700]);
  assert.deepEqual(sizes('union', [again, box(30, 30, 10)]), [100, 9100]);
  assert.deepEqual(sizes('union', [again, box(10, 10, 50)]), [10000]);
  const [twice] = mergeShapes('cut', [again, box(60, 60, 20)]);
  assert.equal(ringsOf(twice.points, { inside: 'holes' }).length, 3);
});

test('edges that lie on each other, and shapes that only touch', () => {
  assert.deepEqual(sizes('union', [box(0, 0, 50), box(50, 0, 50)]), [5000]);
  assert.deepEqual(sizes('overlap', [box(0, 0, 50), box(50, 0, 50)]), []);
  assert.deepEqual(sizes('union', [box(0, 0, 50), box(50, 50, 50)]), [2500, 2500]);
  assert.deepEqual(sizes('union', [box(0, 0, 50), box(0, 0, 50)]), [2500]);
  assert.deepEqual(sizes('cut', [box(0, 0, 50), box(0, 0, 50)]), []);
  assert.deepEqual(sizes('cut', [box(0, 0, 50), box(0, 20, 50, 30)]), [1000]);
  assert.deepEqual(sizes('overlap', [box(0, 0, 50), box(200, 0, 50)]), []);
});

test('three circles make seven pieces, which are as large as all three together', () => {
  const three = [circle(50, 50, 40), circle(90, 50, 40), circle(70, 85, 40)];
  const pieces = sizes('fragment', three);
  assert.equal(pieces.length, 7);
  const [all] = sizes('union', three);
  assert.ok(Math.abs(pieces.reduce((a, b) => a + b) - all) < all * 0.01);
});

test('lines by hand, that cross themselves and run along each other', () => {
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let round = 0; round < 40; round += 1) {
    const shapes = Array.from({ length: 2 + (round % 3) }, () => {
      const [x, y, r] = [60 + chance() * 80, 60 + chance() * 80, 25 + chance() * 40];
      const shape = circle(x, y, r, 70);
      const points = shape.points.map(([a, b]) => [a + (chance() - 0.5) * 3, b + (chance() - 0.5) * 3]);
      return { points: [...points, points[3]], pen: {} };
    });
    const made = Object.fromEntries(MERGES.map((how) => [how, mergeShapes(how, shapes)]));
    for (const how of MERGES) assert.ok(made[how], how);
    const sum = (how) => made[how].reduce((all, one) => all + covers(one), 0);
    const whole = sum('union');
    assert.ok(Math.abs(sum('fragment') - whole) < whole * 0.03, `pieces of round ${round}`);
    if (shapes.length === 2) assert.ok(Math.abs(sum('exclude') + sum('overlap') - whole) < whole * 0.03);
  }
});

test('a line with holes gives its rings back, and any other line stays as it is', () => {
  const rings = [box(0, 0, 50), box(10, 10, 10), box(30, 30, 10)].map(({ points }) => points);
  assert.deepEqual(ringsOf(holed(rings), { inside: 'holes' }), rings);
  assert.deepEqual(ringsOf(holed(rings.slice(0, 2)), { inside: 'holes' }), rings.slice(0, 2));
  assert.deepEqual(ringsOf(holed(rings), {}).length, 1);
  assert.deepEqual(ringsOf(holed(rings).slice(0, 8), { inside: 'holes' }).length, 1);
  // A hole that starts in the corner of the outline.
  const corner = [rings[0], box(0, 0, 10).points];
  assert.deepEqual(ringsOf(holed(corner), { inside: 'holes' }), corner);
});

test('each ring is drawn by itself, and an effect never draws the way between them', () => {
  const points = holed([box(0, 0, 50), box(10, 10, 10)].map((one) => one.points));
  assert.equal(partsOf(points, { inside: 'holes' }, 2).length, 2);
  // 200 round the outline, about 14 there and back, and 40 round the hole.
  const pieces = withoutJumps(points)([0, 1, 'look']);
  const all = 240 + 2 * Math.hypot(10, 10);
  assert.deepEqual(pieces.map(([a, b]) => [Math.round(a * all), Math.round(b * all)]), [[0, 200], [214, 254]]); // prettier-ignore
  assert.equal(pieces[1][2], 'look');
  assert.equal(withoutJumps(box(0, 0, 50).points), null);
});

test('the eraser leaves the rest of a shape with holes as it was', () => {
  const [outline, a, b] = [box(0, 0, 100), circle(25, 50, 15), circle(70, 50, 15)].map((one) => one.points);
  const line = () => ({ points: holed([outline, a, b]), width: 2, scale: 1, pen: { inside: 'holes' } });
  const rub = (at) => {
    const cut = { line: line(), parts: null };
    rubMore([cut], [at], 4);
    return cut.parts;
  };
  const [whole, ...bits] = rub([10, 50]);
  assert.equal(ringsOf(whole, { inside: 'holes' }).length, 2, 'the other hole stays a hole');
  assert.equal(bits.length, 2);
  // Once the outline is open nothing is filled, so a hole that is left may not go round any more.
  const open = rub([50, 0]);
  assert.ok(open.every((part) => part[0].join() !== part.at(-1).join()));
  assert.equal(rub([50, 20]), null);
});

test('Tidy makes each ring neat, and the holes stay', () => {
  const points = holed([circle(50, 50, 40), circle(50, 50, 10)].map((one) => one.points));
  for (const how of ['smooth', 'straighten', 'shape']) {
    const [line] = tidy(how, [{ id: 'l', points, width: 2, pen: { inside: 'holes' } }]);
    assert.deepEqual([line.points.length, ringsOf(line.points, line.pen).length], [points.length, 2], how);
  }
});
