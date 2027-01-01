// A field of a note that links to rows of a data table (#3542).
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { dataOfStep } from '../src/core-data-history.mjs';
import { updateEdge } from '../src/core-repo-crud.mjs';
import { changeField, createField, deleteField } from '../src/core-repo-fields.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { refTo } from '../web/row-links.js';
import { GROK, MAC, PHONE, start } from './data-tables-fixture.mjs';

/** The table "Firms" and the note "Gate". */
function firms(t) {
  const fx = start(t);
  fx.make(['Name', 'Town'], [['Acme', 'Perth'], ['Bolt', 'Hobart'], ['Cable', 'Darwin'], ['Bolt', 'Broome']]); // prettier-ignore
  fx.note = fx.repo.createNode({ role: 'element', kind: 'note', title: 'Gate', topic: 'garden' }, MAC).id;
  fx.ref = (row) => refTo(fx.id, row);
  fx.link = (set, was = [], { who = MAC, name = 'Supplier', note = fx.note } = {}) =>
    fx.send({ op: 'link_note', table: fx.id, note, name, set, was }, who);
  fx.field = (name, note) => fx.fields(note).fields.find((one) => one.name === name).field;
  fx.rename = (name, to, who = MAC) =>
    fx.send({ op: 'rename_note_links', table: fx.id, field: fx.field(name), to }, who);
  fx.fields = (note = fx.note) => fx.repo.readRowNotes({ links: { what: 'note', note } }, MAC);
  fx.rowsOn = (note) => fx.fields(note).fields.map(({ name, links }) => [name, ...links.map((ref) => Number(ref.split(':').at(-1)))]); // prettier-ignore
  fx.uses = (rows) => fx.repo.readRowNotes({ links: { what: 'uses', table: fx.id, rows } }, MAC);
  fx.label = () => listHistory(fx.db, {}).changes[0].label;
  fx.empty = () =>
    emptyBin(fx.db, { asAt: listBin(fx.db).as_at, zoneDir: path.dirname(fx.db.dbPath), blobsDir: '/none' }, MAC);
  return fx;
}

test('a note links to rows by their code or by a name that one row has, and shows what they are called now', (t) => {
  const fx = firms(t);
  const rev = fx.repo.getNode(fx.note).rev;
  fx.link([fx.ref(1), 'cable']);
  assert.deepEqual(fx.rowsOn(), [['Supplier', 1, 3]]);
  fx.set(1, 'c_1', 'Acme', 'Acme Ltd');
  const { fields, links, known } = fx.fields();
  assert.deepEqual([links[fx.ref(1)].name, fields[0].title, known], ['Acme Ltd', 'Prices', [{ field: fields[0].field, table: fx.id, title: 'Prices', name: 'Supplier' }]]); // prettier-ignore
  assert.equal(fx.repo.getNode(fx.note).rev, rev);
  for (const wrong of ['Bolt', 'Nobody', fx.ref(9), 'tk-row:data-other-table:1', 7])
    assert.throws(() => fx.link([wrong]), { code: /not_found|schema/ });
  assert.throws(() => fx.link([fx.ref(2)], [], { who: GROK }), { code: 'forbidden' });
  assert.throws(() => fx.link([fx.ref(2)], [], { note: fx.id }), { code: 'schema' });
  assert.throws(() => fx.link([fx.ref(2)], [], { name: '  ' }), { code: 'schema' });
});

test('what two devices put in and take out both counts', (t) => {
  const fx = firms(t);
  fx.link([fx.ref(1), fx.ref(2)]);
  const saw = [fx.ref(1), fx.ref(2)];
  fx.link([...saw, fx.ref(3)], saw, { who: PHONE });
  fx.link([fx.ref(2), fx.ref(4)], saw);
  assert.deepEqual(fx.rowsOn(), [['Supplier', 2, 3, 4]]);
  assert.equal(fx.link([fx.ref(2)], [fx.ref(2)]).changed, false);
});

test('Undo and redo take links back and bring them back, together with a row that was made for one', (t) => {
  const fx = firms(t);
  const first = fx.link([fx.ref(1)]).entry;
  assert.equal(fx.label(), 'Linked 1 note to "Prices"');
  const both = fx.send([
    { op: 'add_rows', table: fx.id, columns: [fx.col('c_1')], rows: [['New']] },
    { op: 'link_note', table: fx.id, note: fx.note, name: 'Supplier', set: [fx.ref(1), 'New'], was: [fx.ref(1)] },
  ]).entry;
  assert.deepEqual(fx.rowsOn(), [['Supplier', 1, 5]]);
  assert.equal(fx.undo(both).status, 'done');
  assert.deepEqual([fx.rowsOn(), fx.rows().length], [[['Supplier', 1]], 4]);
  assert.equal(fx.redo(both).status, 'done');
  assert.deepEqual([fx.rowsOn(), fx.rows().length], [[['Supplier', 1, 5]], 5]);
  const off = fx.link([], [fx.ref(1), fx.ref(5)]).entry;
  assert.deepEqual([fx.rowsOn(), fx.label()], [[], 'Took away 2 links to "Prices"']);
  assert.equal(fx.undo(off).status, 'done');
  assert.deepEqual(fx.rowsOn(), [['Supplier', 1, 5]]);
  assert.equal(fx.undo(first).status, 'done');
  assert.deepEqual(fx.rowsOn(), [['Supplier', 5]]);
});

test('Undo asks before a row or a table goes that a note came to link to since', (t) => {
  const fx = firms(t);
  const { entry } = fx.add([['New', '']]);
  fx.link([fx.ref(5)]);
  const asked = fx.undo(entry);
  assert.deepEqual([asked.status, asked.parts[0].now], ['changed', '1 link from a note']);
  const made = fx.make(['Name'], [['Kim']]);
  fx.link([fx.ref(1)], [], { name: 'Owner' });
  assert.match(fx.undo(made).parts.map(({ now }) => now).join(), /1 link from a note/); // prettier-ignore
});

test('the history says which rows a note was linked to', (t) => {
  const fx = firms(t);
  fx.link([fx.ref(1)]);
  const { entry } = fx.link([fx.ref(2)], [fx.ref(1)]);
  const [told] = dataOfStep(fx.db, entry).tables;
  assert.deepEqual(told.notes, [{ note: fx.note, title: 'Gate', name: 'Supplier', was: fx.ref(1), now: fx.ref(2), isName: false }]); // prettier-ignore
  assert.equal(told.links[fx.ref(2)].name, 'Bolt');
});

test('a field gets another name on every note, and not one that is taken', (t) => {
  const fx = firms(t);
  const other = fx.repo.createNode({ role: 'element', kind: 'note', title: 'Shed', topic: 'garden' }, MAC).id;
  fx.link([fx.ref(1)]);
  fx.link([fx.ref(2)], [], { note: other });
  fx.link([fx.ref(3)], [], { name: 'Owner' });
  const { entry } = fx.rename('Supplier', 'Firm');
  assert.deepEqual([fx.rowsOn(), fx.rowsOn(other)], [[['Firm', 1], ['Owner', 3]], [['Firm', 2]]]); // prettier-ignore
  assert.deepEqual(dataOfStep(fx.db, entry).tables[0].notes.map(({ was, now }) => [was, now]), [['Supplier', 'Firm']]); // prettier-ignore
  assert.throws(() => fx.rename('Firm', 'owner'), { code: 'conflict' });
  createField(fx.db, { name: 'Cost', kind: 'number' }, MAC);
  assert.throws(() => fx.rename('Firm', 'cost'), { code: 'conflict' });
  assert.throws(() => fx.link([fx.ref(1)], [], { name: 'COST' }), { code: 'conflict' });
  assert.equal(fx.undo(entry).status, 'done');
  assert.deepEqual(fx.rowsOn(other), [['Supplier', 2]]);
});

test('a row, a table and a note in the Bin take their links along, and what is removed for good says so', (t) => {
  const fx = firms(t);
  fx.link([fx.ref(1), fx.ref(2)]);
  assert.deepEqual(fx.uses([1]).notes, [{ name: 'Supplier', count: 1, notes: [{ note: fx.note, title: 'Gate' }] }]);
  assert.deepEqual(fx.uses([3]).notes, []);
  fx.remove([1]);
  assert.deepEqual([fx.fields().links[fx.ref(1)].state, listBin(fx.db).links], ['bin', 1]);
  fx.repo.softDeleteNode(fx.id, MAC);
  assert.deepEqual([fx.rowsOn(), fx.fields().known], [[], []]);
  putBackNode(fx.db, fx.id, MAC);
  assert.deepEqual(fx.rowsOn(), [['Supplier', 1, 2]]);
  fx.repo.softDeleteNode(fx.note, MAC);
  assert.deepEqual([fx.uses(null).notes, listBin(fx.db).links], [[], 0]);
  putBackNode(fx.db, fx.note, MAC);
  fx.empty();
  assert.deepEqual([fx.fields().links[fx.ref(1)].state, fx.rowsOn()], ['gone', [['Supplier', 1, 2]]]);
  fx.link([fx.ref(2)], [fx.ref(1), fx.ref(2)]);
  assert.deepEqual(fx.rowsOn(), [['Supplier', 2]]);
  fx.repo.softDeleteNode(fx.id, MAC);
  fx.empty();
  assert.deepEqual(fx.rowsOn(), []);
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) FROM edges').pluck().get(), 0);
});

test('another name holds for what was in the Bin or taken off then, and for a device that still shows the old one', (t) => {
  const fx = firms(t);
  const shed = fx.repo.createNode({ role: 'element', kind: 'note', title: 'Shed', topic: 'garden' }, MAC).id;
  fx.link([fx.ref(1), fx.ref(2)]);
  fx.link([fx.ref(2)], [], { note: shed });
  const field = fx.field('Supplier');
  const off = fx.link([fx.ref(1)], [fx.ref(1), fx.ref(2)]).entry;
  fx.repo.softDeleteNode(shed, MAC);
  const { entry } = fx.rename('Supplier', 'Firm');
  putBackNode(fx.db, shed, MAC);
  assert.equal(fx.undo(off).status, 'done');
  assert.deepEqual([fx.rowsOn(), fx.rowsOn(shed)], [[['Firm', 1, 2]], [['Firm', 2]]]);
  fx.send(
    { op: 'link_note', table: fx.id, note: fx.note, field, set: [fx.ref(2)], was: [fx.ref(1), fx.ref(2)] },
    PHONE,
  );
  assert.deepEqual(fx.rowsOn(), [['Firm', 2]]);
  // A name that another field got since is not given to two.
  fx.link([fx.ref(4)], [], { name: 'Supplier' });
  assert.equal(fx.undo(entry).status, 'stuck');
  assert.deepEqual(fx.rowsOn(), [['Firm', 2], ['Supplier', 4]]); // prettier-ignore
});

test('Undo of the step that made a field leaves its name to the links that came since', (t) => {
  const fx = firms(t);
  const { entry } = fx.link([fx.ref(1)]);
  fx.link([fx.ref(1), fx.ref(2)], [fx.ref(1)]);
  assert.equal(fx.undo(entry).status, 'done');
  assert.deepEqual(fx.rowsOn(), [['Supplier', 2]]);
});

test('Undo leaves out a link to a row that is gone, and one that is there again, and says what it did', (t) => {
  const fx = firms(t);
  fx.link([fx.ref(1), fx.ref(2)]);
  const { entry } = fx.link([fx.ref(3)], [fx.ref(1), fx.ref(2)]);
  fx.link([fx.ref(2), fx.ref(3)], [fx.ref(3)]);
  fx.remove([1]);
  fx.empty();
  const undone = fx.undo(entry);
  assert.deepEqual([undone.status, undone.left_out], ['done', 1]);
  assert.deepEqual(fx.rowsOn(), [['Supplier', 2]]);
  const step = listHistory(fx.db, {}).changes[0];
  assert.deepEqual(dataOfStep(fx.db, step.step).tables[0].notes.map(({ was, now }) => [was, now]), [[fx.ref(3), '']]); // prettier-ignore
});

test('a field with more rows than can be added can still be made smaller', (t) => {
  const fx = firms(t);
  fx.add(Array.from({ length: 220 }, (_, i) => [`Row ${i}`, '']));
  const refs = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => fx.ref(from + i));
  assert.throws(() => fx.link(refs(1, 201)), { code: 'precondition' });
  fx.link(refs(1, 200));
  const { entry } = fx.link(refs(21, 200), refs(1, 200));
  fx.link(refs(21, 220), refs(21, 200));
  assert.equal(fx.undo(entry).status, 'done');
  assert.equal(fx.fields().fields[0].links.length, 220);
  fx.link(refs(2, 220), refs(1, 220));
  assert.equal(fx.fields().fields[0].links.length, 219);
});

test('Undo asks as well when the link came back with a redo', (t) => {
  const fx = firms(t);
  const { entry } = fx.add([['New', '']]);
  const linked = fx.link([fx.ref(5)]).entry;
  fx.undo(linked);
  fx.undo(entry);
  fx.redo(entry);
  fx.redo(linked);
  assert.equal(fx.undo(entry).status, 'changed');
});

test('nothing else can write a link of these kinds, and an odd one breaks no list', (t) => {
  const fx = firms(t);
  const other = fx.repo.createNode({ role: 'element', kind: 'note', title: 'Shed', topic: 'garden' }, MAC).id;
  const ends = { from_id: fx.note, to_id: other };
  for (const kind of ['row_link', 'link_field'])
    for (const who of [MAC, GROK]) assert.throws(() => fx.repo.createEdge({ ...ends, kind }, who), { code: 'schema' });
  const { id } = fx.repo.createEdge({ ...ends, kind: 'related', to_sub_kind: 'row', to_sub_id: 'first' }, MAC);
  fx.db.db.prepare("UPDATE edges SET kind = 'row_link' WHERE id = ?").run(id);
  assert.equal(listBin(fx.db).links, 0);
  assert.deepEqual(fx.rowsOn(), []);
});

test('no two fields have one name, whatever comes back', (t) => {
  const fx = firms(t);
  const shed = fx.repo.createNode({ role: 'element', kind: 'note', title: 'Shed', topic: 'garden' }, MAC).id;
  fx.link([fx.ref(1)]);
  fx.link([fx.ref(2)], [], { name: 'Owner', note: shed });
  fx.repo.softDeleteNode(shed, MAC);
  const { entry } = fx.rename('Supplier', 'Owner');
  putBackNode(fx.db, shed, MAC);
  assert.deepEqual([fx.rowsOn(), fx.rowsOn(shed)], [[['Owner', 1]], [['Owner 2', 2]]]);
  assert.equal(fx.undo(entry).status, 'done');
  assert.deepEqual([fx.rowsOn(), fx.rowsOn(shed)], [[['Supplier', 1]], [['Owner', 2]]]);
});

test('a link that only came back is no reason to ask', (t) => {
  const fx = firms(t);
  const linked = fx.link([fx.ref(1)]).entry;
  const removed = fx.remove([1]).entry;
  fx.undo(removed);
  fx.undo(linked);
  assert.equal(fx.redo(linked).status, 'done');
  assert.equal(fx.redo(removed).status, 'done');
});

test('a field without a link is not made, and its name goes with the last link', (t) => {
  const fx = firms(t);
  const count = () => fx.db.db.prepare('SELECT COUNT(*) FROM edges').pluck().get();
  assert.equal(fx.link([], [], { name: 'Ghost' }).changed, false);
  assert.equal(count(), 0);
  fx.link([fx.ref(1)], [], { name: 'Secret' });
  fx.repo.softDeleteNode(fx.note, MAC);
  fx.empty();
  const log = fx.db.db.prepare("SELECT COUNT(*) FROM revisions WHERE instr(diff_json, 'Secret') > 0").pluck().get();
  assert.deepEqual([count(), log], [0, 0]);
});

test("the links that the user checks don't hold these, and no save or change of a link can make or alter one", (t) => {
  const fx = firms(t);
  const other = fx.repo.createNode({ role: 'element', kind: 'note', title: 'Shed', topic: 'garden' }, MAC).id;
  const { id } = fx.repo.createEdge({ from_id: fx.note, to_id: other, kind: 'related' }, MAC);
  fx.link([fx.ref(1), fx.ref(2)]);
  const coordinator = { researchDb: fx.db, researchRepo: fx.repo };
  const store = new SqliteVaultStore(fx.dir, { coordinator, autoLockMs: 0, disablePrivate: true });
  assert.deepEqual(store.list('research', 'relations').map((one) => one.id), [id]); // prettier-ignore
  const own = fx.db.db.prepare("SELECT * FROM edges WHERE kind IN ('row_link', 'link_field')").all();
  assert.equal(own.length, 3);
  const save = (recordId, more) => {
    const record = { from: fx.note, to: other, topic: 'garden', trust_status: 'not checked', ...more };
    return store.save({ zone: 'research', collection: 'relations', id: recordId, record });
  };
  const refused = { code: 'schema', message: /made by the app itself/ };
  for (const edge of own) {
    assert.equal(store.get('research', 'relations', edge.id), null);
    assert.throws(() => save(edge.id, { kind: 'related' }), refused);
    assert.throws(() => updateEdge(fx.db, edge.id, edge.rev, { properties_json: {} }, MAC), refused);
  }
  const { rev } = fx.db.db.prepare('SELECT rev FROM edges WHERE id = ?').get(id);
  for (const kind of ['row_link', 'link_field']) {
    assert.throws(() => save('made-kind', { kind }), refused);
    assert.throws(() => updateEdge(fx.db, id, rev, { kind }, MAC), refused);
    save(`made-${kind}`, { label: kind });
    assert.equal(fx.db.db.prepare('SELECT kind FROM edges WHERE id = ?').pluck().get(`made-${kind}`), 'relates_to');
  }
});

test('a note that links through two fields is one note in the question before a row goes', (t) => {
  const fx = firms(t);
  fx.link([fx.ref(1)]);
  fx.link([fx.ref(1)], [], { name: 'Maker' });
  assert.deepEqual([fx.uses([1]).linked, fx.uses([1]).notes.length, fx.uses([2]).linked], [1, 2, 0]);
});

test('a name is for one field, also of another table or an ordinary one, and an assistant is not told why', (t) => {
  const fx = firms(t);
  fx.link([fx.ref(1)]);
  const first = fx.id;
  const old = fx.ref(1);
  fx.make(['Name'], [['Kim']]);
  assert.throws(() => fx.link([fx.ref(1)]), { code: 'conflict' });
  fx.link([fx.ref(1)], [], { name: 'Owner' });
  assert.throws(() => fx.rename('Owner', 'supplier'), { code: 'conflict' });
  assert.throws(() => createField(fx.db, { name: 'supplier', kind: 'text' }, MAC), { code: 'conflict' });
  const cost = createField(fx.db, { name: 'Cost', kind: 'number' }, MAC);
  assert.throws(() => changeField(fx.db, cost.id, cost.rev, { name: 'Owner' }, MAC), { code: 'conflict' });
  const byGrok = createField(fx.db, { name: 'Supplier', kind: 'text' }, GROK);
  assert.equal(byGrok.name, 'Supplier');
  // A name that no note shows now can be used for the other table.
  fx.link([], [fx.ref(1)], { name: 'Owner' });
  fx.id = first;
  const { entry } = fx.rename('Supplier', 'Owner');
  assert.deepEqual(fx.rowsOn(), [['Owner', 1]]);
  assert.equal(fx.undo(entry).status, 'stuck');
  deleteField(fx.db, byGrok.id, MAC);
  assert.equal(fx.undo(entry).status, 'done');
  assert.deepEqual([fx.rowsOn(), fx.fields().fields[0].links], [[['Supplier', 1]], [old]]);
});
