// The mini-map of the view in space (editor spec §24, space_mini_map; ethos principle 8). The plan is the whole drawing
// seen from straight above, with the floor the camera sees outlined, its near side the narrower (space-plan.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allInView, lookAt, planOf, seenOf } from '../src/space-plan.ts';
import { orbitFit, spaceMatrix } from '../src/space-view.ts';

/** Two things far apart and a link between them, laid out in space. */
const block = (of, x, y) => ({ id: `t:${of}`, style: 'thing', of, x, y, width: 100, depth: 40, floor: 0, tall: 20 });
const SPACE = {
  blocks: [block('a', 0, 0), block('b', 900, 500)],
  lines: [
    {
      id: 'e:ab',
      style: 'link',
      points: [
        [100, 20, 10],
        [900, 520, 10],
      ],
    },
  ],
  labels: [],
  arrows: [],
  least: [0, 0, 0],
  most: [1000, 540, 20],
};
const W = 800,
  H = 600;
const near = (a, b, why, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${why}: ${a} is not ${b}`);
const width = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);

// proves: space_mini_map
test('the plan is the whole drawing from above: each footprint, each line, and a margin round it', () => {
  const plan = planOf(SPACE);
  assert.deepEqual(plan.boxes[1], { x: 900, y: 500, width: 100, height: 40, of: 'b' });
  assert.deepEqual(plan.lines, [
    [
      [100, 20],
      [900, 520],
    ],
  ]);
  const { bounds: b } = plan;
  assert.ok(b.x < 0 && b.y < 0 && b.x + b.width > 1000 && b.y + b.height > 540, 'every thing inside, with room');
});

// proves: space_mini_map
test('the floor seen is outlined: square from above, its near side the narrower from a slant', () => {
  const fit = orbitFit(SPACE, W / H);
  const above = seenOf({ ...fit, tilt: Math.PI / 2 - 1e-6 }, W / H);
  const [a, b, c] = above;
  near(width(a, b) / width(b, c), W / H, 'from above, the shape of the screen');
  const middle = [0, 1].map((k) => above.reduce((s, p) => s + p[k], 0) / 4);
  near(middle[0], fit.target[0], 'round what it looks at', 1e-3);
  near(middle[1], fit.target[1], 'round what it looks at', 1e-3);
  // from the slant it opens with: the far side, at the top of the screen, is the wider
  const [farLeft, farRight, nearRight, nearLeft] = seenOf(fit, W / H);
  assert.ok(width(farLeft, farRight) > width(nearLeft, nearRight) * 1.2, 'the near side narrower');
  // a corner looking over the horizon still meets the floor, far off
  const low = seenOf({ ...fit, tilt: 0.05 }, W / H);
  assert.ok(low.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)));
});

// proves: space_mini_map
test('every thing in view, fitted; not, zoomed in; and a spot looked at keeps the turn, tilt and distance', () => {
  const fit = orbitFit(SPACE, W / H);
  const matrix = (o) => spaceMatrix(o, W / H, 2000);
  assert.equal(allInView(SPACE, matrix(fit), W, H), true, 'fitted');
  assert.equal(allInView(SPACE, matrix({ ...fit, distance: fit.distance / 6 }), W, H), false, 'zoomed in');
  const moved = lookAt(fit, [900, 500]);
  assert.deepEqual(moved, { ...fit, target: [900, 500, fit.target[2]] });
});
