// Requirements: ink_anywhere
// How a line is drawn from its points and its style (#3337).
import assert from 'node:assert/strict';
import test from 'node:test';
import { drawLine, evenly, lengthOf, partsOf, readPen, smoothPath } from '../web/ink-style.js';
import { makeFakeDoc } from './fake-dom.mjs';

const LINE = Array.from({ length: 21 }, (_, i) => [i * 5, 20 + 10 * Math.sin(i / 3), 0.5]);

test('only what can be read is used, and the plain pen stores nothing', () => {
  assert.deepEqual(readPen(null), {});
  assert.deepEqual(readPen({ dash: 'solid', tip: 'round', strength: 1, end: 'none', under: false }), {});
  assert.deepEqual(readPen({ dash: 'constructor', tip: 'brush', strength: 9, grain: 'chalk', other: 1 }), {
    tip: 'brush',
    grain: 'chalk',
  });
});

test('the points are never changed, whatever the style', () => {
  const before = structuredClone(LINE);
  for (const tip of ['round', 'flat', 'brush'])
    for (const dash of ['solid', 'dash', 'dot'])
      for (const end of ['none', 'end', 'both']) {
        const parts = partsOf(LINE, { tip, dash, end }, 6);
        assert.ok(parts.length > 0);
        for (const { d } of parts) assert.doesNotMatch(d, /NaN|undefined|Infinity/, `${tip} ${dash} ${end}`);
      }
  assert.deepEqual(LINE, before);
});

test('a dot, a line of two points and one that stands still are drawn too', () => {
  for (const points of [
    [[5, 5]],
    [
      [0, 0],
      [10, 0],
    ],
    [
      [3, 3],
      [3, 3],
      [3, 3],
    ],
  ])
    for (const tip of ['round', 'brush'])
      for (const { d } of partsOf(points, { tip, end: 'end' }, 4)) assert.doesNotMatch(d, /NaN|undefined/);
  assert.ok(partsOf([[5, 5]], { tip: 'brush' }, 4)[0].d.length > 0);
});

test('points at even gaps keep the length and the ends', () => {
  const even = evenly(LINE, 2);
  assert.deepEqual(even[0], LINE[0]);
  assert.ok(Math.abs(lengthOf(even) - lengthOf(LINE)) < 1);
  assert.ok(smoothPath(even).startsWith('M0 20Q'));
});

test('an arrow has a head at the end, or at both', () => {
  const heads = (end) => (partsOf(LINE, { end }, 3).at(-1).d.match(/M/g) || []).length;
  assert.equal(partsOf(LINE, {}, 3).length, 1);
  assert.equal(heads('end'), 1);
  assert.equal(heads('both'), 2);
});

test('the strength is on the whole line, not on each part', () => {
  const group = drawLine(makeFakeDoc(), LINE, { pen: { strength: 0.4, end: 'both' }, width: 5, paint: '#fff' });
  assert.equal(group.getAttribute('opacity'), '0.4');
  assert.equal(group.children.length, 2);
  assert.ok(group.children.every((path) => path.getAttribute('opacity') === null));
});
