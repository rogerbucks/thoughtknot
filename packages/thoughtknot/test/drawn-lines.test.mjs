// Requirements: container_layouts
// What a press, an eraser and a handle do to the lines of a drawing (#3382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { boxOf, growth, lineAt, moved, rubMore, rubOut, sized } from '../web/drawn-lines.js';

const line = (id, points, more = {}) => ({ id, points, width: 2, scale: 1, ...more });
const FLAT = [
  [0, 0],
  [50, 0],
  [100, 0],
];

test('a press picks the nearest line within reach, also between its points', () => {
  const [a, b] = [line('a', FLAT), line('b', moved([line('', FLAT)], 0, 10)[0].points)];
  const at = (x, y, reach = 6) => lineAt([a, b], [x, y], reach)?.id;
  assert.deepEqual([at(25, 3), at(25, 7), at(25, 18), at(25, 18, 12)], ['a', 'b', undefined, 'b']);
  assert.equal(lineAt([line('wide', FLAT, { width: 20 })], [25, 14], 6).id, 'wide');
});

test('rubbing out the middle leaves two parts, with the points that were not touched', () => {
  const parts = rubOut(line('a', FLAT), [[25, 0]], 9);
  assert.equal(parts.length, 2);
  assert.equal(parts[0][0], FLAT[0]);
  assert.deepEqual(parts[1].slice(1), FLAT.slice(1));
  const [end, start] = [parts[0].at(-1)[0], parts[1][0][0]];
  assert.ok(end > 11 && end < 16 && start > 34 && start < 39, `${end} to ${start}`);
});

test('rubbing out an end leaves one part, all of it none, and nothing touched says so', () => {
  const ends = rubOut(line('a', FLAT), [[100, 0]], 9);
  assert.deepEqual([ends.length, ends[0].slice(0, 2)], [1, FLAT.slice(0, 2)]);
  const all = Array.from({ length: 21 }, (_, i) => [i * 5, 0]);
  assert.deepEqual(rubOut(line('a', FLAT), all, 9), []);
  assert.equal(rubOut(line('a', FLAT), [[50, 40]], 9), null);
});

test('a drawing grows from its corner, and never to nothing', () => {
  const box = { left: 10, top: 10, right: 110, bottom: 60 };
  assert.deepEqual([growth(box, 100, 50), growth(box, -50, 0), growth(box, -500, -500)], [2, 0.6, 0.2]);
  const [big] = sized([line('a', [[10, 10], [20, 30]])], 4); // prettier-ignore
  assert.deepEqual([big.points, big.width], [[[10, 10], [50, 90]], 4]); // prettier-ignore
  assert.deepEqual(boxOf([big]), { left: 10, top: 10, right: 50, bottom: 90 });
});

test('going on with an eraser gives what one long rub gives, and leaves far lines alone', () => {
  const way = Array.from({ length: 9 }, (_, i) => [20 + i * 5, 0]);
  const [near, far] = [
    line('a', FLAT),
    line(
      'b',
      FLAT.map(([x, y]) => [x, y + 80]),
    ),
  ];
  const cuts = [near, far].map((one) => ({ line: one, parts: null }));
  assert.deepEqual(way.map((at) => rubMore(cuts, [at], 9)).includes(true), true);
  assert.equal(rubMore(cuts, [[40, 40]], 9), false);
  const once = rubOut(near, way, 9);
  const ends = (parts) => parts.map((one) => [one[0], one.at(-1)].map(([x]) => Math.round(x / 4)));
  assert.deepEqual([ends(cuts[0].parts), cuts[1].parts], [ends(once), null]);
});

test('an underline gets shorter when its corner is dragged to the left', () => {
  const box = { left: 0, top: 0, right: 200, bottom: 3 };
  assert.deepEqual(
    [growth(box, -100, 0), growth(box, 0, 6)].map((n) => n.toFixed(1)),
    ['0.5', '1.0'],
  );
});
