// Requirements: storage_contract, privacy_boundaries
// Data tables (#3542): every change is a named request, all of it is saved or none, each one is in the history and can be
// undone, and two who change the same thing never lose either.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { rowsAfter } from '../src/core-data-log.mjs';
import { changeData } from '../src/core-data-requests.mjs';
import { dataTable } from '../src/core-data-store.mjs';
import { listChanges, readNext, redoStep, undoStep } from '../src/core-repo-undo.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { compactRevisions } from '../src/core-revisions.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

const MAC = { actorKind: 'human', actorId: 'device-mac' };
const PHONE = { actorKind: 'human', actorId: 'device-phone' };
const GROK = { actorKind: 'ai', actorId: 'grok' };
const SARA = { actorKind: 'ai', actorId: 'sara' };

function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-data-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const open = (name = 'research') => openResearchDb({ dbPath: path.join(dir, `${name}.sqlite`), keyProvider });
  const db = open();
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const repo = new CoreRepository(db);
  let n = 0;
  const fx = { db, repo, dir, open };
  /** Sends one call, as any caller. The routes keep assistants out; the rules for them are here already. */
  fx.send = (requests, who = MAC, id = `request-${(n += 1)}`) =>
    changeData(repo, { request_id: id, requests: [requests].flat() }, repo._ctx(who));
  fx.one = (request, who, id) => fx.send(request, who, id).answers[0];
  fx.make = (names = ['Item', 'Cost'], rows = [], who = MAC) => {
    const columns = names.map((name, i) => ({ as: `c${i}`, name }));
    const make = { op: 'create_table', as: 't', title: 'Prices', columns };
    const fill = { op: 'add_rows', table: '$t', columns: names.map((_, i) => `$c${i}`), rows };
    const { entry, answers } = fx.send(rows.length > 0 ? [make, fill] : make, who);
    fx.id = answers[0].table;
    return entry;
  };
  fx.read = () => repo.readData(fx.id, { limit: 1000 });
  fx.rows = () => fx.read().rows.map(({ row, ...values }) => [row, ...Object.values(values)]);
  fx.names = () => fx.read().columns.map((c) => c.name);
  fx.col = (id) => {
    const { kind_rev } = dataTable(db.db, fx.id).columns.find((c) => c.col === id);
    return { id, kind_rev };
  };
  fx.add = (rows, who) =>
    fx.send({ op: 'add_rows', table: fx.id, columns: fx.read().columns.map(({ id }) => fx.col(id)), rows }, who);
  fx.set = (row, col, was, to, who) =>
    fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col(col)], rows: [{ row, set: [to], was: [was] }] }, who);
  fx.remove = (rows, who, more = {}) => fx.send({ op: 'remove_rows', table: fx.id, rows, ...more }, who);
  fx.undo = (step, more = {}, who = MAC) => undoStep(db, { step, ...more }, repo._ctx(who));
  fx.redo = (step, more = {}, who = MAC) => redoStep(db, { step, ...more }, repo._ctx(who));
  /** The whole table as it is, or as it was after an entry: its rows and what hides them. */
  fx.whole = (rev = fx.last()) =>
    JSON.stringify([...rowsAfter(db.db, dataTable(db.db, fx.id), rev)].map((r) => ({ ...r, values: { ...r.values } })));
  fx.last = () => db.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  fx.entries = () => db.db.prepare("SELECT COUNT(*) FROM revisions WHERE table_name = 'datasets'").pluck().get();
  return fx;
}

test('a table, its columns and its rows are made in one call, which is one step of Undo', (t) => {
  const fx = start(t);
  fx.repo.createNode({ id: 'garden', role: 'container', kind: 'note', title: 'Garden', topic: 'garden' });
  const columns = [
    { as: 'item', name: 'Item' },
    { as: 'cost', name: 'Cost', kind: 'money', currency: 'AUD' },
    { name: 'Size', kind: 'choice', choices: ['Small', 'Large'], before: '$cost' },
  ];
  const { entry, answers } = fx.send([
    { op: 'create_table', as: 't', title: 'Prices', in: 'garden', columns },
    { op: 'add_rows', table: '$t', columns: ['$item', '$cost'], rows: [['Rose', '12.50'], ['Fern']] },
  ]);
  fx.id = answers[0].table;
  assert.deepEqual(answers[1].rows, [[1, 2]]);
  assert.deepEqual(fx.names(), ['Item', 'Size', 'Cost']);
  assert.deepEqual(fx.rows(), [
    [1, 'Rose', null, '12.50'],
    [2, 'Fern', null, null],
  ]);
  assert.equal(fx.repo.getNode(fx.id).topic, 'garden');
  assert.equal(readNext(fx.db, fx.repo._ctx(MAC)).undo.label, 'Added "Prices"');
  assert.equal(fx.undo(entry).status, 'done');
  assert.throws(fx.read, { code: 'not_found' });
  assert.equal(fx.redo(entry).status, 'done');
  assert.equal(fx.rows().length, 2);
});

test('a call is saved whole or not at all', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['Rose']]);
  const before = [fx.whole(), fx.entries()];
  const add = { op: 'add_rows', table: fx.id, columns: [fx.col('c_1')], rows: [['Fern']] };
  for (const [bad, code] of [
    [{ op: 'remove_rows', table: 'nothing', rows: [1] }, 'not_found'],
    [{ op: 'drop table' }, 'schema'],
    [{ op: 'constructor', table: fx.id }, 'schema'],
    [{ ...add, rows: [[12]] }, 'schema'],
    [{ ...add, rows: [['a', 'b']] }, 'schema'],
    [{ ...add, rows: [['x'.repeat(10_001)]] }, 'schema'],
    [{ ...add, rows: [['a\0b']] }, 'schema'],
    [{ ...add, rows: [['\ud800']] }, 'schema'],
    [{ ...add, columns: ['c_1'] }, 'schema'],
    [{ ...add, columns: [{ id: 'c_1; --', kind_rev: 1 }] }, 'not_found'],
    [{ ...add, columns: [{ id: 'c_1', kind_rev: 2 }] }, 'conflict'],
    [{ op: 'add_column', table: fx.id, name: 'item' }, 'conflict'],
    [{ op: 'add_column', table: fx.id, name: 'Cost', kind: 'money' }, 'schema'],
    [{ op: 'remove_rows', table: fx.id, rows: [[5, 1]] }, 'schema'],
  ]) {
    assert.throws(() => fx.send([add, bad]), { code }, JSON.stringify(bad).slice(0, 80));
  }
  assert.deepEqual([fx.whole(), fx.entries()], before);
});

test('a call that is sent twice counts once, for that caller, also after it was undone', (t) => {
  const fx = start(t);
  fx.make(['Item']);
  const add = { op: 'add_rows', table: fx.id, columns: [fx.col('c_1')], rows: [['Fern']] };
  const first = fx.send(add, MAC, 'same-id-1');
  const again = fx.send(add, MAC, 'same-id-1');
  assert.deepEqual([again.repeated, again.entry, again.answers], [true, first.entry, first.answers]);
  assert.equal(fx.rows().length, 1);
  fx.undo(first.entry);
  fx.send(add, MAC, 'same-id-1');
  assert.equal(fx.rows().length, 0);
  assert.throws(() => fx.send({ ...add, rows: [['Moss']] }, MAC, 'same-id-1'), { code: 'conflict' });
  fx.send(add, PHONE, 'same-id-1');
  assert.equal(fx.rows().length, 1);
  // A call that changed nothing counts too, or it would do something later.
  const remove = { op: 'remove_rows', table: fx.id, rows: [1] };
  fx.send(remove, MAC, 'same-id-2');
  fx.one({ op: 'put_back_rows', table: fx.id, rows: [1] });
  fx.send(remove, MAC, 'same-id-2');
  assert.equal(fx.rows().length, 2);
  const make = { op: 'create_table', title: 'Once' };
  const { table } = fx.one(make, MAC, 'same-id-3');
  fx.repo.softDeleteNode(table);
  emptyBin(fx.db, { asAt: fx.last(), zoneDir: fx.dir, blobsDir: fx.dir });
  assert.throws(() => fx.send(make, MAC, 'same-id-3'), /removed for good/);
});

test('an answer that is given again has no values in it', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['Rose']]);
  fx.set(1, 'c_1', 'Rose', 'Secret');
  const change = { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')] };
  const late = { ...change, rows: [{ row: 1, set: ['Fern'], was: ['Rose'] }] };
  assert.equal(fx.one(late, GROK, 'late-one-1').clashes[0].now, 'Secret');
  const again = fx.one(late, GROK, 'late-one-1');
  assert.deepEqual(again.clashes, [{ row: 1, column: 'c_1', result: 'theirs' }]);
  assert.doesNotMatch(JSON.stringify(fx.repo.listRevisions({ tableName: 'datasets' })), /Secret|Rose|Fern/);
});

test('every earlier state can be worked out exactly, and undoing it all gives back each one', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['Rose', '1'], ['Fern', '2'], ['Moss', '']]); // prettier-ignore
  const at = [[fx.last(), fx.whole()]];
  const steps = [];
  const names = () => JSON.stringify(dataTable(fx.db.db, fx.id).columns.map((c) => [c.header, c.kind, c.choices]));
  const seen = [names()];
  const does = (request) => {
    steps.push(fx.send({ table: fx.id, ...request }).entry);
    at.push([fx.last(), fx.whole()]);
    seen.push(names());
  };
  does({ op: 'add_rows', columns: [fx.col('c_2')], rows: [['4'], ['5']] });
  does({ op: 'change_rows', columns: [fx.col('c_1'), fx.col('c_2')], rows: [{ row: 1, set: ['Lily', null], was: ['Rose', '1'] }, { row: 3, set: ['Moss', null], was: ['Moss', ''] }] }); // prettier-ignore
  does({ op: 'remove_rows', rows: [1, [3, 4]] });
  does({ op: 'put_back_rows', rows: [3] });
  does({ op: 'add_column', name: 'Size', before: 'c_2' });
  does({ op: 'change_column', column: 'c_2', changes: [{ what: 'name', to: 'Price', was: 'Cost' }, { what: 'kind', to: 'number', was: 'text' }] }); // prettier-ignore
  does({ op: 'change_column', column: 'c_3', changes: [{ what: 'choice', to: 'Small', was: null }, { what: 'choice', to: 'Large', was: null }] }); // prettier-ignore
  does({ op: 'change_column', column: 'c_3', changes: [{ what: 'choice', id: 'Small', to: null, was: 'Small' }] });
  does({ op: 'remove_column', column: 'c_1' });
  const past = (rev) => fx.whole(rev);
  for (const [rev, was] of at) {
    // A column that came later was not there yet.
    const shape = (text) =>
      JSON.parse(text).map(({ values: { c_3: _later, ...values }, ...row }) => ({ ...row, values }));
    assert.deepEqual(shape(past(rev)), shape(was), `after entry ${rev}`);
  }
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    assert.equal(fx.undo(steps[i]).status, 'done', `step ${i}`);
    const isSame = (text, was) => text === was;
    const shown = (text) => JSON.parse(text).filter((r) => r.hidden_by === null).map(({ values: { c_3: _c, ...v } }) => v); // prettier-ignore
    assert.deepEqual(shown(fx.whole()), shown(at[i][1]), `undo of step ${i}`);
    if (i !== 4) assert.ok(isSame(names().replaceAll(/,\["Size","text",\[\]\]/g, ''), seen[i].replaceAll(/,\["Size","text",\[\]\]/g, ''))); // prettier-ignore
  }
  for (const [i, step] of steps.entries()) {
    assert.equal(fx.redo(step).status, 'done', `redo of step ${i}`);
    const shown = (text) =>
      JSON.parse(text)
        .filter((r) => r.hidden_by === null)
        .map((r) => r.row);
    assert.deepEqual(shown(fx.whole()), shown(at[i + 1][1]));
  }
});

test('Undo of one removal never brings back what another removed, and a put back can be undone', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b'], ['c']]);
  const first = fx.remove([1, 2]).entry;
  const second = fx.remove([2, 3]).entry;
  assert.equal(fx.undo(second).status, 'done');
  assert.deepEqual(fx.rows(), [[3, 'c']]);
  const back = fx.send({ op: 'put_back_rows', table: fx.id, rows: [2] }).entry;
  assert.deepEqual(fx.rows().length, 2);
  fx.undo(back);
  assert.deepEqual(fx.rows(), [[3, 'c']]);
  assert.equal(fx.undo(first).status, 'done');
  assert.equal(fx.rows().length, 3);
  const by = fx.remove([[1, 3]]);
  const rev = fx.last();
  assert.equal(by.answers[0].removed, 3);
  assert.equal(fx.one({ op: 'put_back_rows', table: fx.id, removed_by: rev }).put_back, 3);
});

test('two who change the same cell never lose either value, and the value of the user stands', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b'], ['c'], ['d'], ['e']]);
  const clash = (row, first, second) => {
    const was = fx.rows()[row - 1][1];
    fx.set(row, 'c_1', was, 'one', first);
    const [answer] = fx.set(row, 'c_1', was, 'two', second).answers;
    const kept = [...fx.db.db.prepare('SELECT changes_json FROM data_changes ORDER BY rev_id').pluck().all()]
      .flatMap((json) => JSON.parse(json))
      .findLast((item) => item.t === 'clash');
    return [answer.clashes[0].result, fx.rows()[row - 1][1], kept.stands, kept.other, kept.base];
  };
  assert.deepEqual(clash(1, MAC, GROK), ['theirs', 'one', 'one', 'two', 'a']);
  assert.deepEqual(clash(2, GROK, MAC), ['yours', 'two', 'two', 'one', 'b']);
  assert.deepEqual(clash(3, GROK, SARA), ['theirs', 'one', 'one', 'two', 'c']);
  assert.deepEqual(clash(4, MAC, PHONE), ['ask', 'one', 'one', 'two', 'd']);
  const window = { actorKind: 'ai', actorId: 'app-window/1' };
  assert.deepEqual(clash(5, GROK, window), ['yours', 'two', 'two', 'one', 'e']);
  assert.equal(fx.set(5, 'c_1', 'e', 'two', GROK).answers[0].clashes.length, 0, 'the same value is no clash');
});

test('different cells and different choices are all kept, and a clash does not stop the rest', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1'], ['b', '2']]); // prettier-ignore
  fx.set(1, 'c_1', 'a', 'A', MAC);
  fx.set(1, 'c_2', '1', '10', GROK);
  assert.deepEqual(fx.rows()[0], [1, 'A', '10']);
  const rows = [{ row: 1, set: ['x'], was: ['a'] }, { row: 2, set: ['y'], was: ['b'] }, { row: 9, set: ['z'], was: [''] }]; // prettier-ignore
  const answer = fx.one({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows }, GROK);
  assert.deepEqual([answer.changed, answer.clashes.length, answer.missing], [1, 1, [9]]);
  const change = (changes, who) => fx.one({ op: 'change_column', table: fx.id, column: 'c_1', changes }, who);
  change([{ what: 'choice', to: 'Red', was: null }], MAC);
  change([{ what: 'choice', to: 'Blue', was: null }], GROK);
  assert.deepEqual(fx.read().columns[0].choices.map((c) => c.name), ['Red', 'Blue']); // prettier-ignore
  change([{ what: 'name', to: 'Plant', was: 'Item' }], MAC);
  assert.equal(change([{ what: 'name', to: 'Thing', was: 'Item' }], GROK).clashes[0].result, 'theirs');
  assert.deepEqual(fx.names(), ['Plant', 'Cost']);
});

test('an assistant can not remove what the user changed since, nor put anything back', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1'], ['b', '2'], ['c', '3']]); // prettier-ignore
  const asAt = fx.read().as_at;
  fx.set(2, 'c_1', 'b', 'mine');
  assert.throws(() => fx.remove([1], GROK), /as_at is required/);
  assert.deepEqual(fx.remove([[1, 3]], GROK, { as_at: asAt }).answers[0].kept, [2]);
  assert.deepEqual(fx.rows(), [[2, 'mine', '2']]);
  const drop = (column) => fx.one({ op: 'remove_column', table: fx.id, column, as_at: asAt }, GROK).removed;
  assert.deepEqual([drop('c_1'), drop('c_2')], [false, true]);
  for (const back of [
    { op: 'put_back_rows', rows: [1] },
    { op: 'put_back_column', column: 'c_2' },
  ]) {
    assert.throws(() => fx.send({ table: fx.id, ...back }, GROK), { code: 'forbidden' });
  }
  assert.throws(() => fx.repo.changeData({}, GROK), { code: 'forbidden' });
});

test('words typed in a row that was just removed are kept, and the answer says it is gone', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  fx.remove([1]);
  const [answer] = fx.set(1, 'c_1', 'a', 'long words').answers;
  assert.deepEqual([answer.removed, answer.changed], [[1], 0]);
  assert.match(fx.db.db.prepare('SELECT group_concat(changes_json) FROM data_changes').pluck().get(), /long words/);
});

test('Undo asks before it takes the work of others along, and an assistant is refused', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const mine = fx.add([['b'], ['c']]).entry;
  fx.set(2, 'c_1', 'b', 'by phone', PHONE);
  const ask = fx.undo(mine);
  assert.deepEqual([ask.status, ask.parts[0].now], ['changed', '1 cell']);
  assert.equal(fx.rows().length, 3, 'nothing went yet');
  assert.equal(fx.undo(mine, { pick: 'earlier', seen: ask.seen }).status, 'done');
  assert.equal(fx.rows().length, 1);

  const column = fx.send({ op: 'add_column', table: fx.id, name: 'Cost' }).entry;
  fx.add([['d', '4']], PHONE);
  assert.equal(fx.undo(column).parts[0].now, '1 cell');

  const cell = fx.set(1, 'c_1', 'a', 'x', GROK).entry;
  fx.set(1, 'c_1', 'x', 'y', MAC);
  const differs = fx.undo(cell);
  assert.deepEqual([differs.parts[0].part, differs.parts[0].was, differs.parts[0].now], ['Item, row 1', 'a', 'y']);
  assert.notEqual(fx.undo(cell, {}, GROK).status, 'done');
  assert.equal(fx.rows()[0][1], 'y');
  const theirs = fx.add([['e', '5']], GROK).entry;
  fx.set(fx.rows().at(-1)[0], 'c_2', '5', '6', MAC);
  assert.notEqual(fx.undo(theirs, {}, GROK).status, 'done');

  const table = fx.db.db
    .prepare("SELECT tx_id FROM revisions WHERE record_id = ? AND op = 'insert'")
    .pluck()
    .get(fx.id);
  assert.match(fx.undo(table).parts[0].now, /^2 rows, 1 column, \d cells?$/);
});

test('Undo leaves out what is in the bin now, and says so', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1'], ['b', '2']]); // prettier-ignore
  const rows = [{ row: 1, set: ['A', '10'], was: ['a', '1'] }, { row: 2, set: ['B', '20'], was: ['b', '2'] }]; // prettier-ignore
  const step = fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1'), fx.col('c_2')], rows }).entry;
  fx.remove([1]);
  fx.send({ op: 'remove_column', table: fx.id, column: 'c_2' });
  const done = fx.undo(step);
  assert.deepEqual([done.status, done.left_out], ['done', 3]);
  assert.deepEqual(fx.rows(), [[2, 'b']]);
  const removal = fx.remove([2]).entry;
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [2] });
  assert.equal(fx.undo(removal).status, 'stuck');
});

test('a name that is taken since gets a number when a column comes back', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost']);
  const step = fx.send({ op: 'remove_column', table: fx.id, column: 'c_2' }).entry;
  assert.equal(fx.one({ op: 'add_column', table: fx.id, name: 'cost' }).column, 'c_3');
  fx.undo(step);
  assert.deepEqual(fx.names(), ['Item', 'Cost 2', 'cost']);
  assert.deepEqual(fx.one({ op: 'add_column', table: fx.id, name: 'Item' }, GROK), { table: fx.id, column: 'c_1', was_there: true }); // prettier-ignore
  assert.equal(fx.one({ op: 'add_column', table: fx.id, name: 'Item', same_name: 'number' }).column, 'c_4');
  assert.deepEqual(fx.names().at(-1), 'Item 2');
});

test('the list of changes says what each one did, and tidying the log leaves them whole', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  fx.add(Array.from({ length: 1200 }, () => ['x']));
  fx.remove([[5, 6]]);
  fx.set(1, 'c_1', 'a', 'b');
  fx.set(1, 'c_1', 'b', 'c');
  fx.set(1, 'c_1', 'a', 'z', GROK);
  const labels = () => listChanges(fx.db, fx.repo._ctx(MAC)).changes.map((c) => c.label);
  const all = ['Changed 1 cell in "Prices"', 'Changed 1 cell in "Prices"', 'Removed 2 rows from "Prices"', 'Added 1,200 rows to "Prices"', 'Added "Prices"']; // prettier-ignore
  assert.deepEqual(labels(), all, 'a value that was not used is nothing to undo');
  compactRevisions(fx.db, { olderThanIso: '2099-01-01T00:00:00.000Z' });
  assert.deepEqual(labels(), all);
  assert.deepEqual(readNext(fx.db, fx.repo._ctx(GROK)).undo, null);
});

test('row and column numbers are never used again', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']]);
  const step = fx.add([['c']]).entry;
  fx.undo(step);
  fx.db.db.prepare(`DELETE FROM ${dataTable(fx.db.db, fx.id).table} WHERE row_id >= 2`).run();
  assert.deepEqual(fx.add([['d']]).answers[0].rows, [[4, 4]]);
});

test('a large paste shows only when all of it is in, and only for who sent it', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost']);
  const part = (n) => Array.from({ length: 5000 }, (_, i) => [`${n}-${i}`, `${i}`]);
  const hold = (n, who = MAC, rows = part(n)) =>
    fx.repo.holdPaste({ table: fx.id, paste: 'paste-0001', part: n, rows }, who);
  hold(1);
  assert.deepEqual(hold(1).parts, [1], 'the same part twice counts once');
  assert.throws(() => hold(1, MAC, [['other']]), { code: 'conflict' });
  assert.throws(() => hold(1, PHONE), { code: 'conflict' });
  const finish = { op: 'add_rows', table: fx.id, columns: [fx.col('c_1'), fx.col('c_2')], paste: { id: 'paste-0001', parts: 2 } }; // prettier-ignore
  assert.throws(() => fx.send(finish), /1 of 2 parts/);
  assert.equal(fx.rows().length, 0);
  hold(2);
  assert.throws(() => fx.send(finish, PHONE), /0 of 2 parts/);
  const { entry, answers } = fx.send(finish, MAC, 'finish-it-1');
  assert.deepEqual(answers[0].rows, [[1, 10_000]]);
  assert.equal(fx.send(finish, MAC, 'finish-it-1').repeated, true);
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) FROM data_pastes').pluck().get(), 0);
  fx.undo(entry);
  assert.equal(fx.rows().length, 0);
});

test('a row that is there already is reported when a column has to be unique', (t) => {
  const fx = start(t);
  fx.make(['Code', 'Cost'], [['A1', '1'], ['A2', '2']]); // prettier-ignore
  const base = { op: 'add_rows', table: fx.id, columns: [fx.col('c_1'), fx.col('c_2')], unique: 'c_1' };
  const answer = fx.one({ ...base, rows: [['A1', '9'], ['B1', '3'], ['B1', '4'], [null, '5']] }); // prettier-ignore
  assert.deepEqual([answer.rows, answer.already], [[[3, 4]], [[0, 1], [2, null]]]); // prettier-ignore
  const change = { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], unique: 'c_1' };
  assert.deepEqual(fx.one({ ...change, rows: [{ row: 3, set: ['A2'], was: ['B1'] }] }).already, [[3, 2]]);
});

test('an export and an import give back the table, its bin and its history, and Undo still works after it', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', ''], ['b', null], ['=1+1', '3']]); // prettier-ignore
  fx.repo.createNode({ id: 'about', role: 'element', kind: 'note', title: 'About', topic: 'garden' });
  const { table } = dataTable(fx.db.db, fx.id);
  fx.db.db.prepare(`UPDATE ${table} SET note_id = 'about' WHERE row_id = 1`).run();
  const removal = fx.remove([2]).entry;
  fx.set(3, 'c_2', '3', '4');
  fx.repo.holdPaste({ table: fx.id, paste: 'half-of-it', part: 1, rows: [['x']] });
  const [a, b] = ['a', 'b'].map((name) => path.join(fx.dir, name));
  const first = exportCanonicalBundle(fx.db, a);
  const other = fx.open('other');
  t.after(() => other.close());
  importCanonicalBundle(a, other);
  assert.equal(exportCanonicalBundle(other, b).bundle_sha256, first.bundle_sha256);
  const repo = new CoreRepository(other);
  assert.equal(undoStep(other, { step: removal }, repo._ctx(MAC)).status, 'done');
  assert.deepEqual(
    repo.readData(fx.id).rows.map((r) => [r.c_1, r.c_2]),
    [['a', ''], ['b', null], ['=1+1', '4']], // prettier-ignore
  );
  // An older app removes notes without knowing of rows, and this must not stop it.
  other.db.prepare("DELETE FROM revisions WHERE record_id = 'about'").run();
  other.db.prepare("DELETE FROM nodes WHERE id = 'about'").run();
  assert.equal(other.db.prepare(`SELECT COUNT(*) FROM ${table} WHERE note_id IS NOT NULL`).pluck().get(), 0);
});

test('emptying the bin of a table leaves nothing of it', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['Zinnia']]);
  fx.set(1, 'c_1', 'Zinnia', 'Yarrow');
  fx.repo.holdPaste({ table: fx.id, paste: 'half-of-it', part: 1, rows: [['Xerophyte']] });
  fx.repo.softDeleteNode(fx.id);
  emptyBin(fx.db, { asAt: fx.last(), zoneDir: fx.dir, blobsDir: fx.dir });
  const count = (table) => fx.db.db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();
  assert.deepEqual(['datasets', 'data_changes', 'data_pastes'].map(count), [0, 0, 0]);
  assert.equal(fx.db.db.prepare("SELECT COUNT(*) FROM sqlite_master WHERE tbl_name LIKE 'ds\\_%' ESCAPE '\\'").pluck().get(), 0); // prettier-ignore
});

test('a table from before is made again when the vault opens, with all its digits', (t) => {
  const fx = start(t);
  fx.repo.createNode({ id: 'old', role: 'element', kind: 'dataset', title: 'Old', topic: 'garden' });
  fx.repo.createNode({ id: 'odd', role: 'element', kind: 'dataset', title: 'Odd', topic: 'garden' });
  fx.db.db.exec(`CREATE TABLE ds_old (row_id INTEGER PRIMARY KEY, c_1 TEXT, c_2 REAL, c_3 INTEGER, c_4 BLOB);
    INSERT INTO ds_old VALUES (3, '', 0.1, 9007199254740993, x'00ff'), (7, NULL, 1e21, NULL, NULL)`);
  const put = fx.db.db.prepare('INSERT INTO datasets (dataset_id, table_name, columns_json, created_at) VALUES (?, ?, ?, ?)'); // prettier-ignore
  const columns = ['TEXT', 'REAL', 'INTEGER', 'BLOB'].map((type, i) => ({ col: `c_${i + 1}`, header: type, type }));
  put.run('old', 'ds_old', JSON.stringify(columns), '2026-01-01');
  put.run('odd', 'ds_odd', '[{"col":"x"}]', '2026-01-01');
  const again = fx.open();
  t.after(() => again.close());
  const repo = new CoreRepository(again);
  assert.deepEqual(repo.readData('old').rows, [
    { row: 3, c_1: '', c_2: '0.1', c_3: '9007199254740993', c_4: 'base64:AP8=' },
    { row: 7, c_1: null, c_2: '1000000000000000000000', c_3: null, c_4: null },
  ]);
  assert.throws(() => repo.readData('odd'), /Unsafe column/, 'one that is not right keeps nobody out of the vault');
  const add = { op: 'add_rows', table: 'old', columns: [{ id: 'c_1', kind_rev: 1 }], rows: [['new']] };
  assert.deepEqual(repo.changeData({ request_id: 'after-that', requests: [add] }).answers[0].rows, [[8, 8]]);
});
