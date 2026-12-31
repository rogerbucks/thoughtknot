// Requirements: container_layouts
// The full view of a drawing on the note screen (#3382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const LINE = {
  path_json: [
    [0, 0],
    [0.5, 0.2],
    [1, 0],
  ],
  color: '#111111',
  width: 2,
  ref_w: 100,
  ref_h: 50,
};
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
/** There is 160 of paper round the item. Every element is at 10, 20 in the test's document, and the zoom is 100%. */
const at = (x, y, more = {}) => ({
  ...{ clientX: x + 170, clientY: y + 180, pointerId: 1, pointerType: 'mouse', button: 0, ...more },
});

async function open(t, options, note = 'jobs') {
  const fx = await openRealScreen(t, note, options);
  const body = { target_id: 'gate', anchor_space: 'element', strokes: [LINE], kept: { as: 'card', w: 100 } };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const find = (name) => fx.all().find((el) => el.classList.contains(name));
  const stage = find('tk-stage2-body');
  const onLine = { clientX: 40, clientY: 26, pointerType: 'mouse', pointerId: 1, button: 0 };
  stage.dispatch('click', onLine);
  await rest(20);
  const lines = async () => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`)).ink_strokes;
  const points = async () =>
    (await lines()).map((one) =>
      JSON.parse(one.path_json).map(([x, y]) => [Math.round(x * one.ref_w), Math.round(y * one.ref_h)]),
    );
  const pull = async (from, to, more) => {
    const paper = find('tk-ink-paper');
    for (const el of fx.all().filter((one) => one.dataset.nodeId || one === find('tk-ink-sheet'))) {
      Object.assign(el, { offsetWidth: 100, offsetHeight: 50 });
      el.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 70, width: 100, height: 50 });
    }
    paper.dispatch('pointerdown', { ...at(...from, more), target: paper });
    paper.dispatch('pointermove', at(...to, more));
    paper.dispatch('pointerup', at(...to, more));
    await rest();
  };
  const fill = async (key, value) => {
    const input = fx.byKey(`full-n-${key}`);
    input.value = String(value);
    input.onchange();
    await rest();
  };
  const isOpen = () => Boolean(find('tk-ink-full'));
  const key = (name, more = {}) => fx.pressKey(name, { ctrlKey: false, ...more });
  return Object.assign(fx, { ink, find, stage, lines, points, pull, fill, isOpen, key });
}

test('a double press, Enter and the button each open it, and Esc goes back to the drawing', async (t) => {
  const fx = await open(t);
  const ways = [() => fx.stage.dispatch('dblclick', {}), () => fx.key('Enter'), () => fx.press('ink-full')];
  for (const way of ways) {
    await way();
    await rest(20);
    assert.equal(fx.isOpen(), true);
    assert.ok(fx.doc.activeElement === fx.find('tk-ink-paper'));
    await fx.key('Escape');
    await rest(20);
    assert.deepEqual([fx.isOpen(), fx.find('tk-ink-box').hidden], [false, false]);
    assert.equal(fx.find('tk-note-middle').inert, false);
  }
});

test('exact numbers move, size and turn it, each one step', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  assert.deepEqual(
    ['left', 'top', 'width', 'height', 'turn', 'thick'].map((name) => fx.byKey(`full-n-${name}`).value),
    ['0', '0', '100', '10', '0', '2'],
  );
  await fx.fill('left', 5);
  await fx.fill('width', 50);
  assert.deepEqual(await fx.points(), [[[5, 0], [30, 10], [55, 0]]]); // prettier-ignore
  await fx.fill('width', -3);
  await fx.fill('left', '');
  assert.equal((await fx.lines())[0].rev, 3, 'what makes no sense changes nothing');
  await fx.fill('thick', 6);
  assert.equal((await fx.lines())[0].width, 6);
  await fx.pressKey('z');
  await fx.pressKey('z');
  await rest();
  assert.deepEqual([(await fx.points())[0][2], fx.isOpen(), fx.byKey('full-n-width').value], [[105, 0], true, '100']);
});

test('the angle stays with the whole drawing, and one line of it has none', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.fill('turn', 30);
  assert.equal(fx.byKey('full-n-turn').value, '30');
  await fx.key('.');
  await fx.key('Escape');
  await rest();
  await fx.press('ink-full');
  await rest(20);
  assert.equal(fx.byKey('full-n-turn').value, '45');
  await fx.fill('turn', 0);
  assert.deepEqual((await fx.points())[0].map((p) => p.map((n) => n + 0)), [[0, 0], [50, 10], [100, 0]]); // prettier-ignore
  await fx.press('full-pen');
  await fx.pull([10, 20], [60, 20], { shiftKey: true });
  await fx.press('full-select');
  await fx.pull([35, 20], [35, 20]);
  await fx.fill('turn', 90);
  const node = async () => JSON.parse((await fx.api(`${HERE}/nodes/${fx.ink.id}`)).node.properties_json);
  const [[ax, ay], [bx, by]] = (await fx.points())[1];
  assert.deepEqual([Math.abs(ax - bx), by - ay, fx.byKey('full-n-turn').value], [0, 50, '0']);
  assert.equal((await node()).turn, undefined, 'the drawing itself is as it was');
});

test('the handle turns it, a press on the handle does not, and Undo turns it back', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  const angle = () => fx.byKey('full-n-turn').value;
  const drag = async (to, end = 'pointerup') => {
    const [paper, handle] = [fx.find('tk-ink-paper'), fx.find('tk-ink-sheet').querySelector('.tk-ink-turn')];
    paper.dispatch('pointerdown', { ...at(50, 60), target: handle });
    paper.dispatch('pointermove', at(...to));
    paper.dispatch(end, at(...to));
    await rest();
  };
  await drag([52, 60]);
  assert.deepEqual([angle(), (await fx.lines())[0].rev], ['0', 1]);
  // The line lies flat with its middle at 50, so from below it to the left of it is a quarter turn to the right.
  await drag([-20, 1], 'pointercancel');
  assert.deepEqual([angle(), (await fx.lines())[0].rev], ['0', 1]);
  await drag([-20, 1]);
  assert.equal(angle(), '90');
  await fx.pressKey('z');
  await rest();
  assert.equal(angle(), '0');
});

test('the arrow keys move it by one pixel, and going back saves that', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.key('ArrowRight');
  await fx.key('ArrowDown', { shiftKey: true });
  assert.equal((await fx.lines())[0].rev, 1);
  await fx.key('Escape');
  await rest();
  assert.deepEqual((await fx.points())[0][0], [1, 10]);
});

test('a line can be added, straight with Shift, and one line deleted', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.press('full-pen');
  await fx.press('full-blue');
  await fx.pull([10, 20], [60, 40], { shiftKey: true });
  assert.deepEqual((await fx.points())[1], [[10, 20], [60, 40]]); // prettier-ignore
  assert.deepEqual((await fx.lines()).map((one) => [one.color, one.ink_node_id]), [['#111111', fx.ink.id], ['#3b82f6', fx.ink.id]]); // prettier-ignore
  await fx.press('full-select');
  await fx.pull([35, 30], [35, 30]);
  assert.equal(fx.byKey('full-delete').title, 'Delete this line');
  await fx.press('full-delete');
  await rest();
  assert.deepEqual([(await fx.lines()).length, fx.isOpen()], [1, true]);
});

test('a press on another line selects that one', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.press('full-pen');
  await fx.pull([10, 20], [60, 40], { shiftKey: true });
  await fx.press('full-select');
  const top = () => fx.byKey('full-n-top').value;
  assert.equal(top(), '0');
  await fx.pull([35, 30], [35, 30]);
  assert.deepEqual([top(), fx.byKey('full-delete').title], ['20', 'Delete this line']);
  await fx.pull([50, 9], [50, 9]);
  assert.deepEqual([top(), fx.byKey('full-delete').title], ['0', 'Delete this line']);
  await fx.press('full-delete');
  await rest();
  assert.deepEqual((await fx.points())[0][0], [10, 20], 'the one that was pressed last is gone');
});

test('a second press on the same line selects the whole drawing', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.press('full-pen');
  await fx.pull([10, 20], [60, 40], { shiftKey: true });
  await fx.press('full-select');
  await fx.pull([35, 30], [35, 30]);
  await fx.pull([35, 30], [35, 30]);
  assert.equal(fx.byKey('full-delete').title, 'Delete the drawing');
});

test('a drag moves it, and the eraser takes a part', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.pull([50, 9], [53, 14], { ctrlKey: true });
  assert.deepEqual((await fx.points())[0][0], [3, 5]);
  await fx.press('full-rub');
  await fx.pull([53, 0], [53, 30]);
  assert.equal((await fx.lines()).length, 2);
  await fx.press('full-delete');
  await rest();
  assert.deepEqual([(await fx.lines()).length, fx.isOpen()], [0, false], 'nothing is left to look at');
});

/** Draws a loop round the right half of the drawing. */
async function loopRound(fx) {
  fx.ws.inner().local.ink.full.mode = 'split';
  await fx.pull([0, 0], [0, 0]);
  const paper = fx.find('tk-ink-paper');
  const path = [[60, -20], [130, -20], [130, 40], [60, 40]].map(([x, y]) => at(x, y)); // prettier-ignore
  paper.dispatch('pointerdown', { ...path[0], target: paper });
  for (const one of path.slice(1)) paper.dispatch('pointermove', one);
  paper.dispatch('pointerup', path.at(-1));
  await rest();
}

test('a loop picks a part, and saves nothing until something is done with it', async (t) => {
  const fx = await open(t);
  await fx.press('ink-split');
  await rest(20);
  const full = () => fx.ws.inner().local.ink.full;
  const others = async () => {
    const id = full().ctx.local.ink.picked;
    return id === fx.ink.id ? 0 : (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes.length;
  };
  await loopRound(fx);
  assert.equal(full().picks.length, 1);
  assert.equal((await fx.lines())[0].rev, 1, 'nothing is saved');
  await fx.key('Escape');
  assert.deepEqual([full().picks.length, full().lines.length], [0, 1], 'Esc makes the line whole again');
  await loopRound(fx);
  await fx.press('full-off');
  await rest();
  assert.deepEqual([(await fx.lines()).length, await others()], [1, 1]);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual([(await fx.lines()).length, await fx.points()], [1, [[[0, 0], [50, 10], [100, 0]]]]); // prettier-ignore
});

test('Undo while there is a loop shows the lines as they are then', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.pull([50, 9], [53, 14], { ctrlKey: true });
  await loopRound(fx);
  const { full } = fx.ws.inner().local.ink;
  assert.ok(full.loop);
  await fx.pressKey('z');
  await rest(40);
  const [row] = await fx.lines();
  assert.deepEqual([full.loop, full.picks, full.lines.map(({ id, rev }) => [id, rev])], [null, [], [[row.stroke_id, row.rev]]]); // prettier-ignore
});

test('a part that is deleted leaves the rest alone, and picks nothing', async (t) => {
  const fx = await open(t);
  await fx.press('ink-split');
  await rest(20);
  await loopRound(fx);
  await fx.press('full-off');
  await rest(40);
  const { ink } = fx.ws.inner().local;
  assert.notEqual(ink.picked, fx.ink.id);
  await fx.press('full-delete');
  await rest(40);
  assert.deepEqual([ink.picked, fx.isOpen(), (await fx.lines()).length], [null, false, 1]);
});

test('Undo of a change of a part, and then of the split, goes back to the whole drawing', async (t) => {
  const fx = await open(t);
  await fx.press('ink-split');
  await rest(20);
  await loopRound(fx);
  await fx.press('full-off');
  await rest(40);
  await fx.press('full-blue');
  await rest(40);
  await fx.pressKey('z');
  await rest(40);
  await fx.pressKey('z');
  await rest(40);
  assert.deepEqual([fx.ws.inner().local.ink.picked, fx.isOpen()], [fx.ink.id, true]);
});

test('the lines of one drawing line up with each other', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.press('full-pen');
  await fx.pull([20, 30], [60, 30]);
  assert.equal((await fx.lines()).length, 2);
  await fx.press('full-select');
  await fx.press('full-align');
  await fx.press('align-right');
  await rest();
  const ends = (await fx.points()).map((points) => Math.max(...points.map(([x]) => x)));
  assert.deepEqual(ends, [100, 100]);
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(fx.isOpen(), true, 'Esc closes the panel, and not what is under it');
  await fx.pressKey('z');
  await rest();
  assert.equal(Math.max(...(await fx.points())[1].map(([x]) => x)), 60);
});

test('it closes when the drawing goes away somewhere else', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  const [{ stroke_id: id }] = await fx.lines();
  const body = { drawing: fx.ink.id, whole: true, lines: [{ id, rev: 1, parts: [] }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  assert.equal(fx.isOpen(), false);
});

test('letters stay in the view, and no key reaches it while something else is in front', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  assert.equal(await fx.key('/'), true, 'the commands would open under it');
  const before = fx.byKey('full-n-left').value;
  const host = fx.find('tk-ink-full').parentElement;
  const { getClientRects } = host;
  host.getClientRects = () => [];
  assert.equal(await fx.key('ArrowRight'), false);
  assert.equal(fx.byKey('full-n-left').value, before);
  host.getClientRects = getClientRects;
  assert.equal(await fx.key('ArrowRight'), true);
});

test('a question from Undo closes the view, which would lie over it', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  await rest(20);
  await fx.fill('left', 30);
  const [{ stroke_id: id, rev }] = await fx.lines();
  const parts = [
    [
      [0, 0],
      [0.5, 0.5],
    ],
  ];
  const body = { drawing: fx.ink.id, lines: [{ id, rev, parts }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body });
  await fx.pressKey('z');
  await rest();
  assert.equal(fx.isOpen(), false);
  assert.ok(fx.byKey('pick-now'));
});

test('it stays open when the note takes several steps to draw, as on a slow computer', async (t) => {
  // The item that is drawn on is in a note inside the open one, so it comes in a later step.
  const fx = await open(t, {}, 'garden');
  await fx.press('ink-full');
  await rest(20);
  // Every look at the clock is 9 ms later, so each step draws one thing.
  let clock = globalThis.performance.now();
  t.mock.method(globalThis.performance, 'now', () => (clock += 9));
  await fx.fill('left', 5);
  await rest();
  assert.equal(fx.isOpen(), true);
  await fx.fill('left', 8);
  assert.deepEqual((await fx.points())[0][0], [8, 0]);
});

test('Esc during a drag puts the drawing back, and letting go saves nothing', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  const before = await fx.points();
  const paper = fx.find('tk-ink-paper');
  paper.dispatch('pointerdown', { ...at(50, 10), target: paper });
  paper.dispatch('pointermove', at(80, 40));
  assert.equal(await fx.key('Escape'), true);
  paper.dispatch('pointerup', at(80, 40));
  await rest();
  assert.deepEqual([await fx.points(), fx.isOpen()], [before, true]);
  assert.equal((await fx.lines())[0].rev, 1);
  await fx.key('Escape');
  await rest();
  assert.equal(fx.isOpen(), false, 'the next one goes back');
});

test('Esc in a number saves what was typed', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  const input = fx.byKey('full-n-width');
  const paper = fx.find('tk-ink-paper');
  // A browser says that a number has changed when its box loses the focus.
  paper.focus = () => {
    if (fx.doc.activeElement === input) input.onchange();
    fx.doc.activeElement = paper;
  };
  fx.doc.activeElement = input;
  input.value = '50';
  await fx.key('Escape');
  await rest();
  assert.equal(fx.isOpen(), true);
  assert.equal(Math.max(...(await fx.points())[0].map(([x]) => x)), 50);
});

test('the zoom keys leave the note under the view alone', async (t) => {
  const fx = await open(t);
  await fx.press('ink-full');
  fx.doc.activeElement = fx.byKey('full-rub');
  await fx.key('+');
  const zooms = fx.all().filter((el) => el.classList.contains('tk-tree-host') && Number(el.style.zoom || 1) !== 1);
  assert.equal(zooms.length, 0);
});

test('the full view shows the drawing as it is kept while a timeline shows only a part of it', async (t) => {
  const fx = await open(t);
  const frame = fx.all().find((el) => el.dataset.nodeId === 'gate');
  const el = (name, tag) => Object.assign(fx.doc.createElement(tag), { className: name });
  let copy = null;
  frame.cloneNode = () => {
    copy = el('', 'div');
    copy.append(el('is-tl-undrawn', 'polyline'), el('is-tl-part', 'polyline'), el('is-ink-effect', 'g'));
    return copy;
  };
  await fx.press('ink-full');
  assert.ok(fx.isOpen());
  assert.deepEqual(copy.children.map((one) => one.className), ['']); // prettier-ignore
});

test('the full view has a photo mirrored as it is on the note', async (t) => {
  const fx = await open(t);
  const look = { flip: 'x' };
  fx.db.db.prepare("UPDATE placements SET properties_json = ? WHERE child_id = 'gate'").run(JSON.stringify({ look }));
  await fx.ws.load();
  fx.stage.dispatch('click', { clientX: 40, clientY: 26, pointerType: 'mouse', pointerId: 1, button: 0 });
  await rest(20);
  await fx.press('ink-full');
  const copy = fx.find('tk-ink-full').querySelector('.is-flip-x');
  assert.ok(copy);
});

test('on an item that is turned, the lines are shown and saved as they are when it stands upright', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'spatial' });
  fx.db.db
    .prepare("UPDATE placements SET x = 40, y = 40, w = 100, h = 50, properties_json = ? WHERE child_id = 'gate'")
    .run(JSON.stringify({ look: { turn: 90 } }));
  // As in a browser: a slot that is turned has the box round it, and so has all that is in it.
  for (const name of ['createElement', 'createElementNS']) {
    const make = fx.doc[name];
    fx.doc[name] = (...given) => {
      const el = Object.assign(make(...given), { clientHeight: 50 });
      el.getBoundingClientRect = () => {
        const turn = el.closest('.is-turned')?.style.rotate;
        const [width, height] = turn ? [50, 100] : [100, 50];
        const [left, top] = [60 - width / 2, 45 - height / 2];
        return { left, top, width, height, right: left + width, bottom: top + height };
      };
      return el;
    };
  }
  await fx.ws.load();
  const slot = fx.all().find((el) => el.classList.contains('is-turned'));
  assert.equal(slot.style.rotate, '90deg');
  const was = await fx.points();
  const { pickInk } = await import('../web/note-screen-ink-pick.js');
  await pickInk(fx.ws.inner(), fx.ink.id);
  await fx.press('ink-full');
  assert.ok(fx.isOpen());
  const { full } = fx.ws.inner().local.ink;
  assert.deepEqual(full.lines[0].points.map((at) => at.map(Math.round)), was[0]); // prettier-ignore
  fx.find('tk-ink-paper').focus();
  await fx.key('ArrowRight');
  await rest(900);
  assert.deepEqual(await fx.points(), [was[0].map(([x, y]) => [x + 1, y])]);
  assert.equal(slot.style.rotate, '90deg');
});
