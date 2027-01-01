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
  assert.equal(says(fx), 'Hold: Put inside "jobs", after "seeds"');
  await wait(HELD);
  assert.equal(says(fx), 'Put inside "jobs", after "seeds"', 'it says what will happen before it does');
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
  assert.equal(says(fx), 'Also show in "jobs", after "seeds"');
  await fx.pressKey('Alt', { ctrlKey: false, type: 'keyup' });
  assert.equal(says(fx), 'Put inside "jobs", after "seeds"');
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
    lay(fx, LIST);
    await carry(fx, id, itemOf(fx, over), { clientX: 20, clientY: 130 });
    await wait(HELD);
    assert.equal(says(fx), 'Drag between items, or hold over a note', `${id} over ${over}`);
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
  assert.equal(says(fx), 'Also show in "jobs", after "seeds"');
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
  // The first one only shows what is in the hand.
  const box = fx.all().find((el) => el.classList.contains('tk-drag-copy'));
  assert.ok(box && chip(fx).style.visibility === 'hidden');
  frames.pop()();
  frames.pop()();
  assert.equal(chip(fx).style.visibility, '');
  const down = scroll.scrollTop;
  await fx.point('pointermove', itemOf(fx, 'jobs'), { ...FAR, clientY: 10 });
  frames.pop()();
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.ok(down > 100 && scroll.scrollTop < down, `${down}, ${scroll.scrollTop}`);
});

test('an item that is let go before the screen was drawn goes where it was let go all the same', async (t) => {
  const fx = await open(t);
  lay(fx, LIST);
  globalThis.requestAnimationFrame = () => 1;
  t.after(() => delete globalThis.requestAnimationFrame);
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(20, 280));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(20, 45));
  assert.ok(line(fx).hidden, 'nothing was looked for yet');
  const before = fx.inside('garden');
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(20, 45));
  await new Promise((done) => setTimeout(done, 50));
  const after = fx.inside('garden');
  assert.ok(before.indexOf('diary') > before.indexOf('jobs'));
  assert.ok(after.indexOf('diary') < after.indexOf('jobs'));
});

/** Gives items a place on the screen, as `[left, top, width, height]`. */
function lay(fx, boxes) {
  for (const [id, [left, top, width, height]] of Object.entries(boxes)) {
    const box = { left, top, width, height, right: left + width, bottom: top + height };
    for (const el of fx.all().filter((one) => one.dataset.nodeId === id)) el.getBoundingClientRect = () => box;
  }
}
const LIST = {
  garden: [0, 0, 400, 400],
  jobs: [0, 40, 400, 200],
  gate: [10, 80, 380, 60],
  seeds: [10, 150, 380, 60],
  diary: [0, 250, 400, 60],
};
const at = (clientX, clientY) => ({ clientX, clientY });
const hint = (fx) => fx.all().find((el) => el.classList.contains('tk-drag-hint'))?.textContent;
const line = (fx) => fx.all().find((el) => el.classList.contains('tk-drop-line'));

test('letting go at the edge of an item puts it before or after that one at once, and Undo puts it back', async (t) => {
  const fx = await open(t);
  lay(fx, LIST);
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(20, 280));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(20, 45));
  assert.deepEqual([says(fx), hint(fx), line(fx).hidden], ['Move before "jobs"', '', false]);
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(20, 45));
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs']);
  assert.match(fx.said(), /Moved "diary" to 1 of 2\./);
  assert.ok(!line(fx) && !chip(fx));
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('the middle of a plain note offers both: beside it at once, and inside it after a hold', async (t) => {
  const fx = await open(t);
  lay(fx, LIST);
  await fx.point('pointerdown', itemOf(fx, 'jobs'), at(20, 45));
  await fx.point('pointermove', itemOf(fx, 'diary'), at(20, 285));
  assert.deepEqual([says(fx), hint(fx)], ['Move after "diary"', 'Hold: Put inside "diary"']);
  await fx.point('pointerup', itemOf(fx, 'diary'), at(20, 285));
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs']);
});

test('held over a note, an item goes to the exact place between what is in it', async (t) => {
  const fx = await open(t);
  lay(fx, LIST);
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(20, 280));
  await fx.point('pointermove', itemOf(fx, 'gate'), at(20, 130));
  // The gate is a plain note as well, so its middle would be for inside it. This is its lower edge.
  assert.equal(says(fx), 'Hold: Put inside "jobs", after "gate"');
  assert.equal(line(fx).hidden, true);
  await wait(HELD);
  assert.equal(line(fx).hidden, false);
  await fx.point('pointerup', itemOf(fx, 'gate'), at(20, 130));
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs'], ['gate', 'diary', 'seeds']]);
});

test('an item comes out of a note to an exact place without a hold', async (t) => {
  const fx = await open(t);
  lay(fx, LIST);
  await fx.point('pointerdown', itemOf(fx, 'gate'), at(20, 100));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(5, 42));
  assert.equal(says(fx), 'Move out, into "garden", before "jobs"');
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(5, 42));
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['gate', 'jobs', 'diary'], ['seeds']]);
});

test('beside each other in a grid, before is the left half', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('garden', 1, { default_layout: 'grid' });
  await fx.ws.load();
  lay(fx, { garden: [0, 0, 400, 200], jobs: [0, 0, 190, 100], diary: [200, 0, 190, 100] });
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(300, 50));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(5, 90));
  assert.equal(says(fx), 'Move before "jobs"');
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(5, 90));
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs']);
});

test('in a note that is read from the right, before is the right half', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('garden', 1, { default_layout: 'grid' });
  await fx.ws.load();
  lay(fx, { garden: [0, 0, 400, 200], jobs: [210, 0, 190, 100], diary: [0, 0, 190, 100] });
  fx.all().find((el) => el.classList.contains('is-root')).dataset.way = 'rtl';
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(100, 50));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(395, 90));
  assert.equal(says(fx), 'Move before "jobs"');
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(395, 90));
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs']);
});

test('nothing is offered where the item is already', async (t) => {
  const fx = await open(t);
  lay(fx, LIST);
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(20, 280));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(20, 238));
  assert.deepEqual([says(fx), line(fx).hidden], ['Drag between items, or hold over a note', true]);
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(20, 238));
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('in columns an item goes to the top of the next column, also where that is the same place in the order', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('garden', 1, { default_layout: 'columns' });
  fx.db.db.prepare("UPDATE placements SET col = 1 WHERE id = 'garden>diary'").run();
  await fx.ws.load();
  lay(fx, { garden: [0, 0, 400, 200], jobs: [0, 0, 190, 100], diary: [200, 0, 190, 100] });
  await fx.point('pointerdown', itemOf(fx, 'jobs'), at(20, 5));
  await fx.point('pointermove', itemOf(fx, 'diary'), at(205, 50));
  assert.equal(says(fx), 'Move before "diary"');
  await fx.point('pointerup', itemOf(fx, 'diary'), at(205, 50));
  const cols = fx.db.db
    .prepare("SELECT col FROM placements WHERE parent_id = 'garden' ORDER BY order_idx")
    .pluck()
    .all();
  assert.deepEqual(
    [fx.inside('garden'), cols],
    [
      ['jobs', 'diary'],
      [1, 1],
    ],
  );
});

test('under headings, the field says where an item goes, so no order is offered', async (t) => {
  const fx = await open(t);
  const deltas = { v: 1, group: { field: 'checked', part: null } };
  const body = { target_container_id: 'garden', owner_id: 'app:options', persistence: 'saved', deltas_json: deltas };
  await fx.api('/api/core/research/view-overrides?by=another-one', { method: 'POST', body });
  await fx.ws.load();
  assert.ok(fx.all().some((el) => el.classList.contains('tk-g-head')));
  lay(fx, LIST);
  await fx.point('pointerdown', itemOf(fx, 'diary'), at(20, 280));
  await fx.point('pointermove', itemOf(fx, 'jobs'), at(20, 45));
  assert.match(says(fx), /^Hold: Put inside "jobs"/);
  await fx.point('pointerup', itemOf(fx, 'jobs'), at(20, 45));
  await fx.select('diary');
  await fx.press('item-more');
  assert.ok(!fx.byKey('item-order-first') && fx.byKey('item-inside'));
});

test('the Move button drags the selected item, and lists the other ways', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const button = fx.byKey('item-move');
  const host = button.closest('.tk-note-screen');
  assert.ok(host.classList.contains('can-move'), 'the pointer is a hand on it');
  const press = { target: button, pointerId: 1, pointerType: 'touch', button: 0, clientX: 0, clientY: 0 };
  host.dispatch('pointerdown', press);
  await fx.point('pointermove', itemOf(fx, 'jobs'), { ...FAR, pointerType: 'touch' });
  assert.equal(says(fx), 'Hold: Put inside "jobs", after "seeds"', 'a finger on it need not hold first');
  await wait(HELD);
  await fx.point('pointerup', itemOf(fx, 'jobs'), FAR);
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds', 'diary']);
  await fx.click(fx.toastButton('Undo'));
  await fx.select('diary');
  await wait(HELD);
  await fx.press('item-move');
  await fx.press('move-order-earlier');
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs']);
});
