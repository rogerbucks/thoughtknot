// Requirements: container_layouts, storage_contract
// Fields that are worked out on every note, and totals of the user's own (#3346).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openTable, settle } from './note-table-fixture.mjs';

const HERE = '/api/core/research';
const press = async (fx, key) => {
  await fx.press(key);
  await settle();
};
const type = (fx, key, text) => {
  const box = fx.byKey(key);
  box.value = text;
  box.oninput();
  return box;
};
const said = (fx) => fx.all().find((el) => el.classList.contains('tk-fx-said'))._text;
const fieldNamed = async (fx, name) => (await fx.api(`${HERE}/fields`)).fields.find((f) => f.name === name);
const create = async (fx, name, formula, more = {}, api = fx.api) => {
  const body = { name, kind: 'number', ...more, settings: { ...more.settings, formula } };
  return (await api(`${HERE}/fields`, { method: 'POST', body })).field;
};
const change = (fx, field, settings, api = fx.api) =>
  api(`${HERE}/fields/${field.id}`, { method: 'PATCH', body: { expected_rev: field.rev, patch: { settings } } });
const dump = (fx) => ['gate', 'seeds', 'jobs'].map((id) => fx.repo.getNode(id));

test('a column with a formula is made from its name, takes the money of its fields, and touches no note', async (t) => {
  const fx = await openTable(t);
  await fx.type('seeds', 'Cost', '0.335');
  const before = dump(fx).slice(0, 2);
  await press(fx, 'add-column');
  type(fx, 'col-find', 'Double');
  await press(fx, 'col-new-formula');
  type(fx, 'formula-text', '=5');
  assert.equal(said(fx), 'Put a field in it, such as [Cost].');
  type(fx, 'formula-text', '=[Cost]*3');
  assert.match(said(fx), /^Answer: \$1\.01 on seeds$/);
  assert.equal(fx.byKey('formula-as-money').getAttribute('aria-pressed'), 'true');
  await press(fx, 'formula-save');
  const field = await fieldNamed(fx, 'Double');
  assert.deepEqual([field.kind, field.settings], ['money', { currency: 'AUD', formula: `=[${fx.ids.Cost}]*3` }]);
  fx.ids.Double = field.id;
  assert.deepEqual([fx.text('gate', 'Double'), fx.text('seeds', 'Double')], ['$1,261.50', '$1.01']);
  assert.equal(fx.byKey(`total-jobs|${field.id}`).children[1]._text, '$1,262.51', 'a total adds the rounded rows');
  assert.deepEqual(dump(fx).slice(0, 2), before);
  await fx.pressKey('z');
  await settle();
  assert.equal(await fieldNamed(fx, 'Double'), undefined, 'one step of Undo');
});

test('its cells open the formula for every row, and can not be filled in', async (t) => {
  const fx = await openTable(t);
  const field = await create(fx, 'Half', '=[Cost]/2');
  fx.ids.Half = field.id;
  await fx.ws.load();
  fx.cell('gate', 'Half').focus();
  await fx.key(fx.cell('gate', 'Half'), 'Enter');
  assert.equal(fx.byKey('formula-text').value, '=[Cost]/2');
  type(fx, 'formula-text', '=[Cost]/4');
  await press(fx, 'formula-save');
  assert.equal(fx.text('gate', 'Half'), '105.125');
  assert.equal(fx.text('seeds', 'Half'), '', 'nothing to work out there');
  await fx.paste(fx.cell('gate', 'Half'), '7');
  assert.equal(fx.props('gate').Half, undefined);
  const body = { changes: [{ node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set: { [field.id]: 7 } }] };
  await assert.rejects(fx.api(`${HERE}/fields/values`, { method: 'POST', body }), /worked out by a formula/);
  await press(fx, `head-jobs|${field.id}`);
});

test('a circle between fields, or through the formula of one note, is refused', async (t) => {
  const fx = await openTable(t);
  const a = await create(fx, 'A', '=[Cost]+1');
  const b = await create(fx, 'B', '=[A]+1');
  await assert.rejects(change(fx, a, { formula: '=[B]+1' }), /circle/);
  await assert.rejects(change(fx, a, { formula: '=[A]+1' }), /circle/);
  await fx.ws.load();
  await fx.type('seeds', 'Cost', '=[B]*2');
  assert.match(fx.cell('seeds', 'Cost').querySelector('.tk-t-why')._text, /circle/);
  const plain = await fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Plain', kind: 'number' } });
  const other = await create(fx, 'Other', '=[Plain]+1');
  await fx.ws.load();
  await fx.type('gate', 'Cost', '=[Other]');
  await assert.rejects(change(fx, other, { formula: '=[B]' }), /circle: Other on "/);
  assert.ok(plain && b);
});

test('a formula never hides values that are there, and other rules', async (t) => {
  const fx = await openTable(t);
  const cost = await fieldNamed(fx, 'Cost');
  await assert.rejects(change(fx, cost, { currency: 'AUD', formula: '=[Due]-[Due]' }), /1 note has a value for "Cost"/);
  await assert.rejects(create(fx, 'C', '=5'), /Put a field/);
  const soon = await create(fx, 'Soon', '=[Due]+7', { kind: 'date' });
  const settings = { start: fx.ids.Due, end: soon.id };
  const linked = fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Days', kind: 'duration', settings } });
  await assert.rejects(linked, /two different date fields/);
  await assert.rejects(create(fx, 'E', '=[Cost]', {}, fx.assistant), /human/);
  await assert.rejects(create(fx, 'C', '[Cost]'), /starts with/);
  await assert.rejects(create(fx, 'C', '=[Cost]', { kind: 'choice' }), /picked from a list/);
  await assert.rejects(change(fx, await create(fx, 'D', '=[Cost]'), { formula: '=[Due]' }, fx.assistant), /human/);
});

test('a sum of what is inside goes down through the notes, and shows on cards and under the title', async (t) => {
  const fx = await openTable(t);
  const field = await create(fx, 'Sum', '=SUM(inside [Cost])');
  await fx.type('seeds', 'Cost', '100');
  const answer = fx.byKey(`value-${field.id}`);
  assert.match(answer.getAttribute('aria-label'), /^Sum: 520\.5\. /);
  await press(fx, `field-${field.id}`);
  assert.ok(!fx.byKey('field-off') && !fx.byKey('kind-choice'));
  await press(fx, 'kind-text');
  assert.equal(
    (await fieldNamed(fx, 'Sum')).settings.formula,
    `=SUM(inside [${fx.ids.Cost}])`,
    'it stays with its kind',
  );
  await create(fx, 'Twice', '=[Cost]*2');
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'flow' });
  await fx.ws.load();
  await settle();
  assert.ok(fx.all().some((el) => /Twice/.test(el._text)));
  assert.ok(fx.all().some((el) => /\b841\b/.test(el._text)));
});

test('an own total goes over the rows that show, and says what is wrong with them', async (t) => {
  const fx = await openTable(t);
  await fx.type('seeds', 'Cost', '100');
  const key = `total-jobs|${fx.ids.Cost}`;
  const words = () => fx.byKey(key).children.map((el) => el._text);
  const { rev } = fx.repo.getNode('jobs');
  await press(fx, key);
  await press(fx, 'total-formula');
  type(fx, 'formula-text', '=[Cost]*2');
  assert.match(said(fx), /goes in a sum/);
  await press(fx, 'formula-save');
  type(fx, 'formula-text', '=SUM([Cost]*2)/COUNT([Cost])');
  assert.equal(said(fx), 'Answer: $520.50');
  await press(fx, 'formula-save');
  assert.deepEqual(words(), ['Formula', '$520.50']);
  assert.equal(fx.repo.getNode('jobs').rev, rev);
  const field = await fieldNamed(fx, 'Cost');
  await fx.api(`${HERE}/fields/${field.id}`, {
    method: 'PATCH',
    body: { expected_rev: field.rev, patch: { name: 'Price' } },
  });
  await fx.ws.load();
  await press(fx, key);
  await press(fx, 'total-formula');
  assert.equal(fx.byKey('formula-text').value, '=SUM([Price]*2)/COUNT([Price])');
  await press(fx, 'formula-close');
  fx.repo.updateNode('seeds', fx.repo.getNode('seeds').rev, { properties_json: { Cost: 'lots' } });
  await fx.ws.load();
  assert.deepEqual(words(), ['Formula', '–']);
  assert.ok(fx.all().some((el) => /Price is not an amount in this currency\. That is on 1 row\./.test(el._text)));
  await press(fx, key);
  await press(fx, 'total-formula');
  await press(fx, 'formula-remove');
  assert.deepEqual(words(), ['Total']);
});

test('calculated fields use the exact answers of each other', async (t) => {
  const fx = await openTable(t);
  const third = await create(fx, 'Third', '=[Cost]/3');
  const back = await create(fx, 'Back', '=[Third]*3');
  await fx.type('seeds', 'Cost', '1');
  Object.assign(fx.ids, { Third: third.id, Back: back.id });
  assert.deepEqual([fx.text('seeds', 'Third'), fx.text('seeds', 'Back')], ['0.333333', '1']);
});

test('a field whose formula names a deleted field can still be changed in other ways', async (t) => {
  const fx = await openTable(t);
  const field = await create(fx, 'Tax', '=[Cost]/10', { kind: 'money', settings: { currency: 'AUD' } });
  await fx.api(`${HERE}/fields/${fx.ids.Cost}`, { method: 'DELETE' });
  await change(fx, field, { ...field.settings, currency: 'NZD' });
  assert.equal((await fieldNamed(fx, 'Tax')).settings.currency, 'NZD');
  // The same once the deleted field has left the Bin.
  fx.db.db.prepare('DELETE FROM fields WHERE id = ?').run(fx.ids.Cost);
  await change(fx, await fieldNamed(fx, 'Tax'), { ...field.settings, currency: 'USD' });
  assert.equal((await fieldNamed(fx, 'Tax')).settings.currency, 'USD');
});

test('an assistant is not offered a field with a formula', async (t) => {
  for (const assistant of [false, true]) {
    const fx = await openTable(t, { assistant });
    await press(fx, 'add-field');
    type(fx, 'field-find', 'Plot');
    assert.equal(Boolean(fx.byKey('new-formula')), !assistant);
    await press(fx, 'add-column');
    type(fx, 'col-find', 'Plot');
    assert.equal(Boolean(fx.byKey('col-new-formula')), !assistant);
  }
});
