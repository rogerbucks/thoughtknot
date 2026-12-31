// Setting a field on several items at once, and by dragging to another group (#3346), pressed in the real screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openTable, settle } from './note-table-fixture.mjs';

const HERE = '/api/core/research';
const row = (fx, id, nth = 0) => fx.all().filter((el) => el.dataset.nodeId === id && el.tagName === 'TR')[nth];
const says = (fx) => fx.all().find((el) => el.classList.contains('tk-drag-say'))?.textContent;
const head = (fx, key) => fx.all().find((el) => el.dataset.group === key);
const FAR = { clientX: 60, clientY: 60 };
const save = async (fx, node_id, values) => {
  const set = Object.fromEntries(Object.entries(values).map(([name, v]) => [fx.ids[name], v]));
  const changes = [{ node_id, expected_rev: fx.repo.getNode(node_id).rev, set }];
  await fx.api(`${HERE}/fields/values`, { method: 'POST', body: { changes } });
  await fx.ws.load();
  await settle();
};
const setOptions = async (fx, deltas) => {
  const body = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved' };
  await fx.api(`${HERE}/view-overrides?by=another-one`, { method: 'POST', body: { ...body, deltas_json: deltas } });
  await fx.ws.load();
  await settle();
};
const groupBy = (fx, field, part = null) => setOptions(fx, { v: 1, group: { field, part } });
const undo = async (fx) => {
  await fx.click(fx.toastButton('Undo'));
  await settle();
};
/** Carries a row over something, tells what the label says there, and lets go. */
async function drop(fx, id, over, { nth = 0, ...more } = {}) {
  await fx.point('pointerdown', row(fx, id, nth));
  await fx.point('pointermove', over, { ...FAR, ...more });
  const said = says(fx);
  await fx.point('pointerup', over, { ...FAR, ...more });
  await settle();
  return said;
}

/** Selects both rows and opens the panel that sets a field. */
async function pickBoth(fx) {
  const host = row(fx, 'gate').closest('.tk-tree-host');
  for (const id of ['gate', 'seeds']) {
    const ev = { target: row(fx, id), shiftKey: true, preventDefault() {}, stopPropagation() {} };
    host.dispatch('click', ev);
  }
  await settle();
  await fx.press('pick-set');
}
const choose = (fx, name) => {
  const box = fx.byKey('set-field');
  box.value = fx.ids[name];
  box.onchange();
};

test('one value is set on all selected rows, in one step of Undo', async (t) => {
  const fx = await openTable(t);
  await pickBoth(fx);
  choose(fx, 'Cost');
  fx.byKey('set-value').value = '12.5';
  await fx.press('set-go');
  await settle();
  assert.deepEqual([fx.props('gate').Cost, fx.props('seeds').Cost], [12.5, 12.5]);
  assert.match(fx.said(), /Set Cost to \$12\.50 on 2 items\./);
  assert.ok(!fx.isOpen('set'));
  await undo(fx);
  assert.deepEqual([fx.props('gate').Cost, fx.props('seeds').Cost], [420.5, undefined]);
});

test('a value for many shows how it is read before it is set', async (t) => {
  const fx = await openTable(t);
  await pickBoth(fx);
  choose(fx, 'Cost');
  const box = fx.byKey('set-value');
  box.value = '1,250';
  box.oninput();
  assert.match(fx.panel('set'), /= 1250/);
  await fx.press('set-go');
  await settle();
  assert.equal(fx.props('seeds').Cost, 1250);
});

test('a value that does not fit says why and changes nothing, and Clear empties the field on all', async (t) => {
  const fx = await openTable(t);
  await pickBoth(fx);
  choose(fx, 'Cost');
  fx.byKey('set-value').value = 'lots';
  await fx.press('set-go');
  assert.match(fx.panel('set'), /"lots" is not an amount/);
  assert.ok(fx.isOpen('set'));
  fx.byKey('set-value').value = '';
  await fx.press('set-go');
  assert.match(fx.panel('set'), /Fill in a value first/);
  assert.equal(fx.props('gate').Cost, 420.5);
  await fx.press('set-clear');
  await settle();
  assert.equal(fx.props('gate').Cost, undefined);
  assert.match(fx.said(), /Cleared Cost on 2 items\./);
});

test('all are set or none, also when one of them can not take the value', async (t) => {
  const fx = await openTable(t);
  const make = (body) => fx.api(`${HERE}/fields`, { method: 'POST', body });
  const [start, end] = [
    (await make({ name: 'Start', kind: 'date' })).field.id,
    (await make({ name: 'End', kind: 'date' })).field.id,
  ];
  await make({ name: 'Length', kind: 'duration', settings: { start, end } });
  Object.assign(fx.ids, { Start: start, End: end });
  await save(fx, 'seeds', { Start: '2027-03-10' });
  await pickBoth(fx);
  choose(fx, 'End');
  fx.byKey('set-value').value = '2027-03-01';
  await fx.press('set-go');
  await settle();
  assert.deepEqual([fx.props('gate').End, fx.props('seeds').End], [undefined, undefined]);
  assert.match(fx.said(), /did not work: "seeds": The end can not be before the start/);
});

test('dragging to another group sets the field, and to the one without a value clears it', async (t) => {
  const fx = await openTable(t);
  await save(fx, 'seeds', { Owner: 'Bo' });
  await groupBy(fx, fx.ids.Owner);
  assert.equal(await drop(fx, 'gate', row(fx, 'seeds')), 'Set Owner to Bo');
  assert.equal(fx.props('gate').Owner, 'Bo');
  await undo(fx);
  assert.equal(fx.props('gate').Owner, 'Ann');
  await save(fx, 'seeds', { Owner: null });
  assert.equal(await drop(fx, 'gate', head(fx, '')), 'Clear Owner');
  assert.equal(fx.props('gate').Owner, undefined);
});

test('by month, the day stays, or is the last one of a shorter month', async (t) => {
  const fx = await openTable(t);
  await save(fx, 'gate', { Due: '2027-01-31' });
  await save(fx, 'seeds', { Due: '2028-02-03' });
  await groupBy(fx, fx.ids.Due);
  assert.match(await drop(fx, 'gate', head(fx, '2028-02')), /^Set Due to .* 2028$/);
  assert.equal(fx.props('gate').Due, '2028-02-29');
  await undo(fx);
  await save(fx, 'seeds', { Due: null });
  await drop(fx, 'seeds', head(fx, '2027-01'));
  assert.equal(fx.props('seeds').Due, '2027-01-01', 'one without a date starts on the first');
});

test('by month of any year, the year stays too, and an item without a date says why it can not go', async (t) => {
  const fx = await openTable(t);
  await save(fx, 'gate', { Due: '2027-05-31' });
  await groupBy(fx, fx.ids.Due, 'month');
  assert.equal(await drop(fx, 'seeds', head(fx, '5')), 'It has no date yet');
  assert.equal(fx.props('seeds').Due, undefined);
  await save(fx, 'seeds', { Due: '2030-06-02' });
  await drop(fx, 'gate', head(fx, '6'));
  assert.equal(fx.props('gate').Due, '2027-06-30');
});

test('a tag is swapped for the one of the group, and Option adds it', async (t) => {
  const fx = await openTable(t);
  for (const [id, tags] of Object.entries({ gate: ['x', 'keep'], seeds: ['y'] })) {
    await fx.api(`${HERE}/nodes/${id}/tags`, { method: 'POST', body: { tags } });
  }
  await groupBy(fx, 'tags');
  // The groups are keep, x and y, so the second row of the gate is the one under x.
  assert.equal(await drop(fx, 'gate', head(fx, 'y'), { nth: 1 }), 'Add #y, take off #x');
  assert.deepEqual(fx.props('gate').tags, ['keep', 'y']);
  await undo(fx);
  assert.deepEqual(fx.props('gate').tags, ['keep', 'x']);
  assert.equal(await drop(fx, 'gate', head(fx, 'y'), { nth: 1, altKey: true }), 'Add #y');
  assert.deepEqual(fx.props('gate').tags, ['keep', 'x', 'y']);
});

test('a group that stands for no single value says why, and nothing changes', async (t) => {
  const fx = await openTable(t);
  await save(fx, 'seeds', { Owner: 'Bo Smith' });
  await groupBy(fx, fx.ids.Owner, 'word');
  assert.equal(await drop(fx, 'gate', head(fx, 'bo')), 'This goes by a part of Owner');
  assert.equal(fx.props('gate').Owner, 'Ann');
});

test('a value that a formula gives is not typed over by a drag', async (t) => {
  const fx = await openTable(t);
  await save(fx, 'gate', { Cost: '=2*3' });
  await save(fx, 'seeds', { Cost: 9 });
  await groupBy(fx, fx.ids.Cost);
  assert.equal(await drop(fx, 'gate', head(fx, '9')), 'Cost is worked out by a formula here');
  assert.equal(await drop(fx, 'seeds', head(fx, '6')), 'Set Cost to $6');
  assert.equal(fx.props('seeds').Cost, 6);
});

test('rows of a table without groups change their order, which ends a sort', async (t) => {
  const fx = await openTable(t);
  await setOptions(fx, { v: 1, sort: [{ field: 'name', part: null, down: true }] });
  const lay = (id, top) => {
    const box = { left: 0, top, width: 400, height: 44, right: 400, bottom: top + 44 };
    row(fx, id).getBoundingClientRect = () => box;
  };
  lay('seeds', 0);
  lay('gate', 44);
  assert.equal(await drop(fx, 'gate', row(fx, 'seeds'), { clientX: 20, clientY: 3 }), 'Move before "seeds"');
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
  assert.match(fx.said(), /no longer sorted/);
});

test('selected items from other groups keep a tag that the label does not name', async (t) => {
  const fx = await openTable(t);
  await fx.api(`${HERE}/nodes`, {
    method: 'POST',
    body: { id: 'fence', role: 'element', kind: 'note', title: 'fence', topic: 'garden' },
  });
  await fx.api(`${HERE}/placements`, { method: 'POST', body: { parent_id: 'jobs', child_id: 'fence', order_idx: 9 } });
  for (const [id, tag] of Object.entries({ gate: 'x', seeds: 'z', fence: 'y' })) {
    await fx.api(`${HERE}/nodes/${id}/tags`, { method: 'POST', body: { tags: [tag] } });
  }
  await groupBy(fx, 'tags');
  await pickBoth(fx);
  await fx.press('set-close');
  assert.equal(await drop(fx, 'gate', head(fx, 'y')), 'Add #y, take off #x where it is');
  assert.deepEqual([fx.props('gate').tags, fx.props('seeds').tags], [['y'], ['y', 'z']]);
});

test('a formula that is set on several items is named as it was typed', async (t) => {
  const fx = await openTable(t);
  const { field } = await fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Twice', kind: 'number' } });
  fx.ids.Twice = field.id;
  await fx.ws.load();
  await settle();
  await pickBoth(fx);
  choose(fx, 'Twice');
  assert.ok(fx.doc.activeElement !== fx.byKey('set-value'), 'the arrows can go on to the next field');
  fx.byKey('set-value').value = '=2*[Cost]';
  await fx.press('set-go');
  await settle();
  assert.equal(fx.props('gate').Twice, 841);
  assert.match(fx.said(), /Set Twice to =2\*\[Cost\] on 2 items\./);
});
