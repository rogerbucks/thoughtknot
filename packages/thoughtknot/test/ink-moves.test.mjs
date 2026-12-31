// Requirements: container_layouts
// Move (#3402): the worked examples in docs/design/ink-effects.md, in milliseconds.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isInkEffect, readInkEffect, takesIn } from '../web/ink-effect.js';
import { wayOf } from '../web/note-ink-way.js';
import { alongWay, joined, moveAt, moved, planMoves } from '../web/ink-moves.js';

const LONG = new Map([['A', 100], ['B', 300]]); // prettier-ignore
const BOXES = new Map([['A', [0, 0, 100, 0]], ['B', [0, 100, 300, 100]]]); // prettier-ignore
const plan = (...effects) =>
  planMoves(
    effects.map((one) => ({ kind: 'move', strokes: ['A'], pace: 'steady', at: 0, length: 1000, ...one })),
    LONG,
    BOXES,
  );
/** Where a point of a line is at a time. */
const at = (parts, ms, point = [50, 0], id = 'A', isCalm = false) =>
  moved(moveAt(parts, id, ms, isCalm) ?? [1, 0, 0, 1, 0, 0], point).map((n) => Math.round(n));

test('a slide goes there and back, as often as it is asked to, and is where it was drawn before and after', () => {
  const its = plan({ dx: 100, isBack: true, repeat: 2, at: 500 });
  const x = (ms) => at(its, 500 + ms, [0, 0])[0];
  assert.deepEqual([500, 1000, 2000, 3000, 4000].map(x), [50, 100, 0, 100, 0]);
  assert.equal(moveAt(its, 'A', 400), null);
  assert.equal(moveAt(its, 'A', 9000), null);
  assert.equal(moveAt(its, 'B', 1000), null, 'another line stays');
});

test('slides and turns add up, sizes multiply, and all of it goes round the middle of the part', () => {
  const its = plan({ dx: 10, size: 2 }, { dy: 20, size: 1.5, turn: 90, at: 1000 });
  assert.deepEqual([at(its, 5000), at(its, 5000, [100, 0])], [[60, 20], [60, 170]]); // prettier-ignore
  // One in a larger part goes round the middle of its own part first.
  const both = plan({ strokes: ['A', 'B'], group: 'all', turn: 180 }, { group: 'one', size: 2 });
  assert.deepEqual([at(both, 5000, [0, 0]), at(both, 5000, [0, 100], 'B')], [[350, 100], [300, 0]]); // prettier-ignore
});

test('it rocks to both sides, grows from nothing, and can go a little too far', () => {
  const rock = plan({ turn: 10, wave: true });
  const angle = (ms) => {
    const [a, b] = moveAt(rock, 'A', ms) ?? [1, 0];
    return Math.round((Math.atan2(b, a) * 180) / Math.PI);
  };
  assert.deepEqual([250, 500, 750, 1000].map(angle), [10, 0, -10, 0]);
  const grow = plan({ grow: true, pace: 'springy', at: 100 });
  const wide = (ms) => (moveAt(grow, 'A', ms) ?? [1])[0];
  assert.deepEqual([wide(50), wide(100), wide(1100)], [1, 0.02, 1]);
  assert.ok(wide(450) > 1.05, `${wide(450)}`);
});

test('lines can take turns, a longer one for longer, and with less motion each is at its end at once', () => {
  const its = plan({ strokes: ['A', 'B'], order: 'drawn', dy: 40 });
  const y = (id, ms) => at(its, ms, [0, 0], id)[1];
  assert.deepEqual([[125, 20, 0], [250, 40, 0], [625, 40, 20], [1000, 40, 40]].map(([ms]) => [ms, y('A', ms), y('B', ms)]), [[125, 20, 0], [250, 40, 0], [625, 40, 20], [1000, 40, 40]]); // prettier-ignore
  assert.deepEqual(at(plan({ dx: 100 }), 1, [0, 0], 'A', true), [100, 0]);
  assert.deepEqual(joined([1, 0, 0, 1, 5, 6], [2, 0, 0, 2, 1, 1]), [2, 0, 0, 2, 6, 7]);
});

test('along a drawn way it goes as far as it has time for, and can face the way', () => {
  const path = [[0, 0], [100, 0], [100, 100]]; // prettier-ignore
  const its = plan({ path, dy: 10 });
  assert.deepEqual([at(its, 250), at(its, 500), at(its, 750), at(its, 1000)], [[100, 3], [150, 5], [150, 58], [150, 110]]); // prettier-ignore
  assert.equal(moveAt(its, 'A', 0), null, 'it starts where it was drawn');
  const [a, b] = moveAt(plan({ path, faces: true }), 'A', 900);
  assert.deepEqual([Math.round(a), Math.round(b)], [0, 1]);
  assert.deepEqual(alongWay(path, 1.2), { dx: 100, dy: 100, turn: 90 }, 'springy stays on it');
  const move = (way) => isInkEffect({ v: 1, kind: 'move', path: way });
  assert.deepEqual([path, [[0, 0]], [[0, 0], [1]], [[0, 0], [1, 'x']], Array(61).fill([0, 0])].map(move), [true, false, false, false, false]); // prettier-ignore
  assert.deepEqual(wayOf([[5, 5], [5, 35]]), [[0, 0], [0, 10], [0, 20], [0, 30]]); // prettier-ignore
  assert.equal(wayOf([[5, 5], [6, 5]]), null); // prettier-ignore
});

test('only what a move has can be stored with it, and an effect on the ink itself can’t have it', () => {
  const move = (more) => isInkEffect({ v: 1, kind: 'move', ...more });
  assert.ok(move({ dx: -20, dy: 5, size: 0.5, turn: 90, pace: 'springy', back: true, repeat: 3, part: 'p' }));
  const wrong = [
    { dx: '1' },
    { dx: 1e9 },
    { size: 0 },
    { edge: 'even' },
    { width: 2 },
    { wave: 1 },
    { path: 'x' },
    { faces: 2 },
  ];
  assert.deepEqual(wrong.filter(move), []);
  for (const more of [{ dx: 1 }, { grow: true }, { pace: 'springy' }])
    assert.equal(isInkEffect({ v: 1, kind: 'on', ...more }), false);
  const now = readInkEffect({ v: 1, kind: 'move', turn: 10 });
  assert.deepEqual([now.size, now.turn, now.order, now.pace, 'amount' in now], [1, 10, 'once', 'smooth', false]);
  assert.equal(takesIn({ duration_ms: 400 }, { ink: { v: 1, kind: 'move', back: true, repeat: 3 } }), 2400);
});
