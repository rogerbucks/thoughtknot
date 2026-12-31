// Requirements: container_layouts
// Which words a stroke is on, and where its points go when the words move (#3382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { followMarks } from '../web/moving-marks.js';
import { hiddenInk, looseLinks } from '../web/note-screen-ink.js';
import { inOrder, stretch, wordsUnder } from '../web/word-ink.js';

/** Two lines of three words, each 40 wide and 16 high, with 8 between them and 24 from line to line. */
const WORDS = [0, 1].flatMap((row) =>
  [0, 1, 2].map((n) => {
    const [left, top] = [100 + n * 48, 100 + row * 24];
    const start = (row * 3 + n) * 6;
    return { start, end: start + 5, at: { left, top, right: left + 40, bottom: top + 16, width: 40, height: 16 } };
  }),
);
const under = (points) => {
  const on = wordsUnder(points, WORDS);
  return on && [on.start / 6, (on.end - 5) / 6];
};
const ring = (left, top, right, bottom, part = 1) =>
  Array.from({ length: 25 }, (_, i) => {
    const turn = (i / 24) * 2 * Math.PI * part;
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    return [x + ((right - left) / 2) * Math.cos(turn), y + ((bottom - top) / 2) * Math.sin(turn)];
  });
const line = (...points) =>
  points
    .slice(1)
    .flatMap(([x, y], i) =>
      [0, 1, 2, 3, 4].map((n) => [
        points[i][0] + ((x - points[i][0]) * n) / 4,
        points[i][1] + ((y - points[i][1]) * n) / 4,
      ]),
    );

test('a ring is on the words it goes round, also when it is not quite closed', () => {
  assert.deepEqual(under(ring(144, 93, 192, 123)), [1, 1]);
  assert.deepEqual(under(ring(94, 94, 194, 122)), [0, 1]);
  assert.deepEqual(under(ring(94, 94, 194, 122, 0.9)), [0, 1]);
  // Flat, round a whole line.
  assert.deepEqual(under(ring(90, 118, 246, 146)), [3, 5]);
});

test('a line under words is on those above it, and a line through them on those', () => {
  assert.deepEqual(under(line([101, 118], [139, 117])), [0, 0]);
  assert.deepEqual(under(line([98, 119], [190, 121])), [0, 1]);
  assert.deepEqual(under(line([148, 132], [238, 133])), [4, 5]);
  assert.deepEqual(under(line([148, 143], [190, 143])), [4, 4]);
});

test('a line under a part of a word, or back and forth, is on the word', () => {
  assert.deepEqual(under(line([112, 118], [126, 118])), [0, 0]);
  assert.deepEqual(under(line([100, 117], [140, 118], [100, 119], [140, 120])), [0, 0]);
});

test('an arrow, a sketch and a ring round two lines are pictures', () => {
  for (const points of [
    line([100, 60], [150, 100], [150, 85]),
    line([100, 100], [130, 150]),
    ring(90, 90, 200, 145),
    ring(300, 90, 350, 145),
    line([100, 170], [240, 170]),
    [[120, 108]],
  ])
    assert.equal(under(points), null);
});

test('a ring keeps its shape round words that got longer, and what sticks out keeps its width', () => {
  const [size, was] = [{ width: 100, height: 100 }, [0.2, 0.2, 0.4, 0.2]];
  const points = [
    [0.1, 0.3],
    [0.2, 0.1],
    [0.6, 0.5],
    [0.7, 0.3],
  ];
  const at = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const round = (all) => all.map((xy) => xy.map((n) => Math.round(n * 100) / 100));
  assert.deepEqual(round(stretch(points, was, size, at(20, 20, 40, 20))), [
    [10, 30],
    [20, 10],
    [60, 50],
    [70, 30],
  ]);
  assert.deepEqual(round(stretch(points, was, size, at(0, 0, 200, 20))), [
    [-10, 10],
    [0, -10],
    [200, 30],
    [210, 10],
  ]);
  // Bigger letters make all of it bigger.
  assert.deepEqual(round(stretch(points, was, size, at(0, 0, 80, 40))), [
    [-20, 20],
    [0, -20],
    [80, 60],
    [100, 20],
  ]);
});

test('a ring much higher than its line is round something else', () => {
  assert.equal(under(ring(90, 60, 250, 118)), null);
});

const LOCAL = {
  inkVisibility: { globalVisible: true, containerVisible: {} },
  activeContainerId: 'garden',
  inkStrokes: ['ring', 'ring', 'arrow', 'lost'].map((id) => ({ ink_node_id: id })),
  marks: [
    { id: 'a', node_id: 'diary', place: {} },
    { id: 'b', node_id: 'diary', drawing: 'ring', place: {} },
    { id: 'c', node_id: 'diary', drawing: 'lost', place: null },
  ],
};

test('a drawing on words is not drawn over that item too, but it is over another', () => {
  const link = (from_id, to_id, kind = 'annotates') => ({ from_id, to_id, kind });
  const edges = [link('ring', 'diary'), link('ring', 'gate'), link('arrow', 'diary'), link('diary', 'gate', 'about')];
  assert.deepEqual(looseLinks({ ...LOCAL, edges }), edges.slice(1));
  assert.equal(looseLinks({ edges, marks: [] }), edges);
});

test('lines on words count as hidden in a table and when drawings are off', () => {
  const count = (layout, more = {}) => hiddenInk({ ...LOCAL, ...more }, 'garden', [{ child_id: 'diary' }], layout);
  assert.deepEqual([count('grid'), count('table')], [0, 2]);
  assert.equal(count('grid', { inkVisibility: { globalVisible: false, containerVisible: {} } }), 2);
});

test('the highlight button leaves drawings alone, and typing moves them', () => {
  const ring = { id: 'r', drawing: 'd', box: [0, 0, 1, 1], start: 4, end: 8 };
  const follow = followMarks('Dig soil now.', [ring]);
  assert.equal(follow.isOn(4, 8), false);
  follow.clear(4, 8, () => 'x');
  assert.deepEqual(follow.list(), [ring]);
  follow.type('Dig the soil now.', 8);
  assert.deepEqual(follow.list(), [{ ...ring, start: 8, end: 12 }]);
  follow.type('Dig the  now.', 8);
  assert.deepEqual([follow.list(), follow.lost(), follow.lostDrawings()], [[], 0, 1]);
});

test('drawings on words keep the order they were drawn in for effects, also when one was sent to the back', () => {
  const lines = (...ids) => ids.map((id, i) => ({ id, place: i }));
  const [one, two] = [
    { id: 'one', place: 9, lines: lines('a', 'b') },
    { id: 'two', place: 5, lines: lines('c') },
  ];
  const see = (all, boxes = ['here']) => inOrder(all, () => boxes).map(({ line, nth, now }) => [line.id, nth, now]);
  assert.deepEqual(see([one, two]), [['c', 2, 'here'], ['a', 0, 'here'], ['b', 1, 'here']]); // prettier-ignore
  assert.deepEqual(see([{ ...one, place: 1 }, two]).map(([id, nth]) => [id, nth]), [['a', undefined], ['b', undefined], ['c', undefined]]); // prettier-ignore
  // On two lines of text, each line of a drawing is there twice.
  assert.deepEqual(see([{ ...one, lines: [{ id: 'a', place: 3 }, { id: 'b', place: 1 }] }], ['top', 'low']), [['b', 1, 'top'], ['a', 0, 'top'], ['b', 3, 'low'], ['a', 2, 'low']]); // prettier-ignore
});
