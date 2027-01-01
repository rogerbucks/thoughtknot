// Requirements: container_layouts
// Effects on ink, shown on a note and changed in the timeline (#3402).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readInkEffect, takesIn } from '../web/ink-effect.js';
import { showAsKept } from '../web/ink-line.js';
import { drawingOf, pieceOf, sharpStretches } from '../web/note-ink-effects.js';
import { draggedTo } from '../web/note-ink-move-box.js';
import { nameOfEffect } from '../web/note-timeline-fx.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const LINE = { color: '#ff0000', width: 2, coord_unit: 'norm', ref_w: 100, ref_h: 50 };

/** A note with two lines on one of its items, and a timeline that is open. */
async function open(t, more) {
  const fx = await openRealScreen(t, 'garden', more);
  const strokes = [0.2, 0.6].map((y) => ({ ...LINE, path_json: [[0, y], [0.5, y], [1, y]] })); // prettier-ignore
  const body = { target_id: 'diary', anchor_space: 'element', strokes, kept: { as: 'card', w: 100 } };
  await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  await fx.press('add-timeline');
  await rest(60);
  const tl = fx.ws.inner().timeline;
  const lines = () => fx.all().filter((el) => el.dataset.drawing && el.getAttribute('points'));
  const copies = () => fx.all().filter((el) => el.classList.contains('is-tl-part'));
  const hidden = () => lines().map((line) => line.classList.contains('is-tl-undrawn'));
  const cues = async () => (await fx.api(`${HERE}/timeline-cues?limit=5000`)).cues;
  return Object.assign(fx, { tl, lines, copies, hidden, cues });
}

test('an effect is added with a press, plays on the lines, and leaves them as they were', async (t) => {
  const fx = await open(t);
  const before = fx.lines().map((line) => line.getAttribute('points'));
  assert.equal(before.length, 2);
  await fx.select('diary');
  await fx.press('tl-fx-draw');
  await rest(60);
  const [cue] = await fx.cues();
  assert.deepEqual([cue.duration_ms, JSON.parse(cue.props_json).ink], [1000, { v: 1, kind: 'on' }]);
  fx.tl.jump(250);
  assert.deepEqual([fx.hidden(), fx.copies().length], [[true, true], 1]);
  fx.tl.jump(750);
  assert.deepEqual([fx.hidden(), fx.copies().length], [[false, true], 1]);
  fx.tl.jump(1000);
  assert.deepEqual([fx.hidden(), fx.copies().length], [[false, false], 0]);
  fx.tl.jump(250);
  await fx.press('tl-close');
  await rest();
  assert.deepEqual([fx.hidden(), fx.copies().length], [[false, false], 0]);
  assert.deepEqual(fx.lines().map((line) => line.getAttribute('points')), before); // prettier-ignore
});

test('a fill is as faint as its line where that is restyled', async (t) => {
  const fx = await open(t);
  const ring = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9], [0.1, 0.12]]; // prettier-ignore
  const strokes = [{ ...LINE, pen: { fill: 'sky' }, path_json: ring }];
  const body = { target_id: 'diary', anchor_space: 'element', strokes, kept: { as: 'card', w: 100 } };
  await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('tl-fx-draw');
  await rest(60);
  const ink = { v: 1, kind: 'style', strength: 0.5 };
  fx.db.db.prepare("UPDATE timeline_cues SET props_json = json_set(props_json, '$.ink', json(?))").run(JSON.stringify(ink)); // prettier-ignore
  await fx.ws.load();
  await rest(60);
  fx.tl.jump(5000);
  const fills = fx.copies().concat(fx.all().filter((el) => el.classList.contains('is-ink-effect')));
  const fill = fills.flatMap((el) => [...el.children]).find((el) => el.classList.contains('tk-ink-fill'));
  assert.equal(fill?.getAttribute('opacity') ?? fill?.getAttribute('fill-opacity'), '0.5');
});

test('its settings are saved one at a time, and one from a newer version is left alone', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('tl-fx-restyle');
  await rest(60);
  await fx.press(fx.all().find((el) => el.dataset.k?.startsWith('tl-chip-')).dataset.k);
  const pick = async (key, value) => {
    const list = fx.byKey(`tl-ink-${key}`);
    list.value = value;
    list.onchange();
    await rest(60);
  };
  await pick('width', '3');
  await pick('color', 'blue');
  await fx.press('tl-ink-back');
  await rest(60);
  const ink = async () => JSON.parse((await fx.cues())[0].props_json).ink;
  assert.deepEqual(await ink(), { v: 1, kind: 'style', color: 'blue', width: 3, back: true });
  assert.equal(fx.byKey('tl-ink-from'), undefined, 'an even edge starts nowhere');
  assert.equal(fx.byKey('tl-ink-pause'), undefined, 'and has nothing to pause between');
  await pick('edge', 'faded');
  assert.ok(fx.byKey('tl-ink-from'));
  await fx.pressKey('z');
  await rest(60);
  assert.equal((await ink()).edge, undefined);
});

test('one that can’t be read in full does nothing and says so', () => {
  assert.equal(readInkEffect({ v: 1, kind: 'on', bar: 'b' }), null);
  for (const part of ['', 5, null]) assert.equal(readInkEffect({ v: 1, kind: 'on', part }), null);
  assert.equal(readInkEffect({ v: 2, kind: 'on' }), null);
  assert.deepEqual(
    [readInkEffect({ v: 1, kind: 'off' }).from, readInkEffect({ v: 1, kind: 'off', back: true }).isBack],
    ['end', true],
  );
  const props = { ink: { v: 1, kind: 'on', repeat: 3, back: true } };
  assert.deepEqual([takesIn({ duration_ms: 500 }, props), takesIn({ duration_ms: 500 }, {})], [3000, 500]);
  assert.match(nameOfEffect({ name: 'later', cues: [{ props: { ink: { v: 2, kind: 'melt' } } }] }), /newer version/);
});

test('a piece of a line is cut at its length, and a dot stays whole', () => {
  const text = '0,0 10,0 10,10';
  assert.equal(pieceOf(text, 0, 1), text);
  assert.equal(pieceOf(text, 0.25, 0.75), '5,0 10,0 10,5');
  assert.equal(pieceOf(text, 0.6, 0.7), '10,2 10,4');
  assert.equal(pieceOf('3,3 3,3', 0, 0.1), '3,3 3,3');
});

test('a hard edge is drawn as a shorter line, and a soft one with a mask', () => {
  const cells = (fn) => Array.from({ length: 60 }, (_, i) => fn(i));
  const near = (list, want) => {
    assert.equal(list.length, want.length);
    for (const [i, [a, b]] of list.entries()) {
      assert.ok(Math.abs(a - want[i][0]) + Math.abs(b - want[i][1]) < 1e-9, `${a} to ${b}`);
    }
  };
  near(sharpStretches(cells((i) => (i < 30 ? 1 : i === 30 ? 0.5 : 0))), [[0, 30.5 / 60]]);
  near(sharpStretches(cells((i) => (i > 30 ? 1 : i === 30 ? 0.5 : 0))), [[30.5 / 60, 1]]);
  near(sharpStretches(cells((i) => (i === 0 ? 0.5 : 0))), [[0, 0.5 / 60]]);
  near(sharpStretches(cells((i) => (i === 0 ? 0.5 : 1))), [[0.5 / 60, 1]]);
  assert.equal(sharpStretches(cells((i) => 1 - i / 60)), null);

  const plain = { color: [0, 0, 0], width: 1, strength: 1, isOwn: true };
  const all = cells(() => 1);
  assert.equal(drawingOf(all, [plain]), null, 'a line that is as always is not copied');
  assert.deepEqual(drawingOf(cells(() => 0), [plain]).pieces, []); // prettier-ignore
  const even = drawingOf(cells(() => 0.5), [{ ...plain, strength: 0.5 }]); // prettier-ignore
  assert.deepEqual([even.pieces.length, even.strength, even.mask], [1, 0.25, null]);
  const soft = drawingOf(cells((i) => 1 - i / 60), [plain]); // prettier-ignore
  assert.ok(soft.pieces.length === 1 && soft.mask.length > 10);
  const wide = drawingOf(all, cells((i) => (i < 20 ? { ...plain, width: 3 } : plain))); // prettier-ignore
  assert.deepEqual(wide.pieces.map(([a, b, look]) => [Math.round(a * 60), Math.round(b * 60), look.width]), [[0, 20, 3], [20, 60, 1]]); // prettier-ignore
});

test('a drawing can be chosen from the list, is offered only what is for ink, and shows faintly where it is hidden', async (t) => {
  const fx = await open(t);
  const list = fx.byKey('tl-pick');
  const drawing = fx.lines()[0].dataset.drawing;
  assert.ok(list.children.some((option) => option.value === drawing));
  list.value = drawing;
  list.onchange();
  await rest(60);
  assert.equal(fx.ws.inner().local.ink.picked, drawing);
  assert.deepEqual([Boolean(fx.byKey('tl-fx-draw')), fx.byKey('tl-fx-appear')], [true, undefined]);
  await fx.press('tl-fx-rub');
  await rest(60);
  assert.equal((await fx.cues())[0].target_node_id, drawing);
  fx.tl.jump(1000);
  const faint = () => fx.lines().map((line) => line.classList.contains('is-tl-faint'));
  assert.deepEqual(
    [faint(), fx.hidden()],
    [
      [true, true],
      [false, false],
    ],
  );
  await fx.pressKey('Escape', { ctrlKey: false });
  await rest();
  assert.deepEqual(
    [faint(), fx.hidden()],
    [
      [false, false],
      [true, true],
    ],
  );
  assert.equal(fx.all().some((el) => /waiting for/.test(el.textContent)), false); // prettier-ignore
  // In Details, its dot chooses the drawing and the change, with its settings.
  const { local } = fx.ws.inner();
  assert.equal(local.ink.picked, null);
  if (!fx.all().some((el) => el.dataset.k?.startsWith('tl-c-'))) await fx.press('tl-details');
  await rest();
  await fx.click(fx.all().find((el) => el.dataset.k?.startsWith('tl-c-')));
  await rest();
  assert.deepEqual([local.ink.picked, local.selectedNodeId ?? null], [drawing, null]);
  assert.ok(fx.byKey('tl-ink-edge'));
});

test('a copy of an effect that goes several times ends at the playhead, and one at the start still shows', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('tl-fx-draw');
  await rest(60);
  const [first] = await fx.cues();
  const props_json = JSON.stringify({ ink: { v: 1, kind: 'on', repeat: 2, back: true } });
  fx.db.db.prepare('UPDATE timeline_cues SET props_json = ? WHERE id = ?').run(props_json, first.id);
  await fx.ws.load();
  await fx.tl.load?.();
  for (const at of [2000, 0]) {
    fx.tl.pick({ kind: 'cue', id: first.id });
    fx.tl.jump(at);
    await fx.press('tl-copy');
    await rest(60);
  }
  const [late, early] = (await fx.cues()).filter((cue) => cue.id !== first.id).sort((a, b) => b.duration_ms - a.duration_ms); // prettier-ignore
  assert.deepEqual([late.at_ms, late.duration_ms], [0, 500]);
  assert.deepEqual([early.at_ms, early.duration_ms], [0, 100]);
});

test('a copy of the page, for paper or for the full view, shows the drawing and not its effect', async (t) => {
  for (const [kind, at] of [
    ['draw', 750],
    ['restyle', 900],
  ]) {
    const fx = await open(t);
    await fx.select('diary');
    await fx.press(`tl-fx-${kind}`);
    await rest(60);
    fx.tl.jump(at);
    const added = () =>
      fx.all().filter((el) => ['is-tl-part', 'is-ink-effect'].some((name) => el.classList.contains(name)));
    assert.ok(added().length > 0, kind);
    showAsKept(fx.ws.inner().ui.stageBody);
    assert.deepEqual([added().length, fx.hidden(), fx.lines().length], [0, [false, false], 2], kind);
  }
});

test('lines that are picked get an effect of their own, in the order they were picked', async (t) => {
  const fx = await open(t);
  const drawing = fx.lines()[0].dataset.drawing;
  fx.byKey('tl-pick').value = drawing;
  fx.byKey('tl-pick').onchange();
  await rest(60);
  const pressed = () => ['all', 1, 2].map((n) => fx.byKey(`tl-line-${n}`).getAttribute('aria-pressed') === 'true');
  assert.deepEqual(pressed(), [true, false, false]);
  await fx.press('tl-line-2');
  assert.deepEqual(pressed(), [false, false, true]);
  const others = () => fx.lines().map((line) => line.classList.contains('is-tl-other'));
  assert.deepEqual(others(), [true, false]);
  await fx.press('tl-fx-draw');
  await rest(60);
  fx.tl.jump(0);
  // Only the second line is hidden, and a drawing that is chosen shows faintly where it is.
  assert.deepEqual(fx.lines().map((line) => line.classList.contains('is-tl-faint')), [false, true]); // prettier-ignore
  await fx.press('tl-line-1');
  fx.tl.jump(3000);
  await fx.press('tl-fx-rub');
  await rest(60);
  const { ink } = fx.ws.inner().local;
  assert.equal(ink.picked, drawing);
  const parts = [...fx.tl.data.parts.values()].map((one) => one.lines.map((id) => fx.lines().findIndex((line) => line.dataset.line === id))); // prettier-ignore
  assert.deepEqual(parts, [[1], [1, 0]]);
  const chips = () => fx.all().filter((el) => el.dataset.k?.startsWith('tl-chip-'));
  assert.deepEqual(chips().map((el) => /, (.*) at/.exec(el.getAttribute('aria-label'))[1]).sort(), ['1 line', '2 lines']); // prettier-ignore
  // The same lines in the same order are one part, however many effects it has.
  await fx.press('tl-fx-restyle');
  await rest(60);
  assert.equal(fx.tl.data.parts.size, 2);
  await fx.press('tl-line-all');
  assert.deepEqual(
    [pressed(), others()],
    [
      [true, false, false],
      [false, false],
    ],
  );
  const rub = chips().find((el) => /Rub out/.test(el.getAttribute('aria-label')));
  await fx.press(rub.dataset.k);
  assert.deepEqual(pressed(), [false, true, true], 'its lines are picked with it');
  const order = fx.byKey('tl-ink-order');
  assert.ok(order.children.some((one) => one.value === 'mine'));
  order.value = 'mine';
  order.onchange();
  await rest(60);
  const cue = (await fx.cues()).find((one) => /"off"/.test(one.props_json));
  assert.equal(JSON.parse(cue.props_json).ink.order, 'mine');
  fx.tl.jump(cue.at_ms + cue.duration_ms * 0.5);
  const hidden = fx.lines().map((line) => JSON.parse(fx.tl.ink.shown.get(line).key)?.pieces.length === 0);
  assert.deepEqual(hidden, [false, true], 'the one that was picked first goes first');
});

test('a drawing is in the list to pick from only where the user’s own tools can be used', async (t) => {
  const fx = await open(t);
  const names = () => fx.byKey('tl-pick').children.map((el) => el.value);
  const ctx = fx.ws.inner();
  const [ink] = new Set(fx.lines().map((el) => el.dataset.drawing));
  const again = async () => {
    await fx.press('tl-close');
    await rest(60);
    await fx.press('tl-open');
    await rest(60);
  };
  await again();
  assert.ok(names().includes(ink));
  ctx.userApi = () => null;
  await again();
  assert.deepEqual([names().includes(ink), names().includes('diary')], [false, true]);
});

test('a Move goes on the lines, ready-made ones have parts to change, and the box where it goes has keys', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('tl-fx-move');
  await rest(60);
  fx.tl.halt();
  const inkOf = (cue) => JSON.parse(cue.props_json).ink;
  const [cue] = await fx.cues();
  assert.deepEqual(inkOf(cue), { v: 1, kind: 'move', dx: 120 });
  const at = () => fx.copies().map((el) => el.parentNode.parentNode.getAttribute('transform'));
  fx.tl.jump(600);
  // This drawing is stretched over its item, and the slide is in pixels.
  assert.deepEqual([at().length, new Set(at()).size, /^matrix\(1 0 0 1 [\d.]+ 0\)$/.test(at()[0])], [2, 1, true]);
  assert.deepEqual(fx.hidden(), [true, true]);
  // The box is there while the effect is open, and its keys do what a drag does.
  const box = fx.all().find((el) => el.classList.contains('tk-tl-goal'));
  assert.ok(box.hidden);
  await fx.press(fx.all().find((el) => el.dataset.k?.startsWith('tl-chip-')).dataset.k);
  assert.ok(!box.hidden);
  const press = (key) => box.dispatch('keydown', { key });
  for (const key of ['+', '.', '.']) press(key);
  await rest(800);
  assert.deepEqual(inkOf((await fx.cues())[0]), { v: 1, kind: 'move', dx: 120, dy: 0, size: 1.1, turn: 10 });
  for (const [key, value] of [
    ['size', '2'],
    ['pace', 'springy'],
  ]) {
    // prettier-ignore
    const list = fx.byKey(`tl-ink-${key}`);
    list.value = value;
    list.onchange();
    await rest(60);
  }
  const now = inkOf((await fx.cues())[0]);
  assert.deepEqual([now.size, now.pace], [2, 'springy']);
  // It can go as another line does, and turn along.
  const way = fx.byKey('tl-ink-way');
  way.value = fx.lines()[1].dataset.line;
  way.onchange();
  await rest(60);
  await fx.press('tl-way-faces');
  await rest(60);
  const along = inkOf((await fx.cues())[0]);
  assert.deepEqual(
    [along.path[0], along.path.at(-1)[1], along.faces, along.dx, along.size],
    [[0, 0], 0, true, undefined, 2],
  );
  assert.ok(along.path.at(-1)[0] > 20);
  fx.byKey('tl-ink-way').value = 'straight';
  fx.byKey('tl-ink-way').onchange();
  await rest(60);
  assert.deepEqual(inkOf((await fx.cues())[0]).path, undefined);
  // Ready-made: one name, with parts that can be changed one at a time.
  await fx.press('tl-ready');
  await fx.press('tl-fx-fly');
  await rest(60);
  fx.tl.halt();
  const chip = fx.all().find((el) => /^Fly away at/.test(el.getAttribute('aria-label') ?? '') && el.dataset.k);
  await fx.press(chip.dataset.k);
  const parts = () => fx.all().filter((el) => el.dataset.k?.startsWith('tl-of-'));
  assert.equal(parts().length, 2);
  const kinds = new Set();
  for (const { dataset } of parts()) {
    await fx.press(dataset.k);
    kinds.add(Boolean(fx.byKey('tl-ink-dx')));
  }
  assert.equal(kinds.size, 2, 'each has its own settings');
});

test('a drag slides, sizes and turns a Move, also on an item that is turned itself', () => {
  const goal = { middle: [100, 100], x: [0, 2], y: [-2, 0] };
  const ink = { dx: 10, dy: 0, size: 1, turn: 350 };
  const to = (part, start, at, ...more) => draggedTo({ part, ink, goal, start }, at, ...more);
  // The item is turned a quarter and shows twice as large: down on the screen is to the right on it.
  const slid = to('slide', [0, 0], [0, 40]);
  assert.deepEqual([slid.dx, slid.dy + 0], [30, 0]);
  assert.equal(to('size', [110, 100], [130, 100]).size, 3);
  assert.equal(to('turn', [100, 90], [109, 99]).turn, 435);
  assert.ok(Math.abs(to('turn', [100, 90], [109, 99], true).turn - 433.66) < 0.01, 'free with Shift');
});

test('an effect can start after another one, and goes along with it until it is moved itself', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('tl-fx-draw');
  await rest(60);
  fx.tl.halt();
  assert.equal(fx.byKey('tl-ink-starts'), undefined);
  fx.tl.jump(5000);
  await fx.press('tl-fx-restyle');
  await rest(60);
  fx.tl.halt();
  const both = async () => {
    const all = (await fx.cues()).map((one) => ({ ...one, ink: JSON.parse(one.props_json).ink }));
    return [all.find((one) => one.ink.kind === 'on'), all.find((one) => one.ink.kind === 'style')];
  };
  fx.tl.pick({ kind: 'cue', id: (await both())[1].id });
  const list = fx.byKey('tl-ink-starts');
  list.value = 'after';
  list.onchange();
  await rest(60);
  let [on, style] = await both();
  assert.deepEqual([style.at_ms, style.ink.follows], [on.at_ms + on.duration_ms, { id: on.id, how: 'after' }]);
  assert.ok(fx.byKey('tl-ink-which'));
  fx.tl.pick({ kind: 'cue', id: on.id });
  assert.equal(fx.byKey('tl-ink-starts'), undefined, 'not after one that follows it');
  await fx.press('tl-longer');
  await rest(60);
  const long = on.duration_ms;
  [on, style] = await both();
  assert.ok(on.duration_ms > long);
  assert.equal(style.at_ms, on.at_ms + on.duration_ms);
  await fx.pressKey('z');
  await rest(60);
  assert.deepEqual(
    (await both()).map((one) => one.at_ms + one.duration_ms * (one.ink.kind === 'on')),
    [long, long],
  );
  fx.tl.pick({ kind: 'cue', id: style.id });
  await fx.press('tl-cue-later');
  await rest(60);
  assert.equal((await both())[1].ink.follows, undefined);
  assert.equal(fx.byKey('tl-ink-starts').value, 'time');
});

test('effects share a bar: one is put in, all go together, and they are split apart again', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('tl-fx-move');
  await rest(60);
  fx.tl.halt();
  fx.tl.pick({ kind: 'cue', id: (await fx.cues())[0].id });
  await fx.press('tl-put-on');
  await rest(60);
  const names = async () => (await fx.cues()).map((one) => JSON.parse(one.props_json).fx);
  assert.equal(new Set((await names()).map(({ id }) => id)).size, 1);
  assert.ok(fx.byKey('tl-ink-edge'), 'the new one is chosen');
  assert.ok(fx.byKey('tl-of-1'));
  await fx.press('tl-bar-split');
  await rest(60);
  assert.equal(new Set((await names()).map(({ id }) => id)).size, 2);
  const join = fx.all().find((el) => el.dataset.k?.startsWith('tl-join-'));
  await fx.press(join.dataset.k);
  await rest(60);
  assert.equal(new Set((await names()).map(({ id }) => id)).size, 1);
  await fx.press('tl-bar-only');
  await rest(60);
  assert.deepEqual((await names()).map(({ name }) => name), ['draw']); // prettier-ignore
  await fx.pressKey('z');
  await rest(60);
  assert.equal((await names()).length, 2);
});

test('ink changes into a ready shape or into other lines, which are not drawn twice', async (t) => {
  const fx = await open(t);
  fx.byKey('tl-pick').value = fx.lines()[0].dataset.drawing;
  fx.byKey('tl-pick').onchange();
  await rest(60);
  await fx.press('tl-line-1');
  await fx.press('tl-fx-morph');
  await rest(60);
  const inkOf = async () => JSON.parse((await fx.cues())[0].props_json).ink;
  assert.deepEqual([(await inkOf()).kind, (await inkOf()).shape], ['morph', 'circle']);
  fx.tl.jump(700);
  assert.deepEqual([fx.copies().length, fx.copies()[0].getAttribute('points').split(' ').length], [1, 97]);
  await fx.press(fx.all().find((el) => el.dataset.k?.startsWith('tl-chip-')).dataset.k);
  const list = fx.byKey('tl-ink-shape');
  list.value = 'lines';
  list.onchange();
  await rest(60);
  // Nothing is chosen yet, so nothing changes.
  fx.tl.jump(700);
  assert.equal(fx.copies().length, 0);
  assert.equal(fx.byKey('tl-into-1'), undefined, 'not into itself');
  await fx.press('tl-into-2');
  await rest(60);
  assert.deepEqual([...fx.tl.data.parts.values()].map(({ lines }) => lines.length), [1, 1]); // prettier-ignore
  assert.ok(fx.tl.data.parts.has((await inkOf()).to));
  fx.tl.jump(5000);
  const its = () => fx.lines().map((line) => JSON.parse(fx.tl.ink.shown.get(line).key));
  assert.deepEqual([its()[0].stretches.length, its()[1].pieces.length], [1, 0]);
  await fx.press('tl-ink-here');
  await rest(60);
  assert.equal((await inkOf()).here, true);
  await fx.press('tl-into-2');
  await rest(60);
  assert.equal((await inkOf()).to, undefined);
});

test('lines get a name, and that name picks them again and says what an effect is about', async (t) => {
  const fx = await open(t);
  fx.byKey('tl-pick').value = fx.lines()[0].dataset.drawing;
  fx.byKey('tl-pick').onchange();
  await rest(60);
  assert.equal(fx.byKey('tl-part-keep'), undefined, 'none for the whole drawing');
  await fx.press('tl-line-2');
  await fx.press('tl-part-keep');
  await rest(60);
  const parts = () => [...fx.tl.data.parts.values()];
  assert.deepEqual(parts().map(({ name }) => name), ['Part 1']); // prettier-ignore
  const type = async (words) => {
    const box = fx.byKey('tl-part-name');
    box.value = words;
    box.oninput?.();
    await box.onblur();
    await rest(60);
  };
  await type('The arrow');
  await type('  ');
  assert.equal(fx.byKey('tl-part-name').value, 'The arrow', 'an empty name stays as it was');
  const [{ id, name }] = parts();
  assert.equal(name, 'The arrow');
  const isPicked = () => fx.byKey(`tl-part-${id}`).getAttribute('aria-pressed') === 'true';
  assert.equal(isPicked(), true);
  await fx.press('tl-line-1');
  assert.deepEqual([isPicked(), Boolean(fx.byKey('tl-part-keep'))], [false, true]);
  await fx.press(`tl-part-${id}`);
  await fx.press('tl-fx-draw');
  await rest(60);
  assert.equal(JSON.parse((await fx.cues())[0].props_json).ink.part, id);
  const chip = () =>
    fx
      .all()
      .find((el) => el.dataset.k?.startsWith('tl-chip-'))
      .getAttribute('aria-label');
  assert.match(chip(), /, The arrow at/);
  // Undo takes back a name too, and one that no effect is about stays.
  await fx.press('tl-part-drop');
  await rest(60);
  assert.deepEqual([parts()[0].name, /, 1 line at/.test(chip())], [undefined, true]);
  await fx.pressKey('z');
  await rest(60);
  assert.equal(parts()[0].name, 'The arrow');
  await fx.press('tl-line-all');
  await fx.press('tl-line-1');
  await fx.press('tl-fx-rub');
  await rest(60);
  assert.equal(parts().length, 2);
  // The next name is one that no other lines have.
  await fx.press('tl-part-keep');
  await rest(60);
  await type('Part 2');
  await fx.press('tl-line-2');
  await fx.press('tl-part-keep');
  await rest(60);
  assert.deepEqual(parts().map((one) => one.name), ['The arrow', 'Part 2', 'Part 1']); // prettier-ignore
});
