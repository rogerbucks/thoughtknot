// Requirements: storage_contract, privacy_boundaries
// Data tables (#3542): what the history and an answer say about a change, and what they no longer say once it is gone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { goingTables, markGoing } from '../src/core-data-empty.mjs';
import { dataOfStep } from '../src/core-data-history.mjs';
import { emptyBin, endEmptying } from '../src/core-repo-bin-empty.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { foldersOf } from '../src/stored-files.mjs';
import { GROK, MAC, PHONE, start } from './data-tables-fixture.mjs';

const column = (fx, changes, col = 'c_1') => ({ op: 'change_column', table: fx.id, column: col, changes });
const steps = (fx) => listHistory(fx.db, {}).changes.map(({ step }) => step);
const choices = (fx) => fx.read().columns[0].choices.map(({ name }) => name);
const empty = (fx) => emptyBin(fx.db, { asAt: fx.last(), ...foldersOf(fx.db) }, fx.repo._ctx(MAC));
/** Every place in the vault that has these words. */
const placesWith = (fx, words) =>
  fx.db.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'nodes_fts%'")
    .pluck()
    .all()
    .filter((name) => JSON.stringify(fx.db.db.prepare(`SELECT * FROM "${name}"`).all()).includes(words));

test('a call that changes nothing says so, and is not in the history', (t) => {
  const fx = start(t);
  const made = fx.make(['Item'], [['a']]);
  const none = fx.set(1, 'c_1', 'a', 'a');
  assert.equal(none.changed, false);
  assert.equal(fx.set(1, 'c_1', 'a', 'b').changed, true);
  const clash = fx.set(1, 'c_1', 'a', 'c', PHONE);
  assert.deepEqual([clash.changed, clash.answers[0].clashes[0].now], [false, 'b']);
  assert.equal(steps(fx).includes(none.entry) || steps(fx).includes(clash.entry), false);
  assert.ok(steps(fx).includes(made));
});

test('the same call again tells the user what a cell says now, and an assistant nothing', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  fx.set(1, 'c_1', 'a', 'b', PHONE);
  const change = {
    op: 'change_rows',
    table: fx.id,
    columns: [fx.col('c_1')],
    rows: [{ row: 1, set: ['c'], was: ['a'] }],
  };
  fx.send(change, MAC, 'sent-twice-1');
  const again = fx.send(change, MAC, 'sent-twice-1');
  assert.deepEqual([again.repeated, again.changed, again.answers[0].clashes[0].now], [true, false, 'b']);
  fx.send(change, GROK, 'sent-twice-2');
  assert.equal('now' in fx.send(change, GROK, 'sent-twice-2').answers[0].clashes[0], false);
});

test('the user puts a column in another place without knowing where it was', (t) => {
  const fx = start(t);
  fx.make(['A', 'B', 'C']);
  const { answers } = fx.send(column(fx, [{ what: 'place', to: 'c_1' }], 'c_3'));
  assert.deepEqual([answers[0].clashes, fx.names()], [[], ['C', 'A', 'B']]);
});

test('undoing a new name of a choice leaves the place that another device gave it', (t) => {
  const fx = start(t);
  fx.make(['Bed'], [['North']]);
  const names = ['North', 'South', 'West'];
  fx.send(column(fx, [{ what: 'kind', to: 'choice', was: 'text' }, ...names.map((to) => ({ what: 'choice', to, was: null }))])); // prettier-ignore
  const id = fx.choice('c_1', 'North');
  const renamed = fx.send(column(fx, [{ what: 'choice', id, to: 'Top', was: 'North' }])).entry;
  const moved = fx.send(column(fx, [{ what: 'choice_place', id, to: null, was: 'Top' }]), PHONE).entry;
  assert.deepEqual(choices(fx), ['South', 'West', 'Top']);
  assert.equal(fx.undo(renamed).status, 'done');
  assert.deepEqual([choices(fx), fx.rows()[0][1]], [['South', 'West', 'North'], 'North']);
  assert.equal(fx.undo(moved, {}, PHONE).status, 'done');
  assert.deepEqual(choices(fx), names);
});

test('a renamed choice and a cell of it changed in one call go back together', (t) => {
  const fx = start(t);
  fx.make(['Bed'], [['North']]);
  fx.send(column(fx, [{ what: 'kind', to: 'choice', was: 'text' }, ...['North', 'South'].map((to) => ({ what: 'choice', to, was: null }))])); // prettier-ignore
  const before = fx.whole();
  const [north, south] = ['North', 'South'].map((name) => fx.choice('c_1', name));
  const { entry } = fx.send([
    column(fx, [{ what: 'choice', id: north, to: 'Top', was: 'North' }]),
    { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows: [{ row: 1, set: [south], was: [north] }] },
  ]);
  assert.equal(fx.rows()[0][1], south);
  assert.equal(fx.undo(entry).status, 'done');
  assert.equal(JSON.parse(fx.whole())[0].values.c_1, JSON.parse(before)[0].values.c_1);
});

test('the history shows a new kind after many cells, and a choice that is gone by its name', (t) => {
  const fx = start(t);
  fx.make(
    ['Size'],
    Array.from({ length: 60 }, () => ['1,0']),
  );
  const rows = Array.from({ length: 60 }, (_, i) => ({ row: i + 1, set: ['1.0'], was: ['1,0'] }));
  const kind = [{ what: 'kind', to: 'number', was: 'text' }];
  const { entry } = fx.send([{ op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows }, column(fx, kind)]);
  const [told] = dataOfStep(fx.db, entry).tables;
  assert.deepEqual([told.cells.length, told.settings[0].now], [30, 'number']);

  fx.make(['Bed'], [['x']]);
  fx.send(column(fx, [{ what: 'kind', to: 'choice', was: 'text' }, { what: 'choice', to: 'North', was: null }])); // prettier-ignore
  const id = fx.choice('c_1', 'North');
  const set = fx.set(1, 'c_1', 'x', id).entry;
  fx.send(column(fx, [{ what: 'choice', id, to: null, was: 'North' }]));
  assert.equal(dataOfStep(fx.db, set).tables[0].cells[0].now, 'North');
});

test('a large table that is being removed for good is out of the history from the first moment', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  const { entry } = fx.set(1, 'c_1', 'a', 'Secret');
  fx.repo.softDeleteNode(fx.id, MAC);
  // Only marked, as a large one is while it is being cleared.
  const log = { txId: 'empty/test', recordedAt: '2027-01-01T00:00:00.000Z', source: 'host', ...MAC };
  fx.db.writeImmediate((db) => markGoing(db, { asAt: fx.last(), whole: [fx.id] }, log));
  assert.deepEqual(goingTables(fx.db.db), [fx.id]);
  assert.deepEqual(dataOfStep(fx.db, entry).tables, []);
  assert.deepEqual(steps(fx), []);
});

test('the words of a filter go with the column that they were about', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1']]);
  const rule = (field, value) => ({ id: field, field, op: 'has', value });
  const deltas = { v: 1, filter: { any: false, rules: [rule('c_1', 'Secret'), rule('c_2', 'Stays')] } };
  const row = { target_container_id: fx.id, owner_id: 'note-options', persistence: 'saved', deltas_json: deltas };
  fx.repo.createViewOverride(row, MAC);
  fx.send({ op: 'remove_column', table: fx.id, column: 'c_1' });
  empty(fx);
  endEmptying(fx.db);
  assert.deepEqual(placesWith(fx, 'Secret'), []);
  assert.deepEqual(placesWith(fx, 'Stays').sort(), ['revisions', 'view_overrides']);
});

test('words of another filter that look like code stay as the user typed them', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1']]);
  const rules = [{ id: 'x', field: 'c_1', op: 'has', value: 'Secret' }, { id: 'y', field: 'c_2', op: 'has', value: '[1, 2]' }]; // prettier-ignore
  const deltas = { v: 1, filter: { any: false, rules } };
  const row = { target_container_id: fx.id, owner_id: 'note-options', persistence: 'saved', deltas_json: deltas };
  const { id } = fx.repo.createViewOverride(row, MAC);
  fx.send({ op: 'remove_column', table: fx.id, column: 'c_1' });
  empty(fx);
  endEmptying(fx.db);
  const read = fx.db.db.prepare('SELECT deltas_json FROM view_overrides WHERE id = ?').pluck().get(id);
  assert.deepEqual(JSON.parse(read).filter.rules, [rules[1]]);
  assert.deepEqual(placesWith(fx, 'Secret'), []);
});

test('a choice that comes back by undoing its move never has the name of another one', (t) => {
  const fx = start(t);
  fx.make(['Bed'], [['North']]);
  fx.send(column(fx, [{ what: 'kind', to: 'choice', was: 'text' }, ...['North', 'South'].map((to) => ({ what: 'choice', to, was: null }))])); // prettier-ignore
  const [north, south] = ['North', 'South'].map((name) => fx.choice('c_1', name));
  const moved = fx.send(column(fx, [{ what: 'choice_place', id: north, to: null, was: 'North' }])).entry;
  fx.send(column(fx, [{ what: 'choice', id: north, to: null, was: 'North' }]));
  fx.send(column(fx, [{ what: 'choice', id: south, to: 'North', was: 'South' }]));
  const { status, clashes } = fx.undo(moved);
  if (status !== 'done') fx.undo(moved, { agreed: clashes });
  const names = choices(fx);
  assert.equal(new Set(names).size, names.length);
});

test('a table in a note leaves no trace in the history while it is removed for good', (t) => {
  const fx = start(t);
  const note = fx.repo.createNode({ kind: 'note', role: 'container', title: 'Garden', topic: 'garden' }, MAC);
  fx.make(['Item'], [['a']]);
  fx.repo.createPlacement({ parent_id: note.id, child_id: fx.id }, MAC);
  fx.repo.softDeleteNode(fx.id, MAC);
  const log = { txId: 'empty/test', recordedAt: '2027-01-01T00:00:00.000Z', source: 'host', ...MAC };
  fx.db.writeImmediate((db) => markGoing(db, { asAt: fx.last(), whole: [fx.id] }, log));
  const told = JSON.stringify(listHistory(fx.db, {}).changes);
  assert.equal(told.includes(fx.id), false);
  assert.equal(listHistory(fx.db, {}).changes.length, 1);
});

test('an entry about two tables, or a link, says nothing of the one that is removed for good', (t) => {
  const fx = start(t);
  const make = (title) => ({ op: 'create_table', title, topic: 'garden', columns: [{ name: 'Item' }] });
  const { answers } = fx.send([make('Stays'), make('SecretTable')]);
  const [stays, id] = answers.map((one) => one.table);
  fx.repo.createEdge({ from_id: stays, to_id: id, kind: 'relates_to' }, MAC);
  fx.repo.softDeleteNode(id, MAC);
  const log = { txId: 'empty/test', recordedAt: '2027-01-01T00:00:00.000Z', source: 'host', ...MAC };
  fx.db.writeImmediate((db) => markGoing(db, { asAt: fx.last(), whole: [id] }, log));
  const told = JSON.stringify(listHistory(fx.db, {}).changes);
  assert.deepEqual([told.includes('SecretTable'), told.includes('Stays')], [false, true]);
});

test('the same call again says nothing about a table in the Bin', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a']]);
  fx.set(1, 'c_1', 'a', 'Secret', PHONE);
  const change = { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows: [{ row: 1, set: ['c'], was: ['a'] }] }; // prettier-ignore
  fx.send(change, MAC, 'sent-twice-3');
  fx.repo.softDeleteNode(fx.id, MAC);
  assert.equal(JSON.stringify(fx.send(change, MAC, 'sent-twice-3')).includes('Secret'), false);
});
