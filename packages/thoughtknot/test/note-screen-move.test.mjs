// Requirements: container_layouts
// Putting items inside another note, showing them there too, and taking them up a level, pressed on the real screen (#3369).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const listed = (fx) =>
  fx
    .all()
    .filter((el) => String(el.dataset.k || '').startsWith('into-'))
    .map((el) => el.dataset.k.slice(5));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const pressIn = (fx, id, more = {}) =>
  itemOf(fx, id)
    .closest('.tk-tree-host')
    .dispatch('click', { target: itemOf(fx, id), preventDefault() {}, stopPropagation() {}, ...more });

test('Put inside lists the notes that can take the item, moves it, and can be undone', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({ id: 'photo', role: 'element', kind: 'media', title: 'Photo', topic: 'garden' });
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('item-inside');
  assert.deepEqual(listed(fx), ['jobs', 'allotment', 'gate', 'seeds'], 'the one beside it first, and no photo');
  await fx.press('into-jobs');
  await wait();
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs'], ['gate', 'seeds', 'diary']]);
  assert.match(fx.said(), /Put "diary" inside "jobs"\./);
  assert.ok(itemOf(fx, 'diary').classList.contains('is-selected'), 'it can be moved on from there');
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('a plain note takes an item, and then it shows as a note that holds others', async (t) => {
  const fx = await open(t);
  await fx.pressOn(itemOf(fx, 'gate'));
  await fx.press('item-inside');
  await fx.press('into-diary');
  await wait();
  assert.deepEqual([fx.repo.getNode('diary').role, fx.inside('diary')], ['container', ['gate']]);
  assert.ok(itemOf(fx, 'diary').classList.contains('tk-container'));
  assert.ok(fx.refreshed.length > 0, 'the rest of the app reads it again');
});

test('Move out puts an item beside the note or group it was in', async (t) => {
  const fx = await open(t);
  await fx.pressOn(itemOf(fx, 'gate'));
  assert.match(fx.panel('item'), /Move out .*beside "jobs"/);
  await fx.press('item-move-out');
  await wait();
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs', 'gate', 'diary'], ['seeds']]);
  assert.match(fx.said(), /Moved "gate" out of "jobs", into "garden"/);
  await fx.select('diary');
  assert.ok(!fx.byKey('item-move-out'), 'nothing holds this note');
});

test('Also show in leaves the item where it was, and does not list a note that has it', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-also');
  assert.deepEqual(listed(fx), ['jobs', 'gate', 'seeds']);
  await fx.press('into-gate');
  await wait();
  assert.deepEqual([fx.inside('garden'), fx.inside('gate')], [['jobs', 'diary'], ['diary']]);
  assert.match(fx.said(), /"diary" now also shows in "gate"/);
});

test('the open note can be moved as well, and never into itself or what it holds', async (t) => {
  const fx = await open(t);
  await fx.ws.focusContainer('jobs');
  await fx.press('note-inside');
  assert.deepEqual(listed(fx), ['diary', 'allotment']);
  await fx.press('into-diary');
  await wait();
  assert.deepEqual([fx.inside('garden'), fx.inside('diary')], [['diary'], ['jobs']]);
  assert.equal(fx.byKey('title').textContent, 'jobs', 'and stays open');
});

test('several selected items move together', async (t) => {
  const fx = await open(t);
  pressIn(fx, 'gate', { shiftKey: true });
  pressIn(fx, 'seeds', { shiftKey: true });
  await fx.press('pick-move');
  assert.match(fx.panel('item'), /2 selected/);
  await fx.press('pick-move-out');
  await wait();
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs', 'gate', 'seeds', 'diary'], []]);
  assert.match(fx.said(), /Moved 2 items out of "jobs"/);
});

test('finding a note by name, and saying so when there is none', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-inside');
  const input = fx.all().find((el) => el.getAttribute?.('aria-label') === 'Find a note');
  input.value = 'JOB';
  input.oninput();
  assert.deepEqual(listed(fx), ['jobs']);
  input.value = 'zzz';
  input.oninput();
  assert.match(fx.panel('item'), /There is no other note that can take it/);
});

test('an assistant is not offered moving, or adding to a plain note', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  await fx.select('diary');
  for (const key of ['item-inside', 'item-also', 'item-move-out']) assert.ok(!fx.byKey(key), key);
  await fx.ws.focusContainer('diary');
  assert.ok(!fx.byKey('add'));
});

test('something added to a plain note on the Antigravity page is one step of Undo', async (t) => {
  const fx = await open(t, 'diary', { bridge: true });
  await fx.press('add');
  await fx.press('add-text');
  await wait();
  assert.equal(fx.inside('diary').length, 1);
  await fx.click(fx.toastButton('Undo'));
  assert.deepEqual([fx.repo.getNode('diary').role, fx.inside('diary')], ['element', []]);
});

test('a menu that was closed while choosing a note opens on its own rows again', async (t) => {
  const fx = await open(t);
  const reopened = async (button, panel, row) => {
    await fx.press(button);
    await fx.press(row);
    assert.ok(listed(fx).length > 0);
    await fx.pressKey('Escape', { ctrlKey: false });
    assert.ok(!fx.isOpen(panel));
    await fx.press(button);
    assert.deepEqual([listed(fx), Boolean(fx.byKey(row))], [[], true], panel);
    await fx.pressKey('Escape', { ctrlKey: false });
  };
  await reopened('more', 'more', 'note-inside');
  await fx.select('diary');
  await reopened('item-more', 'item', 'item-inside');
  pressIn(fx, 'diary', { shiftKey: true });
  pressIn(fx, 'jobs', { shiftKey: true });
  await reopened('pick-move', 'item', 'pick-inside');
});

test('an item that went out of sight is no longer selected', async (t) => {
  const fx = await open(t, 'jobs');
  fx.ws.setDetails(true);
  await fx.select('gate');
  assert.match(fx.details(), /gate/);
  await fx.press('item-move-out');
  await wait();
  assert.deepEqual(fx.inside('garden'), ['jobs', 'gate', 'diary']);
  assert.doesNotMatch(fx.details(), /gate/, 'Details is about the open note again');
});

test('moving an item that an area shows without a place for it, and moving one out to an area', async (t) => {
  const fx = await open(t, 'garden', { area: true });
  const props = { _legacy_collection: 'items' };
  for (const id of ['loose', 'inner'])
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', properties_json: props });
  fx.repo.createPlacement({ parent_id: 'allotment', child_id: 'inner', order_idx: 5 });
  await fx.ws.load();
  await fx.select('loose');
  assert.ok(!fx.byKey('item-move-out') && !fx.byKey('item-also'), 'it has no place here to take away or keep');
  await fx.press('item-inside');
  await fx.press('into-gate');
  await wait();
  assert.deepEqual([fx.inside('gate'), fx.inside('garden')], [['loose'], ['jobs', 'diary']]);
  await fx.ws.focusContainer('allotment');
  await fx.select('inner');
  await fx.press('item-move-out');
  await wait();
  assert.deepEqual([fx.inside('allotment'), fx.inside('garden')], [['diary'], ['jobs', 'diary', 'inner']]);
});

test('a note that was opened through a link is moved from the note it is in, and not shown there twice', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({ id: 'shed', role: 'container', kind: 'note', title: 'shed', topic: 'garden' });
  for (const id of ['inner', 'both'])
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
  for (const [parent_id, child_id] of [
    ['allotment', 'inner'],
    ['allotment', 'both'],
    ['shed', 'both'],
  ])
    fx.repo.createPlacement({ parent_id, child_id, order_idx: 5 });

  await fx.ws.focusContainer('inner');
  await fx.press('note-inside');
  assert.ok(!listed(fx).includes('allotment'), 'the note that has it is not offered');
  await fx.press('into-jobs');
  await wait();
  assert.deepEqual(
    [fx.inside('allotment'), fx.inside('jobs')],
    [
      ['diary', 'both'],
      ['gate', 'seeds', 'inner'],
    ],
  );

  await fx.ws.focusContainer('both');
  assert.ok(!fx.byKey('note-inside') && !fx.byKey('note-move-out'), 'it is in two notes, and neither is the one meant');
  await fx.press('note-also');
  assert.ok(!listed(fx).includes('allotment') && !listed(fx).includes('shed'));
  await fx.press('into-gate');
  await wait();
  assert.deepEqual(
    [fx.inside('allotment'), fx.inside('shed'), fx.inside('gate')],
    [['diary', 'both'], ['both'], ['both']],
  );
});

test('something added at the end of a long note is brought into view', async (t) => {
  const fx = await open(t);
  const seen = [];
  const make = fx.doc.createElement;
  fx.doc.createElement = (tag) => {
    const el = make(tag);
    el.scrollIntoView = () => seen.push(el.dataset.nodeId);
    return el;
  };
  await fx.press('add');
  await fx.press('add-text');
  await wait();
  // The box for its words is brought into view too, and has no id.
  assert.deepEqual(seen.filter(Boolean), [fx.inside('garden').at(-1)]);
});
