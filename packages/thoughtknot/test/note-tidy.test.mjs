// Requirements: container_layouts
// The Tidy panel in the full view of a drawing (#3400).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
/** In the test's document every element is at 10, 20 and is 100 wide. */
const wavy = (y, by = 2) => ({
  path_json: Array.from({ length: 21 }, (_, i) => [i / 20, (y + (i % 2 ? by : 0)) / 50]),
  ...{ color: '#111111', width: y + 2, ref_w: 100, ref_h: 50 },
});

async function open(t, strokes = [wavy(2), wavy(8)]) {
  const fx = await openRealScreen(t, 'jobs');
  const body = { target_id: 'gate', anchor_space: 'element', strokes, kept: { as: 'card', w: 100 } };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const at = { clientX: 40, clientY: 23, pointerType: 'mouse', pointerId: 1, button: 0 };
  fx.all()
    .find((el) => el.classList.contains('tk-stage2-body'))
    .dispatch('click', at);
  await rest();
  await fx.press('ink-tidy');
  await rest();
  const lines = async () => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`)).ink_strokes;
  const ys = async () =>
    (await lines()).map((one) => JSON.parse(one.path_json).map(([, y]) => Math.round(y * 500) / 10));
  const wobble = async () => (await ys()).map((all) => Math.max(...all) - Math.min(...all));
  const press = async (key) => (await fx.press(key), rest());
  return Object.assign(fx, { ink, lines, ys, wobble, tap: press, full: () => fx.ws.inner().local.ink.full });
}

test('an option shows at once, is saved once with Keep, and Undo takes it back', async (t) => {
  const fx = await open(t);
  await fx.tap('neat-straighten');
  assert.deepEqual(await fx.wobble(), [2, 2], 'nothing is saved yet');
  const slide = fx.byKey('neat-amount');
  assert.equal(slide.value, '90');
  slide.value = '100';
  slide.oninput();
  slide.onchange();
  await fx.tap('neat-keep');
  assert.deepEqual(await fx.wobble(), [0, 0]);
  assert.deepEqual(
    (await fx.lines()).map((one) => one.rev),
    [2, 2],
  );
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(await fx.wobble(), [2, 2]);
});

test('one option after another, then My drawing brings the first one back', async (t) => {
  const fx = await open(t);
  const was = await fx.ys();
  await fx.tap('neat-straighten');
  await fx.tap('neat-evenPen');
  assert.ok(
    (await fx.wobble()).every((n) => n < 1),
    'the first is saved when the next one starts',
  );
  await fx.tap('neat-keep');
  const [a, b] = await fx.lines();
  assert.equal(a.width, b.width);
  await fx.tap('neat-back');
  assert.deepEqual(await fx.ys(), was);
  assert.deepEqual(
    (await fx.lines()).map((one) => Math.round(one.width)),
    [4, 10],
  );
  assert.equal(fx.byKey('neat-back'), undefined, 'there is nothing to go back to now');
});

test('Compare draws the first drawing over it, and closing the panel saves what was tried', async (t) => {
  const fx = await open(t);
  await fx.tap('neat-straighten');
  await fx.tap('neat-compare');
  const ghosts = () => fx.all().filter((el) => el.classList.contains('tk-ink-ghost')).length;
  assert.equal(ghosts(), 2);
  await fx.tap('neat-close');
  assert.equal(ghosts(), 0);
  assert.ok((await fx.wobble()).every((n) => n < 1));
  assert.ok(fx.full(), 'the full view stays');
});

test('what can only be done to several lines is off for one, and an option that changes nothing says so', async (t) => {
  const fx = await open(t, [wavy(2, 0)]);
  assert.deepEqual([fx.byKey('neat-lineUp').disabled, fx.byKey('neat-smooth').disabled], [true, false]);
  await fx.tap('neat-straighten');
  assert.match(fx.said(), /nothing to change/);
  assert.equal(fx.byKey('neat-keep'), undefined);
  assert.equal((await fx.lines())[0].rev, 1);
});

test('what is kept is by the size that the note has now, and a move with the arrow keys is a step of its own', async (t) => {
  const fx = await open(t);
  const { frame } = fx.full();
  Object.assign(frame, { offsetWidth: 80, offsetHeight: 60 });
  frame.getBoundingClientRect = () => ({ left: 10, top: 20, right: 90, bottom: 80, width: 80, height: 60 });
  fx.full().refresh();
  await fx.tap('neat-straighten');
  fx.full().paper.focus();
  await fx.pressKey('ArrowRight', { ctrlKey: false });
  await rest();
  const at = `${HERE}/view-overrides?owner_id=app:drawing&target_container_id=${fx.ink.id}`;
  const [row] = (await fx.api(at)).view_overrides;
  const { first, tidied } = JSON.parse(row.deltas_json);
  const ends = ({ points }) => [points[0][0], points.at(-1)[0]].map(Math.round);
  assert.deepEqual(ends(first), ends(tidied));
  assert.deepEqual([(await fx.lines())[0].ref_w, (await fx.lines())[0].rev], [80, 2], 'the move is not saved with it');
  assert.equal(fx.full().isMoved, true);
});

test('My drawing right after Keep waits for that to be saved', async (t) => {
  const fx = await open(t);
  const was = await fx.ys();
  await fx.tap('neat-straighten');
  const [keep, back] = [fx.byKey('neat-keep'), fx.byKey('neat-back')];
  keep.onclick();
  back.onclick();
  await rest(200);
  assert.deepEqual(await fx.ys(), was);
  assert.doesNotMatch(fx.said(), /changed since/);
});

test('the panel goes when the full view closes, and My drawing says when it could not be read', async (t) => {
  const fx = await open(t);
  await fx.tap('neat-straighten');
  await fx.tap('neat-keep');
  const { ctx } = fx.full();
  const { api } = ctx;
  ctx.api = (at, ...more) => (at.includes('/view-overrides') ? Promise.reject(new Error('gone')) : api(at, ...more));
  await fx.tap('neat-back');
  assert.match(fx.said(), /could not be read/);
  assert.ok(fx.byKey('neat-back'), 'it can be tried again');
  ctx.api = api;
  await fx.tap('neat-back');
  assert.deepEqual(await fx.wobble(), [2, 2]);
  fx.full().close();
  assert.equal(ctx.screen.panels.current(), null);
});

test('a first version of a line that an older app rubbed a part out of is not offered', async (t) => {
  const fx = await open(t);
  await fx.tap('neat-straighten');
  await fx.tap('neat-keep');
  const [{ stroke_id: id, rev }] = await fx.lines();
  const patch = { path_json: '[[0,0.04],[0.5,0.04],[0.6,0.05]]' };
  await fx.api(`${HERE}/ink-strokes/${id}`, { method: 'PATCH', body: { expected_rev: rev, patch } });
  await fx.ws.load();
  await rest();
  await fx.tap('neat-back');
  const [cut, whole] = (await fx.lines()).map((one) => JSON.parse(one.path_json).length);
  assert.deepEqual([cut, whole], [3, 21]);
  assert.equal((await fx.wobble())[1], 2, 'the other line does come back');
});

test('a fill in a shape that is almost closed offers Join up, and one that is far from closed does not', async (t) => {
  const arc = (part) => ({
    ...wavy(2),
    path_json: Array.from({ length: 41 }, (_, i) => (i / 40) * part * 2 * Math.PI - Math.PI / 2).map((a) => [0.3 + 0.2 * Math.cos(a), 0.46 + 0.4 * Math.sin(a)]), // prettier-ignore
    pen: { fill: 'sky' },
  });
  const fx = await open(t, [arc(0.86)]);
  await fx.tap('full-style');
  await fx.tap('pen-join');
  assert.equal(fx.byKey('neat-join').getAttribute('aria-checked') ?? fx.byKey('neat-join').getAttribute('aria-pressed'), 'true'); // prettier-ignore
  await fx.tap('neat-keep');
  const [line] = await fx.lines();
  const path = JSON.parse(line.path_json);
  assert.ok(Math.hypot((path[0][0] - path.at(-1)[0]) * 100, (path[0][1] - path.at(-1)[1]) * 50) < 1);
  await fx.tap('full-style');
  assert.equal(fx.byKey('pen-join'), undefined, 'it is closed now');

  const half = await open(t, [arc(0.5)]);
  await half.tap('full-style');
  assert.deepEqual([Boolean(half.byKey('pen-fill-sky')), half.byKey('pen-join')], [true, undefined]);

  // Another line that is open stays as it is, and with two that could be closed it is not clear which one is meant.
  const { pen: _pen, ...bare } = arc(0.8);
  const two = await open(t, [arc(0.86), bare]);
  const [, was] = await two.ys();
  await two.tap('full-style');
  await two.tap('pen-join');
  assert.equal(two.full().picks.length, 1);
  await two.tap('neat-keep');
  assert.deepEqual((await two.ys())[1], was);
  const both = await open(t, [arc(0.86), arc(0.8)]);
  await both.tap('full-style');
  assert.equal(both.byKey('pen-join'), undefined);
});
