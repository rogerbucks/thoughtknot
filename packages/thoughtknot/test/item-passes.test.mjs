// Requirements: container_layouts
// Effects on photos and words (#3402): what shows at a time, and what of them can be stored.
import assert from 'node:assert/strict';
import test from 'node:test';
import { joinBars, joinable, missingIn, splitBar } from '../web/ink-bars.js';
import { isInkEffect, readInkEffect } from '../web/ink-effect.js';
import { cellOf, closerAt, maskFor, planItems, showsAt, tonesAt, zoomFor } from '../web/item-passes.js';
import { flippedOf, kindOfItem, showItems } from '../web/note-item-effects.js';
import { showInk } from '../web/note-ink-effects.js';
import { hexOf } from '../web/note-sketch-edit.js';
import { effectsIn } from '../web/note-timeline-data.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const cue = (ink, more) => ({
  id: 'a',
  target_node_id: 'x',
  at_ms: 1000,
  duration_ms: 1000,
  props_json: { ink: { v: 1, item: true, ...ink } },
  ...more,
});
const planOf = (cues, how) => planItems(cues, how).get('x');
const rest = (ms = 60) => new Promise((r) => setTimeout(r, ms));

test('a photo is wiped in from a side, and all of it shows at the end', () => {
  const plan = planOf([cue({ kind: 'on', edge: 'sharp', pace: 'steady' })]);
  assert.deepEqual(new Set(showsAt(plan, 0)), new Set([0]), 'it is not there before');
  const half = showsAt(plan, 1500);
  assert.deepEqual([half[0], half[25], half[35], half[59]], [1, 1, 0, 0]);
  assert.equal(showsAt(plan, 2000), null);
  const side = (n) => `calc(600px + (100% - 1200px) * ${n})`;
  assert.equal(
    maskFor(half),
    `linear-gradient(to right, rgb(0 0 0 / 1) ${side(0)}, rgb(0 0 0 / 1) ${side(0.5)}, rgb(0 0 0 / 0) ${side(0.5)}, rgb(0 0 0 / 0) ${side(1)})`,
  );
  assert.match(maskFor(half, 0.25), /rgb\(0 0 0 \/ 0\.25\) calc/);
});

test('words get a colour one by one', () => {
  const plan = planOf([cue({ kind: 'style', color: 'pink', edge: 'sharp', pace: 'steady' })]);
  assert.equal(tonesAt(plan, 500), null);
  const half = tonesAt(plan, 1500);
  assert.deepEqual([half[0], half[59].by], [{ tone: 'pink', by: 1 }, 0]);
  assert.ok(tonesAt(plan, 3000).every(({ tone, by }) => tone === 'pink' && by === 1));
  assert.equal(showsAt(plan, 1500), null, 'and none of them goes');
  assert.deepEqual([0, 1, 2].map((n) => cellOf(n, 3)), [10, 30, 50]); // prettier-ignore
});

test('a second colour takes the place of the first halfway', () => {
  const its = (id, color, at_ms) => cue({ kind: 'style', color, edge: 'even', pace: 'steady' }, { id, at_ms });
  const plan = planOf([its('a', 'pink', 0), its('b', 'blue', 2000)]);
  const at = (ms) => tonesAt(plan, ms)[7].tone;
  assert.deepEqual([at(1500), at(2400), at(2600)], ['pink', 'pink', 'blue']);
});

test('a photo is gone closer to inside its own box', () => {
  const plan = planOf([cue({ kind: 'zoom', near: 2, towards: 'left', pace: 'steady' })]);
  assert.equal(closerAt(plan, 1000), null);
  assert.deepEqual(closerAt(plan, 1500), { by: 1.5, x: 0.25, y: 0.5 });
  assert.deepEqual(closerAt(plan, 5000), { by: 2, x: 0, y: 0.5 });
  const { clipPath, transform } = zoomFor({ by: 2, x: 0, y: 0.5 });
  assert.deepEqual([transform, clipPath], ['translate(50%, 0%) scale(2)', 'inset(25% 50% 25% 0%)']);
  assert.equal(
    zoomFor({ by: 2, x: 0, y: 0.5 }, [true]).clipPath,
    'inset(25% 0% 25% 50%)',
    'its other side when flipped',
  );
});

test('only what fits a photo or words can be stored', () => {
  const its = (more) => isInkEffect({ v: 1, item: true, ...more });
  for (const kind of ['on', 'off', 'style', 'zoom']) assert.ok(its({ kind }), kind);
  assert.deepEqual([readInkEffect({ v: 1, kind: 'zoom', item: true })].map(({ near, towards }) => [near, towards]), [[1.8, 'middle']]); // prettier-ignore
  const wrong = [{ kind: 'move' }, { kind: 'on', part: 'p' }, { kind: 'on', near: 2 }, { kind: 'on', order: 'mine' }, { kind: 'zoom', near: 9 }, { kind: 'zoom', edge: 'sharp' }]; // prettier-ignore
  for (const more of wrong) assert.ok(!its(more), JSON.stringify(more));
  assert.ok(!isInkEffect({ v: 1, kind: 'zoom' }), 'ink is not gone closer to');
  assert.ok(!isInkEffect({ v: 1, kind: 'on', item: false }));
});

test('two effects on one photo can share a bar and come apart with their own names', () => {
  const one = (id, kind, name, at_ms) => {
    const made = cue({ kind }, { id, at_ms });
    return { ...made, props_json: { ...made.props_json, fx: { v: 1, id: `f${id}`, name } } };
  };
  const cues = [one('a', 'on', 'wipein', 0), one('b', 'zoom', 'closer', 2000)];
  const [a, b] = effectsIn(cues);
  assert.ok(joinable([a, b], a).includes(b));
  assert.deepEqual(missingIn(a), []);
  assert.ok(joinBars(a, b).update.length > 0);
  const bar = { ...a, cues: [...a.cues, ...b.cues] };
  const names = splitBar(bar).update.map(({ patch }) => patch.props_json.fx.name);
  assert.deepEqual(names, ['wipein', 'closer']);
});

test('a browser that can not mark words wipes their box, and leaves it as it was', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add-timeline');
  await rest();
  await fx.select('diary');
  assert.equal(fx.byKey('tl-fx-wipein'), undefined, 'it is not a photo');
  await fx.press('tl-fx-words');
  await rest();
  const tl = fx.ws.inner().timeline;
  const masks = () => fx.all().filter((el) => el.style?.maskImage).length;
  tl.jump(600);
  assert.equal(masks(), 1);
  tl.jump(1800);
  assert.equal(masks(), 0);
  tl.jump(600);
  await fx.press('tl-close');
  await rest();
  assert.equal(masks(), 0);
});

/** A page that can mark words. The words of its one item are a title, which can always be typed in, a level and a text. */
function pageWithWords(title, text = '') {
  const doc = makeFakeDoc();
  const [root, el, name, level, body] = ['div', 'div', 'span', 'span', 'p'].map((tag) => doc.createElement(tag));
  el.dataset.nodeId = 'x';
  name.setAttribute('contenteditable', 'plaintext-only');
  level.className = 'tk-altitude-pill';
  Object.assign(name, { textContent: title });
  Object.assign(level, { textContent: 'L2 Area' });
  Object.assign(body, { textContent: text });
  el.append(name, level, body);
  root.append(el);
  class Highlight {
    constructor(...ranges) {
      this.words = ranges.map((one) => one.startContainer.data.slice(one.startOffset, one.endOffset));
    }
  }
  const StaticRange = class {
    constructor(at) {
      Object.assign(this, at);
    }
  };
  Object.assign(doc.defaultView, {
    CSS: { highlights: new Map() },
    NodeFilter: { SHOW_TEXT: 4 },
    Highlight,
    StaticRange,
  });
  doc.createTreeWalker = () => {
    const nodes = [name, level, body].map((one) => ({ data: one.textContent, parentElement: one }));
    return { nextNode: () => nodes.shift() ?? null };
  };
  const { highlights } = doc.defaultView.CSS;
  const marked = () => Object.fromEntries([...highlights].map(([key, { words }]) => [key, words.join(' ')]));
  return { root, el, name, marked };
}

test('words come and get a colour one by one, also those of a title, and the box comes with the first', () => {
  const { root, el, name, marked } = pageWithWords('Old gate', 'by the pond');
  const state = {};
  const show = (ink, ms, more) =>
    showItems(root, state, { runs: [{ cues: [cue({ edge: 'sharp', pace: 'steady', ...ink })], ms }], ...more });
  show({ kind: 'on' }, 500);
  assert.match(el.style.maskImage, /^linear/, 'nothing is there before the first word');
  show({ kind: 'on' }, 1500);
  assert.deepEqual([el.style.maskImage, marked()], ['', { 'tk-tl-w0': 'by the pond' }]);
  show({ kind: 'on' }, 500, { faintId: 'x' });
  assert.deepEqual([el.style.maskImage, marked()], ['', { 'tk-tl-w2': 'Old gate by the pond' }], 'faint only once');
  show({ kind: 'style', color: 'pink' }, 1450);
  assert.deepEqual(marked(), { 'tk-tl-pink': 'Old gate' });
  name.textContent = 'A new gate';
  show({ kind: 'style', color: 'pink' }, 3000);
  assert.deepEqual(marked(), { 'tk-tl-pink': 'A new gate by the pond' });
  showItems(root, state, {});
  assert.deepEqual(marked(), {});
});

test('a photo goes closer on the page, and the ink on it has none of that', () => {
  const doc = makeFakeDoc();
  const [root, el, img] = ['div', 'div', 'img'].map((tag) => doc.createElement(tag));
  el.dataset.nodeId = 'x';
  el.append(img);
  root.append(el);
  const line = doc.createElement('polyline');
  Object.assign(line.dataset, { drawing: 'd', line: 'l' });
  line.setAttribute('points', '0,0 10,0');
  el.append(line);
  const state = {};
  const cues = [cue({ kind: 'zoom', near: 2 }), cue({ kind: 'off' }, { id: 'b' })];
  showItems(root, state, { runs: [{ cues, ms: 2000 }] });
  assert.match(img.style.transform, /scale\(2\)/);
  assert.equal(showInk(root, {}, { cues, ms: 2000 }).size, 0);
  showItems(root, state, {});
  assert.equal(img.style.transform, '');
});

test('a box with items in it is wiped as a whole', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const [el] = fx.all().filter((one) => one.dataset?.nodeId === 'diary');
  const kinds = [kindOfItem(el.parentElement, 'diary')];
  const inside = el.ownerDocument.createElement('div');
  inside.dataset.nodeId = 'inside';
  el.append(inside);
  kinds.push(kindOfItem(el.parentElement, 'diary'), kindOfItem(el.parentElement, 'nowhere'));
  assert.deepEqual(kinds, ['words', 'box', null]);
  el.append(el.ownerDocument.createElement('video'));
  assert.equal(kindOfItem(el.parentElement, 'diary'), 'video');
});

test('a colour of the page is kept with a sketch, also a mixed one', () => {
  assert.equal(hexOf('rgb(29, 78, 216)'), '#1d4ed8');
  assert.equal(hexOf('rgba(255, 0, 10, 0.5)'), '#ff000a');
  assert.equal(hexOf('color(srgb 1 0.5 0)'), '#ff8000');
  assert.equal(hexOf('none'), '#1d4ed8');
});

test('a picture that is flipped both ways is so on both sides, also when the browser says it with one number', () => {
  const of = (scale) => flippedOf({ ownerDocument: { defaultView: { getComputedStyle: () => ({ scale }) } } });
  assert.deepEqual(['none', '-1 1', '1 -1', '-1'].map(of), [[false, false], [true, false], [false, true], [true, true]]); // prettier-ignore
});
