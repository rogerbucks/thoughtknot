// The Bin and the history of data tables on the screen (#3542).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openData, settle } from './data-table-fixture.mjs';

const BASE = '/api/core/research';
const step = async (fx) => (await fx.api(`${BASE}/history?note=${fx.id}`)).changes[0].step;

test('removed rows and a removed column are in the Bin, and each comes back from there', async (t) => {
  const fx = await openData(t);
  await fx.ask([{ op: 'remove_rows', table: fx.id, rows: [[1, 2]] }]);
  await fx.ask([{ op: 'remove_column', table: fx.id, column: { id: 'c_2', kind_rev: 1 } }]);
  await fx.press('more');
  await fx.press('more-bin');
  await settle();
  assert.match(fx.panel('bin'), /The column Price of Plants/);
  assert.match(fx.panel('bin'), /Rose and 1 more row of Plants/);
  await fx.press(`back-${fx.id}-c_2`);
  await settle();
  assert.match(fx.said(), /Put back: The column Price/);
  const rows = fx.all().find((el) => el.dataset.k?.startsWith(`back-${fx.id}-`));
  await fx.click(rows);
  await settle();
  assert.equal((await fx.read()).length, 3);
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
});

test('emptying the Bin says how many rows and columns go', async (t) => {
  const fx = await openData(t);
  await fx.ask([{ op: 'remove_rows', table: fx.id, rows: [[1, 2]] }]);
  await fx.press('more');
  await fx.press('more-bin');
  await settle();
  await fx.press('bin-empty');
  assert.match(fx.panel('bin'), /Remove 2 rows for good\?/);
  await fx.press('bin-empty-yes');
  await settle();
  assert.match(fx.said(), /2 rows removed for good/);
});

test('the history opens the cells of a change, with the name of the row', async (t) => {
  const fx = await openData(t);
  await fx.type(0, 'Price', '15');
  const out = await fx.api(`${BASE}/history/tables?step=${await step(fx)}`);
  const [table] = out.tables;
  assert.deepEqual(table.cells, [{ row: 1, column: 'c_2', was: '12.5', now: '15', name: 'Rose' }]);
  assert.deepEqual(table.columns.map(({ id }) => id), ['c_1', 'c_2']); // prettier-ignore
  assert.equal((await fx.api(`${BASE}/history?kind=table`)).changes.length, 2);
  await assert.rejects(async () => fx.assistant(`${BASE}/history/tables?step=${await step(fx)}`));
});

test('a change of thousands of cells shows the first ones and counts the others', async (t) => {
  const fx = await openData(t, { rows: Array.from({ length: 3000 }, (_, i) => [`P ${i}`, '1', null, null]) });
  const rows = Array.from({ length: 3000 }, (_, i) => ({ row: i + 1, set: ['2'], was: ['1'] }));
  await fx.ask([{ op: 'change_rows', table: fx.id, columns: [{ id: 'c_2', kind_rev: 1 }], rows }]);
  const [table] = (await fx.api(`${BASE}/history/tables?step=${await step(fx)}`)).tables;
  assert.deepEqual([table.cells.length, table.counts.cells, table.cells[0].name], [30, 3000, 'P 0']);
});

test('what was removed for good is not in the history either', async (t) => {
  const fx = await openData(t);
  await fx.type(0, 'Plant', 'Secret rose');
  const at = await step(fx);
  await fx.ask([{ op: 'remove_rows', table: fx.id, rows: [1] }]);
  const { as_at } = await fx.api(`${BASE}/bin`);
  await fx.api(`${BASE}/bin/empty`, { method: 'POST', body: { as_at } });
  assert.deepEqual((await fx.api(`${BASE}/history/tables?step=${at}`)).tables[0].cells, []);
});
