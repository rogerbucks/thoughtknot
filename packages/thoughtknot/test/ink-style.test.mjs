// Requirements: ink_anywhere
// How a line is drawn from its points and its style (#3337).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { PEN, canFill, drawLine, evenly, lengthOf, partsOf, readPen, smoothPath } from '../web/ink-style.js';
import { shapeAt } from '../web/drawn-lines.js';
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

const BOX = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 8]]; // prettier-ignore

test('a closed line has its fill under it, and an open one has none', () => {
  const drawn = (points, pen) => drawLine(makeFakeDoc(), points, { pen, width: 4, paint: '#111111' }).children;
  const kinds = (points, pen) => drawn(points, pen).map((el) => el.getAttribute('class') ?? 'line');
  assert.deepEqual(kinds(BOX, { fill: 'sky' }), ['tk-ink-fill', 'line']);
  assert.match(drawn(BOX, { fill: 'sky' })[0].getAttribute('d'), /Z$/);
  assert.deepEqual(kinds(BOX, { fill: 'sky', rim: 'hidden' }), ['tk-ink-fill']);
  assert.deepEqual([kinds(BOX, { rim: 'hidden' }), kinds(LINE, { fill: 'sky', rim: 'hidden' })], [['line'], ['line']]);
  // The gap may be up to 12% of the length.
  assert.deepEqual([canFill(BOX), canFill([...BOX.slice(0, 4), [0, 60]]), canFill([[1, 1], [1, 1]])], [true, false, false]); // prettier-ignore
});

test('a press in a filled shape picks it, the one in front first, and a line under the press before that', () => {
  const line = (name, points, pen = {}) => ({ name, points, pen, width: 2, scale: 1 });
  const small = BOX.map(([x, y]) => [30 + x * 0.4, 30 + y * 0.4]);
  const all = [line('big', BOX, { fill: 'sky' }), line('small', small, { fill: 'rose' }), line('empty', BOX)];
  const at = (...place) => shapeAt(all, place, 5, (one) => one.pen)?.name ?? null;
  assert.deepEqual([at(50, 50), at(15, 85), at(150, 50), at(50, 31)], ['small', 'big', null, 'small']);
  // The edge of the small one can't be seen where the big one covers it.
  const turned = [all[1], all[0]];
  assert.equal(shapeAt(turned, [50, 31], 5, (one) => one.pen).name, 'big');
  assert.equal(
    shapeAt([all[2]], [50, 50], 5, (one) => one.pen),
    null,
  );
});

test('every colour of a pen stands out from every paint, in light and dark', () => {
  const css = fs.readFileSync(new URL('../web/mission-theme.css', import.meta.url), 'utf8');
  const read = (kind) => [...css.matchAll(new RegExp(`--look-${kind}: light-dark\\((#\\w{6}), (#\\w{6})\\)`, 'g'))];
  const paints = read('paint-(\\w+)');
  assert.deepEqual(paints.map(([, name]) => name).sort(), PEN.fill.slice(1).sort());
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
    const [x, y, z] = [r, g, b].map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z + 0.05;
  };
  for (const [, tone, ...pen] of read('(pink|yellow|green|blue|violet)')) {
    for (const [, name, ...paint] of paints) {
      for (const side of [0, 1]) {
        const [a, b] = [light(pen[side]), light(paint[side])];
        const by = Math.max(a, b) / Math.min(a, b);
        assert.ok(by >= 3, `${tone} on ${name}, ${['light', 'dark'][side]}: ${by.toFixed(2)}`);
      }
    }
  }
});
