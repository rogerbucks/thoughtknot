// The filter and the colours of a note (#3346): what each rule means, and pressed in the real screen.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dateOf, dayOf } from '../web/field-values.js';
import { notFit } from '../web/field-words.js';
import { NAME, CHECKED, opsFor, ruleWords, shadesOf, testOf } from '../web/note-rules.js';
import { region, useRegion } from '../web/region.js';
import { addRow as addTo, draftIn, openTable, settle } from './note-table-fixture.mjs';

const field = (id, kind, more = {}) => ({ id, key: id, name: id, kind, choices: [], settings: {}, ...more });
const cost = field('cost', 'money', { settings: { currency: 'AUD' } });
const day = field('day', 'date');
const owner = field('owner', 'text');
const size = field('size', 'choice', {
  choices: [
    { id: 'l', name: 'Low' },
    { id: 'm', name: 'Medium' },
    { id: 'h', name: 'High' },
  ],
});
/** The titles of the items that a rule holds for, or null while the rule is not filled in. */
function fits(rule, items) {
  const nodes = items.map(([title, props = {}, more = {}]) => ({ title, properties_json: props, ...more }));
  const it = testOf({ part: null, ...rule }, nodes);
  return it && nodes.filter(it).map((n) => n.title);
}

test('numbers are compared exactly, and what does not fit matches nothing', () => {
  const items = [
    ['a', { cost: '9007199254740993.02' }],
    ['b', { cost: '9007199254740993.01' }],
    ['c', { cost: 5 }],
    ['d', { cost: 'lots' }],
    ['e'],
  ];
  const ask = (op, value, to) => fits({ field: cost, op, value, to }, items);
  assert.deepEqual(ask('over', '9007199254740993.01'), ['a']);
  assert.deepEqual(ask('least', '$9,007,199,254,740,993.01'), ['a', 'b']);
  assert.deepEqual(ask('under', '6'), ['c']);
  assert.deepEqual(ask('between', '10', '1'), ['c'], 'either end first');
  assert.deepEqual(ask('filled'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ask('empty'), ['e']);
  for (const value of ['', 'abc', undefined]) assert.equal(ask('over', value), null);
  assert.equal(ask('between', '1', ''), null);
});

test('words are matched in any case, by all or part of them', () => {
  const items = [['a', { owner: 'Ann Lee' }], ['b', { owner: 'joann' }], ['c'], ['d', { owner: 'Bed-12 x' }]];
  const ask = (op, value, part = null) => fits({ field: owner, op, value, part }, items);
  assert.deepEqual(ask('has', 'ANN'), ['a', 'b']);
  assert.deepEqual(ask('starts', 'ann'), ['a']);
  assert.deepEqual(ask('is', 'joann'), ['b']);
  assert.deepEqual(ask('hasnot', 'ann'), ['c', 'd']);
  assert.deepEqual(ask('is', 'ann', 'word'), ['a']);
  assert.deepEqual(ask('over', '11', 'number'), ['d'], 'the line in Bed-12 is not a minus');
  assert.deepEqual(fits({ field: NAME, op: 'is', value: 'c' }, items), ['c']);
});

test('dates, choices and yes or no each have their own questions', () => {
  const now = new Date();
  const today = dayOf(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())).toISOString().slice(0, 10));
  const items = [-1, 0, 7, 8].map((n) => [String(n), { day: dateOf(today + n) }]);
  assert.deepEqual(fits({ field: day, op: 'week' }, items), ['0', '7']);
  assert.deepEqual(fits({ field: day, op: 'over', value: dateOf(today) }, items), ['7', '8']);
  const months = [['a', { day: '2026-05-01' }], ['b', { day: '2027-06-01' }], ['c']];
  assert.deepEqual(fits({ field: day, part: 'month', op: 'is', value: '5' }, months), ['a']);
  assert.equal(fits({ field: day, part: 'month', op: 'is', value: '13' }, months), null);
  const sized = [['a', { size: 'l' }], ['b', { size: 'h' }], ['c']];
  assert.deepEqual(fits({ field: size, op: 'least', value: 'm' }, sized), ['b']);
  assert.deepEqual(fits({ field: size, op: 'isnot', value: 'h' }, sized), ['a', 'c']);
  for (const op of ['is', 'isnot']) assert.equal(fits({ field: size, op, value: 'gone' }, sized), null);
  const checked = [['a', {}, { trust_status: 'official' }], ['b']];
  assert.deepEqual(fits({ field: CHECKED, op: 'yes' }, checked), ['a']);
  assert.deepEqual(fits({ field: CHECKED, op: 'no' }, checked), ['b']);
});

test('some colour rules look at all of the items', () => {
  const items = [1, 2, 3, 4, 10].map((n) => [`n${n}`, { cost: n, owner: n < 3 ? 'Ann' : `o${n}` }]);
  const ask = (op, of = cost) => fits({ field: of, op }, items);
  assert.deepEqual(ask('top'), ['n3', 'n4', 'n10']);
  assert.deepEqual(ask('low'), ['n1', 'n2', 'n3']);
  assert.deepEqual(ask('above'), ['n10']);
  assert.deepEqual(ask('twice', owner), ['n1', 'n2']);
  const nodes = items.map(([title, props]) => ({ title, properties_json: props }));
  const shade = shadesOf({ field: cost, part: null }, nodes);
  assert.deepEqual([shade(nodes[0]), shade(nodes[4])], [0, 1]);
  assert.ok(!opsFor(cost, null).some(([op]) => op === 'top'), 'a filter does not offer these');
});

test('a rule is said in plain words', () => {
  assert.equal(ruleWords({ field: cost, part: null, op: 'over', value: '200' }), 'cost is over $200');
  assert.equal(ruleWords({ field: cost, part: null, op: 'between', value: '1', to: '' }), 'cost is between $1 and …');
  assert.equal(ruleWords({ field: size, part: null, op: 'is', value: 'h' }), 'size is High');
  assert.equal(
    ruleWords({ field: day, part: 'month', op: 'is', value: '2' }),
    `day (month) is ${region().months()[1]}`,
  );
  const said = (rule) => ruleWords({ part: null, ...rule });
  assert.equal(said({ field: day, op: 'week' }), 'day is in the next 7 days');
  assert.equal(said({ field: cost, op: 'top' }), 'cost is in the top 3');
  assert.equal(said({ field: cost, op: 'gone' }), 'cost');
});

test('two values that do not fit are said in one sentence', () => {
  assert.equal(notFit('number', 'abc'), '"abc" is not a number.');
  assert.equal(notFit('date', 'a', 'b'), '"a" or "b" is not a date.');
  assert.equal(notFit('a-newer-kind', 'x'), '"x" is not text.');
});

const rows = (fx) =>
  fx
    .all()
    .filter((el) => el.tagName === 'TR' && el.dataset.nodeId)
    .map((el) => el.dataset.nodeId);
const press = async (fx, key) => {
  await fx.press(key);
  await settle();
};
const pick = async (fx, key, value) => {
  const box = fx.byKey(key);
  box.value = value;
  box.onchange();
  await settle();
};
const type = async (fx, key, text) => {
  const box = fx.byKey(key);
  box.focus();
  box.value = text;
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {} });
  await settle();
};
const saved = (fx) =>
  JSON.parse(fx.db.db.prepare("SELECT deltas_json FROM view_overrides WHERE owner_id = 'app:draft'").get().deltas_json);

/** The table with a filter that only lets through a cost over 100. */
async function openFiltered(t) {
  const fx = await openTable(t);
  await press(fx, 'options');
  await press(fx, 'options-filter');
  await press(fx, 'filter-add');
  assert.equal(fx.byKey('filter-0-field').value, fx.ids.Cost, 'it starts with a field in use');
  assert.deepEqual(rows(fx), ['gate', 'seeds'], 'a rule without a value does nothing');
  await type(fx, 'filter-0-value', '100');
  return fx;
}

test('a filter hides items, says so above them, and is cleared with its cross', async (t) => {
  const fx = await openFiltered(t);
  assert.deepEqual(rows(fx), ['gate']);
  assert.match(fx.byKey('chip-filter').querySelector('.tk-nb-text')._text, /Cost is over \$100 · 1 of 2/);
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds'], 'no item is changed');
  await type(fx, 'filter-0-value', '1000');
  assert.deepEqual(rows(fx), []);
  await press(fx, 'none-clear-own');
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  assert.ok(!fx.byKey('chip-filter'));
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(rows(fx), [], 'Undo brings the filter back');
  await press(fx, 'chip-filter-off');
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
});

test('the number in a name has no thousands in a rule', () => {
  const code = { id: 'c', name: 'Code', kind: 'text', settings: {} };
  assert.match(ruleWords({ field: code, part: 'number', op: 'over', value: '2027' }), / 2027$/);
});

test('a value of a filter is typed the user’s way, and kept in the plain form', async (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const fx = await openFiltered(t);
  useRegion({}, { languages: ['de-DE'] });
  await type(fx, 'filter-0-value', '1.420,5');
  assert.deepEqual(rows(fx), []);
  assert.match(JSON.stringify(saved(fx)), /"1420\.5"/);
  assert.equal(fx.byKey('filter-0-value').value, '1420,5');
  await type(fx, 'filter-0-value', '1.5');
  assert.match(JSON.stringify(saved(fx)), /"1420\.5"/, 'one that can’t be read for sure changes nothing');
  assert.match(fx.said(), /"1\.5" is not an amount in this currency\. Write decimals as in 1,5\./);
});

test('an amount in a filter is typed as in its own field, with a line that says how it is read', async (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const fx = await openTable(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'Euro', kind: 'money', settings: { currency: 'EUR' } },
  });
  await fx.ws.load();
  await settle();
  useRegion({}, { languages: ['en-DE'] });
  for (const key of ['options', 'options-filter', 'filter-add']) await press(fx, key);
  await pick(fx, 'filter-0-field', field.id);
  await type(fx, 'filter-0-value', '12.50');
  assert.match(JSON.stringify(saved(fx)), /"12\.5"/);
  assert.equal(fx.byKey('filter-0-value').value, '12.5');
  const box = fx.byKey('filter-0-value');
  box.value = '1.250';
  box.oninput();
  assert.match(fx.panel('options'), /= 1\.250/);
});

test('a percentage in a filter is kept without its sign, so it can be changed as it is shown', async (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const fx = await openTable(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'Rate', kind: 'percent' },
  });
  await fx.ws.load();
  await settle();
  useRegion({}, { languages: ['de-DE'] });
  for (const key of ['options', 'options-filter', 'filter-add']) await press(fx, key);
  await pick(fx, 'filter-0-field', field.id);
  await type(fx, 'filter-0-value', '25,5 %');
  assert.match(JSON.stringify(saved(fx)), /"25\.5"/);
  assert.equal(fx.byKey('filter-0-value').value, '25,5');
  // A filter from before that rule still holds its sign.
  fx.db.db.prepare('UPDATE view_overrides SET deltas_json = replace(deltas_json, \'"25.5"\', \'"25.5 %"\')').run();
  await fx.ws.load();
  await settle();
  assert.match(JSON.stringify(saved(fx)), /"25\.5 %"/);
  assert.equal(fx.byKey('filter-0-value').value, '25,5');
});

test('several filters go together by all or by any', async (t) => {
  const fx = await openFiltered(t);
  await press(fx, 'filter-add');
  await pick(fx, 'filter-1-field', 'name');
  await type(fx, 'filter-1-value', 'seed');
  assert.deepEqual(rows(fx), []);
  await press(fx, 'filter-any');
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  await press(fx, 'filter-0-off');
  assert.deepEqual(rows(fx), ['seeds']);
});

test('a value that does not fit is kept with the reason, and hides nothing', async (t) => {
  const fx = await openFiltered(t);
  await type(fx, 'filter-0-value', 'lots');
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  assert.equal(fx.byKey('filter-0-value').value, 'lots');
  assert.match(fx.panel('options'), /"lots" is not an amount/);
});

test('half a value survives the panel being drawn again', async (t) => {
  const fx = await openFiltered(t);
  const box = fx.byKey('filter-0-value');
  box.value = '25';
  box.oninput();
  await fx.ws.load();
  await settle();
  assert.equal(fx.byKey('filter-0-value').value, '25');
  assert.equal(saved(fx).filter.rules[0].value, '100');
});

test('a new row stays in sight until it is left, although the filter would hide it', async (t) => {
  const fx = await openFiltered(t);
  await addTo(fx, 'Paint');
  const made = rows(fx).find((id) => id !== 'gate');
  assert.ok(made);
  await fx.ws.load();
  await settle();
  assert.ok(rows(fx).includes(made));
  await fx.click(fx.cell('gate', 'name'));
  await settle();
  assert.deepEqual(rows(fx), ['gate']);
});

test('a filter goes for rows that were just made too, and a total leaves out the one being filled in', async (t) => {
  const fx = await openTable(t);
  const addRow = async (name, cost) => {
    const before = rows(fx);
    await addTo(fx, name);
    const id = rows(fx).find((one) => !before.includes(one));
    await fx.type(id, 'Cost', cost, 'Escape');
    return id;
  };
  const [, dear, cheap] = [await addRow('A', '5'), await addRow('B', '60'), await addRow('C', '25')];
  await press(fx, 'options');
  await press(fx, 'options-filter');
  await press(fx, 'filter-add');
  await type(fx, 'filter-0-value', '30');
  assert.deepEqual(rows(fx), ['gate', dear]);
  const sum = () => fx.byKey(`total-jobs|${fx.ids.Cost}`).querySelector('b')._text;
  assert.equal(sum(), '$480.50');
  // A row that is made while the filter is on stays, and is not in the count or the total until it fits.
  const next = await addRow('D', '7');
  assert.deepEqual(rows(fx), ['gate', dear, next]);
  assert.ok(fx.all().some((el) => el._text === '2 of 6 rows'));
  assert.equal(sum(), '$480.50');
  const last = await addRow('E', '8');
  assert.deepEqual(rows(fx), ['gate', dear, last]);
  assert.ok(!rows(fx).includes(cheap));
});

test('a changed row stays while the user goes on in it, although the filter would hide it', async (t) => {
  const fx = await openFiltered(t);
  await fx.type('gate', 'Cost', '5', 'Tab');
  assert.equal(fx.props('gate').Cost, 5);
  assert.deepEqual(rows(fx), ['gate']);
  assert.ok(fx.isAt('gate', 'Due'), 'the next cell is still there to type in');
  await fx.type('gate', 'Owner', 'Bo', 'Escape');
  assert.equal(fx.props('gate').Owner, 'Bo');
  await fx.ws.focusContainer('garden');
  await fx.ws.focusContainer('jobs');
  assert.deepEqual(rows(fx), [], 'after that it goes');
});

test('a filter goes by the id of a field, and a field that changed kind asks again', async (t) => {
  const fx = await openFiltered(t);
  const change = async (patch) => {
    const { fields } = await fx.api('/api/core/research/fields');
    const { rev } = fields.find((f) => f.id === fx.ids.Cost);
    const url = `/api/core/research/fields/${encodeURIComponent(fx.ids.Cost)}`;
    await fx.api(url, { method: 'PATCH', body: { expected_rev: rev, patch } });
    await fx.ws.load();
    await settle();
  };
  await change({ name: 'Price' });
  assert.deepEqual(rows(fx), ['gate']);
  await change({ kind: 'text' });
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  assert.equal(fx.byKey('filter-0-op').value, '', 'nothing is asked until the user chooses');
  await change({ kind: 'date' });
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
});

test('a colour rule colours the field, the row or the words, always with its mark', async (t) => {
  const fx = await openTable(t);
  await press(fx, 'options');
  await press(fx, 'options-colours');
  await press(fx, 'colour-add');
  await type(fx, 'colour-0-value', '100');
  const cell = () => fx.cell('gate', 'Cost');
  assert.equal(cell().dataset.rule, 'red');
  assert.equal(cell().querySelector('.tk-r-mark').getAttribute('aria-label'), 'Red: Cost is over $100');
  assert.ok(!fx.cell('seeds', 'Cost').querySelector('.tk-r-mark'));
  await press(fx, 'colour-0-green');
  await pick(fx, 'colour-0-on', 'row');
  assert.equal(cell().closest('tr').dataset.rule, 'green');
  assert.ok(fx.cell('gate', 'name').querySelector('.tk-r-mark'));
  await pick(fx, 'colour-0-field', 'name');
  await type(fx, 'colour-0-value', 'at');
  await pick(fx, 'colour-0-on', 'words');
  const name = fx.cell('gate', 'name').querySelector('.tk-t-text');
  assert.deepEqual(
    name.children.map((el) => [el._text, el.dataset.rule]),
    [
      ['g', undefined],
      ['at', 'green'],
      ['e', undefined],
    ],
  );
  assert.ok(fx.byKey('chip-colours'));
});

test('on cards the colours show too, and a note inside says that its own filter is on', async (t) => {
  const fx = await openFiltered(t);
  await press(fx, 'options-colours');
  await press(fx, 'colour-add');
  await type(fx, 'colour-0-value', '100');
  // In the note above, a note shows as it is saved.
  await press(fx, 'view-save');
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'flow' });
  await fx.ws.load();
  await settle();
  const card = () => fx.all().find((el) => el.dataset.nodeId === 'gate');
  assert.ok(card().querySelector('.tk-r-mark'));
  await fx.ws.focusContainer('garden');
  await settle();
  assert.ok(fx.all().some((el) => el._text === 'Filtered: 1 of 2'));
  assert.ok(!fx.all().some((el) => el.dataset.nodeId === 'seeds'));
  assert.ok(!fx.byKey('chip-filter'), 'the note above has no filter of its own');
});

test('a map keeps its items where they were put, whatever the sort', async (t) => {
  const fx = await openTable(t);
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  await settle();
  const slots = () =>
    fx
      .all()
      .filter((el) => el.classList.contains('tk-slot'))
      .map((el) => [el.children[0].dataset.nodeId, el.style.left, el.style.top]);
  const before = slots();
  assert.equal(before.length, 2);
  await press(fx, 'options');
  await press(fx, 'options-sort');
  await press(fx, 'sort-by-name');
  await press(fx, 'sort-way-0');
  assert.deepEqual(slots(), before);
  assert.ok(!fx.byKey('chip-sort'));
});

/** Types in a box and presses something else, as a pointer does: the box is left first, and saves once the press is over. */
async function typeAndPress(fx, key, text, button) {
  const box = fx.byKey(key);
  const to = fx.byKey(button);
  box.focus();
  box.value = text;
  box.oninput();
  await fx.pressKey('', { type: 'pointerdown' });
  box.onblur();
  await fx.pressKey('', { type: 'pointerup' });
  await fx.click(to);
  await settle();
}

test('a value that is left by pressing a colour is saved, and so is the colour', async (t) => {
  const fx = await openTable(t);
  await press(fx, 'options');
  await press(fx, 'options-colours');
  await press(fx, 'colour-add');
  await typeAndPress(fx, 'colour-0-value', '200', 'colour-0-blue');
  const [{ colour, value }] = saved(fx).colours;
  assert.deepEqual([colour, value], ['blue', '200']);
});

test('a filter that is removed while its value was typed stays away, and the others stay', async (t) => {
  const fx = await openFiltered(t);
  await press(fx, 'filter-add');
  await pick(fx, 'filter-1-field', 'name');
  await type(fx, 'filter-1-value', 'seed');
  await typeAndPress(fx, 'filter-0-value', '7', 'filter-0-off');
  assert.deepEqual(
    saved(fx).filter.rules.map((rule) => [rule.field, rule.value]),
    [['name', 'seed']],
  );
  assert.ok(!fx.all().some((el) => /not changed/.test(el._text)));
  await typeAndPress(fx, 'filter-0-value', 'x', 'filter-0-off');
  assert.equal(draftIn(fx), null, 'as it was saved, so there is no change left to keep');
});

test('two rules about words both show, on a cell and on a card', async (t) => {
  const fx = await openTable(t);
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, {
    title: 'urgent roof',
    properties_json: { Owner: 'Ann Lee' },
  });
  await fx.ws.load();
  await press(fx, 'options');
  await press(fx, 'options-colours');
  const rules = [
    ['name', 'urgent', 'words'],
    ['name', 'roof', 'words'],
    [fx.ids.Owner, 'ann', 'field'],
    [fx.ids.Owner, 'lee', 'words'],
  ];
  for (const [i, [of, value, on]] of rules.entries()) {
    await press(fx, 'colour-add');
    await pick(fx, `colour-${i}-field`, of);
    await type(fx, `colour-${i}-value`, value);
    await pick(fx, `colour-${i}-on`, on);
  }
  const tinted = (el) => [...el.querySelectorAll('.tk-r-tint')].map((one) => one.textContent);
  assert.deepEqual(tinted(fx.cell('gate', 'name')), ['urgent', 'roof']);
  assert.deepEqual(tinted(fx.cell('gate', 'Owner')), ['Lee']);
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'flow' });
  await fx.ws.load();
  await settle();
  const card = fx.all().find((el) => el.dataset.nodeId === 'gate');
  const found = tinted(card);
  for (const word of ['urgent', 'roof', 'Lee']) assert.ok(found.includes(word), word);
});

test('something that is added to a filtered note stays in sight until another item is chosen', async (t) => {
  const fx = await openFiltered(t);
  await press(fx, 'add');
  const input = fx.all().find((el) => el.tagName === 'INPUT' && el.closest('.tk-nm-add'));
  input.value = 'diary';
  input.oninput();
  await fx.press('use-0');
  await settle();
  const added = rows(fx).filter((id) => id !== 'gate');
  assert.equal(added.length, 1);
  await fx.click(fx.cell('gate', 'name'));
  await settle();
  assert.deepEqual(rows(fx), ['gate']);
});

test('a colour on a field without a column shows on the name', async (t) => {
  const fx = await openTable(t);
  await press(fx, 'options');
  await press(fx, 'options-colours');
  await press(fx, 'colour-add');
  await type(fx, 'colour-0-value', '100');
  await press(fx, 'options-fields');
  await press(fx, `col-off-${fx.ids.Cost}`);
  assert.equal(fx.cell('gate', 'name').dataset.rule, 'red');
  assert.ok(fx.cell('gate', 'name').querySelector('.tk-r-mark'));
});
