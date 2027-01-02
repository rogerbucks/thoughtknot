// Requirements: container_layouts
// The list of everything starts as closed topics with counts, and shows all the text when asked (#3902).
import assert from 'node:assert/strict';
import test from 'node:test';
import { NO_TOPIC } from '../web/all-notes.js';
import { ALL_AREAS } from '../web/research-scope.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const SECRET = 'Look at the hinge first';

/** garden is a topic > (jobs > (gate, seeds), diary, allotment). No topic lists the shed. */
async function openAll(t) {
  const fx = await openRealScreen(t, 'garden', { area: true });
  fx.repo.createNode({ id: 'shed', role: 'container', kind: 'note', title: 'shed', topic: 'elsewhere' });
  fx.repo.updateNode('diary', 1, { content_json: { text: SECRET } });
  Object.assign(fx.ws.inner().local, { rootNodeId: ALL_AREAS, activeContainerId: ALL_AREAS });
  await fx.ws.load();
  return fx;
}
const titled = (fx, id) =>
  fx.all().filter((el) => el.dataset?.nodeId === id && /tk-container |tk-element/.test(`${el.className} `));
const arrow = (fx, id) => titled(fx, id)[0].querySelector('.tk-expander');

test('it starts with closed topics, and each says how many items it holds', async (t) => {
  const fx = await openAll(t);
  assert.ok(titled(fx, 'garden')[0].classList.contains('is-folded'));
  assert.match(fx.words(titled(fx, 'garden')[0]), /5 items/);
  assert.deepEqual([titled(fx, 'jobs').length, titled(fx, 'diary').length], [0, 0]);
  assert.match(fx.words(titled(fx, NO_TOPIC)[0]), /Everything else.*1 item/s);
});

test('a topic opens to titles, and the words of a note are drawn when it is opened', async (t) => {
  const fx = await openAll(t);
  await fx.click(arrow(fx, 'garden'));
  assert.ok(titled(fx, 'jobs')[0].classList.contains('is-folded'));
  assert.equal(titled(fx, 'diary').length, 1);
  assert.ok(!fx.words(fx.hostEl).includes(SECRET));
  await fx.click(arrow(fx, 'diary'));
  assert.ok(fx.words(fx.hostEl).includes(SECRET));
  await fx.click(arrow(fx, 'diary'));
  assert.ok(!fx.words(fx.hostEl).includes(SECRET));
});

test('all the text is one press away, and is still there after a look in a note', async (t) => {
  const fx = await openAll(t);
  await fx.press('all-full-text');
  await rest();
  assert.ok(fx.words(fx.hostEl).includes(SECRET));
  assert.equal(titled(fx, NO_TOPIC).length, 0);
  fx.ws.inner().openNote('jobs');
  fx.ws.inner().openNote(ALL_AREAS, { back: true });
  await rest();
  assert.ok(fx.words(fx.hostEl).includes(SECRET));
  fx.ws.inner().setOverride(null);
  await rest();
  assert.ok(!fx.words(fx.hostEl).includes(SECRET));
});

test('what is new is in sight, also in a topic that the user had closed', async (t) => {
  const fx = await openAll(t);
  const ctx = fx.ws.inner();
  for (const _ of [1, 2]) await fx.click(arrow(fx, 'garden'));
  ctx.local.newItems.add('gate');
  ctx.renderStage();
  await rest();
  assert.equal(titled(fx, 'gate').length, 1);
  await fx.click(arrow(fx, 'garden'));
  assert.equal(titled(fx, 'gate').length, 0, 'and the arrow still closes it');
});

test('a filter opens what holds a match', async (t) => {
  const fx = await openAll(t);
  fx.repo.updateNode('gate', 1, { properties_json: { tags: ['iron'] } });
  await fx.ws.load();
  fx.ws.inner().onFilterByTag('iron');
  await rest();
  assert.deepEqual([titled(fx, 'gate').length, titled(fx, 'seeds').length], [1, 0]);
});

test('a note with an old layout lists titles too, and each can be closed again', async (t) => {
  const fx = await openAll(t);
  fx.repo.updateNode('jobs', 1, { default_layout: 'list' });
  await fx.ws.load();
  for (const id of ['garden', 'jobs', 'gate']) await fx.click(arrow(fx, id));
  assert.equal(arrow(fx, 'gate').getAttribute('aria-expanded'), 'true');
  await fx.click(arrow(fx, 'gate'));
  assert.equal(arrow(fx, 'gate').getAttribute('aria-expanded'), 'false');
});

const isShut = (fx, id) => titled(fx, id)[0].classList.contains('is-folded');

test('what is opened among the titles stays apart from what is closed in all the text', async (t) => {
  const fx = await openAll(t);
  await fx.click(arrow(fx, 'garden'));
  await fx.press('all-full-text');
  await rest();
  assert.equal(isShut(fx, 'garden'), false);
  assert.ok(fx.words(fx.hostEl).includes(SECRET));
  await fx.click(arrow(fx, 'garden'));
  assert.equal(isShut(fx, 'garden'), true);
  fx.ws.inner().setOverride(null);
  await rest();
  assert.equal(isShut(fx, 'garden'), false, 'it is as it was left among the titles');
});

test('Open all opens and Fold all closes, also what a filter or a new note had opened', async (t) => {
  const fx = await openAll(t);
  fx.repo.updateNode('gate', 1, { properties_json: { tags: ['iron'] } });
  // A second match at the top, because one row by itself has no such buttons.
  fx.repo.updateNode('shed', 1, { properties_json: { tags: ['iron'] } });
  await fx.ws.load();
  const both = async () => {
    for (const [key, is] of [
      ['openAll-*', false],
      ['foldAll-*', true],
      ['openAll-*', false],
    ]) {
      await fx.press(key);
      assert.equal(isShut(fx, 'garden'), is, key);
    }
  };
  fx.ws.inner().local.newItems.add('gate');
  fx.ws.inner().renderStage();
  await rest();
  await both();
  fx.ws.inner().local.setInAll.clear();
  fx.ws.inner().local.openInAll.clear();
  fx.ws.inner().onFilterByTag('iron');
  await rest();
  assert.equal(isShut(fx, 'garden'), false);
  await both();
});

test('the search in the list of everything opens the closed notes that have a match', async (t) => {
  const fx = await openAll(t);
  await fx.pressKey('f');
  const box = fx.byKey('find-words');
  box.value = 'hinge';
  box.oninput();
  const count = fx.all().find((el) => el.className === 'tk-find-count');
  assert.doesNotMatch(count.textContent, /hidden/);
  const button = () => fx.byKey('find-closed');
  assert.equal(button().hidden, false);
  assert.match(fx.words(button()), /1 in closed notes/);
  await fx.press('find-closed');
  await rest();
  assert.equal(isShut(fx, 'garden'), false);
  assert.equal(button().hidden, true, 'what was opened is not offered again');
});

test('the row for everything else is no note: Enter and a press open and close it', async (t) => {
  const fx = await openAll(t);
  const row = () => titled(fx, NO_TOPIC)[0];
  const ev = { key: 'Enter', target: row(), preventDefault() {}, stopPropagation() {} };
  row().closest('.tk-tree-host').dispatch('keydown', ev);
  await rest();
  assert.equal(isShut(fx, NO_TOPIC), false);
  assert.equal(fx.ws.inner().local.activeContainerId, ALL_AREAS);
  await fx.click(row().querySelector('.tk-container-head'));
  assert.equal(isShut(fx, NO_TOPIC), true);
});

test('the keyboard goes on from the button that was pressed', async (t) => {
  const fx = await openAll(t);
  const now = () => fx.doc.activeElement?.dataset.k;
  for (const _ of ['open', 'close']) {
    arrow(fx, 'garden').focus();
    await fx.click(arrow(fx, 'garden'));
    assert.equal(fx.doc.activeElement, arrow(fx, 'garden'));
  }
  for (const key of ['openAll-*', 'foldAll-*']) {
    fx.byKey(key).focus();
    await fx.press(key);
    assert.equal(now(), key);
  }
  fx.byKey('all-full-text').focus();
  await fx.press('all-full-text');
  assert.equal(now(), 'reset-view');
  await fx.press('reset-view');
  assert.equal(now(), 'all-full-text');
});
