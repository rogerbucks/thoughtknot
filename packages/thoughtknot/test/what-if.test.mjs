// What-ifs that the user sets and keeps (#3930), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { STRATEGY } from '../web/app-screens.js';
import { optionsOf } from '../web/note-options.js';
import { formulaOf } from '../web/field-values.js';
import { addWhatIf } from '../web/what-if.js';
import { openRealScreen, untilQuiet } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const wait = async () => {
  await untilQuiet();
  await new Promise((go) => setTimeout(go, 50));
  await untilQuiet();
};
const add = async (fx) => {
  const ctx = fx.ws.inner();
  await ctx.screen.run(() => addWhatIf(ctx));
  await wait();
  return ctx.local.activeContainerId;
};
const field = (fx, name) => fx.ws.inner().local.fields.find((one) => one.name === name);
const rowsOf = (fx, id) => fx.inside(id);
const set = async (fx, id, values) => {
  const { rev } = fx.repo.getNode(id);
  await fx.api(`${HERE}/fields/values`, {
    method: 'POST',
    body: { changes: [{ node_id: id, expected_rev: rev, set: values }] },
  });
};

test('a what-if works out the difference, stays, and goes with one Undo', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  await fx.press('add');
  await fx.press('add-what-if');
  await wait();
  const ctx = fx.ws.inner();
  const id = ctx.local.activeContainerId;
  assert.equal(fx.repo.getNode(id).title, 'What if');
  const [monthly, once] = rowsOf(fx, id);
  await set(fx, monthly, { [field(fx, 'Now').id]: 100, [field(fx, 'What if it is').id]: 80 });
  await set(fx, once, { [field(fx, 'What if it is').id]: 50 });
  await fx.ws.load();
  const sum = field(fx, 'Difference');
  const says = (row) => fx.words(fx.byKey(`cell-${row}|${sum.id}`));
  assert.match(says(monthly), /[-−]240/);
  assert.match(says(once), /50/);
  assert.deepEqual(optionsOf(ctx, id).totals, { [sum.id]: 'sum' });
  assert.match(fx.words(ctx.ui.treeHost), /[-−]190/, 'the total of both');
});

test('Undo takes the whole what-if away', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  const id = await add(fx);
  await fx.toastButton('Undo').onclick({ stopPropagation() {} });
  await wait();
  assert.equal(fx.repo.getNode(id), null);
});

test('a second one uses the same fields, and a field of another kind is left alone', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  await fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Now', kind: 'text' } });
  await fx.ws.load();
  await add(fx);
  await add(fx);
  const names = fx.ws
    .inner()
    .local.fields.map((one) => one.name)
    .sort();
  assert.deepEqual(names, ['Difference', 'Now', 'Now 2', 'Times', 'What if it is']);
  assert.ok(formulaOf(field(fx, 'Difference')));
});

test('on Strategy the buttons for a what-if and for drafts do their work', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true, width: 1440 });
  const goal = { id: 'dig', role: 'element', kind: 'goals', title: 'Dig', topic: 'garden' };
  const properties_json = { _mission_store: 'goals', _legacy_collection: 'goals' };
  fx.repo.createNode({ ...goal, properties_json }, { actorKind: 'human', actorId: 'human' });
  await fx.ws.load();
  const open = async () => {
    await fx.press(`side-${STRATEGY}`);
    await wait();
  };
  await open();
  await fx.press('screen-draftGoals');
  assert.match(fx.panel('draft-goals'), /nothing to draft/);
  await open();
  await fx.press('screen-whatIf');
  await wait();
  const { local } = fx.ws.inner();
  const made = local.nodes.find((one) => one.title === 'What if');
  assert.equal(local.activeContainerId, made.id);
  assert.equal(made.topic, 'garden');
  const { parent_id } = local.placements.find((one) => one.child_id === made.id);
  assert.equal(parent_id, local.rootNodeId, 'it is in the topic that is open');
});
