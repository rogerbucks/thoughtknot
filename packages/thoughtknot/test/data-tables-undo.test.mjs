// Requirements: storage_contract, privacy_boundaries
// Data tables (#3542): what Undo does when a call changed one thing twice, when others have changed it since, and what a
// large paste, a unique column and a history that is long must do.
import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { Writers } from '../src/core-data-log.mjs';
import { LIMITS, dataTable } from '../src/core-data-store.mjs';
import { listChanges, readNext } from '../src/core-repo-undo.mjs';
import { GROK, MAC, PHONE, start } from './data-tables-fixture.mjs';

const edit = (fx, row, was, to, col = 'c_1') => ({
  op: 'change_rows',
  table: fx.id,
  columns: [fx.col(col)],
  rows: [{ row, set: [to], was: [was] }],
});
const column = (fx, changes, col = 'c_1') => ({ op: 'change_column', table: fx.id, column: col, changes });
const label = (fx) => readNext(fx.db, fx.repo._ctx(MAC)).undo?.label;

test('a value that one call changed twice is one change, also for who wrote it', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const { entry, answers } = fx.send([edit(fx, 1, 'a', 'b'), edit(fx, 1, 'b', 'c')]);
  assert.deepEqual(answers.map((one) => one.clashes.length), [0, 0]); // prettier-ignore
  fx.set(1, 'c_1', 'c', 'b', PHONE);
  const ask = fx.undo(entry);
  assert.deepEqual([ask.status, ask.parts.length, ask.parts[0].was, ask.parts[0].now], ['changed', 1, 'a', 'b']);
  fx.set(1, 'c_1', 'b', 'c', PHONE);
  assert.equal(fx.undo(entry).status, 'done');
  assert.equal(fx.rows()[0][1], 'a');
  fx.redo(entry);
  assert.equal(fx.rows()[0][1], 'c');
  // The second starts from what was there before the call, so it is asked and not taken for the change of an assistant.
  fx.set(1, 'c_1', 'c', 'x', GROK);
  const both = fx.send([edit(fx, 1, 'x', 'y'), edit(fx, 1, 'x', 'z')]).answers;
  assert.deepEqual([both[1].clashes[0].result, fx.rows()[0][1]], ['ask', 'y']);
  const same = { ...edit(fx, 1, 'y', 'q') };
  assert.throws(() => fx.send({ ...same, rows: [...same.rows, ...same.rows] }), /once/);
});

test('what the user agreed to is asked again when anything has changed since', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const mine = fx.add([['b']]).entry;
  fx.set(2, 'c_1', 'b', 'one', PHONE);
  const ask = fx.undo(mine);
  fx.set(2, 'c_1', 'one', 'two', PHONE);
  const again = fx.undo(mine, { pick: 'earlier', seen: ask.seen });
  assert.equal(again.status, 'changed');
  assert.equal(fx.undo(mine, { pick: 'earlier', seen: again.seen }).status, 'done');
});

test('taking back a put back and a change in one gives each its value again', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1'], ['b', '2']]); // prettier-ignore
  fx.remove([1]);
  const { entry } = fx.send([{ op: 'put_back_rows', table: fx.id, rows: [1] }, edit(fx, 1, 'a', 'A')]);
  assert.equal(fx.undo(entry).status, 'done');
  assert.equal(fx.rows().length, 1);
  fx.one({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.equal(fx.rows()[0][1], 'a');
  const hide = fx.send([edit(fx, 2, 'b', 'B'), { op: 'remove_rows', table: fx.id, rows: [2] }]).entry;
  fx.undo(hide);
  assert.deepEqual(fx.rows()[1], [2, 'b', '2']);
  fx.redo(hide);
  assert.equal(fx.rows().length, 1);
});

test('Undo never leaves money without a currency, nor two choices with one name', (t) => {
  const fx = start(t);
  fx.make(['Cost']);
  const currency = fx.send(column(fx, [{ what: 'currency', to: 'AUD', was: null }])).entry;
  fx.send(column(fx, [{ what: 'kind', to: 'money', was: 'text' }]));
  assert.equal(fx.undo(currency).status, 'stuck');
  const now = () => fx.read().columns[0];
  assert.deepEqual([now().kind, now().currency], ['money', 'AUD']);
  fx.send(column(fx, [{ what: 'choice', to: 'Small', was: null }]));
  const gone = fx.send(column(fx, [{ what: 'choice', id: 'Small', to: null, was: 'Small' }])).entry;
  fx.send(column(fx, [{ what: 'choice', id: 'tiny', to: 'small', was: null }]));
  fx.undo(gone);
  assert.deepEqual(now().choices.map((c) => c.name).sort(), ['Small 2', 'small']); // prettier-ignore
  assert.equal(fx.one(column(fx, [{ what: 'choice', to: 'SMALL', was: null }])).clashes.length, 1);
  assert.equal(now().choices.length, 2, 'a name that is there makes no second choice');
});

test('one of two tables that is in the Bin does not hold up the other', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']]);
  const first = fx.id;
  fx.make(['Item'], [['c'], ['d']]);
  const { entry } = fx.send([first, fx.id].map((table) => ({ op: 'remove_rows', table, rows: [1, 2] })));
  assert.equal(label(fx), 'Removed 4 rows from 2 tables');
  fx.repo.softDeleteNode(first);
  const done = fx.undo(entry);
  assert.deepEqual([done.status, done.left_out, fx.rows().length], ['done', 1, 2]);
  fx.redo(entry);
  emptyBin(fx.db, { asAt: fx.last(), zoneDir: fx.dir, blobsDir: fx.dir });
  const again = fx.send([{ op: 'put_back_rows', table: fx.id, rows: [1] }]).entry;
  assert.equal(fx.undo(again).status, 'done');
});

test('a call that changed nothing is no step, and leaves Redo as it was', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const step = fx.set(1, 'c_1', 'a', 'b').entry;
  fx.undo(step);
  fx.send(edit(fx, 1, 'a', 'a'));
  assert.equal(readNext(fx.db, fx.repo._ctx(MAC)).redo.step, step);
  assert.equal(listChanges(fx.db, fx.repo._ctx(MAC)).changes.length, 2);
  fx.send(column(fx, [{ what: 'name', to: 'Plant', was: 'Item' }, { what: 'kind', to: 'number', was: 'text' }])); // prettier-ignore
  assert.equal(label(fx), 'Changed 1 column of "Prices"');
});

test('a paste for a new table is one step with making it, and a paste can hold changes', (t) => {
  const fx = start(t);
  const hold = (paste, part, rows) => fx.repo.holdPaste({ paste, part, rows }, MAC);
  hold('new-table-1', 1, [['Rose', '1']]);
  hold('new-table-1', 2, [['Fern', '2']]);
  assert.deepEqual(fx.repo.listPastes(PHONE), []);
  const [{ paste, parts, rows }] = fx.repo.listPastes(MAC);
  assert.deepEqual([paste, parts, rows], ['new-table-1', 2, 2]);
  const { entry, answers } = fx.send([
    { op: 'create_table', as: 't', title: 'Prices', columns: [{ as: 'a', name: 'Item' }, { as: 'b', name: 'Cost' }] }, // prettier-ignore
    { op: 'add_rows', table: '$t', columns: ['$a', '$b'], paste: { id: 'new-table-1', parts: 2 } },
  ]);
  fx.id = answers[0].table;
  assert.equal(fx.rows().length, 2);
  hold('changes-01', 1, [{ row: 2, set: ['Moss'], was: ['Fern'] }]);
  fx.one({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], paste: { id: 'changes-01', parts: 1 } });
  assert.equal(fx.rows()[1][1], 'Moss');
  hold('dropped-01', 1, [['x']]);
  assert.equal(fx.repo.dropPaste('dropped-01', MAC).dropped, 1);
  assert.throws(() => hold('mixed-001', 1, [['x'], { row: 1 }]), { code: 'schema' });
  assert.equal(fx.undo(entry).status, 'changed');
  assert.throws(() => fx.repo.holdPaste({ paste: 'no-caller', part: 1, rows: [['x']] }), { code: 'forbidden' });
  assert.throws(() => fx.repo.readData(fx.id), { code: 'forbidden' });
  assert.throws(() => fx.repo.readData(fx.id, {}, GROK), { code: 'forbidden' });
});

test('a value that has to be unique is checked against what the same call changed', (t) => {
  const fx = start(t);
  fx.make(['Code'], [['A'], ['B'], ['C']]);
  const swap = { ...edit(fx, 1, 'A', 'D'), unique: 'c_1' };
  const rows = [{ row: 1, set: ['D'], was: ['A'] }, { row: 2, set: ['A'], was: ['B'] }, { row: 3, set: ['D'], was: ['C'] }]; // prettier-ignore
  assert.deepEqual(fx.one({ ...swap, rows }).already, [[3, 1]]);
  assert.deepEqual(fx.rows().map((r) => r[1]), ['D', 'A', 'C']); // prettier-ignore
  fx.set(3, 'c_1', 'C', 'E', GROK);
  const late = fx.one({ ...swap, rows: [{ row: 3, set: ['A'], was: ['C'] }] });
  assert.deepEqual([late.already, late.clashes[0].result, fx.rows()[2][1]], [[[3, 2]], 'ask', 'E']);
});

test('a choice is kept by its id, so that it can have another name later', (t) => {
  const fx = start(t);
  fx.make(['Size']);
  fx.send(column(fx, [{ what: 'kind', to: 'choice', was: 'text' }, { what: 'choice', to: 'Small', was: null }])); // prettier-ignore
  fx.add([['small'], ['Huge']]);
  fx.send(column(fx, [{ what: 'choice', id: 'Small', to: 'Little', was: 'Small' }]));
  assert.deepEqual(fx.rows(), [[1, 'Small'], [2, 'Huge']]); // prettier-ignore
  fx.send(column(fx, [{ what: 'choice', to: 'Small', was: null }]));
  const { choices } = fx.read().columns[0];
  assert.deepEqual(choices.map((c) => c.name), ['Little', 'Small']); // prettier-ignore
  assert.notEqual(choices[1].id.toLowerCase(), 'small', 'rows that were Little stay Little');
});

test('an assistant can not remove rows that the user added since, nor name a version that is not there', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const asAt = fx.read().as_at;
  fx.add([['mine']]);
  assert.deepEqual(fx.remove([[1, 9]], GROK, { as_at: asAt }).answers[0].kept, [2]);
  assert.throws(() => fx.remove([2], GROK, { as_at: 1e9 }), /as_at/);
  assert.throws(() => fx.undo('data/none', {}, GROK), { code: 'forbidden' });
});

test('who wrote a value is found past an undo that brought it back', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  fx.set(1, 'c_1', 'a', 'theirs', GROK);
  const mine = fx.set(1, 'c_1', 'theirs', 'mine', MAC).entry;
  fx.undo(mine);
  const writers = new Writers(fx.db.db, fx.id, { rows: new Set([1]) });
  assert.equal(writers.of('1/c_1', 1).id, 'grok');
  const [answer] = fx.set(1, 'c_1', 'a', 'new', MAC).answers;
  assert.deepEqual([answer.clashes[0].result, answer.clashes[0].by], ['yours', 'assistant']);
});

test('the limits of a table hold, and a refusal says where a value is wrong', (t) => {
  const fx = start(t);
  const names = Array.from({ length: LIMITS.shown_columns }, (_, i) => `N${i}`);
  fx.make(names);
  assert.throws(() => fx.send({ op: 'add_column', table: fx.id, name: 'more' }), /128/);
  const removal = fx.send({ op: 'remove_column', table: fx.id, column: 'c_1' }).entry;
  fx.send({ op: 'add_column', table: fx.id, name: 'more' });
  assert.equal(fx.undo(removal).status, 'stuck');
  assert.throws(() => fx.one({ op: 'put_back_column', table: fx.id, column: 'c_1' }), /128/);
  const add = { op: 'add_rows', table: fx.id, columns: [fx.col('c_2'), fx.col('c_3')] };
  assert.throws(() => fx.send({ ...add, rows: [['a', 'b'], ['c', 5]] }), /Row 2, value 2/); // prettier-ignore
  assert.equal(dataTable(fx.db.db, fx.id).columns.length, 129);
});
