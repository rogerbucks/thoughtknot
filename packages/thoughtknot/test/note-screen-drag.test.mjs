// Requirements: container_layouts
// Dragging an item onto a note, by mouse and by touch, on the real screen (#3369).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const HELD = 380;
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const chip = (fx) => fx.all().find((el) => el.classList.contains('tk-drag-chip'));
const says = (fx) => fx.all().find((el) => el.classList.contains('tk-drag-say'))?.textContent;
const FAR = { clientX: 60, clientY: 60 };

/** Picks an item up with the mouse and brings it over another element. */
async function carry(fx, id, over, more = {}) {
  await fx.point('pointerdown', itemOf(fx, id));
  await fx.point('pointermove', over, { ...FAR, ...more });
}

test('an item held over a note goes inside it, and can be undone', async (t) => {
  const fx = await open(t);
  await carry(fx, 'diary', itemOf(fx, 'jobs'));
  assert.equal(says(fx), 'Hold: Put inside "jobs"');
  await wait(HELD);
  assert.equal(says(fx), 'Put inside "jobs"', 'it says what will happen before it does');
  assert.ok(itemOf(fx, 'jobs').classList.contains('is-ready'));
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs'], ['gate', 'seeds', 'diary']]);
  assert.ok(!chip(fx), 'nothing is left of the drag');
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('letting go without holding, and Escape, put the item back', async (t) => {
  const fx = await open(t);
  await carry(fx, 'diary', itemOf(fx, 'jobs'));
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
  await carry(fx, 'diary', itemOf(fx, 'jobs'));
  await wait(HELD);
  assert.ok(await fx.pressKey('Escape', { ctrlKey: false }));
  assert.ok(!chip(fx) && !itemOf(fx, 'diary').classList.contains('is-lifted'));
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('Option or Alt shows the item there as well', async (t) => {
  const fx = await open(t);
  await carry(fx, 'diary', itemOf(fx, 'jobs'));
  await wait(HELD);
  await fx.pressKey('Alt', { ctrlKey: false });
  assert.equal(says(fx), 'Also show in "jobs"');
  await fx.pressKey('Alt', { ctrlKey: false, type: 'keyup' });
  assert.equal(says(fx), 'Put inside "jobs"');
  await fx.pressKey('Alt', { ctrlKey: false });
  await fx.point('pointerup', itemOf(fx, 'jobs'), { ...FAR, altKey: true });
  assert.deepEqual(
    [fx.inside('garden'), fx.inside('jobs')],
    [
      ['jobs', 'diary'],
      ['gate', 'seeds', 'diary'],
    ],
  );
});

test('the bar at the top stands for the open note, so an item can be taken out to it', async (t) => {
  const fx = await open(t);
  const bar = fx.byKey('title');
  await carry(fx, 'gate', bar);
  await wait(HELD);
  assert.equal(says(fx), 'Move out, into "garden"');
  await fx.point('pointerup', bar, FAR);
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs', 'gate', 'diary'], ['seeds']]);
});

test('a note is not offered itself, what it holds, or the note it is in', async (t) => {
  const fx = await open(t);
  for (const [id, over] of [
    ['jobs', 'jobs'],
    ['jobs', 'gate'],
    ['gate', 'jobs'],
  ]) {
    await carry(fx, id, itemOf(fx, over));
    await wait(HELD);
    assert.equal(says(fx), 'Hold over a note to put it inside', `${id} over ${over}`);
    await fx.point('pointerup', itemOf(fx, over), FAR);
  }
  assert.deepEqual(
    [fx.inside('garden'), fx.inside('jobs')],
    [
      ['jobs', 'diary'],
      ['gate', 'seeds'],
    ],
  );
});

test('all the selected items go when one of them is dragged', async (t) => {
  const fx = await open(t);
  const pick = (id) =>
    itemOf(fx, id)
      .closest('.tk-tree-host')
      .dispatch('click', { target: itemOf(fx, id), shiftKey: true });
  pick('gate');
  pick('seeds');
  await carry(fx, 'gate', itemOf(fx, 'diary'));
  assert.ok(chip(fx).children[0].textContent === '2 items');
  await wait(HELD);
  await fx.point('pointerup', itemOf(fx, 'diary'), FAR);
  assert.deepEqual([fx.inside('jobs'), fx.inside('diary')], [[], ['gate', 'seeds']]);
});

test('a finger picks an item up by holding it, and moving at once scrolls instead', async (t) => {
  const fx = await open(t);
  const touch = { pointerType: 'touch' };
  await fx.point('pointerdown', itemOf(fx, 'diary'), touch);
  await fx.point('pointermove', itemOf(fx, 'jobs'), { ...touch, ...FAR });
  await wait(HELD);
  assert.ok(!chip(fx), 'it scrolls');
  await fx.point('pointerdown', itemOf(fx, 'diary'), touch);
  await wait(HELD);
  assert.ok(chip(fx) && itemOf(fx, 'diary').classList.contains('is-lifted'));
  await fx.point('pointermove', itemOf(fx, 'jobs'), { ...touch, ...FAR });
  await wait(HELD);
  await fx.point('pointerup', itemOf(fx, 'jobs'), { ...touch, ...FAR });
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds', 'diary']);
});

test('a short press still only selects, and an assistant can not drag', async (t) => {
  const fx = await open(t);
  await fx.point('pointerdown', itemOf(fx, 'diary'));
  await fx.point('pointermove', itemOf(fx, 'diary'), { clientX: 3 });
  await fx.point('pointerup', itemOf(fx, 'diary'));
  await fx.pressOn(itemOf(fx, 'diary'));
  assert.ok(itemOf(fx, 'diary').classList.contains('is-selected'));
  const ai = await open(t, 'garden', { assistant: true });
  await carry(ai, 'diary', itemOf(ai, 'jobs'));
  assert.ok(!chip(ai));
});

test('an item that an area lists, and two other notes hold, can only be shown in one more', async (t) => {
  const fx = await open(t, 'garden', { area: true });
  for (const id of ['shed', 'loft']) {
    fx.repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'house' });
  }
  const props = { _legacy_collection: 'items' };
  fx.repo.createNode({
    id: 'hose',
    role: 'element',
    kind: 'note',
    title: 'hose',
    topic: 'garden',
    properties_json: props,
  });
  for (const id of ['shed', 'loft']) fx.repo.createPlacement({ parent_id: id, child_id: 'hose', order_idx: 0 });
  await fx.ws.load();
  await carry(fx, 'hose', itemOf(fx, 'jobs'));
  await wait(HELD);
  assert.equal(says(fx), 'Also show in "jobs"');
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.deepEqual([fx.inside('shed'), fx.inside('jobs')], [['hose'], ['gate', 'seeds', 'hose']]);
});

test('a pen holds first as a finger does, and an assistant can still select the words by a long press', async (t) => {
  const fx = await open(t);
  const pen = { pointerType: 'pen' };
  await fx.point('pointerdown', itemOf(fx, 'diary'), pen);
  await fx.point('pointermove', itemOf(fx, 'jobs'), { ...pen, ...FAR });
  assert.ok(!chip(fx), 'it scrolls');
  const canDrag = (it) => it.all().some((el) => el.closest('.can-drag'));
  assert.ok(canDrag(fx) && !canDrag(await open(t, 'garden', { assistant: true })));
});

test('the note scrolls while an item is held near its top or bottom', async (t) => {
  const fx = await open(t);
  const scroll = fx.all().find((el) => el.classList.contains('tk-note-scroll'));
  scroll.scrollTop = 100;
  scroll.getBoundingClientRect = () => ({ top: 0, bottom: 500 });
  const frames = [];
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  t.after(() => delete globalThis.requestAnimationFrame);
  await carry(fx, 'diary', itemOf(fx, 'jobs'), { clientY: 480 });
  frames.pop()();
  const down = scroll.scrollTop;
  await fx.point('pointermove', itemOf(fx, 'jobs'), { ...FAR, clientY: 10 });
  frames.pop()();
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.ok(down > 100 && scroll.scrollTop < down, `${down}, ${scroll.scrollTop}`);
});
