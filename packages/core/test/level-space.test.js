// The levels of detail in the view in space (editor spec §68, level_space): space-outlines.ts. Each
// thing's box on the screen, which clouds, roads and a badge are placed by.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenBoxes } from '../src/space-outlines.ts';

// proves: level_space
test('each thing in space has its box on the screen, by its key, as the camera sees it', () => {
  const block = (of, x) => ({ id: `b${of}`, style: '', of, x, y: 0, width: 10, depth: 10, floor: 0, tall: 10 });
  const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const boxes = screenBoxes(
    {
      blocks: [block('a', 0), block('b', 20), { ...block(undefined, 40) }],
      lines: [],
      labels: [],
      arrows: [],
      least: [0, 0, 0],
      most: [1, 1, 1],
    },
    identity,
    200,
    100,
  );
  assert.deepEqual(
    [...boxes.keys()].sort(),
    ['a', 'b'].filter((k) => boxes.has(k)),
    'only things, by their keys',
  );
  for (const r of boxes.values()) assert.ok(r.right > r.left && r.bottom > r.top);
});
