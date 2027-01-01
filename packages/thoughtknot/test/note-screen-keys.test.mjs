// Requirements: container_layouts
// Moving between the items of a note with the keyboard, pressed on the real screen (#3374).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const box = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-box'));
const items = (fx) => fx.all().filter((el) => el.dataset.nodeId && !el.classList.contains('is-root'));
const chosen = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('is-selected'))
    .map((el) => el.dataset.nodeId);
const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** Presses a key where the focus is, and says whether the note took it. */
async function key(fx, name, more = {}) {
  let taken = false;
  const at = fx.doc.activeElement;
  const ev = { key: name, target: at, preventDefault: () => (taken = true), ...more };
  at.closest('.tk-tree-host').dispatch('keydown', ev);
  await wait();
  return taken;
}

/** The browser tells the page about the focus. The stand-in for it does not. */
const focus = (fx, el) => {
  el.focus();
  return fx.pressKey('', { type: 'focusin', target: el });
};

async function tabTo(fx, el) {
  const pressed = fx.pressKey('Tab', { ctrlKey: false });
  await Promise.all([pressed, focus(fx, el)]);
}

test('the items are one stop for Tab, which selects the one it comes to', async (t) => {
  const fx = await open(t);
  const stops = () => items(fx).filter((el) => el.tabIndex === 0);
  assert.equal(stops().length, 1);
  const [first] = stops();
  assert.ok(first === items(fx)[0]);
  await tabTo(fx, first);
  assert.deepEqual(chosen(fx), [first.dataset.nodeId]);
});

test('Left and Right go through every item, and Home and End to the first and the last', async (t) => {
  const fx = await open(t);
  const order = items(fx).map((el) => el.dataset.nodeId);
  assert.ok(order.length > 2);
  await tabTo(fx, items(fx)[0]);
  for (const id of order.slice(1)) {
    await key(fx, 'ArrowRight');
    assert.deepEqual([fx.doc.activeElement.dataset.nodeId, ...chosen(fx)], [id, id]);
    assert.equal(fx.doc.activeElement.tabIndex, 0);
  }
  assert.ok(await key(fx, 'ArrowRight'), 'nothing scrolls at the last one');
  assert.deepEqual(chosen(fx), [order.at(-1)]);
  await key(fx, 'Home');
  assert.deepEqual(chosen(fx), [order[0]]);
  await key(fx, 'End');
  await key(fx, 'ArrowLeft');
  assert.deepEqual(chosen(fx), [order.at(-2)]);
});

test('Down goes to the item below, and past the ones inside this one', async (t) => {
  const fx = await open(t);
  const put = (id, left, top, width, height) => {
    itemOf(fx, id).getBoundingClientRect = () => ({ left, top, width, height });
  };
  const place = (id, parent) => {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json: { note: 'x' } });
    fx.repo.createPlacement({ id: `p-${id}`, parent_id: parent, child_id: id, order_idx: 50 });
  };
  place('inside', 'jobs');
  place('below', 'garden');
  place('beside', 'garden');
  await fx.ws.load();
  // The items inside are drawn a moment later.
  await wait();
  for (const el of items(fx)) el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 });
  put('jobs', 0, 0, 100, 100);
  put('inside', 10, 40, 80, 20);
  put('beside', 110, 0, 100, 100);
  put('below', 0, 110, 100, 100);
  await tabTo(fx, itemOf(fx, 'jobs'));
  await key(fx, 'ArrowDown');
  assert.deepEqual(chosen(fx), ['below']);
  await key(fx, 'ArrowUp');
  assert.deepEqual(chosen(fx), ['jobs']);
  await key(fx, 'ArrowUp');
  assert.deepEqual(chosen(fx), ['jobs'], 'there is nothing above');
});

test('F2 changes the words, and Escape goes back to the item', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: { note: 'Week one.' } });
  await fx.ws.load();
  await tabTo(fx, itemOf(fx, 'diary'));
  assert.ok(await key(fx, 'F2'));
  assert.equal(box(fx).value, 'Week one.');
  box(fx).closest('.tk-note-screen').dispatch('keydown', { key: 'Escape' });
  await wait();
  assert.ok(!box(fx));
  assert.ok(fx.doc.activeElement === itemOf(fx, 'diary'));
  await key(fx, 'Escape');
  assert.deepEqual(chosen(fx), []);
});

test('Enter opens the item, also with Ctrl or Command', async (t) => {
  for (const more of [{}, { ctrlKey: true }, { metaKey: true }]) {
    const fx = await open(t);
    await tabTo(fx, itemOf(fx, 'jobs'));
    await key(fx, 'Enter', more);
    assert.equal(fx.byKey('title').textContent, 'jobs');
  }
});

test('where the words can not be changed, Enter opens the item', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await tabTo(fx, itemOf(fx, 'diary'));
  await key(fx, 'Enter');
  assert.equal(fx.byKey('title').textContent, 'diary');
});

test('one press on a note selects it, and a double press opens it', async (t) => {
  const fx = await open(t);
  itemOf(fx, 'jobs').onclick({ stopPropagation() {} });
  await wait();
  assert.deepEqual([fx.byKey('title').textContent, chosen(fx)], ['garden', ['jobs']]);
  const fold = itemOf(fx, 'jobs').querySelector('.tk-expander');
  itemOf(fx, 'jobs').ondblclick({ target: fold, stopPropagation() {} });
  assert.equal(fx.byKey('title').textContent, 'garden', 'folding it twice quickly does not open it');
  fx.ws.inner().local.picked = { ids: new Set() };
  itemOf(fx, 'jobs').ondblclick({ stopPropagation() {} });
  assert.equal(fx.byKey('title').textContent, 'garden', 'nor do two presses while several are picked');
  fx.ws.inner().local.picked = null;
  itemOf(fx, 'jobs').ondblclick({ stopPropagation() {} });
  await wait();
  assert.equal(fx.byKey('title').textContent, 'jobs');
});

test('a name is typed in only once its item is selected, and two presses in it then pick a word', async (t) => {
  const fx = await open(t);
  const title = itemOf(fx, 'diary').children[0].children[0];
  const down = (detail) => {
    let isStopped = false;
    title
      .closest('.tk-tree-host')
      .dispatch('mousedown', { target: title, detail, preventDefault: () => (isStopped = true) });
    return isStopped;
  };
  assert.ok(down(1), 'the first press puts no cursor in the name');
  assert.ok(fx.doc.activeElement === itemOf(fx, 'diary'));
  itemOf(fx, 'diary').onclick({ stopPropagation() {} });
  assert.ok(down(2), 'nor does the second of a double press');
  assert.ok(!down(1), 'a later one does');
  title.focus();
  assert.ok(!down(1) && !down(2), 'while it is typed in, the presses are left to it');
  let isKept = false;
  const stopPropagation = () => (isKept = true);
  title.closest('.tk-tree-host').dispatch('dblclick', { target: title, stopPropagation });
  assert.ok(isKept, 'and do not open the item');
});

test('keys in a title that is being typed are left to it', async (t) => {
  const fx = await open(t);
  const title = itemOf(fx, 'diary').children[0].children[0];
  await focus(fx, title);
  for (const name of ['Enter', 'ArrowRight', 'Home']) assert.equal(await key(fx, name), false, name);
  assert.ok(!box(fx));
});

test('while several are being selected, the arrows move and Space and Enter choose', async (t) => {
  const fx = await open(t);
  const picked = () =>
    fx
      .all()
      .filter((el) => el.classList.contains('is-picked'))
      .map((el) => el.dataset.nodeId);
  const [first, second] = ['jobs', 'diary'];
  await tabTo(fx, itemOf(fx, first));
  await key(fx, ' ', { shiftKey: true });
  assert.deepEqual(picked(), [first], 'the one the arrows came to is the first');
  while (fx.doc.activeElement !== itemOf(fx, second)) await key(fx, 'ArrowRight');
  await key(fx, 'Enter');
  assert.deepEqual(picked().toSorted(), [first, second].toSorted());
  assert.ok(!box(fx));
});

test('the focus stays on its item when the note is drawn again', async (t) => {
  const fx = await open(t);
  const old = itemOf(fx, 'jobs');
  await tabTo(fx, old);
  fx.doc.activeElement = null;
  await fx.ws.load();
  await wait();
  assert.ok(itemOf(fx, 'jobs') !== old);
  assert.ok(fx.doc.activeElement === itemOf(fx, 'jobs'));
  await focus(fx, fx.byKey('title'));
  fx.doc.activeElement = null;
  await fx.ws.load();
  assert.ok(!fx.doc.activeElement, 'it was somewhere else');
});

test('an item that is filtered out is not the stop for Tab', async (t) => {
  const fx = await open(t);
  const [first, second] = items(fx);
  await tabTo(fx, first);
  first.getClientRects = () => [];
  // Unselecting draws the marks again, as a filter does.
  await key(fx, 'Escape');
  assert.ok(first.tabIndex === -1 && second.tabIndex === 0);
});

test('the cells of a table keep their own Tab stops', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'table' });
  await fx.ws.load();
  await wait();
  const rows = fx.all().filter((el) => el.tagName === 'TR' && el.dataset.nodeId);
  assert.ok(rows.length > 0);
  const inner = rows.flatMap((row) => row.querySelectorAll('input, button, a'));
  assert.ok([...rows, ...inner].every((el) => el.tabIndex !== -1));
});

test('the focus stays with the item after something is done from its bar', async (t) => {
  const fx = await open(t);
  const act = async (id, ...keys) => {
    await fx.select(id);
    for (const k of keys) {
      fx.byKey(k).focus();
      await fx.press(k);
    }
    await wait(60);
  };
  await act('gate', 'item-more', 'item-check');
  assert.equal(fx.doc.activeElement.dataset.k, 'item-more');
  assert.ok(fx.doc.activeElement === fx.byKey('item-more'), 'the one that shows now');
  // Once it is gone, the one in its place has it.
  const order = items(fx).map((el) => el.dataset.nodeId);
  const at = order.indexOf('gate');
  await act('gate', 'item-bar-delete');
  assert.ok(!itemOf(fx, 'gate'));
  const left = items(fx).map((el) => el.dataset.nodeId);
  assert.deepEqual([fx.doc.activeElement.dataset.nodeId, left[at]], ['seeds', 'seeds']);
});

test('an item that shows only its title opens, because its words can not be seen here', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  assert.ok(fx.byKey('item-edit'));
  await fx.press('item-more');
  await fx.press('item-mini');
  await wait(60);
  assert.ok(!fx.byKey('item-edit'));
  await tabTo(fx, itemOf(fx, 'diary'));
  await key(fx, 'Enter');
  assert.equal(fx.ws.inner().local.activeContainerId, 'diary');
});

test('Escape on the bar of an item lets go of the item, and goes back to it', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-more');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.deepEqual(chosen(fx), ['diary'], 'the first one closes the panel');
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.deepEqual(chosen(fx), []);
  assert.ok(fx.doc.activeElement === itemOf(fx, 'diary'));
});

test('Escape is not used up by a press on the background, which selects nothing that shows', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  local.selectedNodeId = local.activeContainerId;
  let isTaken = null;
  fx.doc.addEventListener('keydown', (ev) => (isTaken = Boolean(ev.defaultPrevented)));
  await fx.pressKey('Escape', { ctrlKey: false });
  assert.equal(isTaken, false);
});
