// Requirements: container_layouts
// Selecting a drawing on the note screen and changing it (#3382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { keptOf } from '../web/kept-ink.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const LINE = {
  path_json: [
    [0, 0],
    [0.5, 0],
    [1, 0],
  ],
  color: '#111111',
  width: 2,
  ref_w: 100,
  ref_h: 50,
};
/** In the test's document every element is at 10, 20 and is 100 wide, so the line goes from 10, 20 to 110, 20. */
const ON = { clientX: 40, clientY: 22, pointerType: 'mouse', pointerId: 1, button: 0 };
const rest = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

async function open(t, options) {
  const fx = await openRealScreen(t, 'jobs', options);
  const body = { target_id: 'gate', anchor_space: 'element', strokes: [LINE], kept: { as: 'card', w: 100 } };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const find = (name) => fx.all().find((el) => el.classList.contains(name));
  const lines = async () => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`)).ink_strokes;
  const click = async (more = {}) => {
    find('tk-stage2-body').dispatch('click', { ...ON, ...more });
    await rest();
  };
  const drag = async (el, dx, dy, more = {}) => {
    // Only this item is where the line is.
    const gate = fx.all().find((one) => one.dataset.nodeId === 'gate');
    gate.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 70, width: 100, height: 50 });
    el.dispatch('pointerdown', { ...ON, target: el });
    const end = { ...ON, ...more, clientX: ON.clientX + dx, clientY: ON.clientY + dy };
    el.dispatch('pointermove', end);
    el.dispatch('pointerup', end);
    await rest();
  };
  const points = async () =>
    (await lines()).map((one) =>
      JSON.parse(one.path_json).map(([x, y]) => [Math.round(x * one.ref_w), Math.round(y * one.ref_h)]),
    );
  return Object.assign(fx, { ink, find, box: () => find('tk-ink-box'), lines, clickOn: click, drag, points });
}
const isPicked = (fx) => !fx.box().hidden && Boolean(fx.byKey('ink-delete'));

test('a press on a line selects its drawing, and one beside it lets go', async (t) => {
  const fx = await open(t);
  assert.equal(isPicked(fx), false);
  await fx.clickOn({ clientY: 60 });
  assert.equal(isPicked(fx), false);
  await fx.clickOn();
  assert.equal(isPicked(fx), true);
  await fx.clickOn({ clientY: 60 });
  assert.equal(isPicked(fx), false);
  await fx.clickOn({ clientY: 30 });
  assert.equal(isPicked(fx), false, 'too far for a mouse');
  await fx.clickOn({ clientY: 30, pointerType: 'touch' });
  assert.equal(isPicked(fx), true, 'and near enough for a finger');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(isPicked(fx), false);
});

test('an assistant’s window can’t select what the user drew', async (t) => {
  const fx = await open(t, { assistant: true });
  await fx.clickOn();
  assert.equal(isPicked(fx), false);
});

test('a drag moves it, once in Undo, and it stays selected', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  await fx.drag(fx.box(), 5, 8, { ctrlKey: true });
  const was = [[[0, 0], [50, 0], [100, 0]]]; // prettier-ignore
  const now = [[[5, 8], [55, 8], [105, 8]]]; // prettier-ignore
  assert.deepEqual([await fx.points(), isPicked(fx)], [now, true]);
  assert.match(fx.said(), /Drawing moved/);
  await fx.pressKey('z');
  assert.deepEqual(await fx.points(), was);
});

test('magnets pull a dragged drawing to the middle of the page, unless they are off for the note', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  await fx.drag(fx.box(), 5, 30);
  assert.deepEqual((await fx.points())[0][0], [0, 30], 'it is as wide as the page');
  assert.equal(fx.find('tk-map-lines'), undefined, 'the line goes when it is let go');
  await fx.press('more');
  await fx.press('note-magnets');
  await rest(60);
  await fx.clickOn({ clientY: 50 });
  await fx.drag(fx.box(), 5, -20);
  assert.deepEqual((await fx.points())[0][0], [5, 10]);
});

test('Line up works on several drawings, and says when there is nothing to do', async (t) => {
  const fx = await openTwo(t);
  await fx.clickOn();
  await fx.drag(fx.box(), 12, 0, { ctrlKey: true });
  await fx.clickOn({ clientX: 60, clientY: 51, shiftKey: true });
  assert.equal(fx.picks().also.length, 1);
  await fx.press('ink-align');
  assert.match(fx.panel('align'), /Line up with each other.*three or more/s);
  await fx.press('align-left');
  await rest(60);
  assert.deepEqual((await fx.points())[0][0], [0, 0]);
  await fx.press('align-left');
  await rest(60);
  assert.deepEqual((await fx.points())[0][0], [0, 0]);
  await fx.pressKey('Escape', { ctrlKey: false });
  await fx.pressKey('z');
  await rest(60);
  assert.deepEqual((await fx.points())[0][0], [12, 0], 'it was one step');
});

test('an item that is a part of a pixel higher than it is drawn does not make a drawing go up', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  await fx.drag(fx.box(), 0, 30, { ctrlKey: true });
  const gate = fx.all().find((one) => one.dataset.nodeId === 'gate');
  Object.assign(gate, { offsetWidth: 100, offsetHeight: 50 });
  const high = async () => JSON.parse((await fx.lines())[0].path_json)[0][1];
  const was = await high();
  await fx.pressKey('.', { ctrlKey: false });
  gate.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 70.4, width: 100, height: 50.4 });
  await rest(800);
  await fx.pressKey(',', { ctrlKey: false });
  await rest(800);
  // It is read to a tenth of a pixel, which is 0.002 here. It would have been 0.005 at least.
  assert.ok(Math.abs((await high()) - was) < 0.002, `${await high()} ${was}`);
});

test('the handle turns a drawing, with a pull to a quarter turn, and Undo turns it back', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  const angle = () => fx.byKey('turn-angle').value;
  // The line lies flat with its middle at 60, 20. From below it to the left of it is a quarter turn to the right.
  const turn = async (to, more = {}) => {
    const handle = fx.find('tk-ink-turn');
    const gate = fx.all().find((one) => one.dataset.nodeId === 'gate');
    gate.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 70, width: 100, height: 50 });
    fx.box().dispatch('pointerdown', { ...ON, clientX: 60, clientY: 70, target: handle });
    const end = { ...ON, ...more, clientX: to[0], clientY: to[1] };
    fx.box().dispatch('pointermove', end);
    fx.box().dispatch('pointerup', end);
    await rest(60);
  };
  await turn([10, 21]);
  assert.deepEqual(await fx.points(), [[[50, -50], [50, 0], [50, 50]]]); // prettier-ignore
  assert.match(fx.said(), /turned/);
  await fx.press('ink-align');
  assert.equal(angle(), '90');
  await fx.pressKey('Escape', { ctrlKey: false });
  await fx.pressKey('z');
  await rest(60);
  assert.deepEqual((await fx.points())[0][0], [0, 0]);
  await fx.press('ink-align');
  assert.equal(angle(), '0');
  assert.equal(fx.byKey('turn-upright').disabled, true);
});

test('keys, buttons and a number turn it as one, Upright puts it back, and Flip mirrors it', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  await fx.pressKey('.', { ctrlKey: false });
  await fx.pressKey('.', { ctrlKey: false });
  await fx.pressKey('<', { ctrlKey: false, shiftKey: true });
  await rest(800);
  await fx.press('ink-align');
  const input = () => fx.byKey('turn-angle');
  assert.equal(input().value, '29');
  await fx.press('turn-by90');
  await rest(60);
  assert.equal(input().value, '119');
  Object.assign(input(), { value: '-90' }).onchange();
  await rest(60);
  assert.deepEqual([input().value, (await fx.points())[0][0]], ['-90', [50, 50]]);
  await fx.press('turn-down');
  await rest(60);
  assert.deepEqual([input().value, (await fx.points())[0][0]], ['90', [50, -50]]);
  await fx.press('turn-upright');
  await rest(60);
  assert.deepEqual([input().value, (await fx.points())[0]], ['0', [[0, 0], [50, 0], [100, 0]]]); // prettier-ignore
});

test('a press that hardly moves saves nothing', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  await fx.drag(fx.box(), 2, 1);
  assert.equal((await fx.lines())[0].rev, 1);
});

/** A second drawing, 30 further down, that belongs to the same note. */
async function openTwo(t) {
  const fx = await open(t);
  const low = { ...LINE, path_json: LINE.path_json.map(([x]) => [x, 0.6]) };
  const body = { target_id: 'gate', anchor_space: 'element', strokes: [low], kept: { as: 'card', w: 100 } };
  const { ink_node: other } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const lines = async (id) => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes;
  const counts = async () => [(await lines(fx.ink.id)).length, (await lines(other.id)).length];
  return Object.assign(fx, { counts, ink: fx.ink, other: other.id, picks: () => fx.ws.inner().local.ink });
}

test('Shift and a press pick another drawing, Join makes them one, and Undo takes them apart', async (t) => {
  const fx = await openTwo(t);
  await fx.clickOn();
  await fx.clickOn({ clientY: 51, shiftKey: true });
  assert.equal(fx.picks().also.length, 1);
  assert.equal(fx.byKey('ink-full'), undefined, 'what is for one drawing waits');
  await fx.clickOn({ clientY: 65, shiftKey: true });
  assert.equal(fx.picks().also.length, 1, 'a press beside them with Shift lets go of nothing');
  await fx.press('ink-join');
  await rest(60);
  assert.deepEqual(await fx.counts(), [2, 0]);
  assert.match(fx.said(), /one now/);
  assert.ok(isPicked(fx) && fx.byKey('ink-full'), 'the joined drawing is picked');
  await fx.pressKey('z');
  await rest(60);
  assert.deepEqual(await fx.counts(), [1, 1]);
});

test('the drawing that was made first takes the others in, wherever it is', async (t) => {
  const fx = await openTwo(t);
  await fx.clickOn();
  await fx.clickOn({ clientY: 51, shiftKey: true });
  // The one that is higher up is the newer one.
  fx.ws.inner().local.nodes.find((node) => node.id === fx.ink.id).created_at = '2999-01-01T00:00:00.000Z';
  await fx.press('ink-join');
  await rest(60);
  assert.deepEqual(await fx.counts(), [0, 2]);
});

test('the keyboard picks the nearest drawing too', async (t) => {
  const fx = await openTwo(t);
  await fx.clickOn();
  const { timeline } = fx.ws.inner();
  timeline.isMoving = true;
  await fx.press('ink-more');
  assert.equal(timeline.isMoving, false, 'a drag picks drawings now');
  await fx.press('ink-near');
  assert.equal(fx.picks().also.length, 1);
  assert.equal(fx.byKey('ink-near'), undefined, 'there are no others');
  await fx.pressKey('g');
  await rest(60);
  assert.deepEqual(await fx.counts(), [2, 0]);
});

test('Pick more takes presses and a loop, and what is picked changes together', async (t) => {
  const fx = await openTwo(t);
  await fx.clickOn();
  await fx.press('ink-more');
  await fx.clickOn({ clientY: 51 });
  assert.equal(fx.picks().also.length, 1);
  await fx.clickOn({ clientY: 51 });
  assert.equal(fx.picks().also.length, 0, 'a second press lets go of that one');
  const stage = fx.find('tk-stage2-body');
  const [first, ...more] = [[0, 40], [120, 40], [120, 60], [0, 60]].map(([clientX, clientY]) => ({ ...ON, clientX, clientY })); // prettier-ignore
  stage.dispatch('pointerdown', { ...first, target: stage });
  for (const at of more) stage.dispatch('pointermove', at);
  stage.dispatch('pointerup', more.at(-1));
  stage.dispatch('click', more.at(-1));
  await rest();
  assert.equal(fx.picks().also.length, 1, 'the click after a loop is not a press');
  await fx.press('ink-added');
  await fx.pressKey('Delete', { ctrlKey: false });
  await rest(60);
  assert.deepEqual(await fx.counts(), [0, 0]);
  await fx.pressKey('z');
  await rest(60);
  assert.deepEqual(await fx.counts(), [1, 1], 'and that is one step in Undo');
});

test('a colour, and deleting it with a key, are each one step', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  await fx.press('ink-blue');
  assert.equal((await fx.lines())[0].color, '#3b82f6');
  assert.match(fx.said(), /Colour of the drawing: Blue\./);
  await fx.pressKey('Delete', { ctrlKey: false });
  await rest();
  assert.deepEqual([(await fx.lines()).length, isPicked(fx)], [0, false]);
  await fx.pressKey('z');
  await fx.pressKey('z');
  assert.equal((await fx.lines())[0].color, '#111111');
});

test('several arrow keys are one move', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  for (let i = 0; i < 3; i += 1) await fx.pressKey('ArrowRight', { ctrlKey: false });
  assert.equal((await fx.lines())[0].rev, 1, 'it waits until they rest');
  await rest(900);
  const [[[x]]] = await fx.points();
  assert.deepEqual([Math.round(x), (await fx.lines())[0].rev], [18, 2]);
});

test('the eraser takes a part, and keeps the rest just as it was', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  const { timeline } = fx.ws.inner();
  timeline.isMoving = true;
  await fx.press('ink-rub');
  assert.equal(timeline.isMoving, false, 'and has the drag from then on');
  await fx.drag(fx.find('tk-stage2-body'), 0, 3);
  const parts = (await fx.lines()).map((one) => JSON.parse(one.path_json));
  assert.equal(parts.length, 2);
  assert.deepEqual([parts[0][0], parts[1].slice(1)], [LINE.path_json[0], LINE.path_json.slice(1)]);
  assert.ok(parts[0].at(-1)[0] < 0.25 && parts[1][0][0] > 0.35, JSON.stringify(parts));
  assert.match(fx.said(), /erased/);
  await fx.press('ink-rubbed');
  await fx.pressKey('z');
  assert.deepEqual(
    (await fx.lines()).map((one) => JSON.parse(one.path_json)),
    [LINE.path_json],
  );
});

test('the keyboard finds a drawing in the list of its note', async (t) => {
  const fx = await open(t);
  await fx.select('gate');
  await fx.press('item-marks');
  assert.match(fx.panel('marks'), /Select a drawing.*Picture.*1 line/s);
  await fx.press(`ink-pick-${fx.ink.id}`);
  assert.deepEqual([isPicked(fx), fx.doc.activeElement === fx.box()], [true, true]);
});

test('what can change shape still can after its drawing was moved', async (t) => {
  const fx = await open(t);
  await fx.select('gate');
  await fx.press('item-shape');
  await fx.clickOn();
  await fx.drag(fx.box(), 0, 8);
  assert.equal(keptOf(fx.repo.getNode(fx.ink.id)).free, true);
});

test('a change that is refused shows the drawing as it is stored', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  const [{ stroke_id: id }] = await fx.lines();
  const other = { drawing: fx.ink.id, lines: [{ id, rev: 1, color: '#222222' }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: other });
  await fx.drag(fx.box(), 5, 8);
  assert.match(fx.said(), /changed since/);
  assert.deepEqual([(await fx.points())[0][0], fx.find('is-draft')], [[0, 0], undefined]);
});

const key = (fx, name) => fx.pressKey(name, { ctrlKey: false });
/** Where the page and its items are. */
const put = (fx, top) => {
  for (const el of fx.all().filter((one) => one.dataset.nodeId)) {
    el.getBoundingClientRect = () => ({ left: 10, top, right: 110, bottom: top + 50, width: 100, height: 50 });
  }
};
const left = async (fx) => (await fx.points())[0][0];

test('Undo right after an arrow key takes that move back', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  put(fx, 20);
  await key(fx, 'ArrowRight');
  await fx.pressKey('z');
  await rest(60);
  const [{ rev }] = await fx.lines();
  assert.deepEqual([await left(fx), rev], [[0, 0], 3], 'it was saved first, and then undone');
});

test('a press anywhere saves a move that is still resting', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  put(fx, 20);
  await key(fx, 'ArrowRight');
  fx.hostEl.dispatch('pointerdown', { ...ON });
  await rest(60);
  assert.deepEqual(await left(fx), [6, 0]);
});

test('scrolling between two arrow keys moves the drawing with the page', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  put(fx, 20);
  await key(fx, 'ArrowRight');
  const body = fx.find('tk-stage2-body');
  const was = body.getBoundingClientRect();
  body.getBoundingClientRect = () => ({ ...was, top: was.top - 15 });
  put(fx, 5);
  await rest(900);
  assert.deepEqual(await left(fx), [6, 0]);
});

test('what comes in during a drag waits for it, and then says that it changed', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  put(fx, 20);
  const [{ stroke_id: id }] = await fx.lines();
  fx.box().dispatch('pointerdown', { ...ON, target: fx.box() });
  fx.box().dispatch('pointermove', { ...ON, clientX: 50 });
  const gone = { drawing: fx.ink.id, lines: [{ id, rev: 1, parts: [] }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: gone });
  await fx.ws.load();
  assert.equal(isPicked(fx), true, 'the screen stays as it is under the pointer');
  fx.box().dispatch('pointerup', { ...ON, clientX: 50 });
  await rest(60);
  assert.match(fx.said(), /changed since/);
  assert.deepEqual([(await fx.lines()).length, isPicked(fx)], [0, false]);
});

test('a drawing from before they kept their shape is in the list of its note', async (t) => {
  const fx = await openRealScreen(t, 'gate');
  const body = { target_id: 'gate', anchor_space: 'element', strokes: [LINE] };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  await fx.press('more-marks').catch(() => fx.press('note-marks'));
  assert.ok(fx.byKey(`ink-pick-${ink.id}`));
});

test('Delete right after an arrow key deletes, and two quick colours both count', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  put(fx, 20);
  fx.press('ink-blue');
  fx.press('ink-green');
  await rest(80);
  assert.equal((await fx.lines())[0].color, '#22c55e');
  await key(fx, 'ArrowRight');
  await key(fx, 'Delete');
  await rest(80);
  assert.equal((await fx.lines()).length, 0);
});

test('choosing a highlight lets go of the drawing', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, { content_json: { note: 'Fix the hinge.' } });
  const add = [{ id: 'mark-one-000', part: 'note', start: 8, end: 13, color: 'yellow', words: 'hinge' }];
  await fx.api(`${HERE}/marks?by=another-one`, { method: 'POST', body: { node_id: 'gate', expected_rev: 2, add } });
  await fx.ws.load();
  await fx.select('gate');
  await fx.press('item-marks');
  const row = fx.byKey('mark-mark-one-000');
  await fx.clickOn();
  assert.equal(isPicked(fx), true);
  await fx.click(row);
  assert.equal(isPicked(fx), false);
});

test('Esc during a drag shows the drawing where it was', async (t) => {
  const fx = await open(t);
  await fx.clickOn();
  put(fx, 20);
  fx.box().dispatch('pointerdown', { ...ON, target: fx.box() });
  fx.box().dispatch('pointermove', { ...ON, clientX: 60 });
  await key(fx, 'Escape');
  fx.box().dispatch('pointerup', { ...ON, clientX: 60 });
  await rest();
  const shown = fx.all().filter((el) => el.dataset.drawing === fx.ink.id);
  assert.deepEqual([shown.length > 0, shown.some((el) => el.style.visibility === 'hidden')], [true, false]);
  assert.equal((await fx.lines())[0].rev, 1);
});

test('a typed angle is the same for each picked drawing, and drawings turned in different ways join upright', async (t) => {
  const fx = await openTwo(t);
  await fx.clickOn();
  await fx.press('ink-align');
  const type = async (value) => {
    Object.assign(fx.byKey('turn-angle'), { value }).onchange();
    await rest(60);
  };
  await type('10');
  await fx.pressKey('Escape', { ctrlKey: false });
  fx.picks().also = [fx.other];
  fx.ws.inner().drawMarks();
  await fx.press('ink-align');
  assert.equal(fx.byKey('turn-angle').value, '', 'they have no angle together');
  const angles = async () =>
    Promise.all(
      [fx.ink.id, fx.other].map(
        async (id) => JSON.parse((await fx.api(`${HERE}/nodes/${id}`)).node.properties_json).turn,
      ),
    );
  await type('30');
  assert.deepEqual([await angles(), fx.byKey('turn-angle').value], [[30, 30], '30']);
  await fx.pressKey('z');
  await rest(60);
  assert.deepEqual(await angles(), [10, undefined]);
  await fx.pressKey('Escape', { ctrlKey: false });
  await fx.press('ink-join');
  await rest(60);
  assert.deepEqual([await fx.counts(), (await angles()).filter(Boolean)], [[2, 0], []]);
});

test('dragging a drawing does not measure the others, however many there are', async (t) => {
  const fx = await open(t);
  const body = { target_id: 'seeds', anchor_space: 'element', strokes: [LINE], kept: { as: 'card', w: 100 } };
  await fx.api(`${HERE}/ink/annotate?by=another-two`, { method: 'POST', body });
  await fx.ws.load();
  const pictureOn = (id) =>
    fx
      .all(fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root')))
      .find((el) => el.classList.contains('tk-kept-ink'));
  const other = pictureOn('seeds');
  assert.ok(other, 'it is on the screen');
  await fx.clickOn();
  assert.equal(isPicked(fx), true);
  const real = other.getBoundingClientRect;
  let count = 0;
  other.getBoundingClientRect = (...given) => ((count += 1), real.apply(other, given));
  const box = fx.box();
  box.dispatch('pointerdown', { ...ON, target: box });
  // The magnets look at the others once, at the start.
  count = 0;
  for (let i = 1; i <= 20; i += 1) box.dispatch('pointermove', { ...ON, clientX: ON.clientX + i * 5 });
  assert.equal(count, 0);
  box.dispatch('pointercancel', { ...ON });
  const { drawings, local } = fx.ws.inner();
  const node = (id) => local.nodes.find((one) => one.id === id);
  assert.deepEqual([drawings.in(node('seeds')).length, count], [1, 0], 'nor does the list of them');
});
