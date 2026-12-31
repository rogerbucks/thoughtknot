// proves: data_integrity
// Reading a data table (#3542): filters, sorting, groups, totals and pages, with exact decimals and only this table's columns.
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareNumbers, plus, sumOf } from '../web/exact-decimals.js';
import { region } from '../web/region.js';
import { GROK, MAC, start } from './data-tables-fixture.mjs';

const ROWS = [
  ['Rake', '1,234.50', '2027-03-04', 'Yes', 'Low'],
  ['Hose', '0.1', '2026-12-31', 'no', 'High'],
  ['apple 10', '0.2', '2027-01-02', 'yes', 'low'],
  ['Apple 9', 'about 5', 'soon', '', 'Middle'],
  [null, null, null, null, null],
  ['Zinc', '-3', '2027-01-02', 'maybe', 'High'],
];

function withKinds(t) {
  const fx = start(t);
  const columns = [
    { as: 'a', name: 'Item' },
    { as: 'b', name: 'Cost', kind: 'number' },
    { as: 'c', name: 'Day', kind: 'date' },
    { as: 'd', name: 'Done', kind: 'yesno' },
    { as: 'e', name: 'Size', kind: 'choice', choices: ['Low', 'High'] },
  ];
  const made = fx.send([
    { op: 'create_table', as: 't', title: 'Tools', columns },
    { op: 'add_rows', table: '$t', columns: ['$a', '$b', '$c', '$d', '$e'], rows: ROWS },
  ]);
  fx.id = made.answers[0].table;
  fx.ask = (query, who = MAC) => fx.repo.readData(fx.id, query, who);
  fx.found = (query) => fx.ask(query).rows.map(({ row }) => row);
  return fx;
}

test('a filter reads each value by the kind of its column, and one that does not fit is never a number', (t) => {
  const fx = withKinds(t);
  const only = (column, op, value, to) => fx.found({ filters: [{ column, op, value, to }] });
  assert.deepEqual(only('c_2', 'over', '0.1'), [1, 3]);
  assert.deepEqual(only('c_2', 'between', '1', '-5'), [2, 3, 6]);
  assert.deepEqual(only('c_2', 'filled'), [1, 2, 3, 4, 6]);
  assert.deepEqual(only('c_1', 'empty'), [5]);
  assert.deepEqual(only('c_1', 'has', 'APPLE'), [3, 4]);
  assert.deepEqual(only('c_3', 'under', '2027-01-02'), [2]);
  assert.deepEqual(only('c_4', 'yes'), [1, 3]);
  assert.deepEqual(only('c_5', 'is', fx.choice('c_5', 'Low')), [1, 3]);
  const two = [
    { column: 'c_1', op: 'has', value: 'apple' },
    { column: 'c_2', op: 'under', value: '1' },
  ];
  assert.deepEqual(fx.found({ filters: two }), [3]);
  assert.deepEqual(fx.found({ filters: two, match: 'any' }), [2, 3, 4, 6]);
  const { all, count } = fx.ask({ filters: two });
  assert.deepEqual([all, count], [6, 1]);
});

test('sorting puts what does not fit after the rest and what is empty last, in both directions', (t) => {
  const fx = withKinds(t);
  const by = (column, down) => fx.found({ sort: [{ column, down }] });
  assert.deepEqual(by('c_2'), [6, 2, 3, 1, 4, 5]);
  assert.deepEqual(by('c_2', true), [1, 3, 2, 6, 4, 5]);
  assert.deepEqual(by('c_1'), [4, 3, 2, 1, 6, 5]);
  assert.deepEqual(fx.found({ sort: [{ column: 'c_3' }, { column: 'c_1', down: true }] }), [2, 6, 3, 1, 4, 5]);
});

test('totals are exact, and say how many values they left out', (t) => {
  const fx = withKinds(t);
  const total = (column, kind, more = {}) => {
    const [{ text, left_out: out }] = fx.ask({ totals: [{ column, total: kind }], ...more }).totals;
    return [text, out];
  };
  assert.deepEqual(total('c_2', 'sum'), ['1,231.8', 1]);
  assert.deepEqual(total('c_2', 'sum', { filters: [{ column: 'c_2', op: 'between', value: '0', to: '1' }] }), [
    '0.3',
    0,
  ]);
  assert.deepEqual(total('c_2', 'middle'), ['0.15', 1]);
  assert.deepEqual(total('c_2', 'count'), ['5', 0]);
  assert.deepEqual(total('c_2', 'sum', { region: { language: 'de-DE' } }), ['1.231,8', 1]);
  assert.equal(region().number('1234.5'), '1,234.5', 'and the next one gets its own');
});

test('groups come in order with their own totals, and say where each starts', (t) => {
  const fx = withKinds(t);
  const answer = fx.ask({
    group: { column: 'c_5' },
    sort: [{ column: 'c_1' }],
    totals: [{ column: 'c_2', total: 'sum' }],
  });
  assert.deepEqual(
    answer.groups.map((g) => [g.name, g.from, g.count, g.totals[0].text]),
    [
      ['Low', 0, 2, '1,234.7'],
      ['High', 2, 2, '-2.9'],
      ['Does not fit Size', 4, 1, ''],
      ['No Size', 5, 1, ''],
    ],
  );
  assert.deepEqual(answer.rows.map((r) => r.row), [3, 1, 2, 6, 4, 5]); // prettier-ignore
});

test('pages go on from the last row that was seen, also when another row was removed since', (t) => {
  const fx = withKinds(t);
  const sort = [{ column: 'c_1' }];
  assert.deepEqual(fx.found({ sort, limit: 2 }), [4, 3]);
  fx.remove([4]);
  const next = fx.ask({ sort, limit: 2, after: 3 });
  assert.deepEqual([next.from, next.rows.map((r) => r.row)], [1, [2, 1]]);
  assert.deepEqual(fx.found({ sort, limit: 2, after: 4, from: 2 }), [1, 6], 'the place helps when that row is gone');
  assert.deepEqual(fx.found({ sort, after: 5 }), []);
  assert.deepEqual(Object.keys(fx.ask({ columns: ['c_2'], limit: 1 }).rows[0]), ['row', 'c_2']);
});

test('only columns of this table that show can be named, and nothing that is sent is a command', (t) => {
  const fx = withKinds(t);
  fx.send({ op: 'remove_column', table: fx.id, column: 'c_4' });
  for (const column of ['c_4', 'c_99', 'row_id', 'hidden_by', 'c_1; DROP TABLE nodes', null, { id: 'c_1' }]) {
    for (const query of [
      { columns: [column] },
      { filters: [{ column, op: 'filled' }] },
      { sort: [{ column }] },
      { group: { column } },
      { totals: [{ column, total: 'count' }] },
    ]) {
      assert.throws(() => fx.ask(query), { code: 'not_found' }, JSON.stringify(query));
    }
  }
  for (const query of [
    { filters: [{ column: 'c_2', op: 'has', value: '1' }] },
    { filters: [{ column: 'c_2', op: 'over', value: 'much' }] },
    { filters: [{ column: 'c_2', op: 'over' }] },
    { filters: 'c_1' },
    { totals: [{ column: 'c_1', total: 'sum' }] },
    { totals: [{ column: 'c_1', total: '=SUM([c_1])' }] },
    { sort: [{ column: 'c_1', part: 'month' }] },
    { group: 'c_1' },
    { match: 'none' },
    { after: -1 },
    { limit: 'x' },
  ]) {
    assert.throws(() => fx.ask(query), { code: 'schema' }, JSON.stringify(query));
  }
  assert.throws(() => fx.ask({}, GROK), { code: 'forbidden' });
});

test('an answer that was worked out before is not used after any change', (t) => {
  const fx = withKinds(t);
  const query = { totals: [{ column: 'c_2', total: 'sum' }] };
  assert.equal(fx.ask(query).totals[0].text, '1,231.8');
  const { entry } = fx.set(6, 'c_2', '-3', '3');
  assert.equal(fx.ask(query).totals[0].text, '1,237.8');
  fx.undo(entry);
  assert.equal(fx.ask(query).totals[0].text, '1,231.8');
});

test('a long list adds up to the same as one by one, and short numbers compare as long ones do', () => {
  const values = ['0.1', '0.25', '-3', '1000000000000000000000.001', '0', '-0.35', '7'];
  assert.equal(sumOf(values), values.reduce(plus));
  assert.equal(sumOf([]), '0');
  const padded = (x) => (x.includes('.') ? x : `${x}.`) + '0'.repeat(20);
  for (const a of values)
    for (const b of values) assert.equal(compareNumbers(a, b), compareNumbers(padded(a), padded(b)));
});

test('what is not known, or asked twice, is refused', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const read = (asked) => () => fx.repo.readData(fx.id, asked, MAC);
  assert.throws(read({ sorting: [] }), { code: 'schema' });
  assert.throws(read({ columns: ['c_1', 'c_1'] }), { code: 'schema' });
  assert.throws(read({ filters: [{ column: 'c_1', op: 'has', value: 'x'.repeat(200_000) }] }), { code: 'schema' });
});

test('words are looked for in every column that shows, as they show and as they are stored', (t) => {
  const fx = withKinds(t);
  const at = { region: { language: 'en', region: 'AU' } };
  const found = (words, more = {}) => fx.found({ words, ...at, ...more });
  assert.deepEqual(found('APPLE'), [3, 4]);
  assert.deepEqual([found('1,234.5'), found('maybe'), found('0.2')], [[1], [6], [3]]);
  assert.deepEqual([found('4 mar'), found('2027-01'), found('about')], [[1], [3, 6], [4]]);
  assert.deepEqual(
    [found('low'), found('yes'), found('choice-'), found(' ')],
    [[1, 3], [1, 3], [], [1, 2, 3, 4, 5, 6]],
  );
  assert.deepEqual(found('low', { filters: [{ column: 'c_1', op: 'has', value: 'rake' }] }), [1]);
  assert.equal(fx.ask({ words: 'low', ...at }).all, 6);
  fx.send({ op: 'add_rows', table: fx.id, columns: [fx.col('c_2')], rows: [['.5'], ['5e-1']] });
  assert.deepEqual(found('0.5'), [7, 8]);
  const { answers } = fx.send([
    { op: 'create_table', as: 't', title: 'Rates', columns: [{ as: 'a', name: 'Rate', kind: 'percent' }] },
    { op: 'add_rows', table: '$t', columns: ['$a'], rows: [['.5%'], ['7%']] },
  ]);
  const rates = fx.repo.readData(answers[0].table, { words: '0.5', ...at }, MAC).rows;
  assert.deepEqual(
    rates.map(({ row }) => row),
    [1],
  );
  assert.throws(() => fx.ask({ words: 'x'.repeat(201) }), /200/);
  assert.throws(() => fx.ask({ words: 5 }), /text/);
  fx.send({ op: 'remove_column', table: fx.id, column: 'c_5' });
  assert.deepEqual(found('low'), []);
});
