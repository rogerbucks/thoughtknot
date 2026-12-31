// Requirements: container_layouts
// The order of items from the menu and the keyboard, on the real screen (#3398).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const shown = (fx, id = 'garden') =>
  fx
    .all()
    .filter((el) => el.dataset.nodeId && el.parentElement.closest('[data-node-id]')?.dataset.nodeId === id)
    .map((el) => el.dataset.nodeId)
    .join(' ');
const HERE = '/api/core/research';

async function openFour(t, options) {
  const fx = await open(t, 'garden', options);
  for (const [i, id] of ['rake', 'hoe'].entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, order_idx: 5 + i });
  }
  await fx.ws.load();
  return fx;
}
const altKey = async (fx, key) => {
  const taken = await fx.pressKey(key, { ctrlKey: false, altKey: true });
  await wait();
  return taken;
};

test('First, Earlier, Later and Last each move the selected item, in one step of Undo', async (t) => {
  const fx = await openFour(t);
  assert.equal(shown(fx), 'jobs diary rake hoe');
  for (const [way, wanted, said] of [
    ['first', 'rake jobs diary hoe', 'Moved "rake" to 1 of 4.'],
    ['later', 'jobs rake diary hoe', 'Moved "rake" to 2 of 4.'],
    ['last', 'jobs diary hoe rake', 'Moved "rake" to 4 of 4.'],
    ['earlier', 'jobs diary rake hoe', 'Moved "rake" to 3 of 4.'],
  ]) {
    await fx.select('rake');
    await fx.press('item-more');
    await fx.press(`item-order-${way}`);
    await wait();
    assert.equal(shown(fx), wanted);
    assert.ok(fx.said().includes(said), fx.said());
    assert.ok(itemOf(fx, 'rake').classList.contains('is-selected'), 'it can be moved on from there');
  }
  await fx.click(fx.toastButton('Undo'));
  assert.equal(shown(fx), 'jobs diary hoe rake');
});

test('an item that shows as a link, because it is elsewhere on the screen, counts in the order', async (t) => {
  const fx = await openFour(t);
  fx.repo.createNode({ id: 'club', role: 'container', kind: 'note', title: 'club', topic: 'garden' });
  for (const parent_id of ['garden', 'jobs']) fx.repo.createPlacement({ parent_id, child_id: 'club', order_idx: 90 });
  await fx.ws.load();
  const links = fx.all().filter((el) => el.dataset.chipFor === 'club');
  assert.equal(links.length, 1);
  const count = shown(fx, 'jobs').split(' ').length;
  await fx.select('gate');
  await fx.press('item-more');
  await fx.press('item-order-last');
  await wait();
  assert.ok(fx.said().includes(`to ${count + 1} of ${count + 1}`), fx.said());
});

test('what does nothing can’t be pressed, and one item alone has no order', async (t) => {
  const fx = await openFour(t);
  await fx.select('hoe');
  await fx.press('item-more');
  const off = ['first', 'earlier', 'later', 'last'].map((way) => fx.byKey(`item-order-${way}`).disabled);
  assert.deepEqual(off, [false, false, true, true]);
  await fx.ws.focusContainer('allotment');
  await fx.select('diary');
  await fx.press('item-more');
  assert.ok(!fx.byKey('item-order-first'));
});

test('Alt with Up and Down moves an item, also when pressed quickly', async (t) => {
  const fx = await openFour(t);
  await fx.select('diary');
  assert.equal(await altKey(fx, 'ArrowUp'), true);
  assert.equal(shown(fx), 'diary jobs rake hoe');
  void altKey(fx, 'ArrowDown');
  await altKey(fx, 'ArrowDown');
  await wait(200);
  assert.equal(shown(fx), 'jobs rake diary hoe');
  assert.equal(await altKey(fx, 'ArrowLeft'), false, 'which goes back in some browsers');
});

test('Alt with Up and Down moves the item that was pressed, but not from a box to type in', async (t) => {
  const fx = await openFour(t);
  await fx.select('diary');
  fx.doc.activeElement = fx.doc.body;
  assert.equal(await altKey(fx, 'ArrowUp'), true);
  assert.equal(shown(fx), 'diary jobs rake hoe');
  fx.doc.activeElement = fx.doc.createElement('input');
  assert.equal(await altKey(fx, 'ArrowDown'), false);
  assert.equal(shown(fx), 'diary jobs rake hoe');
});

test('an item of a sorted note can be moved, which ends the sort and keeps what was on the screen', async (t) => {
  const fx = await openFour(t);
  const body = {
    ...{ target_container_id: 'garden', owner_id: 'app:options', persistence: 'saved' },
    deltas_json: { v: 1, sort: [{ field: 'name', part: null, down: false }] },
  };
  await fx.api(`${HERE}/view-overrides?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  assert.equal(shown(fx), 'diary hoe jobs rake');
  await fx.select('rake');
  await fx.press('item-more');
  await fx.press('item-order-first');
  await wait();
  assert.equal(shown(fx), 'rake diary hoe jobs');
  assert.match(fx.said(), /no longer sorted/);
  await fx.click(fx.toastButton('Undo'));
  await wait();
  assert.equal(shown(fx), 'diary hoe jobs rake', 'both come back together');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'rake', 'hoe']);
});

test('several selected items move together, and an assistant’s window offers nothing', async (t) => {
  const fx = await openFour(t);
  for (const id of ['diary', 'hoe']) {
    const target = itemOf(fx, id);
    target
      .closest('.tk-tree-host')
      .dispatch('click', { target, shiftKey: true, preventDefault() {}, stopPropagation() {} });
  }
  await fx.press('pick-move');
  await fx.press('pick-order-first');
  await wait();
  assert.equal(shown(fx), 'diary hoe jobs rake');
  const other = await openFour(t, { assistant: true });
  await other.select('rake');
  await other.press('item-more');
  assert.ok(!other.byKey('item-order-first'));
  assert.equal(await altKey(other, 'ArrowUp'), false);
});

test('an item that changed somewhere else is not moved, and the screen shows it as it is now', async (t) => {
  const fx = await openFour(t);
  await fx.select('rake');
  await fx.press('item-more');
  const at = `${HERE}/placements/${encodeURIComponent('garden>rake')}?by=another-one`;
  await fx.api(at, { method: 'PATCH', body: { expected_rev: 1, patch: { order_idx: -1 } } });
  await fx.press('item-order-last');
  await wait();
  assert.equal(shown(fx), 'rake jobs diary hoe');
  assert.match(fx.said(), /changed or moved since/);
});

test('items with the same number move from where the screen shows them, whatever their ids are', async (t) => {
  const fx = await open(t, 'garden');
  for (const [id, title] of [
    ['plc-a', 'rake'],
    ['plc-B', 'hoe'],
    ['plc_c', 'saw'],
  ]) {
    fx.repo.createNode({ id: title, role: 'element', kind: 'note', title, topic: 'garden' });
    fx.repo.createPlacement({ id, parent_id: 'garden', child_id: title, order_idx: 50 });
  }
  await fx.ws.load();
  const was = shown(fx).split(' ');
  assert.deepEqual(was, fx.inside('garden'));
  await fx.select(was.at(-1));
  await altKey(fx, 'ArrowUp');
  const wanted = [...was.slice(0, -2), was.at(-1), was.at(-2)];
  assert.deepEqual(shown(fx).split(' '), wanted);
  assert.deepEqual(fx.inside('garden'), wanted);
});
