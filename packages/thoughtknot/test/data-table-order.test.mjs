// Sorting a data table by several columns, and its rows under headings (#3840), on the real screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openData, settle } from './data-table-fixture.mjs';
import { groupAt, lineOf, linesIn, onLine } from '../web/data-table-groups.js';

const ROWS = [
  ['Rose', '12.5', '2026-03-01', 'North'],
  ['Fern', '4', '2026-01-15', 'South'],
  ['Mint', '3.2', null, 'North'],
  ['Sage', '9', '2026-01-20', 'South'],
  ['Moss', '1', null, null],
];

const order = async (fx, ...keys) => {
  if (!fx.isOpen('data-order')) await fx.tap(fx.bar('data-order-'));
  for (const key of keys) {
    await fx.press(`data-part-${key.split('-')[0]}`);
    await settle();
    await fx.press(key);
    await settle();
  }
};
/** What stands in the first column from the top down, with the headings of groups in brackets. */
const lines = (fx, text = (el) => fx.words(el).replace(/\s+/g, ' ').trim()) =>
  fx
    .all(fx.table())
    .filter((el) => el.tagName === 'TR' && /tk-dt-row|tk-dt-group/.test(el.className))
    .map((el) => (el.className.includes('tk-dt-group') ? `[${text(el)}]` : text(el.children[1])));

test('every row and every heading has its own line', () => {
  const model = { count: 5, groups: [{ from: 0 }, { from: 1 }, { from: 4 }] };
  const all = Array.from({ length: linesIn(model) }, (_, n) => onLine(model, n));
  assert.deepEqual(all.map(({ i, group }) => (group ? 'head' : i)), ['head', 0, 'head', 1, 2, 3, 'head', 4]); // prettier-ignore
  for (let i = 0; i < 5; i += 1) assert.equal(onLine(model, lineOf(model, i)).i, i);
  assert.equal(groupAt(model, 3).from, 1);
  const plain = { count: 2, groups: [] };
  assert.deepEqual([lineOf(plain, 1), onLine(plain, 1), groupAt(plain, 1)], [1, { i: 1, group: null }, null]);
});

test('a table is sorted by one column and then by another, and each can be turned round', async (t) => {
  const fx = await openData(t, { rows: ROWS });
  await order(fx, 'sort-by-c_4', 'sort-by-c_2');
  assert.deepEqual(fx.column('Plant'), ['Mint', 'Rose', 'Fern', 'Sage', 'Moss']);
  await order(fx, 'sort-way-1');
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Mint', 'Sage', 'Fern', 'Moss']);
  assert.match(fx.head('Price').getAttribute('aria-label'), /sorted down, 2 of 2/);
  assert.match(fx.words(fx.bar('data-order-')), /Sort and filter 2/);
  // From its heading, a column that is sorted by already turns round and the others stay.
  await fx.tap(fx.head('Price'));
  await fx.press('data-sort-0');
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Mint', 'Rose', 'Fern', 'Sage', 'Moss']);
  await order(fx, 'sort-off-0');
  assert.deepEqual(fx.column('Plant'), ['Moss', 'Mint', 'Fern', 'Sage', 'Rose']);
});

test('rows stand under headings with their number and totals, and the keys go from row to row', async (t) => {
  const fx = await openData(t, { rows: ROWS });
  await fx.tap(fx.head('Price'));
  await fx.press('data-total-sum');
  await order(fx, 'sort-by-c_2', 'group-by-c_4');
  const seen = lines(fx);
  assert.deepEqual(seen.filter((one) => !one.startsWith('[')), ['Mint', 'Rose', 'Fern', 'Sage', 'Moss']); // prettier-ignore
  assert.match(seen[0], /North.*2.*15\.70/);
  assert.match(seen[3], /South.*2.*\$13/);
  assert.match(seen[6], /No Bed.*1/);
  await fx.tap(fx.cell(1, 'Plant'));
  await fx.key(fx.cell(1, 'Plant'), 'ArrowDown');
  assert.equal(fx.doc.activeElement, fx.cell(2, 'Plant'));
  await order(fx, 'group-none');
  assert.equal(lines(fx).some((one) => one.startsWith('[')), false); // prettier-ignore
});

test('a date is grouped by month and year, and by the month alone', async (t) => {
  const fx = await openData(t, { rows: ROWS });
  await order(fx, 'group-by-c_3');
  assert.match(lines(fx)[0], /January 2026.*2/);
  await order(fx, 'group-part-month');
  assert.match(lines(fx)[0], /\[January 2 /);
});

test('a row stays in its place while its group is changed, until the user leaves the table', async (t) => {
  const columns = [
    { name: 'Plant', kind: 'text' },
    { name: 'Price', kind: 'money', currency: 'AUD' },
    { name: 'Bed', kind: 'text' },
  ];
  const rows = ROWS.map(([plant, price, , bed]) => [plant, price, bed]);
  const fx = await openData(t, { rows, columns });
  await order(fx, 'group-by-c_3');
  const before = ['Rose', 'Mint', 'Fern', 'Sage', 'Moss'];
  assert.deepEqual(fx.column('Plant'), before);
  await fx.type(0, 'Bed', 'South');
  assert.deepEqual(fx.column('Plant'), before);
  // Saving another cell reads the totals again, and that moves nothing either.
  await fx.type(0, 'Price', '20');
  assert.deepEqual(fx.column('Plant'), before);
  assert.match(lines(fx)[0], /North 2/);
  fx.table().dispatch('focusout', { relatedTarget: null });
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Mint', 'Rose', 'Fern', 'Sage', 'Moss']);
  assert.match(lines(fx)[0], /North 1/);
});

test('a new row comes in the last group, ready to type in', async (t) => {
  const fx = await openData(t, { rows: ROWS });
  await order(fx, 'group-by-c_4');
  await fx.tap(fx.bar('data-add-row-'));
  await settle();
  assert.match(lines(fx).at(-3), /No Bed 2/);
  assert.notEqual(fx.box(5, 'Plant'), null);
});

test('a column that makes too many groups says so, and can be let go', async (t) => {
  const rows = Array.from({ length: 1001 }, (_, n) => [`Plant ${n}`, null, null, null]);
  const fx = await openData(t, { rows });
  await order(fx, 'group-by-c_1');
  assert.match(fx.words(fx.table()), /makes 1001 groups/);
  await order(fx, 'group-none');
  assert.equal(fx.column('Plant')[0], 'Plant 0');
});
