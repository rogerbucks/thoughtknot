// Requirements: container_layouts
// Selecting several items and putting them in a group, pressed on the real screen (#3366).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { openRealScreen as open, untilQuiet as wait } from './note-screen-fixture.mjs';

const itemsOf = (fx, id) => fx.all().filter((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const picked = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('is-picked'))
    .map((el) => el.dataset.nodeId);
const barSays = (fx) => fx.all().find((el) => el.classList.contains('tk-pick-count'))?.textContent;
/** A press as the browser sends it: the page can take it before the item hears of it. */
function press(fx, el, more = {}) {
  let taken = false;
  const ev = { target: el, preventDefault() {}, stopPropagation: () => (taken = true), ...more };
  el.closest('.tk-tree-host').dispatch('click', ev);
  if (!taken) el.onclick?.({ stopPropagation() {}, target: el });
}
const add = (fx, id, key = 'shiftKey') => press(fx, itemsOf(fx, id)[0], { [key]: true });
const group = async (fx) => {
  await fx.press('pick-group');
  await wait();
};

test('a press with Shift, Ctrl or Command adds an item or takes it off, starting from the selected one', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  add(fx, 'jobs');
  assert.deepEqual([picked(fx), barSays(fx)], [['jobs', 'diary'], '2 selected']);
  add(fx, 'diary', 'ctrlKey');
  assert.deepEqual([picked(fx), barSays(fx)], [['jobs'], '1 selected']);
  add(fx, 'jobs', 'metaKey');
  assert.deepEqual([picked(fx), barSays(fx)], [[], undefined]);
  assert.equal(fx.byKey('title').textContent, 'garden', 'nothing was opened');
});

test('Group puts them under a heading that is ready to be named, as one step of Undo', async (t) => {
  const fx = await open(t);
  add(fx, 'diary');
  add(fx, 'jobs');
  await group(fx);
  const [{ child_id: id }] = listPlacements(fx.db, { parentId: 'garden' });
  assert.deepEqual([fx.inside('garden'), fx.inside(id)], [[id], ['jobs', 'diary']]);
  assert.deepEqual([fx.doc.activeElement.textContent, picked(fx)], ['New group', []]);
  assert.match(fx.said(), /2 items are in a new group\. Give it a name/);
  assert.ok(fx.refreshed.length > 0);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('Select in the menu lets plain presses add items, and a press inside a note means that note', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-pick');
  assert.equal(barSays(fx), '1 selected');
  press(fx, itemsOf(fx, 'gate')[0]);
  assert.deepEqual(picked(fx), ['jobs', 'diary']);
  press(fx, itemsOf(fx, 'gate')[0]);
  press(fx, itemsOf(fx, 'diary')[0]);
  assert.equal(barSays(fx), 'Press items to select');
  assert.equal(fx.byKey('pick-group').disabled, true);
  await fx.press('pick-done');
  assert.equal(barSays(fx), undefined);
});

test('items of two notes can not be selected together, and the app says why', async (t) => {
  const fx = await open(t);
  add(fx, 'gate');
  add(fx, 'diary');
  assert.deepEqual(picked(fx), ['gate']);
  assert.match(fx.said(), /Select items that are in the same note/);
  await group(fx);
  assert.equal(fx.inside('jobs').length, 2);
});

test('when an item was moved since, nothing is grouped, it says so, and the next try works', async (t) => {
  const fx = await open(t);
  add(fx, 'diary');
  add(fx, 'jobs');
  const { id, rev } = listPlacements(fx.db, { parentId: 'garden' })[0];
  await fx.api(`/api/core/research/placements/${id}?by=device-of-the-phone`, {
    method: 'PATCH',
    body: { expected_rev: rev, patch: { order_idx: 5 } },
  });
  await group(fx);
  assert.match(fx.said(), /That did not work: Some of these items have changed or moved since/);
  assert.deepEqual([fx.inside('garden').length, picked(fx).length], [2, 2]);
  await group(fx);
  assert.equal(fx.inside('garden').length, 1);
});

test('Space selects from the keyboard, Escape lets go, and opening a note does too', async (t) => {
  const fx = await open(t);
  const space = (id, more) => {
    const [el] = itemsOf(fx, id);
    el.closest('.tk-tree-host').dispatch('keydown', { key: ' ', target: el, ...more });
  };
  space('diary', {});
  assert.deepEqual(picked(fx), []);
  space('diary', { shiftKey: true });
  space('jobs', {});
  assert.deepEqual(picked(fx), ['jobs', 'diary']);
  assert.ok(await fx.pressKey('Escape', { ctrlKey: false }));
  assert.deepEqual(picked(fx), []);
  add(fx, 'jobs');
  await fx.ws.focusContainer('allotment');
  assert.equal(barSays(fx), undefined);
});

test('an assistant’s window is not offered it', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await fx.select('diary');
  assert.equal(fx.byKey('item-pick'), undefined);
  add(fx, 'diary');
  assert.deepEqual(picked(fx), []);
});

test('a name being typed is saved when another item is added to the selection', async (t) => {
  const fx = await open(t);
  add(fx, 'diary');
  await group(fx);
  const [{ child_id: id }] = listPlacements(fx.db, { parentId: 'garden' }).filter((p) => p.child_id !== 'jobs');
  fx.doc.activeElement.textContent = 'Water';
  add(fx, 'jobs');
  await wait();
  assert.equal(fx.repo.getNode(id).title, 'Water');
  assert.deepEqual(picked(fx).sort(), ['jobs', id].sort());
});

test('Escape closes an open menu first, and only then unselects', async (t) => {
  const fx = await open(t);
  add(fx, 'diary');
  await fx.press('more');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(barSays(fx), '1 selected');
  assert.equal(fx.isOpen('more'), false);
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(barSays(fx), undefined);
});

test("Shift and a press on the open note's own words, or in a text field, is left to the browser", async (t) => {
  const fx = await open(t);
  const root = fx.all().find((el) => el.classList.contains('is-root'));
  press(fx, root.children.at(-1), { shiftKey: true });
  assert.deepEqual([picked(fx), barSays(fx)], [[], undefined]);
  const field = fx.doc.createElement('input');
  itemsOf(fx, 'diary')[0].appendChild(field);
  press(fx, field, { shiftKey: true });
  assert.deepEqual(picked(fx), []);
});

test('a note inside this one can be opened with Ctrl and Enter, and selected with Shift and Space', async (t) => {
  const fx = await open(t);
  const [jobs] = itemsOf(fx, 'jobs');
  const key = (name, more = {}) =>
    jobs.closest('.tk-tree-host').dispatch('keydown', {
      key: name,
      target: jobs,
      preventDefault() {},
      stopPropagation() {},
      ...more,
    });
  key(' ', { shiftKey: true });
  assert.deepEqual(picked(fx), ['jobs']);
  key('Escape');
  await fx.press('pick-done');
  key('Enter', { ctrlKey: true });
  assert.equal(fx.byKey('title').textContent, 'jobs');
});

test('the menu of selected items closes also when they have gone meanwhile', async (t) => {
  for (const isByMenu of [false, true]) {
    const fx = await open(t);
    if (isByMenu) {
      await fx.select('diary');
      await fx.press('item-pick');
    } else add(fx, 'diary');
    await fx.press('pick-move');
    assert.ok(fx.isOpen('item'));
    fx.repo.softDeleteNode('diary');
    await fx.ws.load();
    assert.deepEqual(fx.ws.inner().local.picked?.ids, isByMenu ? [] : undefined);
    await fx.click(fx.byKey('item-close'));
    assert.ok(!fx.isOpen('item'));
  }
});

test('a press on an empty place lets go of what is selected', async (t) => {
  const fx = await open(t);
  const scroll = fx.all().find((el) => el.classList.contains('tk-note-scroll'));
  const empty = fx.all().find((el) => el.classList.contains('tk-stage2-body'));
  const at = { clientX: 5, clientY: 5 };
  const pressOut = async (target, more = {}) => {
    scroll.dispatch('pointerdown', { target, ...at });
    scroll.dispatch('click', { target, stopPropagation() {}, ...at, ...more });
    await wait();
  };
  const selected = () => fx.all().filter((el) => el.classList.contains('is-selected')).length;
  await fx.select('diary');
  await pressOut(empty, { clientX: 60 });
  assert.equal(selected(), 1, 'the end of a drag is not a press');
  await pressOut(empty);
  assert.equal(selected(), 0);
  add(fx, 'jobs');
  add(fx, 'diary');
  assert.equal(picked(fx).length, 2);
  await pressOut(empty);
  assert.deepEqual(picked(fx), []);
});
