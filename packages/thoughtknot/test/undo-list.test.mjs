// Requirements: storage_contract
// The list beside Undo and Redo: what, where and how far back (#3938).
import assert from 'node:assert/strict';
import test from 'node:test';
import { shortLine } from '../web/short-line.js';
import { region } from '../web/region.js';
import { drawSteps } from '../web/undo-list.js';
import { createUndoMenus } from '../web/whiteboard-undo.js';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const pause = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const retitle = async (fx, title) => {
  fx.byKey('title').textContent = title;
  fx.byKey('title').onblur();
  await pause(5);
};
const wordsIn = (fx, key) =>
  fx
    .all(fx.byKey(key))
    .map((el) => el._text)
    .join(' ');
const list = (fx) => fx.api(`${HERE}/steps/list?by=${fx.device}`);

test('only the line that changed is shown, from just before the change', () => {
  assert.deepEqual(shortLine('one\ntwo\nthree', 'one\n2\nthree'), { was: 'two', now: '2' });
  const long = 'a'.repeat(100);
  assert.deepEqual(shortLine(`${long}x`, `${long}y`), { was: `…${'a'.repeat(20)}x`, now: `…${'a'.repeat(20)}y` });
  assert.deepEqual(shortLine('', 'new'), { was: '', now: 'new' });
  // A line that came or went, at the end, at the start and after an empty one.
  assert.deepEqual(shortLine('Paint', 'Paint\nSand'), { was: '', now: 'Sand' });
  assert.deepEqual(shortLine('a\nb', 'a'), { was: 'b', now: '' });
  assert.deepEqual(shortLine('a', 'b\na'), { was: '', now: 'b' });
  assert.deepEqual(shortLine('Paint', 'Paint\n\nSand'), { was: '', now: 'Sand' });
});

test('a pick takes that change and the newer ones, and one press brings them back', async (t) => {
  const fx = await open(t, 'jobs');
  assert.ok(fx.byKey('more-steps').disabled);
  for (const title of ['One', 'Two', 'Three']) await retitle(fx, title);
  await fx.press('more-steps');
  await pause();
  assert.match(wordsIn(fx, 'undo-to-1'), /Renamed "Two" to "Three".*In "garden"/);
  assert.match(wordsIn(fx, 'undo-to-2'), /Renamed "One" to "Two".*Undo 2 changes/);
  await fx.press('undo-to-2');
  await pause();
  assert.equal(fx.repo.getNode('jobs').title, 'One');
  assert.match(fx.said(), /Undone: 2 changes/);
  const { undo, redo } = await list(fx);
  assert.equal(undo.lines.length, 1);
  assert.deepEqual(
    redo.lines.map((one) => one.label),
    ['Renamed "One" to "Two"', 'Renamed "Two" to "Three"'],
  );
  await fx.press('more-steps');
  await pause();
  await fx.press('redo-to-2');
  await pause();
  assert.equal(fx.repo.getNode('jobs').title, 'Three');
});

test('it stops at a change that needs a choice, and keeps what someone else wrote', async (t) => {
  const fx = await open(t, 'jobs');
  await retitle(fx, 'One');
  await fx.ws.load();
  const gate = fx.repo.getNode('gate');
  await fx.api(`${HERE}/nodes/gate?by=${fx.device}&step=step/gate-1`, {
    method: 'PATCH',
    body: { expected_rev: gate.rev, patch: { title: 'Gate' } },
  });
  // Another device changes the older one again.
  const other = { actorKind: 'human', actorId: 'human/other-device' };
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { title: 'Theirs' }, other);
  await fx.ws.load();
  await fx.press('more-steps');
  await pause();
  await fx.press('undo-to-2');
  await pause(120);
  assert.equal(fx.repo.getNode('gate').title, 'gate');
  assert.equal(fx.repo.getNode('jobs').title, 'Theirs');
  assert.ok(fx.byKey('pick-now'), 'the question about both versions is open');
});

test('the list has the words that changed, and an assistant gets only its own changes', async (t) => {
  const fx = await open(t);
  const save = (words) =>
    fx.api(`${HERE}/nodes/gate?by=${fx.device}`, {
      method: 'PATCH',
      body: { expected_rev: fx.repo.getNode('gate').rev, patch: { content_json: { text: words } } },
    });
  await save('Oil the hinge\nPaint it');
  await save('Oil the hinge\nPaint it green');
  const [last] = (await list(fx)).undo.lines;
  assert.equal(last.where, 'jobs');
  assert.deepEqual(last.line, { part: 'Words', was: 'Paint it', now: 'Paint it green' });
  const theirs = await open(t, 'garden', { from: fx, assistant: true });
  const { undo } = await theirs.assistant(`${HERE}/steps/list?by=elsewhere`);
  assert.deepEqual(undo.lines, []);
  // Its own change is listed with its words, until the note goes to the Bin.
  const body = { expected_rev: fx.repo.getNode('seeds').rev, patch: { content_json: { text: 'Sow in May' } } };
  await theirs.assistant(`${HERE}/nodes/seeds?by=elsewhere`, { method: 'PATCH', body });
  const own = async () => (await theirs.assistant(`${HERE}/steps/list?by=elsewhere`)).undo.lines;
  const [mine] = await own();
  assert.deepEqual([mine.where, mine.line.now], ['jobs', 'Sow in May']);
  await fx.api(`${HERE}/nodes/seeds?by=${fx.device}`, { method: 'DELETE' });
  assert.deepEqual(await own(), []);
});

test('a move is listed under the note that the item went to', async (t) => {
  const fx = await open(t);
  const [{ id, rev }] = listPlacements(fx.db, { parentId: 'jobs' }).filter((one) => one.child_id === 'gate');
  const body = { from: 'jobs', to: 'allotment', places: [{ id, rev }] };
  await fx.api(`${HERE}/groups/move?by=${fx.device}`, { method: 'POST', body });
  const [line] = (await list(fx)).undo.lines;
  assert.match(line.label, /^Moved "gate"/);
  assert.equal(line.where, 'allotment');
});

test('several stop without a word when the user goes to the other vault', async (t) => {
  const fx = await open(t, 'jobs');
  for (const title of ['One', 'Two', 'Three']) await retitle(fx, title);
  const sent = [];
  fx.before = (method, url) => {
    if (!/steps\/undo/.test(url)) return;
    sent.push(url);
    fx.zone = 'private';
  };
  await fx.press('more-steps');
  await pause();
  await fx.press('undo-to-2');
  await pause();
  assert.equal(sent.length, 1);
  assert.equal(fx.repo.getNode('jobs').title, 'Two');
  assert.ok(!fx.all().some((el) => el.classList.contains('tk-undo-toast')), 'no name of the first vault is shown');
});

const textOf = (el) => [el._text, ...el.children.map(textOf)].join(' ');

test('a change of another day says which day', () => {
  const draw = (at) => textOf(drawSteps(makeFakeDoc(), { kind: 'undo', lines: [{ label: 'x', at }], run() {} }));
  const old = '2026-03-04T05:06:00.000Z';
  const now = new Date().toISOString();
  assert.ok(draw(old).includes(region().moment(old)));
  assert.ok(draw(now).includes(region().time(now)) && !draw(now).includes(region().moment(now)));
});

test('the arrows of the whiteboard open their own list, and are off when it is empty', () => {
  const doc = makeFakeDoc();
  const hostEl = doc.createElement('div');
  const arrows = { undo: doc.createElement('button'), redo: doc.createElement('button') };
  const stacks = { undo: [{ label: 'Older' }, { label: 'Newer' }], redo: [] };
  const taken = [];
  const take = (...given) => taken.push(given);
  const menus = createUndoMenus({ doc, hostEl, arrows, stacks: () => stacks, take });
  menus.sync();
  assert.deepEqual([arrows.undo.disabled, arrows.redo.disabled], [false, true]);
  arrows.undo.onclick();
  const every = (el) => [el, ...el.children.flatMap(every)];
  const rows = every(hostEl).filter((el) => el.dataset.k?.startsWith('undo-to-'));
  assert.deepEqual(
    rows.map((el) => /Older|Newer/.exec(textOf(el))[0]),
    ['Newer', 'Older'],
  );
  rows[1].onclick();
  assert.deepEqual(taken, [['undo', 2]]);
});
