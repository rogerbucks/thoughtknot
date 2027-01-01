// Requirements: container_layouts
// Making a rough drawing neat, with the worked examples of docs/design/ink-effects.md (#3400).
import assert from 'node:assert/strict';
import test from 'node:test';
import { TIDY, drawnAs, isClosed, shapeOf, tidy } from '../web/ink-tidy.js';

const line = (id, points, width = 3) => ({ id, points, width });
/** The same wobble every time. */
const wobble = (i, by = 1.5) => Math.sin(i * 2.7) * by;
const ring = (wide, high, by) =>
  Array.from({ length: 41 }, (_, i) => {
    const angle = (i / 40) * 2 * Math.PI;
    return [100 + Math.cos(angle) * (wide / 2 + wobble(i, by)), 80 + Math.sin(angle) * (high / 2 + wobble(i, by)), 0.4];
  });
const along = (corners, each = 12) =>
  corners.slice(1).flatMap((to, j) => {
    const from = corners[j];
    const points = Array.from({ length: each }, (_, i) => [
      from[0] + ((to[0] - from[0]) * i) / each + wobble(i + j),
      from[1] + ((to[1] - from[1]) * i) / each + wobble(i + j + 3),
    ]);
    return j === corners.length - 2 ? [...points, to] : points;
  });
const span = (points, n) => Math.max(...points.map((p) => p[n])) - Math.min(...points.map((p) => p[n]));
const round = (n) => Math.round(n * 10) / 10;

const HOUSE = [
  line('ring', ring(88, 80), 3),
  line('box', along([[10, 10], [90, 14], [88, 70], [12, 68], [11, 12]]), 5), // prettier-ignore
  line('stick', along([[0, 100], [120, 106]]), 7), // prettier-ignore
  line('dot', [[5, 5], [5, 5]], 2), // prettier-ignore
];

test('any option, at any amount, keeps the ids, the order, the points and how hard the pen was pressed', () => {
  for (const option of Object.keys(TIDY))
    for (const amount of [0, 0.3, 1]) {
      const out = tidy(option, HOUSE, { amount });
      assert.deepEqual(
        out.map((one) => [one.id, one.points.length, one.points[0][2]]),
        HOUSE.map((one) => [one.id, one.points.length, one.points[0][2]]),
      );
      assert.ok(out.every((one) => one.points.flat().every((n) => n === undefined || Number.isFinite(n))));
      if (amount === 0) assert.deepEqual(out, HOUSE);
    }
});

test('a wobbly ring that is nearly round becomes a circle, and a long one an oval', () => {
  const [{ points }] = tidy('shape', [line('a', ring(88, 80))], { amount: 1 });
  assert.ok(Math.abs(span(points, 0) - span(points, 1)) < 0.5);
  assert.deepEqual([shapeOf(ring(88, 80)).name, shapeOf(ring(160, 80)).name], ['circle', 'oval']);
});

test('a box and a triangle are found, whichever way they were drawn', () => {
  const box = along([[10, 10], [110, 13], [108, 70], [12, 68], [11, 12]]); // prettier-ignore
  const three = along([[10, 90], [60, 10], [112, 88], [12, 91]]); // prettier-ignore
  assert.deepEqual(
    [box, [...box].reverse()].map((all) => shapeOf(all).name),
    ['box', 'box'],
  );
  assert.deepEqual(
    [three, [...three].reverse()].map((all) => shapeOf(all).name),
    ['triangle', 'triangle'],
  );
  const made = shapeOf(box).points;
  assert.ok(made[6][0] > made[0][0] && Math.abs(made[6][1] - made[0][1]) < 1, 'it still goes to the right first');
});

test('five posts get even gaps, the first and last stay, and the rail does too', () => {
  const posts = [0, 25, 45, 85, 100].map((x, i) => line(`p${i}`, along([[x, 10 + i], [x, 50 + i * 2]], 6))); // prettier-ignore
  const rail = line('rail', along([[-10, 30], [110, 30]])); // prettier-ignore
  const out = tidy('lineUp', [...posts, rail], { amount: 1 });
  const middle = ({ points }) => round((Math.max(...points.map(([x]) => x)) + Math.min(...points.map(([x]) => x))) / 2);
  const [first, , , , last] = posts.map(middle);
  const gaps = out.slice(1, 5).map((one, i) => middle(one) - middle(out[i]));
  assert.deepEqual([middle(out[0]), middle(out[4])], [first, last]);
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 0.3);
  assert.ok(Math.max(...out.slice(0, 5).map((one) => span(one.points, 1))) - span(out[0].points, 1) < 0.01);
  assert.equal(out[5], rail);
});

test('pens of 3, 5 and 7 all become 5, and halfway there at half', () => {
  const pens = [3, 5, 7].map((width) => line(`w${width}`, along([[0, 0], [9, 9]]), width)); // prettier-ignore
  const widths = (amount) => tidy('evenPen', pens, { amount }).map((one) => one.width);
  assert.deepEqual([widths(1), widths(0.5)], [[5, 5, 5], [4, 5, 6]]); // prettier-ignore
});

test('Straighten keeps the ends of a closed shape together', () => {
  const box = (gap) => along([[0, 0], [200, 9], [193, 118], [-6, 108], [gap, gap]]); // prettier-ignore
  for (const gap of [0, 1]) {
    for (const amount of [0.9, 1]) {
      const rough = line('a', box(gap));
      const [was, now] = [rough, tidy('straighten', [rough], { amount })[0]].map(({ points }) =>
        Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]),
      );
      assert.ok(now <= was * (1 - amount) + 1e-6, `${was} became ${now}`);
    }
  }
});

test('Straighten makes nearly level sides level, and leaves a curl alone', () => {
  const [{ points }] = tidy('straighten', [HOUSE[2]], { amount: 1 });
  assert.ok(span(points, 1) < 0.01);
  const steep = tidy('straighten', [line('a', along([[0, 0], [80, 60]]))], { amount: 1 })[0].points; // prettier-ignore
  assert.ok(steep.every(([x, y]) => Math.abs(y - x * 0.75) < 3));
  const curl = line(
    'c',
    Array.from({ length: 200 }, (_, i) => [Math.cos(i / 6) * i, Math.sin(i / 6) * i]),
  );
  assert.equal(tidy('straighten', [curl], { amount: 1 })[0], curl);
});

test('Smooth takes the wobble out, and keeps the ends or the size', () => {
  const rough = line('a', along([[0, 0], [200, 90]], 40)); // prettier-ignore
  const [{ points }] = tidy('smooth', [rough]);
  const turns = (all) => all.slice(2).reduce((sum, p, i) => sum + Math.abs(p[1] - 2 * all[i + 1][1] + all[i][1]), 0);
  assert.ok(turns(points) < turns(rough.points) / 5);
  assert.deepEqual([points[0], points.at(-1)], [rough.points[0], rough.points.at(-1)]);
  const [round88] = tidy('smooth', [line('b', ring(88, 80, 3))]);
  assert.ok(Math.abs(span(round88.points, 0) - span(ring(88, 80, 3), 0)) < 0.01);
});

test('Join up closes a gap, and takes a loose end to the line beside it', () => {
  const open = ring(80, 80).slice(0, 39);
  const [{ points }] = tidy('join', [line('a', open)]);
  assert.ok(isClosed(points) && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) < 0.01);
  assert.deepEqual(points[19], open[19], 'the middle does not bend');
  const wall = line('wall', along([[100, 0], [100, 100]])); // prettier-ignore
  const beam = line('beam', along([[0, 50], [88, 50]])); // prettier-ignore
  const [joined] = tidy('join', [beam], { all: [beam, wall] });
  assert.ok(Math.abs(joined.points.at(-1)[0] - 100) < 2.5);
  assert.deepEqual(joined.points[0], beam.points[0]);
});

test('As I draw: Free changes nothing, Shapes only what is clearly a shape, and Straight every line', () => {
  const letter = along([[0, 0], [8, 20], [16, 0], [24, 20]]); // prettier-ignore
  const sketch = along([[0, 0], [80, 60], [20, 90], [120, 20], [150, 110]]); // prettier-ignore
  const circle = ring(88, 84);
  assert.equal(drawnAs('free', circle), circle);
  assert.deepEqual([drawnAs('shapes', letter), drawnAs('shapes', sketch)], [letter, sketch]);
  const made = drawnAs('shapes', circle);
  assert.ok(made.length === circle.length && Math.abs(span(made, 0) - span(made, 1)) < 0.5);
  const straight = drawnAs('straight', sketch);
  const [[ax, ay], [bx, by]] = [sketch[0], sketch.at(-1)];
  assert.ok(straight.every(([x, y]) => Math.abs((y - ay) * (bx - ax) - (x - ax) * (by - ay)) < 0.01));
  assert.ok(span(drawnAs('smooth', along([[0, 0], [90, 0]], 40)), 1) < span(along([[0, 0], [90, 0]], 40), 1)); // prettier-ignore
  assert.deepEqual(drawnAs('smooth', [[1, 1], [2, 2]]), [[1, 1], [2, 2]]); // prettier-ignore
});

test('writing stays open: a dash, a C and a short stroke keep their ends, and a ring still closes', () => {
  const arc = (radius, degrees) =>
    Array.from({ length: 24 }, (_, i) => {
      const turn = ((20 + (degrees * i) / 23) * Math.PI) / 180;
      return [100 + Math.cos(turn) * radius, 100 + Math.sin(turn) * radius];
    });
  const dash = (long) => Array.from({ length: 13 }, (_, i) => [(long * i) / 12, i % 2 ? 0.4 : 0]);
  const gap = (points) => Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]);
  const after = (option, points) => tidy(option, [{ id: 'a', points, width: 3 }])[0].points;
  for (const points of [dash(12), dash(16), arc(20, 315), arc(8, 300), arc(100, 315)]) {
    for (const made of [
      after('smooth', points),
      after('join', points),
      drawnAs('smooth', points),
      drawnAs('shapes', points),
    ]) {
      assert.ok(Math.abs(gap(made) - gap(points)) < 1, `${gap(points)} became ${gap(made)}`);
    }
  }
  assert.ok(gap(after('join', arc(40, 345))) < 1);
  assert.ok(gap(drawnAs('shapes', arc(40, 350))) < 1);
});

test('Join up leaves the two lines of an equals sign apart', () => {
  const two = [0, 10].map((y, i) =>
    line(
      `${i}`,
      Array.from({ length: 9 }, (_, n) => [n * 2.5, y]),
    ),
  );
  assert.deepEqual(tidy('join', two), two);
});

test('Join up closes a larger gap when a fill asks for it, and never one of a half circle', () => {
  const arc = (part) => line('a', Array.from({ length: 41 }, (_, i) => (i / 40) * part * 2 * Math.PI).map((a) => [50 + 40 * Math.cos(a), 50 + 40 * Math.sin(a)])); // prettier-ignore
  const gap = ([{ points }]) => Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]);
  assert.ok(gap(tidy('join', [arc(0.86)])) > 30, 'not by itself');
  assert.ok(gap(tidy('join', [arc(0.86)], { isWide: true })) < 0.1);
  assert.ok(gap(tidy('join', [arc(0.5)], { isWide: true })) > 79);
});
