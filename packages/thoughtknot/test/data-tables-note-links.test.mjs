// A field of a note that links to rows of a data table (#3542).
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { dataOfStep } from '../src/core-data-history.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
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
  assert.deepEqual([links[fx.ref(1)].name, fields[0].title, known], ['Acme Ltd', 'Prices', [{ table: fx.id, title: 'Prices', name: 'Supplier' }]]); // prettier-ignore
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
  const rename = (name, to) => fx.send({ op: 'rename_note_links', table: fx.id, name, to });
  const { entry } = rename('supplier', 'Firm');
  assert.deepEqual([fx.rowsOn(), fx.rowsOn(other)], [[['Firm', 1], ['Owner', 3]], [['Firm', 2]]]); // prettier-ignore
  assert.deepEqual(dataOfStep(fx.db, entry).tables[0].notes.map(({ was, now }) => [was, now]), [['Supplier', 'Firm']]); // prettier-ignore
  assert.throws(() => rename('Firm', 'owner'), { code: 'conflict' });
  assert.throws(() => rename('Supplier', 'X'), { code: 'not_found' });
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
