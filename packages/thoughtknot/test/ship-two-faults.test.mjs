// Requirements: container_layouts
// Small faults of the note screen that were found while trying Ship 2 (#3337).
import assert from 'node:assert/strict';
import test from 'node:test';
import { isPainting, togglePainter } from '../web/note-theme-painter.js';
import { askedFor } from '../web/help-topics.js';
import { isDone, setDone } from '../web/note-done.js';
import { addSet, makeKnownField } from '../web/note-field-add.js';
import { placeBeside } from '../web/note-screen-menus.js';
import { createDoors } from '../web/note-screen-undo.js';
import { createSaveState } from '../web/save-state.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

test('the painter and the pen are never in hand at once', async (t) => {
  const fx = await open(t);
  const ctx = fx.ws.inner();
  const now = () => [isPainting(ctx), Boolean(ctx.inkController.getState().drawMode)];
  togglePainter(ctx, { style: {} });
  assert.deepEqual(now(), [true, false]);
  await fx.press('pen');
  assert.deepEqual(now(), [false, true]);
  togglePainter(ctx, { style: {} });
  assert.deepEqual(now(), [true, false]);
});

test('a layout that is called what was typed comes first, and Enter takes it', async (t) => {
  const fx = await open(t);
  await fx.press('layout');
  const find = fx.all().find((el) => el.classList.contains('tk-lay-find'));
  const first = () => {
    const tile = fx.all().find((el) => el.classList.contains('tk-lay-one'));
    return tile.dataset.k;
  };
  for (const [typed, id] of [
    ['board', 'layout-board'],
    ['Dash', 'layout-dashboard'],
    ['moodboard', 'layout-gallery'],
  ]) {
    find.value = typed;
    find.oninput();
    assert.equal(first(), id, typed);
  }
});

test('Enter on an item paints it, and the painter leaves the other keys alone', async (t) => {
  const fx = await open(t, 'jobs');
  const ctx = fx.ws.inner();
  togglePainter(ctx, { style: { bold: true } });
  const target = fx.all().find((el) => el.dataset.nodeId === 'gate');
  await fx.pressKey('a', { target });
  assert.equal(isPainting(ctx), true);
  await fx.pressKey('Enter', { target });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(isPainting(ctx), false);
  assert.match(fx.db.db.prepare("SELECT properties_json AS p FROM placements WHERE id = 'jobs>gate'").get().p, /bold/);
});

test('a layout that has no place for a drawing on an item says so', async (t) => {
  const fx = await open(t, 'jobs');
  const ctx = fx.ws.inner();
  const said = [];
  ctx.setStatus = (text) => said.push(text);
  await fx.press('layout');
  await fx.press('layout-table');
  assert.deepEqual(
    said.filter((text) => /drawing/i.test(text)),
    [],
    'nothing to say without a drawing',
  );
  ctx.hiddenInk = (id, items, mode) => (mode === 'table' ? 2 : 0);
  ctx.local.nodes.find((n) => n.id === 'jobs').default_layout = 'grid';
  await fx.press('layout');
  await fx.press('layout-table');
  assert.match(said.join(), /2 lines of drawings/);
});

test('a question about slides or a table finds what it is about', () => {
  assert.equal(askedFor('How do I make a table?'), 'table?');
  assert.equal(askedFor('make'), 'make');
});

test('a value that was stored while its answer got lost is not said to be changed by someone else', async (t) => {
  const fx = await open(t, 'jobs');
  const ctx = fx.ws.inner();
  const { api } = ctx;
  let isLost = true;
  ctx.api = async (url, opts) => {
    const out = await api(url, opts);
    if (opts?.method !== 'PATCH' || !isLost) return out;
    isLost = false;
    throw new Error('no answer');
  };
  const from = fx.repo.getNode('jobs').title;
  await ctx.saveTitle('jobs', 'Once', from);
  assert.equal(fx.repo.getNode('jobs').title, 'Once', 'it did arrive');
  await fx.ws.load();
  await ctx.saveTitle('jobs', 'Twice', from);
  assert.equal(fx.repo.getNode('jobs').title, 'Twice');
});

test('the sign says that a change is being saved until it has arrived, and closing the page asks first', async (t) => {
  const { window: before } = globalThis;
  const heard = new Set();
  globalThis.window = {
    addEventListener: (type) => heard.add(type),
    removeEventListener: (type) => heard.delete(type),
  };
  t.after(() => (globalThis.window = before));
  const saving = createSaveState({ later: (fn) => void fn() });
  let arrive;
  const api = () => new Promise((resolve) => (arrive = resolve));
  const doors = createDoors({ api, userApi: () => api, saving });
  const change = doors.asStep(() => doors.api('/a', { method: 'PATCH' }));
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual([saving.state(), [...heard]], ['saving', ['beforeunload']]);
  arrive({});
  await change;
  assert.deepEqual([saving.state(), [...heard]], ['saved', []]);
  const failing = createDoors({ api, userApi: () => () => Promise.reject(new Error('no')), saving });
  await assert.rejects(failing.asStep(() => failing.api('/a', { method: 'PATCH' })));
  assert.deepEqual([saving.state(), [...heard]], ['saved', []], 'one that failed is not on its way any more');
  void doors.asStep(async () => {});
  assert.equal(saving.state(), 'saved', 'an action that saves nothing says nothing');
});

test('ticks stay when Done gets another name, and when it is made in another language', async (t) => {
  const fx = await open(t, 'jobs');
  const ctx = fx.ws.inner();
  const gate = () => ctx.local.nodes.find((n) => n.id === 'gate');
  await setDone(ctx, gate(), true);
  assert.equal(isDone(ctx, gate()), true);
  const [field] = ctx.local.fields;
  const url = `/api/core/research/fields/${field.id}`;
  await fx.api(url, { method: 'PATCH', body: { expected_rev: field.rev, patch: { name: 'Bought' } } });
  await fx.ws.load();
  assert.equal(ctx.local.fields[0].name, 'Bought');
  assert.equal(isDone(ctx, gate()), true);
  const own = await fx.api('/api/core/research/fields', { method: 'POST', body: { name: 'Done', kind: 'yesno' } });
  await fx.ws.load();
  assert.equal(isDone(ctx, gate()), false, 'one that is called Done goes first');
  await setDone(ctx, gate(), true);
  assert.equal(JSON.parse(fx.repo.getNode('gate').properties_json)[own.field.key], true);
  const made = await makeKnownField(ctx, 'Impact', { name: 'Auswirkung', kind: 'choice', choices: ['a', 'b'] });
  assert.deepEqual([made.key, made.name], ['Impact', 'Auswirkung']);
});

test('the second press of a double press does nothing on the page that the first one opened', async (t) => {
  const fx = await open(t);
  const ctx = fx.ws.inner();
  const heard = [];
  const press = (detail) =>
    ctx.ui.stageBody.dispatch('click', { detail, target: ctx.ui.treeHost, stopPropagation: () => heard.push(detail) });
  ctx.openNote('jobs');
  press(1);
  assert.deepEqual(heard, []);
  press(2);
  assert.deepEqual(heard, [2]);
  ctx.local.openedAt -= 1000;
  press(2);
  assert.deepEqual(heard, [2], 'later it is a press like any other');
});

test('the bar of an item stands clear of search at the foot', () => {
  const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
  const at = (it) => ({ getBoundingClientRect: () => it });
  const place = (item, find) => {
    const bar = { style: {}, offsetHeight: 52, offsetWidth: 300 };
    const hostEl = { ...at(box(0, 0, 1400, 900)), querySelector: () => find && at(find) };
    placeBeside({ ui: { scroll: at(box(0, 60, 1400, 900)) }, hostEl }, at(item), bar);
    return Number.parseInt(bar.style.top, 10);
  };
  const find = box(800, 830, 1270, 884);
  assert.equal(place(box(600, 890, 1200, 1200), null), 832);
  assert.equal(place(box(600, 890, 1200, 1200), find), 770);
  assert.equal(place(box(100, 890, 500, 1200), find), 832, 'one that is beside it stays');
});

test('a ready-made set can be added after a field of another kind gave up its name', async (t) => {
  const fx = await open(t, 'jobs');
  const ctx = fx.ws.inner();
  const FIELDS = '/api/core/research/fields';
  const { field } = await fx.api(FIELDS, { method: 'POST', body: { name: 'Cost', kind: 'text' } });
  await fx.ws.load();
  const money = { id: 'money', fields: [{ word: 'cost', kind: 'money' }] };
  await assert.rejects(addSet(ctx, 'jobs', money), /Rename it first/);
  const body = { expected_rev: field.rev, patch: { name: 'Cost notes' } };
  await fx.api(`${FIELDS}/${field.id}`, { method: 'PATCH', body });
  await fx.ws.load();
  await addSet(ctx, 'jobs', money);
  assert.deepEqual(ctx.local.fields.map((f) => `${f.name}: ${f.kind}`).toSorted(), ['Cost notes: text', 'Cost: money']);
});
