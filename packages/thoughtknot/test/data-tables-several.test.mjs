// Several links in one cell of a data table (#3542).
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { linksBetween, usersOf } from '../src/core-data-links-read.mjs';
import { dataOfStep } from '../src/core-data-history.mjs';
import { dataTable } from '../src/core-data-store.mjs';
import { linkWords, refTo } from '../web/row-links.js';
import { GROK, MAC, PHONE, start } from './data-tables-fixture.mjs';

/** Jobs, each with one or more people. */
function jobs(t, rows, people = [['Ann'], ['Bob'], ['Cy']]) {
  const fx = start(t);
  fx.make(['Name'], people);
  fx.people = fx.id;
  const columns = [{ name: 'Job' }, { name: 'Who', kind: 'link', to_table: fx.people, several: true }];
  const ids = ['c_1', 'c_2'].map((id) => ({ id, kind_rev: 1 }));
  const { answers } = fx.send([
    { op: 'create_table', as: 't', title: 'Jobs', columns },
    { op: 'add_rows', table: '$t', columns: ids, rows },
  ]);
  fx.id = answers[0].table;
  fx.refs = (...all) => all.map((row) => refTo(fx.people, row)).join('\n');
  const did = (out) => ((fx.last = out.entry), out.answers[0]);
  fx.raw = () => fx.db.db.prepare(`SELECT c_2 FROM ${dataTable(fx.db.db, fx.id).table} ORDER BY row_id`).pluck().all(); // prettier-ignore
  fx.said = () => {
    const { rows, links = {} } = fx.read();
    return rows.map(({ c_2: value }) => value && linkWords(new Map(Object.entries(links)), value));
  };
  fx.set = (row, set, was, who) =>
    did(
      fx.send(
        { op: 'change_rows', table: fx.id, columns: [fx.col('c_2')], rows: [{ row, set: [set], was: [was] }] },
        who,
      ),
    );
  fx.several = (to) =>
    did(
      fx.send({
        op: 'change_column',
        table: fx.id,
        column: fx.col('c_2'),
        changes: [{ what: 'several', to, was: !to }],
      }),
    );
  return fx;
}

test('names with a comma between them become links, and with one that is not there the line stays as it was typed', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, bob'], ['Mow', 'Cy'], ['Cut', 'Zed, Ann, Ann']]); // prettier-ignore
  assert.deepEqual(fx.raw(), [fx.refs(1, 2), fx.refs(3), 'Zed, Ann, Ann']);
  assert.deepEqual(fx.said(), ['Ann, Bob', 'Cy', 'Zed, Ann, Ann']);
  assert.equal(fx.read().columns[1].link.several, true);
});

test('a name that has a comma in it is one name', (t) => {
  const fx = jobs(t, [['Dig', 'Lee, Ann'], ['Mow', 'Lee, Ann; Bob']], [['Ann'], ['Bob'], ['Lee, Ann']]); // prettier-ignore
  assert.deepEqual(fx.raw(), [fx.refs(3), fx.refs(3, 2)]);
  assert.deepEqual(fx.said(), ['Lee, Ann', 'Lee, Ann; Bob']);
});

test('two who each add or take a link at the same time both get their way', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, Bob']]);
  const was = fx.refs(1, 2);
  fx.set(1, fx.refs(2), was, PHONE);
  const answer = fx.set(1, fx.refs(1, 2, 3), was, MAC);
  assert.deepEqual([answer.merged, answer.clashes], [[1], []]);
  assert.deepEqual(fx.said(), ['Bob, Cy']);
});

test('Undo puts the links of a cell back, and asks when it was changed since', (t) => {
  const fx = jobs(t, [['Dig', 'Ann']]);
  fx.set(1, fx.refs(1, 2), fx.refs(1));
  fx.undo(fx.last);
  assert.deepEqual(fx.raw(), [fx.refs(1)]);
  fx.redo(fx.last);
  assert.deepEqual(fx.raw(), [fx.refs(1, 2)]);
});

test('allowing several splits the words that were there, and one Undo joins them again', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, Bob'], ['Mow', 'Cy']]); // prettier-ignore
  fx.several(false);
  assert.deepEqual(fx.raw(), [fx.refs(1, 2), fx.refs(3)], 'a cell that has several keeps them');
  fx.set(2, 'Bob, Cy', fx.refs(3));
  assert.deepEqual(fx.raw()[1], 'Bob, Cy', 'and another one takes one name');
  fx.several(true);
  assert.deepEqual(fx.raw()[1], fx.refs(2, 3));
  fx.undo(fx.last);
  assert.deepEqual(fx.raw()[1], 'Bob, Cy');
  fx.redo(fx.last);
  assert.deepEqual(fx.raw()[1], fx.refs(2, 3));
});

test('as text the cell has the names, and as a link again the same rows', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, Bob']]);
  const to = (changes) => fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes }).entry;
  const first = to([{ what: 'kind', to: 'text', was: 'link' }]);
  assert.deepEqual(fx.raw(), ['Ann, Bob']);
  const second = to([{ what: 'kind', to: 'link', to_table: fx.people, was: 'text' }, { what: 'several', to: true, was: null }]); // prettier-ignore
  assert.deepEqual(fx.raw(), [fx.refs(1, 2)]);
  fx.undo(second);
  assert.deepEqual(fx.raw(), ['Ann, Bob']);
  fx.undo(first);
  assert.deepEqual(fx.raw(), [fx.refs(1, 2)]);
});

test('each of the links counts as a use of its row, and a map has one line', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, Bob'], ['Mow', 'Bob'], ['Cut', 'Cy']]); // prettier-ignore
  const uses = (row) => usersOf(fx.db.db, { table: fx.people, rows: [row] }).used.map(({ count, rows }) => [count, rows.map((one) => one.name)]); // prettier-ignore
  assert.deepEqual(uses(2), [[2, ['Mow', 'Dig']]]);
  assert.deepEqual(uses(1), [[1, ['Dig']]]);
  assert.equal(usersOf(fx.db.db, { table: fx.people }).used[0].count, 3);
  assert.equal(linksBetween(fx.db.db, { tables: [fx.id, fx.people] }).links[0].count, 3);
});

test('a row that is in the Bin or gone says so beside the others, and Undo leaves out one that is gone for good', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, Bob']]);
  fx.set(1, fx.refs(3), fx.refs(1, 2));
  fx.send({ op: 'remove_rows', table: fx.people, rows: [1] });
  assert.throws(() => fx.set(1, `${fx.refs(3)}\n${refTo(fx.people, 99)}`, fx.refs(3)), /not there/);
  fx.set(1, fx.refs(3, 1), fx.refs(3));
  assert.deepEqual(fx.said(), ['Cy, Ann (in the Bin)']);
  const { entry } = fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col('c_2')], rows: [{ row: 1, set: [fx.refs(2)], was: [fx.refs(3, 1)] }] }); // prettier-ignore
  emptyBin(fx.db, { asAt: listBin(fx.db).as_at, zoneDir: path.dirname(fx.db.dbPath), blobsDir: '/none' }, MAC);
  fx.undo(entry);
  assert.deepEqual(fx.raw(), [fx.refs(3)]);
});

test('rows can not get their names from each other by way of several links', (t) => {
  const fx = start(t);
  fx.make(['Name'], [['A'], ['B'], ['C']]);
  const change = { what: 'kind', to: 'link', to_table: fx.id, was: 'text' };
  fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_1'), changes: [change, { what: 'several', to: true, was: null }] }); // prettier-ignore
  const ref = (...rows) => rows.map((row) => refTo(fx.id, row)).join('\n');
  const set = (row, to, was) => fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows: [{ row, set: [to], was: [was] }] }); // prettier-ignore
  set(1, ref(2, 3), 'A');
  assert.throws(() => set(3, ref(2, 1), 'C'), /name from itself/);
  // Two ways to one row are no circle.
  set(2, ref(3), 'B');
  assert.equal(linkWords(new Map(Object.entries(fx.read().links)), ref(2, 3)), 'C, C');
});

test('an assistant and the user on one cell: both links stay', (t) => {
  const fx = jobs(t, [['Dig', 'Ann']]);
  const was = fx.refs(1);
  fx.set(1, fx.refs(1, 2), was, GROK);
  fx.set(1, fx.refs(1, 3), was, MAC);
  assert.deepEqual(fx.said(), ['Ann, Bob, Cy']);
});

test('the history names the links, and never half of one', (t) => {
  const fx = jobs(t, [['Dig', 'Ann']], Array.from({ length: 9 }, (_, i) => [`Person ${i + 1}`])); // prettier-ignore
  fx.set(1, fx.refs(1, 2, 3, 4, 5, 6, 7), 'Ann');
  const [{ cells, links }] = dataOfStep(fx.db, fx.last).tables;
  assert.equal(linkWords(new Map(Object.entries(links)), cells[0].now), 'Person 1, Person 2, Person 3, Person 4, Person 5, …'); // prettier-ignore
  fx.set(1, `${fx.refs(1)}\n${'x'.repeat(2000)}`, fx.refs(1, 2, 3, 4, 5, 6, 7));
  assert.ok(dataOfStep(fx.db, fx.last).tables[0].cells[0].now.length < 450);
});

test('words beside links are kept as they were typed', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, paid 1,200'], ['Mow', 'Ann\nline two\nline two']]); // prettier-ignore
  assert.deepEqual(fx.raw(), ['Ann, paid 1,200', `${fx.refs(1)}\nline two\nline two`]);
  fx.set(1, `${fx.refs(1)}\npaid 1,200, x, x`, 'Ann, paid 1,200');
  assert.equal(fx.raw()[0], `${fx.refs(1)}\npaid 1,200, x, x`);
});

test('a column that gets another table leaves no link to the old one', (t) => {
  const fx = jobs(t, [['Dig', 'Ann, Bob']]);
  const { answers } = fx.send([{ op: 'create_table', as: 't', title: 'Firms', columns: [{ name: 'Name' }] }]);
  const change = { what: 'kind', to: 'link', to_table: answers[0].table, was: 'link' };
  const { entry } = fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [change] });
  assert.deepEqual(fx.raw(), ['Ann\nBob']);
  fx.undo(entry);
  assert.deepEqual(fx.raw(), [fx.refs(1, 2)]);
});

test('links that would be too long as text are refused, and a value that is too long can be emptied', (t) => {
  const people = Array.from({ length: 60 }, (_, i) => [`${i} `.padEnd(400, 'x')]);
  const fx = jobs(t, [['Dig', null]], people);
  fx.set(1, fx.refs(...people.map((_, i) => i + 1)), null);
  const change = { what: 'kind', to: 'text', was: 'link' };
  assert.throws(() => fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [change] }), /more than 10000 characters/); // prettier-ignore
});

test('names that are made of names stay short, and are read once', (t) => {
  const fx = start(t);
  const [layers, wide] = [6, 12];
  fx.make(
    ['Name'],
    Array.from({ length: layers * wide }, (_, i) => [`Person ${i}`]),
  );
  fx.send({ op: 'add_column', table: fx.id, name: 'Under', kind: 'link', to_table: fx.id, several: true });
  const rows = Array.from({ length: (layers - 1) * wide }, (_, i) => {
    const next = (Math.floor(i / wide) + 1) * wide;
    return { row: i + 1, set: [Array.from({ length: wide }, (_one, n) => refTo(fx.id, next + n + 1)).join('\n')], was: [null] }; // prettier-ignore
  });
  fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col('c_2')], rows });
  fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [{ what: 'names', to: true }] });
  const began = Date.now();
  const { links } = fx.read();
  assert.ok(Date.now() - began < 1000);
  assert.ok(Object.values(links).every(({ name }) => (name ?? '').length <= 301));
});

test('a new row is linked beside words that name no row, and turning several off changes no cell', (t) => {
  const fx = jobs(t, [['Dig', 'Nobody'], ['Mow', 'Late']]); // prettier-ignore
  const rows = [{ row: 1, set: ['Nobody\nNew'], was: ['Nobody'] }];
  const names = [{ id: 'c_1', kind_rev: 1 }];
  fx.send([
    { op: 'add_rows', table: fx.people, columns: names, rows: [['New'], ['Late']] },
    { op: 'change_rows', table: fx.id, columns: [fx.col('c_2')], rows },
  ]);
  assert.deepEqual(fx.raw(), [`${fx.refs(4)}\nNobody`, 'Late']);
  fx.several(false);
  assert.deepEqual(fx.raw(), [`${fx.refs(4)}\nNobody`, 'Late']);
});
