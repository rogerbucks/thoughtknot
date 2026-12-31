import test from 'node:test';
import assert from 'node:assert/strict';
import { GRAINS, grainPaint } from '../web/ink-grain.js';
import { PEN } from '../web/ink-style.js';

test('every grain that can be chosen can be drawn', () => {
  assert.deepEqual(['none', ...Object.keys(GRAINS)].sort(), [...PEN.grain].sort());
});

test('a grain has gaps, leaves most of the line to be seen, and joins up at its edges', () => {
  for (const [name, amount] of Object.entries(GRAINS)) {
    const all = [];
    for (let y = 0; y < 256; y += 3) for (let x = 0; x < 256; x += 3) all.push(amount(x, y));
    assert.ok(
      all.every((one) => one >= 0 && one <= 1),
      name,
    );
    const usual = all.reduce((sum, one) => sum + one, 0) / all.length;
    assert.ok(usual > 0.4 && usual < 0.9, `${name} ${usual}`);
    assert.ok(Math.min(...all) < 0.35 && Math.max(...all) > 0.85, name);
    // From the last dot of a tile to the first of the next is no bigger a step than between two others.
    const step = (from, to) => {
      let sum = 0;
      for (let y = 0; y < 256; y += 1) sum += Math.abs(amount(from, y) - amount(to, y));
      return sum / 256;
    };
    const inside = Math.max(...[1, 40, 90, 130, 200, 254].map((x) => step(x, x + 1)));
    assert.ok(step(255, 0) < inside * 1.6 + 0.02, `${name} ${step(255, 0)} ${inside}`);
  }
});

/** An SVG that can only do what a pattern needs. */
function fakeSvg({ canDraw = true } = {}) {
  let made = 0;
  const pen = {
    fillRect() {},
    getImageData: () => ({ data: new Uint8ClampedArray(256 * 256 * 4).fill(255) }),
    putImageData() {},
  };
  const make = (name) => ({
    name,
    dataset: {},
    children: [],
    setAttribute(key, value) {
      this[key] = value;
    },
    append(...all) {
      this.children.push(...all);
    },
    appendChild(one) {
      this.children.push(one);
    },
    getContext: () => (canDraw ? pen : null),
    toDataURL: () => `data:image/png;base64,${(made += 1)}`,
  });
  const svg = make('svg');
  svg.prepend = (one) => svg.children.unshift(one);
  svg.ownerDocument = { createElement: make, createElementNS: (_ns, name) => make(name) };
  return svg;
}

test('a picture has one pattern for each grain and colour, and its own', () => {
  const [one, two] = [fakeSvg(), fakeSvg()];
  const chalk = { grain: 'chalk', color: '#ffffff' };
  const paint = grainPaint(one, chalk);
  assert.match(paint, /^url\(#tk-grain-\d+\)$/);
  assert.equal(grainPaint(one, chalk), paint);
  assert.equal(one.children.length, 1);
  assert.notEqual(grainPaint(one, { ...chalk, color: '#facc15' }), paint);
  assert.notEqual(grainPaint(two, chalk), paint);
  // A colour of the theme is not in the picture, so it can change.
  const themed = grainPaint(two, { grain: 'chalk', color: 'var(--tk-ink)' });
  const [pattern] = two.children.filter((el) => themed.includes(el.id));
  assert.equal(pattern.children[1].fill, 'var(--tk-ink)');
});

test('without a grain, or where no picture can be made, the line has its plain colour', () => {
  assert.equal(grainPaint(fakeSvg(), { color: '#123456' }), '#123456');
  assert.equal(grainPaint(fakeSvg(), { grain: 'toString', color: '#123456' }), '#123456');
  assert.equal(grainPaint(fakeSvg({ canDraw: false }), { grain: 'pencil', color: '#123457' }), '#123457');
});
