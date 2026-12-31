// Requirements: container_layouts, storage_contract
// Merging two fields (#3346): no value is lost, clashes are answered first, and one Undo takes it apart again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

async function open(t) {
  const fx = await openRealScreen(t, 'gate');
  const fields = async () => (await fx.api(`${HERE}/fields`)).fields;
  const named = async (name) => (await fields()).find((f) => f.name === name);
  const props = (id) => JSON.parse(fx.repo.getNode(id, { includeDeleted: true }).properties_json);
  const give = (id, values) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, { properties_json: values });
  const make = async (name, kind, more = {}) =>
    (await fx.api(`${HERE}/fields`, { method: 'POST', body: { name, kind, ...more } })).field;
  const put = (id, set) =>
    fx.api(`${HERE}/fields/values`, {
      method: 'POST',
      body: { changes: [{ node_id: id, expected_rev: fx.repo.getNode(id).rev, set }] },
    });
  const look = (from, into) => fx.api(`${HERE}/fields/${into.id}/merge?from=${from.id}`);
  const merge = (from, into, picks = [], api = fx.api) =>
    api(`${HERE}/fields/${into.id}/merge?${by}`, { method: 'POST', body: { from: from.id, picks } });
  const step = async (kind) => {
    const next = await fx.api(`${HERE}/steps?${by}`);
    await fx.api(`${HERE}/steps/${kind}?${by}`, { method: 'POST', body: { step: next[kind].step } });
    return next[kind].label;
  };
  return { fx, fields, named, props, give, make, put, look, merge, step };
}

test('a value moves, an equal one is one, and a clash is asked about before anything changes', async (t) => {
  const { fx, named, props, give, look, merge, step } = await open(t);
  give('gate', { Cost: 5 });
  give('seeds', { Cost: 7, cost: 7 });
  give('jobs', { Cost: 1, cost: 2 });
  give('diary', { Cost: 3, cost: 4 });
  await fx.api(`${HERE}/nodes/diary`, { method: 'DELETE' });
  const [from, into] = [await named('Cost'), await named('cost')];
  const { notes, clashes } = await look(from, into);
  assert.equal(notes, 4);
  assert.deepEqual(
    clashes.map((c) => [c.node_id, c.from.value, c.into.value, c.is_deleted]),
    [
      ['jobs', 1, 2, false],
      ['diary', 3, 4, true],
    ],
  );
  const before = ['gate', 'seeds', 'jobs', 'diary'].map(props);
  await assert.rejects(merge(from, into), /Pick a value for/);
  const picks = clashes.map((c, i) => ({ node_id: c.node_id, rev: c.rev, keep: i === 0 ? 'from' : 'into' }));
  await assert.rejects(merge(from, into, [{ ...picks[0], rev: 99 }, picks[1]]), /was changed/);
  await assert.rejects(merge(from, into, picks, fx.assistant), /human|user/i);
  assert.deepEqual(['gate', 'seeds', 'jobs', 'diary'].map(props), before);
  await merge(from, into, picks);
  const after = ['gate', 'seeds', 'jobs', 'diary'].map(props);
  assert.deepEqual(after, [{ cost: 5 }, { cost: 7 }, { cost: 1 }, { cost: 4 }]);
  assert.equal(await named('Cost'), undefined);
  assert.equal(await step('undo'), 'Merged the field "Cost"');
  assert.ok((await named('Cost')) && (await named('cost')), 'both have their names again');
  assert.deepEqual(['gate', 'seeds', 'jobs', 'diary'].map(props), before);
  await step('redo');
  const { cost } = props('diary');
  assert.deepEqual(['gate', 'seeds', 'jobs'].map(props), after.slice(0, 3));
  assert.equal(cost, 4);
  await step('undo');
  assert.ok((await named('Cost')) && (await named('cost')), 'also the second time');
});

test('a note keeps its check when its value only gets another name, and loses it when the value is another', async (t) => {
  const { fx, named, give, look, merge } = await open(t);
  give('gate', { Cost: 5 });
  give('seeds', { Cost: 7, cost: 8 });
  fx.db.db
    .prepare(
      "UPDATE nodes SET trust_status = 'official', verified_at = '2026-12-01T00:00:00Z' WHERE id IN ('gate', 'seeds')",
    )
    .run();
  const [from, into] = [await named('Cost'), await named('cost')];
  const [clash] = (await look(from, into)).clashes;
  await merge(from, into, [{ ...clash, keep: 'from' }]);
  assert.equal(fx.repo.getNode('gate').trust_status, 'official');
  assert.equal(fx.repo.getNode('seeds').trust_status, 'not checked');
});

test('formulas and the options of notes go on with the field that stays', async (t) => {
  const { fx, named, props, make, put, merge, step } = await open(t);
  const [a, b, total] = [await make('A', 'number'), await make('B', 'number'), await make('Total', 'number')];
  await make('Twice', 'number', { settings: { formula: '=[A]*2' } });
  await put('gate', { [a.id]: 5, [total.id]: '=[A]+1' });
  await put('seeds', { [a.id]: '=2*3' });
  const deltas = {
    v: 1,
    columns: [b.id, total.id, a.id],
    widths: { [a.id]: 90, [b.id]: 80 },
    looks: { [a.id]: 'stars', [b.id]: 'bar' },
    sort: [{ field: a.id }, { field: b.id }],
    totals: { [a.id]: `=SUM([${a.id}])` },
  };
  await fx.api(`${HERE}/view-overrides`, {
    method: 'POST',
    body: { target_container_id: 'jobs', owner_id: 'app:options', deltas_json: deltas },
  });
  const view = () => {
    const row = fx.db.db.prepare("SELECT deltas_json FROM view_overrides WHERE owner_id = 'app:options'").get();
    return JSON.parse(row.deltas_json);
  };
  await merge(a, b);
  assert.equal(props('gate')._formulas.Total.text, `=[${b.id}]+1`);
  assert.deepEqual(props('seeds'), { B: 6, _formulas: { B: { text: '=2*3', answer: 6 } } });
  assert.equal((await named('Twice')).settings.formula, `=[${b.id}]*2`);
  const now = view();
  assert.deepEqual(now.columns, [b.id, total.id]);
  assert.deepEqual(now.widths, { [b.id]: 80 });
  assert.deepEqual(now.looks, { [b.id]: 'bar' });
  assert.deepEqual(now.sort, [{ field: b.id }]);
  assert.deepEqual(now.totals, { [b.id]: `=SUM([${b.id}])` });
  await step('undo');
  assert.deepEqual(view(), deltas);
  assert.equal(props('gate')._formulas.Total.text, `=[${a.id}]+1`);
  assert.equal((await named('Twice')).settings.formula, `=[${a.id}]*2`);
  await put('jobs', { [b.id]: '=[A]*2' });
  await assert.rejects(merge(a, b), /circle/);
  assert.equal(props('gate').A, 5, 'nothing was merged');
});

test('choices with the same name are one, and fields that do not go together are refused', async (t) => {
  const { make, named, props, put, merge } = await open(t);
  const a = await make('Size', 'choice', {
    choices: [
      { id: 'l', name: 'Large' },
      { id: 's', name: 'Tiny' },
    ],
  });
  const b = await make('How big', 'choice', { choices: [{ id: 's', name: 'large' }] });
  await put('gate', { [a.id]: 'l' });
  await put('seeds', { [a.id]: 's' });
  await merge(a, b);
  const { choices } = await named('How big');
  assert.deepEqual(
    choices.map((c) => c.name),
    ['large', 'Tiny'],
  );
  assert.equal(props('gate')['How big'], 's');
  assert.equal(props('seeds')['How big'], choices[1].id);
  const n = await make('N', 'number');
  await assert.rejects(merge(n, b), /same kind first/);
  await assert.rejects(merge(n, n), /another field/);
  const one = await make('One', 'money', { settings: { currency: 'AUD' } });
  await assert.rejects(merge(one, await make('Two', 'money', { settings: { currency: 'USD' } })), /currencies/);
  const [start, end] = [await make('Start', 'date'), await make('End', 'date')];
  await make('Days', 'duration', { settings: { start: start.id, end: end.id } });
  await assert.rejects(merge(start, await make('Due', 'date')), /"Days" is linked/);
  await assert.rejects(merge(await make('Sum', 'number', { settings: { formula: '=[N]*2' } }), n), /worked out/);
});

test('two fields with the same name are offered as one, and each clash is picked in the panel', async (t) => {
  const { fx, named, props, give } = await open(t);
  give('gate', { Cost: 5, cost: 6 });
  give('seeds', { Cost: 1, cost: 2 });
  await fx.ws.load();
  const { id } = await named('Cost');
  await fx.press(`field-${id}`);
  await fx.press('field-merge-twin');
  await settle();
  assert.equal(fx.byKey('merge-yes').disabled, true);
  await fx.press('keep-all-into');
  await fx.press('keep-from-gate');
  await fx.press('merge-yes');
  await settle();
  assert.deepEqual([props('gate'), props('seeds')], [{ cost: 5 }, { cost: 2 }]);
  assert.ok(!fx.isOpen('field'));
  fx.doc.activeElement = null;
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(props('gate'), { Cost: 5, cost: 6 });
  await fx.press(`field-${id}`);
  await fx.press('field-merge');
  assert.ok(fx.byKey(`into-${(await named('cost')).id}`));
});

test('a note in the Bin is merged too, can still be put back, and Undo gives it what it had', async (t) => {
  const { fx, named, props, give, look, make, put, merge, step } = await open(t);
  give('gate', { Cost: 5 });
  give('seeds', { Cost: 3, cost: 4 });
  give('jobs', { Cost: 1, cost: 1 });
  const [from, into] = [await named('Cost'), await named('cost')];
  const total = await make('Total', 'number');
  await put('gate', { [total.id]: '=[Cost]*2+[cost]*0' });
  fx.db.db
    .prepare("UPDATE nodes SET trust_status = 'official', verified_at = '2026-12-01T00:00:00Z' WHERE id = 'seeds'")
    .run();
  const before = [props('gate'), props('seeds')];
  for (const id of ['gate', 'seeds']) await fx.api(`${HERE}/nodes/${id}?${by}`, { method: 'DELETE' });
  const [clash] = (await look(from, into)).clashes;
  await merge(from, into, [{ ...clash, keep: 'from' }]);
  assert.deepEqual([props('gate').cost, props('seeds')], [5, { cost: 3 }]);
  assert.equal(props('gate')._formulas.Total.text, `=[${into.id}]*2+[${into.id}]*0`);
  const checked = () => fx.repo.getNode('seeds', { includeDeleted: true }).trust_status;
  assert.equal(checked(), 'not checked');
  await step('undo');
  assert.deepEqual([props('gate'), props('seeds')], before);
  assert.equal(checked(), 'official');
  await merge(from, into, [{ ...(await look(from, into)).clashes[0], keep: 'from' }]);
  await fx.api(`${HERE}/bin/put-back`, { method: 'POST', body: { id: 'seeds' } });
  assert.equal(fx.repo.getNode('seeds').deleted_at, null);
  assert.deepEqual(props('seeds'), { cost: 3 });
});

test('answers follow the value that stays, and a rule keeps its choice', async (t) => {
  const { fx, make, props, put, look, merge, step } = await open(t);
  const [a, b, total] = [await make('A', 'number'), await make('B', 'number'), await make('Total', 'number')];
  await put('gate', { [a.id]: 1234, [b.id]: 2, [total.id]: '=[A]*1' });
  fx.db.db
    .prepare("UPDATE nodes SET trust_status = 'official', verified_at = '2026-12-01T00:00:00Z' WHERE id = 'gate'")
    .run();
  const before = props('gate');
  await merge(a, b, [{ ...(await look(a, b)).clashes[0], keep: 'into' }]);
  assert.equal(props('gate').Total, 2);
  assert.equal(fx.repo.getNode('gate').trust_status, 'not checked', 'it says something else now');
  // Without the ids of fields, which are random and can have these numbers in them.
  assert.doesNotMatch(JSON.stringify(props('gate')).replaceAll(/field-[\da-f-]+/g, 'field'), /1234/);
  await step('undo');
  assert.deepEqual(props('gate'), before);
  const c = await make('C', 'choice', { choices: [{ id: 'x', name: 'Done' }] });
  const d = await make('D', 'choice', { choices: [{ id: 'y', name: 'done' }] });
  const rule = { field: c.id, part: null, op: 'is', value: 'x' };
  const deltas = { v: 1, filter: { any: false, rules: [rule] }, colours: [{ ...rule, colour: 'red' }] };
  const body = { target_container_id: 'jobs', owner_id: 'app:options', deltas_json: deltas };
  await fx.api(`${HERE}/view-overrides`, { method: 'POST', body });
  await merge(c, d);
  const row = fx.db.db.prepare("SELECT deltas_json FROM view_overrides WHERE owner_id = 'app:options'").get();
  const { filter, colours } = JSON.parse(row.deltas_json);
  for (const one of [filter.rules[0], colours[0]]) assert.deepEqual([one.field, one.value], [d.id, 'y']);
});

test('a formula that waited in the Bin while its field was merged names the one that stayed', async (t) => {
  const { fx, make, named, props, put, merge } = await open(t);
  const [a, b, own] = [await make('A', 'number'), await make('B', 'number'), await make('Own', 'number')];
  const twice = await make('Twice', 'number', { settings: { formula: '=[A]*2' } });
  await put('gate', { [a.id]: 5, [own.id]: '=[A]+1' });
  for (const { id } of [twice, own]) await fx.api(`${HERE}/fields/${id}`, { method: 'DELETE' });
  await merge(a, b);
  for (const { id } of [twice, own]) await fx.api(`${HERE}/fields/${id}/put-back`, { method: 'POST' });
  assert.equal((await named('Twice')).settings.formula, `=[${b.id}]*2`);
  assert.equal(props('gate')._formulas.Own.text, `=[${b.id}]+1`);
  assert.equal(props('gate').Own, 6);
  // A note that something else wrote badly doesn't stop any of this.
  fx.repo.updateNode('seeds', fx.repo.getNode('seeds').rev, {
    properties_json: { _formulas: { Own: null, B: { text: 5 } } },
  });
  await fx.api(`${HERE}/fields/${own.id}`, { method: 'DELETE' });
});
