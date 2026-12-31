// Links from a column of one data table to the rows of another (#3542).
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { usersOf, findRows, linksBetween, matchRows, tablesToLink } from '../src/core-data-links.mjs';
import { dataOfStep } from '../src/core-data-history.mjs';
import { dataTable } from '../src/core-data-store.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { refTo } from '../web/row-links.js';
import { GROK, MAC, PHONE, start } from './data-tables-fixture.mjs';

/** Suppliers, and prices whose supplier is a link to one of them. */
function linked(
  t,
  prices = [
    ['Hose', 'Acme'],
    ['Pump', 'Bolt'],
  ],
  more = {},
) {
  const fx = start(t);
  fx.make(
    ['Name', 'Town'],
    [
      ['Acme', 'Perth'],
      ['Bolt', 'Hobart'],
      ['Cord', null],
    ],
  );
  fx.suppliers = fx.id;
  const columns = [
    { as: 'a', name: 'Item' },
    { as: 'b', name: 'Supplier', kind: 'link', to_table: fx.suppliers, ...more },
  ];
  const { answers, entry } = fx.send([
    { op: 'create_table', as: 't', title: 'Costs', columns },
    { op: 'add_rows', table: '$t', columns: ['$a', '$b'], rows: prices },
  ]);
  Object.assign(fx, { id: answers[0].table, prices: answers[0].table, made: entry });
  fx.ref = (row) => refTo(fx.suppliers, row);
  fx.at = (id, fn) => {
    const was = fx.id;
    fx.id = id;
    try {
      return fn();
    } finally {
      fx.id = was;
    }
  };
  /** What each cell of the link column says, as the reader puts it together. */
  fx.said = (col = 'c_2') => {
    const { rows, links = {} } = fx.read();
    return rows.map((row) => {
      const one = links[row[col]];
      return one ? [one.name, one.state].filter(Boolean).join(' ') || 'gone' : row[col];
    });
  };
  fx.change = (col, changes, who) =>
    fx.send({ op: 'change_column', table: fx.id, column: fx.col(col), changes: [changes].flat() }, who);
  fx.raw = (col = 'c_2') =>
    fx.db.db
      .prepare(`SELECT ${col} FROM ${dataTable(fx.db.db, fx.id).table} ORDER BY row_id`)
      .pluck()
      .all();
  return fx;
}
const toLink = (fx, was = 'text') => ({ what: 'kind', to: 'link', to_table: fx.suppliers, was });

test('a link holds the table and the row, so another name for the supplier changes nothing in the prices', (t) => {
  const fx = linked(t);
  assert.deepEqual(fx.raw(), [fx.ref(1), fx.ref(2)]);
  assert.deepEqual(fx.said(), ['Acme', 'Bolt']);
  const { columns } = fx.read();
  assert.deepEqual(columns[1].link, { table: fx.suppliers, title: 'Prices' });
  const before = fx.whole();
  fx.at(fx.suppliers, () => fx.set(1, 'c_1', 'Acme', 'Acme Pty'));
  assert.deepEqual(fx.said(), ['Acme Pty', 'Bolt']);
  assert.equal(fx.whole(), before);
});

test('a name that is in the table once becomes a link, and any other stays as it was typed', (t) => {
  const fx = linked(t, [
    ['Hose', ' acme '],
    ['Pump', 'Nobody'],
    ['Tap', null],
  ]);
  assert.deepEqual(fx.raw(), [fx.ref(1), 'Nobody', null]);
  fx.at(fx.suppliers, () => fx.add([['Bolt', 'Darwin']]));
  fx.set(2, 'c_2', 'Nobody', 'Bolt');
  assert.deepEqual(fx.raw()[1], 'Bolt', 'two are called that, so it is not clear which');
  fx.set(2, 'c_2', 'Bolt', fx.ref(4));
  assert.deepEqual(fx.said(), ['Acme', 'Bolt', null]);
});

test('"Add Cable" adds the supplier and fills the cell in one step of Undo', (t) => {
  const fx = linked(t);
  const { entry } = fx.send([
    { op: 'add_rows', table: fx.suppliers, columns: [{ id: 'c_1', kind_rev: 1 }], rows: [['Cable']], unique: 'c_1' },
    {
      op: 'change_rows',
      table: fx.prices,
      columns: [fx.col('c_2')],
      rows: [{ row: 1, set: ['Cable'], was: [fx.ref(1)] }],
    },
  ]);
  assert.deepEqual(fx.said(), ['Cable', 'Bolt']);
  fx.undo(entry);
  assert.deepEqual(fx.said(), ['Acme', 'Bolt']);
  fx.redo(entry);
  assert.deepEqual(fx.said(), ['Cable', 'Bolt']);
});

test('a link goes to a row of its own table that is there, and to a table that is there', (t) => {
  const fx = linked(t);
  const set = (to) => fx.set(1, 'c_2', fx.ref(1), to);
  assert.throws(() => set(fx.ref(99)), /not there/);
  set(refTo(fx.prices, 2));
  assert.equal(fx.raw()[0], 'Pump', 'a row of another table is only its name here');
  const note = fx.db.db.prepare("SELECT id FROM nodes WHERE kind <> 'dataset'").pluck().get();
  for (const table of [undefined, 'nothing', note]) {
    const add = { op: 'add_column', table: fx.id, name: 'Other', kind: 'link', to_table: table };
    assert.throws(() => fx.send(add), /needs a table/);
  }
  assert.throws(
    () => fx.change('c_1', { what: 'kind', to: 'link', to_table: 'nothing', was: 'text' }),
    /needs a table/,
  );
});

test('a removed supplier still has its name, and is right again when it is put back', (t) => {
  const fx = linked(t);
  fx.at(fx.suppliers, () => fx.remove([1]));
  assert.deepEqual(fx.said(), ['Acme bin', 'Bolt']);
  fx.send({ op: 'put_back_rows', table: fx.suppliers, rows: [1] });
  assert.deepEqual(fx.said(), ['Acme', 'Bolt']);
});

test('once the Bin is emptied, a link to a row that went says so, and never its number', (t) => {
  const fx = linked(t);
  fx.at(fx.suppliers, () => fx.remove([1]));
  const { as_at: asAt, links } = listBin(fx.db);
  assert.equal(links, 1);
  emptyBin(fx.db, { asAt, zoneDir: fx.dir, blobsDir: path.join(fx.dir, 'blobs') }, MAC);
  assert.deepEqual(fx.said(), ['gone', 'Bolt']);
  assert.deepEqual(fx.read().links[fx.ref(1)], { state: 'gone' });
  // Turned into text, there is no name left to write.
  fx.change('c_2', { what: 'kind', to: 'text', was: 'link' });
  assert.deepEqual(fx.said(), ['gone', 'Bolt']);
});

test('text becomes links by name, and Undo makes words again of what was filled in since', (t) => {
  const fx = linked(t);
  fx.make(
    ['Item', 'Supplier'],
    [
      ['Hose', 'Acme'],
      ['Pump', 'BOLT'],
      ['Tap', 'Nobody'],
      ['Nut', null],
    ],
  );
  const told = matchRows(fx.db.db, { table: fx.id, column: 'c_2', to: fx.suppliers });
  assert.deepEqual(told, { match: 2, none: 1, unclear: 0, first_none: 'Nobody', first_unclear: null });
  const before = fx.whole();
  const { entry } = fx.change('c_2', toLink(fx));
  assert.deepEqual(fx.raw(), [fx.ref(1), fx.ref(2), 'Nobody', null]);
  const step = dataOfStep(fx.db, entry).tables[0];
  assert.equal(step.cells.length, 2);
  assert.equal(step.links[step.cells[1].now].name, 'Bolt');
  fx.set(4, 'c_2', null, fx.ref(3));
  fx.undo(entry);
  assert.deepEqual(fx.raw(), ['Acme', 'BOLT', 'Nobody', 'Cord']);
  assert.equal(fx.read().columns[1].kind, 'text');
  fx.redo(entry);
  assert.deepEqual(fx.said(), ['Acme', 'Bolt', 'Nobody', 'Cord']);
  fx.undo(entry);
  fx.set(4, 'c_2', 'Cord', null);
  assert.equal(
    JSON.parse(fx.whole())
      .map((r) => r.values.c_2)
      .join(),
    JSON.parse(before)
      .map((r) => r.values.c_2)
      .join(),
  );
});

test('links become the names of their rows, and Undo makes links again, also of names that were typed since', (t) => {
  const fx = linked(t, [
    ['Hose', 'Acme'],
    ['Pump', 'Bolt'],
    ['Tap', null],
  ]);
  const { entry } = fx.change('c_2', { what: 'kind', to: 'text', was: 'link' });
  assert.deepEqual(fx.raw(), ['Acme', 'Bolt', null]);
  fx.set(3, 'c_2', null, 'cord');
  fx.undo(entry);
  assert.deepEqual(fx.raw(), [fx.ref(1), fx.ref(2), fx.ref(3)]);
});

test('a link that goes to another table finds its rows there by name', (t) => {
  const fx = linked(t);
  const own = fx.prices;
  fx.make(['Firm'], [['Bolt'], ['Zed']]);
  const other = fx.id;
  fx.id = own;
  const { entry } = fx.change('c_2', { what: 'kind', to: 'link', to_table: other, was: 'link' });
  assert.deepEqual(fx.raw(), ['Acme', refTo(other, 1)]);
  fx.undo(entry);
  assert.deepEqual(fx.raw(), [fx.ref(1), fx.ref(2)]);
});

test('an earlier change to a cell can still be undone after its column became a link', (t) => {
  const fx = linked(t);
  fx.make(['Item', 'Supplier'], [['Hose', 'Acme']]);
  const { entry } = fx.set(1, 'c_2', 'Acme', 'Bolt');
  fx.change('c_2', toLink(fx));
  fx.undo(entry);
  assert.deepEqual(fx.raw(), [fx.ref(1)]);
});

test('sorting, filters, search and totals go by what a link says', (t) => {
  const fx = linked(t, [
    ['Hose', 'Bolt'],
    ['Pump', 'Acme'],
    ['Tap', 'Bolt'],
  ]);
  const rows = (asked) => fx.repo.readData(fx.id, asked, MAC).rows.map((r) => r.row);
  assert.deepEqual(rows({ sort: [{ column: 'c_2' }] }), [2, 1, 3]);
  assert.deepEqual(rows({ filters: [{ column: 'c_2', op: 'has', value: 'bol' }] }), [1, 3]);
  assert.deepEqual(rows({ words: 'acme' }), [2]);
  const { totals } = fx.repo.readData(fx.id, { totals: [{ column: 'c_2', total: 'different' }] }, MAC);
  assert.equal(totals[0].text, '2');
});

test('another column can name the rows, and Undo takes that back', (t) => {
  const fx = linked(t);
  const { entry } = fx.at(fx.suppliers, () => fx.change('c_2', { what: 'names', to: true }));
  assert.deepEqual(fx.said(), ['Perth', 'Hobart']);
  fx.at(fx.suppliers, () => {
    assert.deepEqual(
      fx.read().columns.map((c) => c.names ?? false),
      [false, true],
    );
    const again = fx.change('c_1', { what: 'names', to: true });
    assert.deepEqual(
      fx.read().columns.map((c) => c.names ?? false),
      [true, false],
    );
    fx.undo(again.entry);
  });
  assert.deepEqual(fx.said(), ['Perth', 'Hobart']);
  fx.undo(entry);
  assert.deepEqual(fx.said(), ['Acme', 'Bolt']);
});

test('links can go in a circle, also where a link names the rows', (t) => {
  const fx = linked(t);
  fx.send({ op: 'add_column', table: fx.suppliers, name: 'Best', kind: 'link', to_table: fx.suppliers });
  const col = () => fx.at(fx.suppliers, () => fx.col('c_3'));
  const fill = (row, to) =>
    fx.send({
      op: 'change_rows',
      table: fx.suppliers,
      columns: [col()],
      rows: [{ row, set: [fx.ref(to)], was: [null] }],
    });
  fill(1, 2);
  fill(2, 1);
  fx.at(fx.suppliers, () => fx.change('c_3', { what: 'names', to: true }));
  assert.deepEqual(
    fx.said(),
    ['gone', 'gone'].map(() => 'gone'),
    'no name, and no endless loop',
  );
  assert.equal(fx.read().links[fx.ref(1)].state, undefined);
});

test('what points to a row is counted before it goes, and a row that goes with it is not', (t) => {
  const fx = linked(t, [
    ['Hose', 'Acme'],
    ['Pump', 'Acme'],
    ['Tap', 'Bolt'],
  ]);
  const uses = (rows) => usersOf(fx.db.db, { table: fx.suppliers, rows }).used.map((u) => [u.title, u.name, u.count, u.rows.map((r) => r.name)]); // prettier-ignore
  assert.deepEqual(uses([1]), [['Costs', 'Supplier', 2, ['Hose', 'Pump']]]);
  assert.deepEqual(uses([3]), []);
  assert.deepEqual(uses(null), [['Costs', 'Supplier', 3, ['Hose', 'Pump', 'Tap']]]);
  assert.deepEqual(uses([[1, 100_000]]), [['Costs', 'Supplier', 3, ['Hose', 'Pump', 'Tap']]]);
  fx.remove([1]);
  assert.deepEqual(uses([1]), [['Costs', 'Supplier', 1, ['Pump']]]);
});

test('rows are found by name to pick from, and two with one name say what tells them apart', (t) => {
  const fx = linked(t);
  fx.at(fx.suppliers, () => fx.add([['Acme', 'Darwin']]));
  const found = findRows(fx.db.db, { table: fx.suppliers, words: 'ac' });
  assert.deepEqual(
    found.rows.map(({ name, also }) => [name, also[0].value]),
    [
      ['Acme', 'Perth'],
      ['Acme', 'Darwin'],
    ],
  );
  assert.equal(findRows(fx.db.db, { table: fx.suppliers, words: 'ACME' }).exact, 2);
  assert.equal(findRows(fx.db.db, { table: fx.suppliers }).count, 4);
});

test('a map gets one link for each column that points to another of its tables', (t) => {
  const fx = linked(t);
  const { links } = linksBetween(fx.db.db, { tables: [fx.suppliers, fx.prices] });
  assert.deepEqual(links, [{ from: fx.prices, to: fx.suppliers, column: 'c_2', name: 'Supplier', count: 2 }]);
  assert.deepEqual(linksBetween(fx.db.db, { tables: [fx.prices] }).links, []);
  assert.deepEqual(
    tablesToLink(fx.db.db).tables.map((one) => one.title),
    ['Costs', 'Prices'],
  );
});

test('two devices that pick another supplier are asked, and see its name', (t) => {
  const fx = linked(t);
  fx.set(1, 'c_2', fx.ref(1), fx.ref(2), PHONE);
  const { answers } = fx.set(1, 'c_2', fx.ref(1), fx.ref(3));
  assert.equal(answers[0].clashes[0].now, fx.ref(2));
  assert.equal(answers[0].links[fx.ref(2)].name, 'Bolt');
});

test('an assistant is refused every question about links', (t) => {
  const fx = linked(t);
  for (const what of ['rows', 'match', 'uses', 'between', 'tables'])
    assert.throws(() => fx.repo.readRowNotes({ links: { what, table: fx.suppliers } }, GROK), /human/);
});
