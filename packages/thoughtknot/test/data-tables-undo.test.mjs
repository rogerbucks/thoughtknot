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
  const gone = fx.send(column(fx, [{ what: 'choice', id: fx.choice('c_1', 'Small'), to: null, was: 'Small' }])).entry;
  fx.send(column(fx, [{ what: 'choice', to: 'Tiny', was: null }]));
  fx.send(column(fx, [{ what: 'choice', id: fx.choice('c_1', 'Tiny'), to: 'small', was: 'Tiny' }]));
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
  emptyBin(fx.db, { asAt: fx.last() ?? 0, zoneDir: fx.dir, blobsDir: fx.dir });
  fx.redo(entry);
  const again = fx.send([{ op: 'put_back_rows', table: fx.id, rows: [1] }]).entry;
  assert.equal(fx.undo(again).status, 'done');
});

test('a row that was put back, changed and removed again in one call gets its old value back', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']]);
  fx.remove([1]);
  const before = fx.whole();
  const all = [
    { op: 'put_back_rows', table: fx.id, rows: [1] },
    { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows: [{ row: 1, set: ['z'], was: ['a'] }] },
    { op: 'remove_rows', table: fx.id, rows: [1] },
  ];
  const { entry } = fx.send(all);
  const after = JSON.parse(fx.whole())[0].values;
  assert.deepEqual([fx.undo(entry).status, fx.whole()], ['done', before]);
  fx.redo(entry);
  assert.deepEqual(JSON.parse(fx.whole())[0].values, after);
});

test('what the user agreed to about a new table still counts after a value that was not used', (t) => {
  const fx = start(t);
  const made = fx.make(['Item'], [['a']]);
  fx.set(1, 'c_1', 'a', 'b');
  const asked = fx.undo(made);
  assert.equal(asked.status, 'changed');
  fx.set(1, 'c_1', 'old', 'c', GROK);
  assert.equal(fx.rows()[0][1], 'b');
  assert.equal(fx.undo(made).clashes[0].id, asked.clashes[0].id);
  fx.set(1, 'c_1', 'b', 'd');
  assert.notEqual(fx.undo(made).clashes[0].id, asked.clashes[0].id);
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
  const [{ paste, held, rows, device }] = fx.repo.listPastes(PHONE);
  assert.deepEqual([paste, held, rows, device], ['new-table-1', [1, 2], 2, 'device-mac']);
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
  assert.equal(fx.repo.dropPaste({ paste: 'dropped-01' }, MAC).dropped, 1);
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

test('a choice can have another name, and a typed word is only ever the choice of that name', (t) => {
  const fx = start(t);
  fx.make(['Size']);
  fx.send(column(fx, [{ what: 'kind', to: 'choice', was: 'text' }, { what: 'choice', to: 'Small', was: null }])); // prettier-ignore
  fx.add([['small'], ['Huge']]);
  const first = fx.choice('c_1', 'Small');
  assert.deepEqual(fx.rows(), [[1, first], [2, 'Huge']]); // prettier-ignore
  fx.send(column(fx, [{ what: 'choice', id: first, to: 'Little', was: 'Small' }]));
  fx.send(column(fx, [{ what: 'choice', to: 'Small', was: null }]));
  const second = fx.choice('c_1', 'Small');
  fx.add([['Small'], ['small'], ['Little']]);
  assert.deepEqual(fx.rows().map((r) => r[1]), [first, 'Huge', second, second, first]); // prettier-ignore
  fx.set(1, 'c_1', first, 'Small');
  assert.equal(fx.rows()[0][1], second);
  assert.throws(() => fx.send(column(fx, [{ what: 'choice', id: 'Small', to: 'x', was: null }])), {
    code: 'not_found',
  });
  // Without the choice, or with another kind, the cells still say the word.
  fx.send(column(fx, [{ what: 'choice', id: first, to: null, was: 'Little' }]));
  assert.equal(fx.rows()[4][1], 'Little');
  const kind = fx.send(column(fx, [{ what: 'kind', to: 'text', was: 'choice' }])).entry;
  assert.deepEqual(fx.rows().map((r) => r[1]), ['Small', 'Huge', 'Small', 'Small', 'Little']); // prettier-ignore
  assert.equal(fx.set(1, 'c_1', 'Small', 'Big').answers[0].changed, 1, 'the word that was read is no clash');
  fx.undo(kind);
  fx.send(column(fx, [{ what: 'choice', to: 'little', was: null }]));
  assert.equal(fx.rows()[4][1], first, 'a choice that is back is the same one');
});

test('Undo gives names that were swapped or replaced back as they were', (t) => {
  const fx = start(t);
  fx.make(['A', 'B', 'Cost']);
  const name = (col, was, to) => column(fx, [{ what: 'name', to, was }], col);
  const swap = fx.send([name('c_1', 'A', 'X'), name('c_2', 'B', 'A'), name('c_1', 'X', 'B')]).entry;
  assert.deepEqual(fx.names(), ['B', 'A', 'Cost']);
  assert.equal(fx.undo(swap).status, 'done');
  assert.deepEqual(fx.names(), ['A', 'B', 'Cost']);
  const drop = { op: 'remove_column', table: fx.id, column: 'c_3' };
  const other = fx.send([drop, { op: 'add_column', table: fx.id, name: 'Cost' }]).entry;
  assert.equal(fx.undo(other).status, 'done');
  assert.deepEqual([fx.names(), fx.col('c_3').id], [['A', 'B', 'Cost'], 'c_3']);
  const first = fx.send(drop).entry;
  const both = fx.send([{ op: 'put_back_column', table: fx.id, column: 'c_3' }, drop]).entry;
  assert.equal(fx.undo(both).status, 'done');
  assert.equal(fx.undo(first).status, 'done');
  assert.equal(fx.names().length, 3);
  const still = fx.send([drop, { op: 'put_back_column', table: fx.id, column: 'c_3' }, name('c_3', 'Cost', 'Price')]);
  fx.add([['a', 'b', 'c']]);
  assert.equal(fx.undo(still.entry).status, 'done', 'a column that stays is nothing to ask about');
  assert.equal(fx.names()[2], 'Cost');
});

test('a cell that was sent as it was read is never changed', (t) => {
  const fx = start(t);
  fx.make(['Size', 'Note'], [['Red', 'a']]);
  const kinds = [{ what: 'kind', to: 'choice', was: 'text' }, { what: 'choice', to: 'Red', was: null }, { what: 'choice', to: 'Blue', was: null }]; // prettier-ignore
  assert.deepEqual(fx.one(column(fx, kinds)).choices.at(-1), fx.choice('c_1', 'Blue'));
  fx.set(1, 'c_1', 'Red', 'Blue', GROK);
  const rows = [{ row: 1, set: ['Red', 'b'], was: ['Red', 'a'] }];
  const { clashes } = fx.one({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1'), fx.col('c_2')], rows });
  assert.deepEqual([clashes, fx.rows()[0]], [[], [1, fx.choice('c_1', 'Blue'), 'b']]);
});

test('one step can change only so much, and more rows than a table can have now go in parts', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const long = 'x'.repeat(LIMITS.cell);
  for (let part = 1; part <= 15; part += 1) {
    const rows = Array.from({ length: 180 }, (_, i) => ({ row: part * 1000 + i, set: [long], was: ['a'] }));
    fx.repo.holdPaste({ paste: 'too-much-1', part, rows }, MAC);
  }
  const paste = { id: 'too-much-1', parts: 15 };
  assert.throws(() => fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], paste }), /25 MB/);
  const { table } = dataTable(fx.db.db, fx.id);
  fx.db.db.exec(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < 250000)
    INSERT INTO ${table} (row_id) SELECT i FROM n`);
  const { entry } = fx.remove([[1, 250_000]]);
  assert.equal(fx.undo(entry).status, 'done');
  assert.equal(fx.rows().length, 1000);
});

test('undoing one of 128 columns that was replaced gives it back', (t) => {
  const fx = start(t);
  fx.make(Array.from({ length: LIMITS.shown_columns }, (_, i) => `N${i}`));
  const drop = { op: 'remove_column', table: fx.id, column: 'c_1' };
  const { entry } = fx.send([drop, { op: 'add_column', table: fx.id, name: 'More' }]);
  const done = fx.undo(entry);
  assert.deepEqual([done.status, done.left_out, fx.names().length, fx.names()[0]], ['done', 0, 128, 'N0']);
});

test('a paste of changes never takes the value of the user for one of an assistant', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']], GROK);
  fx.send(column(fx, [{ what: 'name', to: 'Plant', was: 'Item' }]), MAC);
  fx.set(2, 'c_1', 'b', 'mine', MAC);
  fx.repo.holdPaste({ paste: 'stale-one', part: 1, rows: [{ row: 2, set: ['late'], was: ['b'] }] }, PHONE);
  const paste = { id: 'stale-one', parts: 1 };
  const late = { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], paste };
  const { answers } = fx.send([column(fx, [{ what: 'name', to: 'Thing', was: 'Item' }]), late], PHONE);
  assert.deepEqual([answers[1].clashes[0].result, fx.rows()[1][1]], ['ask', 'mine']);
});

test('pastes of a lost device can be dropped, and emptying the Bin clears old ones', (t) => {
  const fx = start(t);
  const hold = (paste, part = 1) => fx.repo.holdPaste({ paste, part, parts: 3, about: 'Prices', rows: [['x']] }, PHONE);
  hold('from-phone');
  hold('from-phone', 3);
  const [{ held, parts, about, device }] = fx.repo.listPastes(MAC);
  assert.deepEqual([held, parts, about], [[1, 3], 3, 'Prices']);
  assert.equal(fx.repo.dropPaste({ paste: 'from-phone', device }, MAC).dropped, 2);
  hold('older-one');
  fx.db.db.prepare("UPDATE data_pastes SET kept_at = '2020-01-01T00:00:00.000Z'").run();
  hold('newer-one');
  emptyBin(fx.db, { asAt: fx.last() ?? 0, zoneDir: fx.dir, blobsDir: fx.dir });
  assert.deepEqual(fx.repo.listPastes(MAC).map((one) => one.paste), ['newer-one']); // prettier-ignore
  assert.throws(() => fx.repo.holdPaste(undefined, MAC), { code: 'schema' });
  assert.throws(() => fx.repo.holdPaste({ paste: 'bad-value', part: 2, rows: [[5]] }, MAC), /Row 1 of part 2/);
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
