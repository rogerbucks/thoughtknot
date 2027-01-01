// Requirements: storage_contract
// The one list of what the app can do, on its own and filled by the real note screen (#3425).
import assert from 'node:assert/strict';
import test from 'node:test';
import { appActions, createActionList, findClashes, isPress } from '../web/app-actions.js';
import { ITEM_ACTIONS, NOTE_ACTIONS } from '../web/note-screen-actions.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const act = (id, more = {}) => ({ id, scope: 'app', group: 'Test', label: id, run() {}, ...more });
const ev = (key, more = {}) => ({ key, code: `Key${key.toUpperCase()}`, ...more });
const offOf = (id) => appActions.list().find(({ action }) => action.id === id)?.off;

test('a press is read the same on a Mac and elsewhere', () => {
  assert.ok(isPress(ev('k', { metaKey: true }), 'mod+k'));
  assert.ok(isPress(ev('k', { ctrlKey: true }), 'mod+k'));
  assert.ok(!isPress(ev('k'), 'mod+k'));
  assert.ok(!isPress(ev('Z', { metaKey: true, shiftKey: true }), 'mod+z'));
  assert.ok(isPress(ev('Z', { metaKey: true, shiftKey: true }), 'mod+shift+z'));
  assert.ok(
    isPress({ key: 'ˇ', code: 'KeyT', altKey: true, shiftKey: true }, 'alt+shift+t'),
    'Option changes the letter',
  );
  assert.ok(isPress({ key: '?', code: 'Slash', shiftKey: true }, '?'));
  assert.ok(isPress({ key: '+', code: 'Equal', metaKey: true, shiftKey: true }, 'mod++'));
  assert.ok(isPress({ key: 'ArrowUp', code: 'ArrowUp', altKey: true }, 'alt+arrowup'));
});

test('two actions that can both work may not share a key, and the usual keys stay as they are', () => {
  const say = (...list) => findClashes(list.map(([id, scope, key]) => act(id, { scope, keys: [key] })));
  assert.deepEqual(say(['a', 'note', 's'], ['b', 'review', 's']), []);
  assert.deepEqual(say(['a', 'note', 's'], ['b', 'note.item', 's']), ['s: a, b']);
  assert.deepEqual(say(['a', 'app', 'G'], ['b', 'note', 'g f']), ['g: a, b']);
  assert.deepEqual(say(['copy', 'note', 'mod+c']), ['mod+c: copy']);
});

test('the list runs only what can be done now', async () => {
  const list = createActionList();
  const done = [];
  const run = (what) => done.push(what);
  const take = list.set('one', [
    act('now', { keys: ['n'], state: () => ({ off: '', fit: 0.5 }), run: () => run('now') }),
    act('not-now', { keys: ['m'], state: () => ({ off: 'Later.' }), run: () => run('not-now') }),
    act('never', { keys: ['o'], state: () => null, run: () => run('never') }),
    act('pick', { choices: () => [{ value: 1, label: 'One' }], run }),
    act('listed', { keys: ['p'], run: undefined }),
    act('elsewhere', { keys: ['q'], isHandled: true }),
  ]);
  assert.deepEqual(
    list.list().map(({ action, off, fit }) => [action.id, off, fit]),
    [
      ['now', '', 0.5],
      ['not-now', 'Later.', 0],
      ['pick', '', 0],
      ['elsewhere', '', 0],
    ],
  );
  assert.equal(await list.run('now'), '');
  assert.equal(await list.run('not-now'), 'Later.');
  assert.match(await list.run('never'), /not possible/);
  assert.match(await list.run('listed'), /not possible/);
  assert.match(await list.run('pick', 2), /Choose/);
  assert.equal(await list.run('pick', 1), '');
  assert.deepEqual(done, ['now', 1]);
  assert.deepEqual(
    ['n', 'm', 'o', 'p', 'q'].map((key) => list.forKey(ev(key))?.id),
    ['now', undefined, undefined, undefined, undefined],
  );
  assert.throws(() => list.set('two', [act('now')]), /Two actions/);
  list.set('one', [act('now')]);
  assert.equal(list.every().length, 1);
  take();
  assert.equal(list.every().length, 1, 'what was given later stays');
});

test('every action of the note screen has its control, and no two share a key', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  // These are there only for a table, for a data table, for an item in a note with an order, in the Antigravity app, with
  // reminders, on a wide screen, while the timeline is open, and for a drawing that is picked.
  const sometimes = new Set([
    'add-note',
    'more-export',
    'item-export',
    'item-order-earlier',
    'item-order-later',
    'item-pick',
    'tl-play',
    'motion',
    'tl-add-moment',
    'note-remind',
    'why-where-beside',
    'ink-join',
    'ink-merge',
    'full-split',
    'ink-split',
  ]);
  const wanted = [...NOTE_ACTIONS, ...ITEM_ACTIONS].flatMap((row) => row[3] ?? []);
  assert.deepEqual(
    wanted.filter((key) => !sometimes.has(key) && !fx.byKey(key)),
    [],
  );
  assert.deepEqual(findClashes(appActions.every()), []);
  assert.deepEqual(appActions.find('note.layout').choices().slice(0, 2), [
    { value: 'layout-flow', label: 'List' },
    { value: 'layout-columns', label: 'Columns' },
  ]);
});

test('an action does what its control does, and Undo takes it back', async (t) => {
  const fx = await open(t, 'jobs');
  assert.equal(offOf('note.undo'), 'Nothing to undo yet.');
  assert.equal(offOf('note.item.delete'), 'Choose an item first.');
  assert.match(await appActions.run('note.item.delete'), /Choose/);
  await fx.select('gate');
  assert.equal(offOf('note.item.delete'), '');
  await appActions.run('note.item.delete');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(fx.inside('jobs'), ['seeds']);
  assert.equal(offOf('note.item.delete'), 'Choose an item first.', 'the item it was for has gone');
  await appActions.run('note.undo');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
  await appActions.run('note.sort');
  assert.ok(fx.isOpen('options'));
  await appActions.run('note.layout', 'layout-grid');
  assert.ok(fx.byKey('layout-grid').classList.contains('is-on'));
  await new Promise((resolve) => setTimeout(resolve, 100));
});

test('M asks for the note to move an item to, and Undo brings the item back', async (t) => {
  const fx = await open(t, 'jobs');
  await fx.select('gate');
  const action = appActions.forKey(ev('m'));
  assert.equal(action.id, 'note.item.move');
  await appActions.run(action.id);
  assert.ok(fx.isOpen('item'));
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds'], 'nothing moves before a note is chosen');
  await fx.click(fx.byKey('item-close'));
  assert.ok(!fx.isOpen('item'));
  assert.equal(appActions.forKey(ev('m'))?.id, action.id, 'it can be asked for again');
  assert.equal(appActions.forKey(ev('c'))?.id, 'note.item.check');
  assert.equal(fx.byKey('item-inside').title, 'Put inside... (M)');
  await appActions.run(action.id);
  await fx.click(fx.byKey('into-allotment'));
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual([fx.inside('jobs'), fx.inside('allotment').includes('gate')], [['seeds'], true]);
  await appActions.run('note.undo');
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
});

test('what is in the menu of the note can still be done after a list in it was closed', async (t) => {
  const fx = await open(t, 'jobs');
  await fx.press('more');
  await fx.click(fx.byKey('note-inside'));
  assert.ok(!fx.byKey('note-used'));
  await fx.click(fx.byKey('more-close'));
  assert.equal(offOf('note.used'), '');
});

test("an assistant's window is offered nothing that only the user can do", async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  const ids = () => appActions.list().map(({ action }) => action.id);
  const only = ['note.item.check', 'note.item.select', 'note.item.move', 'note.freeze', 'note.export'];
  assert.deepEqual(
    only.filter((id) => ids().includes(id)),
    [],
  );
  await fx.select('diary');
  assert.deepEqual(
    only.filter((id) => ids().includes(id)),
    [],
  );
  assert.match(await appActions.run('note.item.check'), /not possible/);
});

test('a screen that does not show offers nothing', async (t) => {
  const fx = await open(t);
  fx.hostEl.getClientRects = () => [];
  assert.deepEqual(appActions.list(), []);
});
