// The side bar of the notes (#3851), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { keepSide, openRows } from '../web/side-bar-keep.js';
import { makeStorage, openRealScreen } from './note-screen-fixture.mjs';

const WIDE = 1440;
/** The tree as it is read: each row indented, with `>` before what is closed, `v` before what is open, and `*` at the open note. */
const tree = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('tk-side-row'))
    .map((row) => {
      const arrow = row.querySelectorAll('[aria-expanded]')[0] ?? fx.all(row).find((el) => el.attrs['aria-expanded']);
      const sign = arrow ? (arrow.attrs['aria-expanded'] === 'true' ? 'v ' : '> ') : '';
      const text = (cls) => fx.all(row).find((el) => el.classList.contains(cls))?._text;
      const depth = row.dataset.path.split('/').length - 2;
      const count = text('tk-side-count');
      return `${'  '.repeat(depth)}${sign}${text('tk-nb-text')}${count ? ` ${count}` : ''}${row.classList.contains('is-here') ? ' *' : ''}`;
    });
const open = (t, at = 'garden', more = {}) => openRealScreen(t, at, { area: true, width: WIDE, ...more });
const press = async (fx, key) => {
  await fx.press(key);
  await new Promise((resolve) => setTimeout(resolve, 20));
};
const row = (fx, id) => fx.all().find((el) => el.dataset.side === id);
const nameOf = (fx, id) => fx.all(row(fx, id)).find((el) => el.classList.contains('tk-side-name'));
const key = (fx, on, name) =>
  fx
    .all()
    .find((el) => el.classList.contains('tk-side-tree'))
    .dispatch('keydown', { key: name, target: on });

test('it lists what is in the topic, and goes where its name is pressed', async (t) => {
  const fx = await open(t);
  assert.deepEqual(tree(fx), ['> jobs 2', 'diary', '> allotment 1']);
  assert.equal(fx.byKey('side-head').attrs['aria-current'], 'page');
  await fx.click(nameOf(fx, 'jobs'));
  assert.equal(fx.ws.getActiveContainerId(), 'jobs');
  assert.deepEqual(tree(fx), ['> jobs 2 *', 'diary', '> allotment 1']);
  // What holds the note that opens is opened too, so that its row is in sight.
  fx.ws.inner().openNote('seeds');
  assert.deepEqual(tree(fx), ['v jobs', '  gate', '  seeds *', 'diary', '> allotment 1']);
});

test('the arrow opens and the name of a titled group opens it too, and both are kept on the device', async (t) => {
  const storage = makeStorage();
  const fx = await open(t, 'garden');
  fx.doc.defaultView.localStorage = storage;
  fx.repo.createNode({ id: 'beds', role: 'container', kind: 'section', title: 'Beds', topic: 'garden' });
  fx.repo.createPlacement({ id: 'g>beds', parent_id: 'garden', child_id: 'beds', order_idx: 9 });
  fx.repo.createPlacement({ id: 'beds>gate', parent_id: 'beds', child_id: 'gate', order_idx: 0 });
  await fx.ws.load();
  assert.deepEqual(tree(fx), ['> jobs 2', 'diary', 'v Beds', '  gate', '> allotment 1']);
  await fx.click(nameOf(fx, 'beds'));
  assert.deepEqual(tree(fx)[2], '> Beds 1', 'a group is a heading, so it does not count itself');
  assert.equal(fx.ws.getActiveContainerId(), 'garden', 'and it is no place to go to');
  await press(fx, 'side-arrow-garden/jobs');
  assert.deepEqual(tree(fx).slice(0, 3), ['v jobs', '  gate', '  seeds']);
  const kept = JSON.parse(storage.getItem('tk.side-bar'));
  assert.deepEqual(new Map(kept.open).get('jobs'), true);
  assert.deepEqual(new Map(kept.open).get('beds'), false);
});

test('This topic, All topics and Everything are one press each, and set all arrows again', async (t) => {
  const fx = await open(t);
  await press(fx, 'side-show-all');
  assert.deepEqual(tree(fx), [
    'v garden *',
    '  v jobs',
    '    gate',
    '    seeds',
    '  diary',
    '  v allotment',
    '    diary',
  ]);
  await press(fx, 'side-arrow-*/garden');
  assert.deepEqual(tree(fx), ['> garden 5 *'], 'the diary is in two places and counts once');
  await press(fx, 'side-show-topics');
  assert.deepEqual(tree(fx), ['v garden *', '  > jobs 2', '  diary', '  > allotment 1']);
  assert.equal(fx.byKey('side-show-topics').attrs['aria-pressed'], 'true');
});

test('the arrow keys go through it as through any tree', async (t) => {
  const fx = await open(t);
  key(fx, nameOf(fx, 'jobs'), 'ArrowRight');
  assert.equal(tree(fx)[0], 'v jobs');
  key(fx, nameOf(fx, 'jobs'), 'ArrowRight');
  assert.equal(fx.doc.activeElement.dataset.k, 'side-garden/jobs/gate');
  key(fx, fx.doc.activeElement, 'ArrowDown');
  assert.equal(fx.doc.activeElement.dataset.k, 'side-garden/jobs/seeds');
  assert.equal(fx.doc.activeElement.tabIndex, 0);
  key(fx, fx.doc.activeElement, 'ArrowLeft');
  assert.equal(fx.doc.activeElement.dataset.k, 'side-garden/jobs');
  key(fx, fx.doc.activeElement, 'ArrowLeft');
  assert.equal(tree(fx)[0], '> jobs 2');
  key(fx, nameOf(fx, 'jobs'), 'End');
  assert.equal(fx.doc.activeElement.dataset.k, 'side-garden/allotment');
});

test('Back goes the way the user came, several steps at once, and Up to where the note is kept', async (t) => {
  const fx = await open(t);
  assert.equal(fx.byKey('side-back').disabled, true);
  for (const id of ['allotment', 'gate', 'seeds']) fx.ws.inner().openNote(id);
  assert.equal(fx.byKey('side-back').attrs['aria-label'], 'Back to gate');
  assert.equal(fx.byKey('side-up').attrs['aria-label'], 'Up to jobs');
  await press(fx, 'side-way');
  const steps = () =>
    fx
      .all()
      .filter((el) => /^side-step-/.test(el.dataset.k ?? ''))
      .map((el) => el.attrs['aria-label']);
  assert.deepEqual(steps(), ['garden', 'allotment', 'gate']);
  await press(fx, 'side-step-1');
  assert.equal(fx.ws.getActiveContainerId(), 'allotment');
  assert.equal(fx.byKey('side-back').attrs['aria-label'], 'Back to garden');
  assert.deepEqual(steps(), [], 'the list was for the other note');
});

test('a note that is kept in two places asks which one, with the one it was opened from first', async (t) => {
  const fx = await open(t, 'allotment');
  fx.ws.inner().openNote('diary');
  assert.equal(fx.byKey('side-up').attrs['aria-label'], 'Up, 2 places');
  await press(fx, 'side-up');
  const places = fx.all().filter((el) => /^side-place-/.test(el.dataset.k ?? ''));
  assert.deepEqual(
    places.map((el) => el.attrs['aria-label']),
    ['garden › allotment', 'garden'],
  );
  await fx.click(places[1]);
  assert.equal(fx.ws.getActiveContainerId(), 'garden');
});

test('Back opens the view that was open there', async (t) => {
  const fx = await open(t, 'jobs');
  const row = { target_container_id: 'jobs', owner_id: 'app:view', persistence: 'saved', name: 'By date' };
  const me = { actorKind: 'human', actorId: 'human' };
  const view = fx.repo.createViewOverride({ ...row, deltas_json: { v: 1, layout: 'grid', at: 1 } }, me);
  await fx.ws.load();
  const isOn = (id) => fx.byKey(`view-${id}`).attrs['aria-pressed'];
  await press(fx, `view-${view.id}`);
  fx.ws.inner().openNote('gate');
  fx.ws.inner().openNote('jobs');
  await press(fx, 'view-first');
  fx.ws.inner().openNote('seeds');
  await press(fx, 'side-back');
  assert.deepEqual([isOn('first'), isOn(view.id)], ['true', 'false']);
  await press(fx, 'side-way');
  await press(fx, 'side-step-0');
  assert.deepEqual([fx.ws.getActiveContainerId(), isOn(view.id)], ['jobs', 'true']);
});

test('a note of another topic opens in its own topic, and Back returns to the first one', async (t) => {
  const fx = await open(t, 'garden', { scope: 'garden' });
  const props = { _legacy_collection: 'topics', _legacy_id: 'house' };
  fx.repo.createNode({
    id: 'house',
    role: 'container',
    kind: 'note',
    title: 'House',
    topic: 'house',
    properties_json: props,
  });
  fx.repo.createNode({ id: 'roof', role: 'element', kind: 'note', title: 'Roof', topic: 'house' });
  fx.repo.createPlacement({ id: 'house>roof', parent_id: 'house', child_id: 'roof', order_idx: 0 });
  await fx.ws.load();
  await press(fx, 'side-show-topics');
  await press(fx, 'side-arrow-*/house');
  await fx.click(nameOf(fx, 'roof'));
  assert.deepEqual([fx.scope, fx.ws.getActiveContainerId()], ['house', 'roof']);
  const { ui } = fx.ws.inner();
  await press(fx, 'side-back');
  assert.deepEqual([fx.scope, fx.ws.getActiveContainerId()], ['garden', 'garden']);
  ui.scroll.scrollTop = 340;
  await fx.click(nameOf(fx, 'roof'));
  assert.equal(ui.scroll.scrollTop, 0, 'it opens at its top');
  await press(fx, 'side-back');
  assert.equal(ui.scroll.scrollTop, 340, 'and Back returns to the same place');
});

test('the other records of another topic open from their row', async (t) => {
  const fx = await open(t, 'garden', { scope: 'garden' });
  const props = { _legacy_collection: 'topics', _legacy_id: 'house' };
  const house = { id: 'house', role: 'container', kind: 'note', title: 'House', topic: 'house' };
  fx.repo.createNode({ ...house, properties_json: props });
  fx.repo.createNode({
    ...{ id: 'leak', role: 'element', kind: 'risks', title: 'Leak', topic: 'house' },
    properties_json: { _legacy_collection: 'risks', _legacy_id: 'leak' },
  });
  await fx.ws.load();
  await press(fx, 'side-show-topics');
  await press(fx, 'side-arrow-*/house');
  const list = fx.all().find((el) => /^\*others/.test(el.dataset.side ?? ''));
  assert.ok(list, tree(fx).join());
  await fx.click(nameOf(fx, list.dataset.side));
  const { local } = fx.ws.inner();
  assert.deepEqual([fx.scope, local.activeContainerId, local.cannotOpen], ['house', list.dataset.side, false]);
});

test('it folds away to a strip with Back and Up, by button and by key, and stays so', async (t) => {
  const fx = await open(t, 'jobs');
  const isAway = () => fx.hostEl.classList.contains('is-side-away');
  assert.equal(isAway(), false);
  await press(fx, 'side-fold');
  assert.equal(isAway(), true);
  assert.equal(fx.byKey('strip-up').attrs['aria-label'], 'Up to garden');
  await press(fx, 'strip-up');
  assert.equal(fx.ws.getActiveContainerId(), 'garden');
  assert.equal(isAway(), true);
  assert.equal(await fx.pressKey('\\'), true);
  assert.equal(isAway(), false);
  // The keyboard goes from the button that is gone to the one that undoes it.
  fx.byKey('side-fold').focus();
  await press(fx, 'side-fold');
  assert.equal(fx.doc.activeElement, fx.byKey('side-unfold'));
  await press(fx, 'side-unfold');
  assert.equal(fx.doc.activeElement, fx.byKey('side-fold'));
});

test('the edge moves with the arrow keys, and a double press puts it back', async (t) => {
  const fx = await open(t);
  const { side } = fx.ws.inner();
  Object.defineProperty(side.bar, 'offsetWidth', { get: () => side.width });
  side.edge.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(side.width, 251);
  side.edge.dispatch('dblclick', {});
  assert.equal(side.width, 231);
});

test('nothing of the old notes stays in it when the notes change to those of another vault', async (t) => {
  const fx = await open(t);
  await fx.ws.leaveVault();
  fx.zone = 'private';
  fx.ws.enterVault();
  assert.deepEqual(tree(fx), []);
  assert.equal(fx.byKey('side-head'), undefined);
  assert.deepEqual([...fx.ws.inner().side.openPrivate.keys()], [], 'which private rows are open is kept apart');
});

test('which private rows are open is never written down', async (t) => {
  const fx = await open(t);
  const storage = makeStorage();
  fx.doc.defaultView.localStorage = storage;
  fx.zone = 'private';
  const ctx = fx.ws.inner();
  openRows(ctx).set('secret-row', true);
  keepSide(ctx, { show: 'topics' });
  assert.match(storage.getItem('tk.side-bar'), /topics/);
  assert.doesNotMatch(storage.getItem('tk.side-bar'), /secret-row/);
  fx.zone = 'research';
  assert.ok(!openRows(ctx).has('secret-row'));
});
