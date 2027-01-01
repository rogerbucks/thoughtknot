// The bar at the foot of a phone (#3851): Navigate, Tools and Search. Pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { keepOn } from '../web/note-screen-pictures.js';
import { screenKind } from '../web/note-screen-zoom-menu.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };

async function start(t, id, more = {}) {
  const fx = await openRealScreen(t, id, { area: true, width: 390, ...more });
  const press = async (key) => {
    assert.ok(fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await untilQuiet();
  };
  const body = () => fx.ws.inner().screen.body.navigate;
  /** What Navigate lists, in order: the headings with a colon, and the rows. */
  const list = () =>
    fx
      .all(body())
      .filter((el) => el.classList.contains('tk-nm-head') || el.classList.contains('tk-nm-row'))
      .map((el) => (el.classList.contains('tk-nm-row') ? fx.all(el)[0]._text : `${el._text}:`));
  return Object.assign(fx, { go: press, list });
}

test('the bar has Navigate, Tools and Search, in every note', async (t) => {
  const fx = await start(t, 'garden');
  const bar = () => fx.ws.inner().ui.phoneBar.children.map((el) => el.dataset.k);
  const first = bar();
  assert.deepEqual(first.slice(0, 3), ['p-navigate', 'p-more', 'p-search']);
  fx.ws.inner().openNote('jobs');
  assert.deepEqual(bar(), first);
});

test('Navigate shows what is above, beside and inside the note, and each is one press away', async (t) => {
  const fx = await start(t, 'garden');
  const { repo } = fx;
  repo.createNode({ id: 'beds', role: 'container', kind: 'section', title: 'Beds', topic: 'garden' });
  repo.createPlacement({ parent_id: 'garden', child_id: 'beds', order_idx: 9 });
  for (const [nth, id] of ['roses', 'herbs'].entries()) {
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden' });
    repo.createPlacement({ parent_id: 'beds', child_id: id, order_idx: nth });
  }
  await fx.ws.load();
  await fx.go('p-navigate');
  const inside = fx.list();
  assert.ok(inside.indexOf('jobs') > inside.indexOf('Inside:'));
  assert.deepEqual(inside.slice(inside.indexOf('Beds:'), inside.indexOf('Beds:') + 3), ['Beds:', 'roses', 'herbs']);
  await fx.go('nav-in-beds-roses');
  assert.equal(fx.ws.getActiveContainerId(), 'roses');
  await fx.go('p-navigate');
  // A group is no place, so Above is what it stands in.
  assert.deepEqual(fx.list().slice(0, 5), ['Back to garden', 'Above:', 'garden', 'Beside, in Beds:', 'herbs']);
  await fx.go('nav-beside-herbs');
  await fx.go('p-navigate');
  await fx.go('nav-back');
  assert.equal(fx.ws.getActiveContainerId(), 'roses');
});

test('Linked is closed with its number, and a note that was left out is not in it or counted', async (t) => {
  const fx = await start(t, 'jobs');
  fx.repo.createNode({ id: 'paint', role: 'container', kind: 'note', title: 'Paint', topic: 'garden' });
  fx.repo.createEdge({ from_id: 'jobs', to_id: 'paint', kind: 'related' }, ME);
  fx.repo.createEdge({ from_id: 'diary', to_id: 'jobs', kind: 'related' }, ME);
  await fx.ws.load();
  await fx.go('p-navigate');
  const fold = () => fx.byKey('nav-linked');
  assert.equal(fold().attrs['aria-expanded'], 'false');
  assert.match(fx.words(fold()), /2/);
  assert.ok(!fx.byKey('nav-linked-paint'));
  await fx.go('nav-linked');
  assert.ok(fx.byKey('nav-linked-paint') && fx.byKey('nav-linked-diary'));
  const { local } = fx.ws.inner();
  local.nodes = local.nodes.filter((n) => n.id !== 'paint');
  fx.ws.inner().renderStage();
  assert.match(fx.words(fold()), /1/);
  assert.ok(!fx.list().includes('Paint'));
});

test('a long list shows the first ones, and the rest when they are asked for', async (t) => {
  const fx = await start(t, 'jobs');
  for (let nth = 0; nth < 40; nth += 1) {
    fx.repo.createNode({ id: `n${nth}`, role: 'container', kind: 'note', title: `N ${nth}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'jobs', child_id: `n${nth}`, order_idx: 100 + nth });
  }
  await fx.ws.load();
  await fx.go('p-navigate');
  assert.ok(!fx.byKey('nav-in-n39'));
  await fx.go('nav-more-in');
  assert.ok(fx.byKey('nav-in-n39'));
  assert.ok(!fx.byKey('nav-more-in'));
});

test('the full tree opens over the note, goes to a note, and is away again', async (t) => {
  const fx = await start(t, 'garden');
  const isAway = () => fx.ws.inner().side.frame.classList.contains('is-side-away');
  assert.ok(isAway());
  await fx.go('p-navigate');
  await fx.go('nav-whole');
  assert.ok(!isAway());
  assert.equal(fx.doc.activeElement, fx.byKey('side-fold'));
  await fx.go('side-garden/jobs');
  assert.equal(fx.ws.getActiveContainerId(), 'jobs');
  assert.ok(isAway());
});

test('Tools has how the note looks and what can be added, also a view', async (t) => {
  const fx = await start(t, 'jobs');
  await fx.go('p-more');
  const keys = fx.all(fx.ws.inner().ui.phoneMore).flatMap((el) => el.dataset.k ?? []);
  assert.deepEqual(keys, ['p-layout', 'p-options', 'p-present', 'p-pen', 'p-note', 'p-add', 'p-view']);
  await fx.go('p-view');
  assert.equal(fx.ws.inner().screen.panels.current(), 'add-view');
  await fx.go('p-more');
  await fx.go('p-note');
  assert.notEqual(fx.ws.getActiveContainerId(), 'jobs', 'the new note is open');
});

test("an assistant's window offers no new view", async (t) => {
  const fx = await start(t, 'jobs', { assistant: true });
  assert.ok(fx.byKey('p-layout') && !fx.byKey('p-view'));
});

test('the number of linked notes is beside the name of the note, and opens the first of them', async (t) => {
  const fx = await start(t, 'jobs');
  assert.ok(!fx.byKey('linked'), 'none is no button');
  for (let nth = 0; nth < 35; nth += 1) {
    fx.repo.createNode({ id: `n${nth}`, role: 'container', kind: 'note', title: `N ${nth}`, topic: 'garden' });
    fx.repo.createEdge({ from_id: 'jobs', to_id: `n${nth}`, kind: 'related' }, ME);
  }
  await fx.ws.load();
  assert.match(fx.words(fx.byKey('linked')), /35/);
  await fx.go('linked');
  assert.ok(fx.byKey('used-to-29') && !fx.byKey('used-to-30'));
  await fx.go('used-more-to');
  assert.ok(fx.byKey('used-to-34') && !fx.byKey('used-more-to'));
  await fx.go('used-to-34');
  assert.equal(fx.ws.getActiveContainerId(), 'n34');
});

test('it is still a phone while the bar steps aside for the pens or for typing', async (t) => {
  for (const [width, isPhone] of [
    [390, true],
    [1190, false],
  ]) {
    const fx = await openRealScreen(t, 'jobs', { area: true, width });
    const ctx = fx.ws.inner();
    Object.assign(ctx.ui.phoneBar, { offsetParent: null, getClientRects: () => [] });
    assert.equal(screenKind(ctx) === 'phone', isPhone, `the zoom at ${width}`);
    const page = fx.all().find((el) => el.classList.contains('is-root'));
    assert.equal(Boolean(keepOn(ctx, page).kept.thin), isPhone, `a drawing on the page at ${width}`);
  }
});
