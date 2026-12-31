// Requirements: container_layouts, storage_contract
// The pen of a line: kept with its drawing, chosen on the note screen, and changed afterwards (#3337, #3495).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderInkOverlay } from '../web/ink-anywhere.js';
import { givePens, penOf, withPens } from '../web/ink-pens.js';
import { colourOf } from '../web/ink-style.js';
import { commonLook, isFaint } from '../web/note-pens.js';
import { createPens } from '../web/pen-list.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const CHALK = { tone: 'ink', grain: 'chalk' };
const rest = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const line = (y, more = {}) => ({
  ...{ path_json: [0, 0.25, 0.5, 0.75, 1].map((x) => [x, y]), color: '#111111', width: 2, ref_w: 100, ref_h: 50 },
  ...more,
});

async function open(t, strokes, options) {
  const fx = await openRealScreen(t, 'jobs', options);
  const post = (at, body, more = '') => fx.api(`${HERE}${at}?by=a-device${more}`, { method: 'POST', body });
  const draw = (all, more = {}) =>
    post('/ink/annotate', {
      ...{ target_id: 'gate', anchor_space: 'element', strokes: all, kept: { as: 'card', w: 100 }, ...more },
    });
  const drawing = (await draw(strokes)).ink_node.id;
  await fx.ws.load();
  const props = () => JSON.parse(fx.repo.getNode(drawing).properties_json || '{}');
  const lines = async () => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${drawing}`)).ink_strokes;
  const pens = async () => (await lines()).map((one) => penOf(props(), one.stroke_id));
  const change = async (which, how) => {
    const { stroke_id: id, rev } = (await lines())[which];
    return post('/ink/change', { drawing, lines: [{ id, rev, ...how }] });
  };
  const undo = async () => {
    const { undo: step } = await fx.api(`${HERE}/steps?by=a-device`);
    await post('/steps/undo', { step: step.step });
    return step.label;
  };
  const pick = async (y = 22) => {
    const at = { clientX: 40, clientY: y, pointerType: 'mouse', pointerId: 1, button: 0 };
    fx.all()
      .find((el) => el.classList.contains('tk-stage2-body'))
      .dispatch('click', at);
    await rest();
  };
  return Object.assign(fx, { post, draw, drawing, props, lines, pens, change, undo, pick });
}

test('a line keeps the pen it was drawn with, and one from before has none', async (t) => {
  const fx = await open(t, [line(0), line(0.5, { pen: CHALK })]);
  assert.deepEqual(await fx.pens(), [{}, CHALK]);
  await fx.draw([line(0.8), line(0.9, { pen: CHALK })], { ink_node_id: fx.drawing });
  assert.deepEqual(await fx.pens(), [{}, CHALK, {}, CHALK]);
  const plain = await open(t, [line(0)]);
  const { pen, pens } = plain.props();
  assert.deepEqual([pen, pens], [undefined, undefined]);
});

test('another pen is one step with its own name, and changes neither the points nor the ids', async (t) => {
  const fx = await open(t, [line(0), line(0.5, { pen: CHALK })]);
  const shape = async () => (await fx.lines()).map((one) => [one.stroke_id, one.path_json]);
  const was = await shape();
  await fx.change(0, { pen: { tip: 'brush' } });
  assert.deepEqual([await fx.pens(), await shape()], [[{ tip: 'brush' }, CHALK], was]);
  assert.match(await fx.undo(), /^Changed a drawing on/);
  assert.deepEqual(await fx.pens(), [{}, CHALK]);
});

test('parts of a line keep its pen, one part can get another, and Undo gives all of it back', async (t) => {
  const fx = await open(t, [line(0, { pen: CHALK }), line(0.5), line(0.6)]);
  const parts = [[[0, 0], [0.25, 0]], [[0.75, 0], [1, 0]]]; // prettier-ignore
  await fx.change(0, { parts });
  assert.deepEqual(await fx.pens(), [CHALK, CHALK, {}, {}]);
  await fx.change(1, { pen: null });
  assert.deepEqual(await fx.pens(), [CHALK, {}, {}, {}], 'only that part');
  await fx.change(0, { parts: [] });
  assert.deepEqual(await fx.pens(), [{}, {}, {}]);
  assert.match(await fx.undo(), /Rubbed out/);
  await fx.undo();
  assert.match(await fx.undo(), /Rubbed out/);
  assert.deepEqual(await fx.pens(), [CHALK, {}, {}]);
});

test('a pen that the app does not have is refused, and nothing is stored', async (t) => {
  const fx = await open(t, [line(0)]);
  for (const pen of [{ grain: 'glitter' }, { strength: 9 }, { tone: 'url(x)' }, { more: 1 }, 'chalk', []]) {
    await assert.rejects(fx.change(0, { pen }), /pen must say/);
    await assert.rejects(fx.draw([line(0.3, { pen })]), /pen must say/);
  }
  assert.deepEqual([(await fx.lines()).length, (await fx.lines())[0].rev], [1, 1]);
});

test('what most lines have is stored once, and what can’t be read is the plain pen', () => {
  const stored = withPens({ kept: 1 }, ['a', 'b', 'c'], { a: CHALK, b: CHALK, c: { dash: 'dot' } });
  assert.deepEqual(stored, { kept: 1, pen: CHALK, pens: { c: { dash: 'dot' } } });
  assert.deepEqual(withPens(stored, ['a', 'b', 'c'], { a: null, b: {}, c: null }), { kept: 1 });
  const nodes = [{ id: 'd', kind: 'ink', properties_json: '{"pen":{"grain":"glitter","tip":"flat"}}' }];
  assert.deepEqual(givePens([{ stroke_id: 'a', ink_node_id: 'd' }], nodes)[0].pen, { tip: 'flat' });
});

test('own pens are kept on the device, and trying something out changes none of them', () => {
  const held = new Map();
  const storage = { getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, value) };
  const pens = createPens(storage);
  pens.use('chalk');
  pens.change({ width: 20, pen: { tone: 'pink' } });
  assert.deepEqual([pens.isChanged(), pens.now().width, pens.current().width], [true, 20, 8]);
  pens.add();
  pens.rename('  Board  ');
  const again = createPens(storage);
  assert.deepEqual([again.current().name, again.now().pen], ['Board', { tone: 'pink', grain: 'chalk' }]);
  assert.equal(again.all().find((one) => one.id === 'chalk').width, 8);
  again.remove();
  assert.equal(again.current().id, 'chalk');
  held.set('tk-pens', '{"list":[{"id":"x","color":"red","width":3}]}');
  assert.equal(createPens(storage).all().length, 6, 'one that makes no sense is left out');
  assert.equal(createPens({ getItem: () => JSON.parse('{') }).all().length, 6);
});

test('a colour of the theme is a name, never what was stored, and a faint one is said', () => {
  assert.deepEqual([colourOf({ tone: 'pink' }, '#111111'), colourOf({}, '#111111')], ['var(--look-pink)', '#111111']);
  assert.deepEqual([isFaint('#facc15', 'rgb(255, 255, 255)'), isFaint('#111111', 'rgb(255, 255, 255)')], [true, false]);
  assert.equal(isFaint('#facc15', 'rgba(0, 0, 0, 0)'), false, 'what is behind it is not known');
  const two = commonLook([
    { color: '#111111', width: 2, pen: CHALK },
    { color: '#111111', width: 3, pen: { grain: 'chalk' } },
  ]);
  assert.deepEqual([two.color, two.width, two.pen.tone, two.pen.grain], ['#111111', null, null, 'chalk']);
});

test('Style changes a selected drawing, setting by setting, and stays open', async (t) => {
  const fx = await open(t, [line(0), line(0.02, { pen: { tone: 'blue' } })]);
  await fx.pick();
  await fx.press('ink-style');
  await fx.press('pen-grain-chalk');
  await rest();
  assert.deepEqual(await fx.pens(), [{ grain: 'chalk' }, { tone: 'blue', grain: 'chalk' }]);
  await fx.press('pen-tone-green');
  await rest();
  assert.deepEqual(
    await fx.pens(),
    [CHALK, CHALK].map((one) => ({ ...one, tone: 'green' })),
  );
  assert.equal(fx.byKey('pen-tone-green').getAttribute('aria-pressed'), 'true');
  await fx.press('ink-like-dashed');
  await rest();
  assert.deepEqual(
    await fx.pens(),
    [1, 2].map(() => ({ tone: 'blue', dash: 'dash' })),
  );
});

test('the pens show while the user draws, a number chooses one, and a change of it waits for Save', async (t) => {
  const fx = await open(t, [line(0)]);
  const bar = () => fx.all().find((el) => el.classList.contains('tk-pen-bar'));
  assert.equal(bar().hidden, true);
  await fx.press('pen');
  assert.equal(bar().hidden, false);
  await fx.pressKey('3', { ctrlKey: false });
  assert.equal(fx.byKey('pen-use-chalk').getAttribute('aria-pressed'), 'true');
  await fx.press('pen-look');
  await fx.press('pen-end-both');
  assert.ok(fx.byKey('pen-save'), 'the change is not kept by itself');
  await fx.press('pen');
  assert.equal(bar().hidden, true);
});

test('the colour dots change a line with a colour of the theme too, here and in the full view', async (t) => {
  const fx = await open(t, [line(0, { pen: CHALK }), line(0.02, { pen: CHALK })]);
  const looks = async () => (await fx.lines()).map((one) => one.color);
  await fx.pick();
  await fx.press('ink-pink');
  await rest();
  assert.deepEqual([await looks(), await fx.pens()], [['#ec4899', '#ec4899'], [1, 2].map(() => ({ grain: 'chalk' }))]);
  await fx.undo();
  await fx.ws.load();
  await fx.press('ink-full');
  await rest();
  await fx.press('full-blue');
  await rest();
  assert.deepEqual([await looks(), await fx.pens()], [['#3b82f6', '#3b82f6'], [1, 2].map(() => ({ grain: 'chalk' }))]);
});

test('Tab goes from the full view to the Style panel that is open over it, and stays there', async (t) => {
  const fx = await open(t, [line(0)]);
  await fx.pick();
  await fx.press('ink-full');
  await rest();
  await fx.press('full-style');
  const inside = fx.byKey('pen-tone-green');
  for (const el of fx.all()) el.getClientRects = () => [1];
  inside.focus();
  await fx.pressKey('Tab', { ctrlKey: false });
  assert.ok(fx.doc.activeElement === inside, 'the browser takes it to the next one');
});

test('only Stop selects what was drawn last. A search that ends the drawing keeps the keys', async (t) => {
  for (const [end, picked] of [
    ['pen', true],
    ['search', false],
  ]) {
    // prettier-ignore
    const fx = await open(t, [line(0)]);
    await fx.press('pen');
    fx.ws.inner().local.ink.newest = Promise.resolve(fx.drawing);
    await fx.press(end);
    await rest(150);
    assert.equal(Boolean(fx.byKey('ink-delete')), picked, end);
  }
});

test('As I draw starts on Free, is kept with the pen, and changes the line that is stored', async (t) => {
  const fx = await open(t, [line(0)]);
  await fx.press('pen');
  await fx.press('pen-look');
  assert.equal(fx.byKey('pen-way-free').getAttribute('aria-pressed'), 'true');
  await fx.press('pen-way-straight');
  const { inkController: pen, local } = fx.ws.inner();
  const gate = fx.all().find((el) => el.dataset.nodeId === 'gate');
  const drawn = [[20, 25], [40, 45], [60, 22], [100, 26]]; // prettier-ignore
  pen.beginStroke({ targetEl: gate, fallbackContainerId: 'jobs', openSpace: 'container', x: 20, y: 25 });
  for (const at of drawn.slice(1)) pen.appendPoint(...at);
  const { strokes } = pen.endStroke();
  await local.ink.newest;
  const heights = (path) => new Set(path.map(([, y]) => y)).size;
  assert.deepEqual([heights(strokes[0].path_json), heights(strokes[0].first_path)], [1, 4]);
  assert.equal(createPens({ getItem: () => '{"list":[{"id":"a","color":"#111111","width":3,"way":"odd"}]}' }).now().way, 'free'); // prettier-ignore
});

test('two devices that each change another setting both count, and a line that comes back has its own pen', async (t) => {
  const fx = await open(t, [line(0, { pen: CHALK }), line(0.5, { pen: CHALK }), line(0.6)]);
  const [{ stroke_id: id, rev }] = await fx.lines();
  for (const pen of [{ tip: 'brush' }, { dash: 'dash' }]) {
    await fx.post('/ink/change', { drawing: fx.drawing, lines: [{ id, rev, pen }] });
  }
  assert.deepEqual((await fx.pens())[0], { ...CHALK, tip: 'brush', dash: 'dash' });
  const other = await open(t, [line(0, { pen: CHALK }), line(0.5, { pen: CHALK }), line(0.6)]);
  const [{ stroke_id: gone }] = await other.lines();
  await other.change(0, { parts: [] });
  await other.change(0, { pen: null });
  assert.deepEqual(penOf(other.props(), gone), CHALK);
  assert.deepEqual(await other.pens(), [{}, {}]);
});

test('over a whole page the look waits for a size, and is drawn again after another one', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const { ui, ...ctx } = fx.ws.inner();
  const svg = fx.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = [[0.1, 0.1], [0.5, 0.4], [0.9, 0.1]]; // prettier-ignore
  const stroke = { path_json: path, color: '#111111', width: 4, pen: { grain: 'chalk' } };
  const looks = (width, height) => {
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height });
    renderInkOverlay({ doc: fx.doc, svgEl: svg, visibleStrokes: [{ stroke }] });
    return svg.querySelectorAll('.tk-ink-look').length;
  };
  assert.deepEqual([looks(0, 0), looks(400, 300)], [0, 1]);
  let drawn = 0;
  const inner = fx.ws.inner();
  Object.assign(inner, { renderStage: () => (drawn += 1) });
  const was = ui.inkSvg;
  ui.inkSvg = fx.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ctx.lookAgain();
  ui.inkSvg = svg;
  ctx.lookAgain();
  ctx.lookAgain();
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.equal(drawn, 1, 'once, when the size rests, and never without a look');
  ui.inkSvg = was;
});

test('a fill is a part of the pen: it is kept, says when it can’t show, and one step takes it back', async (t) => {
  const ring = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.1, 0.12]]; // prettier-ignore
  const fx = await open(t, [line(0)]);
  await fx.pick();
  await fx.press('ink-style');
  assert.ok(!fx.byKey('pen-rim-hidden'), 'the outline is only for a fill');
  await fx.press('pen-fill-sky');
  await rest();
  assert.deepEqual(await fx.pens(), [{ fill: 'sky' }]);
  const says = () => fx.all().some((el) => /only in a closed shape/.test(el._text ?? ''));
  assert.ok(says());
  await fx.press('pen-rim-hidden');
  await rest();
  assert.deepEqual(await fx.pens(), [{ fill: 'sky', rim: 'hidden' }]);
  await fx.press('pen-fill-none');
  await rest();
  assert.deepEqual([await fx.pens(), says()], [[{ rim: 'hidden' }], false]);
  const closed = await open(t, [{ ...line(0, { pen: { fill: 'rose' } }), path_json: ring }]);
  await closed.pick();
  await closed.press('ink-style');
  assert.ok(!closed.all().some((el) => /only in a closed shape/.test(el._text ?? '')));
  assert.equal(closed.all().filter((el) => el.classList.contains('tk-ink-fill')).length > 0, true);
});
