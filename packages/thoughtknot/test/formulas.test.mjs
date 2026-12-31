// Requirements: container_layouts, storage_contract
// Formulas (#3346): how they are read, what they work out to, and what is refused when one is saved.
import assert from 'node:assert/strict';
import test from 'node:test';
import { answerFor, openBook } from '../web/field-answers.js';
import { Mistake } from '../web/field-values.js';
import { shownFormula, storedFormula } from '../web/formula-parse.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const make = (name, kind, more = {}) => ({
  id: `id-${name}`,
  key: name,
  name,
  kind,
  choices: [],
  settings: {},
  ...more,
});
const fields = [
  make('Cost', 'money', { settings: { currency: 'AUD' } }),
  make('Yen', 'money', { settings: { currency: 'JPY' } }),
  make('Quantity', 'number'),
  make('Unit', 'number'),
  make('Rate', 'percent'),
  make('Start', 'date'),
  make('End', 'date'),
  make('Days', 'duration'),
  make('Done', 'yesno'),
  make('Size', 'choice', { choices: [{ id: 'l', name: 'Large' }] }),
  make('Owner', 'text'),
  make('Out', 'number'),
];
const byName = (name) => fields.find((f) => f.name === name);

/** The answer of a formula in `as` on a note with these values, or why there is none. */
function run(formula, values = {}, { as = 'Out', inside = [] } = {}) {
  const field = byName(as);
  const stored = storedFormula(formula, fields);
  const all = [
    { id: 'top', values: { ...values, [as]: stored } },
    ...inside.map((v, i) => ({ id: `in-${i}`, values: v })),
  ];
  const nodes = all.map((one) => ({ kind: 'note', role: 'element', ...one }));
  const insideOf = ({ id }) => (id === 'top' ? nodes.slice(1) : []);
  openBook({ fields, readProps: (node) => node.values, insideOf });
  const answer = answerFor(nodes[0], field, stored);
  return answer instanceof Mistake ? `! ${answer.why}` : answer;
}
const refused = (formula) => {
  try {
    storedFormula(formula, fields);
  } catch (err) {
    return err.message;
  }
  return null;
};

test('money is rounded once, to what can be paid, with halves away from zero', () => {
  assert.equal(run('=[Quantity]*[Unit]', { Quantity: 3, Unit: 0.335 }, { as: 'Cost' }), '1.01');
  assert.equal(run('=[Quantity]*[Unit]', { Quantity: -3, Unit: 0.335 }, { as: 'Cost' }), '-1.01');
  assert.equal(run('=3 * 33.5', {}, { as: 'Yen' }), '101');
  assert.equal(run('=[Quantity]*[Unit]', { Quantity: 3, Unit: 0.335 }), '1.005', 'a number is not money');
});

test('numbers are exact, in the usual order', () => {
  const answers = {
    '=0.1+0.2': '0.3',
    '=1/3*3': '1',
    '=1/3': '0.333333',
    '=2+3*4': '14',
    '=(2+3)*4': '20',
    '=10-2-3': '5',
    '=12/3/2': '2',
    '=-2*-3': '6',
    '=2 × 3 ÷ 4 − 1': '0.5',
    '=50%*8': '4',
    '=9007199254740993+1': '9007199254740994',
  };
  for (const [formula, want] of Object.entries(answers)) assert.equal(run(formula), want, formula);
  assert.equal(run('=[Cost]*[Rate]', { Cost: 200, Rate: 40 }), '80', '40 in a percentage is 40%');
  assert.equal(run('=[Cost]/200', { Cost: 50 }, { as: 'Rate' }), '25');
});

test('each calculation works, and leaves out what is empty', () => {
  const values = { Cost: 4, Quantity: 2, Unit: 9 };
  const three = '([Cost],[Quantity],[Unit],[Yen])';
  const answers = { SUM: '15', AVERAGE: '5', MIN: '2', MAX: '9', COUNT: '3', PRODUCT: '72' };
  for (const [name, want] of Object.entries(answers)) assert.equal(run(`=${name}${three}`, values), want, name);
  assert.equal(run('=round(2.345, 2)'), '2.35');
  assert.equal(run('=ROUND(-2.5)'), '-3');
  assert.equal(run('=IF([Cost]>3, 1, 1/0)', values), '1', 'only the answer that is needed is worked out');
  assert.equal(run('=IF([Cost]>9, 1)', values), null);
});

test('comparing, AND and OR', () => {
  const yes = (formula, values) => run(formula, values, { as: 'Done' });
  const values = { Cost: 5, Size: 'l', Owner: 'Ann', Start: '2027-01-05' };
  for (const [formula, want] of Object.entries({
    '=[Cost]>=5': true,
    '=[Cost]<>5': false,
    '=[Size]="large"': true,
    '=[Owner]="Bo" OR [Cost]=5 AND [Cost]<6': true,
    '=AND([Cost]=5, [Owner]="Bo")': false,
    '=OR([Yen]=1, [Cost]=5)': true,
    '=AND([Yen]=1, [Cost]=5)': null,
    '=[Yen]=""': true,
    '=[Cost]=""': false,
    '=[Yen]<>""': false,
    '=[Start]>"2027-01-01"': true,
  })) {
    assert.equal(yes(formula, values), want, formula);
  }
  assert.match(yes('=[Cost]="five"', values), /Can't compare a number with words/);
});

test('dates give days, and days move dates', () => {
  const dates = { Start: '2027-02-27', End: '2027-03-02' };
  assert.equal(run('=[End]-[Start]', dates), '3');
  assert.equal(run('=[Start]+[Days]', { ...dates, Days: 2 }, { as: 'End' }), '2027-03-01');
  assert.equal(run('=MAX([Start],"")', dates, { as: 'End' }), '2027-02-27');
  assert.match(run('=[Start]+[End]', dates), /Two dates can't be added/);
  assert.match(run('=[End]+0.5', dates, { as: 'Start' }), /whole days/);
  assert.match(run('=[End]*99999999999', dates), /needs a number, and got a date/);
});

test('empty stays empty, and a mistake is said and never counted as zero', () => {
  assert.equal(run('=[Cost]*2'), null);
  assert.equal(run('=SUM([Cost])'), null);
  assert.equal(run('=[Cost]*2', { Cost: 'lots' }), '! Cost is not an amount in this currency.');
  assert.equal(run('=1/[Cost]', { Cost: 0 }), "! Can't divide by 0.");
  assert.equal(run('="a"'), '! This works out to words, and Out holds numbers.');
  assert.match(run('=PRODUCT(9999999999,9999999999,9999999999,9999999999,9999999999)'), /too big/);
  assert.match(run('=2-5', {}, { as: 'Days' }), /works out to -3, which is not a number of days/);
});

test('what is inside is added up, and says how many do not fit', () => {
  const inside = [{ Cost: 1.1 }, { Cost: 2.2 }, {}];
  assert.equal(run('=SUM(inside [Cost])', {}, { inside }), '3.3');
  assert.equal(run('=COUNT(INSIDE [Cost])*[Quantity]', { Quantity: 5 }, { inside }), '10');
  assert.equal(
    run('=SUM(inside [Cost])', {}, { inside: [...inside, { Cost: 'x' }, { Cost: 'y' }] }),
    '! Cost is not an amount in this currency on 2 items inside.',
  );
  openBook({ fields, readProps: (node) => node.values, insideOf: () => null });
  const node = { id: 'n', kind: 'note', role: 'element', values: { Out: '=SUM(inside [id-Cost])' } };
  assert.match(answerFor(node, byName('Out'), node.values.Out).why, /Not all the items inside/);
});

test('a formula can use another, and one that needs its own answer says so', () => {
  assert.equal(run('=[Cost]+1', { Cost: '=[id-Unit]*2', Unit: 4 }), '9');
  assert.match(run('=[Cost]+1', { Cost: '=[id-Out]*2' }), /circle/);
  assert.equal(run('=[Unit]*3', { Unit: '=1/3' }), '1', 'nothing is rounded on the way');
  assert.equal(run('=[Cost]*3', { Cost: '=1/3' }), '0.99', 'money is, because it is paid as it is shown');
  assert.equal(run('=SUM(inside [Rate])', {}, { inside: [{ Rate: '=1/3' }, { Rate: '=1/3' }, { Rate: '=1/3' }] }), '1');
  let deep = '1';
  for (let i = 0; i < 39; i += 1) deep = `(${deep})`;
  assert.equal(run(`=${deep}`), '1');
  assert.match(refused(`=((${deep}))`), /too many brackets/);
});

test('what can not be read is refused in plain words', () => {
  for (const [formula, why] of Object.entries({
    '=[Nope]': 'There is no field called Nope.',
    '=(1+2': 'A closing bracket is missing.',
    '=[Cost': 'A square bracket is missing.',
    '="a': 'A quote mark is missing.',
    '=1+': 'Something is missing at the end.',
    '=*2': 'Something is missing before "*".',
    '=1 2': "2 doesn't fit there.",
    '=Cost*2': 'There is no calculation called Cost. A field goes in brackets: [Cost].',
    '=ROUND(1,2,3)': 'ROUND takes 2 values at most.',
    '=SUM()': 'SUM needs a value.',
    '=IF(1)': 'IF needs a test and an answer.',
    '=inside [Cost]': 'Put "inside" in a sum, such as SUM(inside [Cost]).',
    '=1<2<3': 'Compare two things at a time, and join them with AND.',
    '=alert(1)': 'There is no calculation called alert. A field goes in brackets: [alert].',
    '=1;2': '";" can\'t be used in a formula.',
    '=2^3': '"^" can\'t be used in a formula.',
  })) {
    assert.equal(refused(formula), why, formula);
  }
  assert.match(refused(`=${'1+'.repeat(1500)}1`), /2000 characters/);
  const many = fields.map((f) => ({ ...f, id: `field-${'x'.repeat(40)}-${f.name}` }));
  const stored = storedFormula(`=${'[Cost]+'.repeat(200)}1`, many);
  assert.ok(stored.length > 2000);
  assert.equal(storedFormula(stored, many), stored, 'the ids do not count');
});

test('the id of a field is stored, and its name now is shown', () => {
  const stored = storedFormula('= [cost] * 2 & "[Cost]"'.replace(' & "[Cost]"', ''), fields);
  assert.equal(stored, '=[id-Cost] * 2');
  assert.equal(shownFormula(stored, [{ ...byName('Cost'), name: 'Price' }]), '=[Price] * 2');
  assert.equal(shownFormula(stored, []), '=[deleted field] * 2');
  assert.equal(storedFormula('=IF([Owner]="[Cost]",1,2)', fields), '=IF([id-Owner]="[Cost]",1,2)');
  assert.equal(storedFormula(stored, fields), stored);
});

const HERE = '/api/core/research';
async function vault(t) {
  const fx = await open(t);
  const ids = {};
  for (const [name, kind] of Object.entries({
    Price: 'number',
    Total: 'number',
    Owner: 'text',
    Start: 'date',
    End: 'date',
  })) {
    ids[name] = (await fx.api(`${HERE}/fields`, { method: 'POST', body: { name, kind } })).field.id;
  }
  const put = (node, set, api = fx.api) =>
    api(`${HERE}/fields/values`, {
      method: 'POST',
      body: { changes: [{ node_id: node, expected_rev: fx.repo.getNode(node).rev, set }] },
    });
  return { fx, ids, put, props: (id) => JSON.parse(fx.repo.getNode(id).properties_json) };
}

test('a formula is saved with ids, survives a rename, and an assistant can set one by name', async (t) => {
  const { fx, ids, put, props } = await vault(t);
  await put('gate', { [ids.Total]: ' =[Price]*2 ' });
  assert.equal(props('gate').Total, `=[${ids.Price}]*2`);
  const { rev } = fx.repo.getNode('gate');
  await put('gate', { [ids.Total]: '=[price]*2' });
  assert.equal(fx.repo.getNode('gate').rev, rev, 'the same formula is no change');
  await put('gate', { [ids.Total]: `=${'[Price]+'.repeat(200)}1` }, fx.assistant);
  const { nodes } = await put('seeds', { [ids.Total]: '=[Price]+1' }, fx.assistant);
  assert.equal(nodes[0].trust_status, 'not checked');
  await assert.rejects(put('gate', { [ids.Total]: '=[Nope]' }), /There is no field called Nope/);
  await put('gate', { [ids.Owner]: '=[Nope]' });
  assert.equal(props('gate').Owner, '=[Nope]', 'text is only text');
});

test('a circle is refused, on one note or through what is inside, and nothing is saved', async (t) => {
  const { fx, ids, put, props } = await vault(t);
  await assert.rejects(put('gate', { [ids.Total]: '=[Total]+1' }), /circle/);
  await put('gate', { [ids.Total]: '=[Price]*2' });
  await assert.rejects(put('gate', { [ids.Price]: '=[Total]/2' }), /circle/);
  assert.equal(props('gate').Price, undefined);
  const parent = fx.repo.getNode('jobs').id;
  await put(parent, { [ids.Total]: '=SUM(inside [Total])' });
  assert.equal(props(parent).Total, `=SUM(inside [${ids.Total}])`, 'the same field further down is no circle');
});

test('dates that work each other out take no formula, and another kind says what it does to one', async (t) => {
  const { fx, ids, put } = await vault(t);
  await put('gate', { [ids.End]: '=[Start]+3' });
  const settings = { start: ids.Start, end: ids.End };
  await fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Days', kind: 'duration', settings } });
  await assert.rejects(put('seeds', { [ids.End]: '=[Start]+3' }), /work each other out/);
  await put('gate', { [ids.Total]: '=[Price]*2' });
  const as = (kind) => fx.api(`${HERE}/fields/${ids.Total}/try?kind=${kind}&currency=AUD`);
  assert.equal((await as('money')).misfits, 0);
  await put('gate', { [ids.Owner]: '=2*3' });
  await put('seeds', { [ids.Owner]: '=[Nope]' });
  const text = await fx.api(`${HERE}/fields/${ids.Owner}/try?kind=number`);
  assert.deepEqual(
    text.examples.map((e) => e.value),
    ['=[Nope]'],
    'the other one is worked out from then on',
  );
  assert.deepEqual(
    (await as('choice')).examples.map((e) => e.value),
    ['=[Price]*2'],
  );
});
