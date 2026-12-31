// The note of a row of a data table (#3542): it comes and goes with its row, with one Undo.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { dataWords } from '../src/core-data-undo.mjs';
import { promoteNodeToContainer } from '../src/core-constraints.mjs';
import { listPlacements, softDeletePlacement } from '../src/core-repo-crud.mjs';
import { convertGroup } from '../src/core-repo-groups.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { placeItem } from '../src/core-repo-move.mjs';
import { listChanges } from '../src/core-repo-undo.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { addComment } from '../src/core-repo-comments.mjs';
import { MAC, PHONE, start } from './data-tables-fixture.mjs';

function withNote(t) {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['Rake', '12'], ['Hose', '30'], ['', '4']]); // prettier-ignore
  fx.give = (row, who) => fx.send({ op: 'note_for_row', table: fx.id, row }, who);
  fx.made = fx.give(1);
  fx.note = fx.made.answers[0].note;
  fx.isLive = (id = fx.note) => fx.db.db.prepare('SELECT deleted_at IS NULL FROM nodes WHERE id = ?').pluck().get(id);
  fx.noteOf = (row = 1) => fx.read().rows.find((one) => one.row === row)?.note;
  fx.write = (words) =>
    fx.repo.updateNode(
      fx.note,
      fx.repo.getNode(fx.note).rev,
      { content_json: JSON.stringify({ blocks: [{ type: 'text', text: words }] }) },
      MAC,
    );
  fx.bin = () => listBin(fx.db);
  fx.empty = () =>
    emptyBin(fx.db, { asAt: fx.bin().as_at, zoneDir: fx.dir, blobsDir: `${fx.dir}/blobs` }, { ...MAC, source: 'host' });
  fx.table = { deletes: () => fx.repo.softDeleteNode(fx.id, MAC).entry };
  return fx;
}

test('a row gets one note, named after it, and the note reads the values of the row', (t) => {
  const fx = withNote(t);
  assert.deepEqual([fx.noteOf(), fx.noteOf(2)], [fx.note, undefined]);
  assert.equal(fx.repo.getNode(fx.note).title, 'Rake');
  const again = fx.give(1, PHONE);
  assert.deepEqual([again.changed, again.answers[0].note, again.answers[0].is_new], [false, fx.note, false]);
  assert.equal(fx.repo.getNode(fx.give(3).answers[0].note).title, 'Prices 3');
  fx.set(1, 'c_2', '12', '15');
  const { of } = fx.repo.readRowNotes({ note: fx.note }, MAC);
  assert.deepEqual([of.table, of.title, of.row, of.values], [fx.id, 'Prices', 1, { c_1: 'Rake', c_2: '15' }]);
  assert.equal(fx.repo.readRowNotes({ note: fx.id }, MAC).of, null);
  assert.throws(() => fx.give(9), { code: 'not_found' });
  assert.throws(() => fx.give('1'), { code: 'schema' });
});

test('Undo takes the note off the row, asks when something was written in it, and redo brings it back', (t) => {
  const fx = withNote(t);
  assert.equal(listChanges(fx.db, MAC).changes[0].label, 'Made a note for 1 row in "Prices"');
  fx.write('Lent to Kim');
  const asked = fx.undo(fx.made.entry);
  assert.equal(asked.status, 'changed');
  assert.equal(fx.undo(fx.made.entry, { pick: 'earlier', seen: asked.seen }).status, 'done');
  assert.deepEqual([fx.isLive(), fx.noteOf()], [0, undefined]);
  assert.equal(fx.redo(fx.made.entry).status, 'done');
  assert.deepEqual([fx.isLive(), fx.noteOf()], [1, fx.note]);
  assert.match(fx.repo.getNode(fx.note).content_json, /Lent to Kim/);
});

test('a removed row takes its note with what is on it, and every way back brings them all', (t) => {
  const fx = withNote(t);
  fx.write('Lent to Kim');
  addComment(fx.repo, { id: 'comment-1', node_id: fx.note, body: 'Ask about it' }, MAC);
  fx.repo.createNode({ id: 'home', role: 'container', kind: 'note', title: 'Home', topic: 'workspace-main' }, MAC);
  fx.repo.createPlacement({ id: 'place-1', parent_id: 'home', child_id: fx.note, order_idx: 1 }, MAC);
  const placed = () => fx.db.db.prepare("SELECT deleted_at IS NULL FROM placements WHERE id = 'place-1'").pluck().get();
  const all = () => [fx.isLive(), fx.isLive('comment-1'), placed(), fx.noteOf()];
  const [there, gone] = [
    [1, 1, 1, fx.note],
    [0, 0, 0, undefined],
  ];
  const { entry } = fx.remove([1]);
  assert.deepEqual(all(), gone);
  const bin = fx.bin();
  assert.deepEqual([bin.items.length, bin.parts[0].notes], [0, 1]);
  assert.equal(listChanges(fx.db, MAC).changes[0].label, 'Removed 1 row from "Prices"');
  for (let n = 0; n < 2; n += 1) {
    assert.equal(fx.undo(entry).status, 'done');
    assert.deepEqual(all(), there);
    assert.equal(fx.redo(entry).status, 'done');
    assert.deepEqual(all(), gone);
  }
  const back = fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.deepEqual(all(), there);
  assert.equal(fx.undo(back.entry).status, 'done');
  assert.deepEqual(all(), gone);
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.deepEqual(all(), there);
});

test('of two rows that were removed together, one can come back with its own note alone', (t) => {
  const fx = withNote(t);
  const other = fx.give(2).answers[0].note;
  addComment(fx.repo, { id: 'comment-1', node_id: other, body: 'Leaks' }, MAC);
  fx.remove([1, 2]);
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.deepEqual([fx.isLive(), fx.isLive(other), fx.isLive('comment-1')], [1, 0, 0]);
  assert.equal(fx.empty().rows, 1);
  assert.deepEqual([fx.isLive(), fx.isLive(other), fx.isLive('comment-1')], [1, undefined, undefined]);
});

test('a note that the user deleted by itself stays in the Bin, and the row can get another one', (t) => {
  const fx = withNote(t);
  fx.repo.softDeleteNode(fx.note, MAC);
  assert.equal(fx.noteOf(), undefined);
  fx.remove([1]);
  assert.deepEqual(fx.bin().items.map((one) => one.id), [fx.note]); // prettier-ignore
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.equal(fx.isLive(), 0);
  const second = fx.give(1);
  const id = second.answers[0].note;
  assert.deepEqual([fx.noteOf(), fx.isLive()], [id, 0]);
  putBackNode(fx.db, fx.note, MAC);
  assert.equal(fx.repo.readRowNotes({ note: fx.note }, MAC).of, null);
  assert.equal(fx.undo(second.entry).status, 'done');
  assert.equal(fx.noteOf(), fx.note);
});

test('emptying removes the note with its row, and a note that is removed alone leaves the row', (t) => {
  const fx = withNote(t);
  fx.write('Secret words');
  const { entry } = fx.remove([1]);
  fx.empty();
  assert.equal(fx.isLive(), undefined);
  assert.doesNotMatch(JSON.stringify(listHistory(fx.db, {})), /Secret|Rake/);
  const said = fx.db.db.prepare("SELECT COUNT(*) FROM revisions WHERE diff_json LIKE '%Secret%'").pluck().get();
  assert.equal(said, 0);
  assert.notEqual(fx.undo(entry).status, 'done');
  const next = fx.give(2);
  fx.repo.softDeleteNode(next.answers[0].note, MAC);
  fx.empty();
  assert.deepEqual([fx.noteOf(2), fx.rows().length], [undefined, 2]);
  assert.notEqual(fx.undo(next.entry).status, 'done');
  assert.ok(fx.give(2).answers[0].is_new);
});

test('a table takes the notes of its rows to the Bin, back, and away for good', (t) => {
  const fx = withNote(t);
  const other = fx.give(2).answers[0].note;
  fx.remove([2]);
  const live = () => [fx.isLive(), fx.isLive(other)];
  const entry = fx.table.deletes();
  assert.deepEqual([live(), fx.bin().items.map((one) => one.id)], [[0, 0], [fx.id]]);
  assert.equal(fx.undo(entry).status, 'done');
  assert.deepEqual(live(), [1, 0]);
  fx.table.deletes();
  putBackNode(fx.db, fx.id, MAC);
  assert.deepEqual([live(), fx.noteOf()], [[1, 0], fx.note]);
  fx.table.deletes();
  fx.empty();
  assert.deepEqual([live(), fx.bin().count], [[undefined, undefined], 0]);
});

test('Undo of a removed table says what stays outside the note of a row', (t) => {
  const fx = withNote(t);
  for (const id of ['home', 'lent'])
    fx.repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'workspace-main' }, MAC);
  promoteNodeToContainer(fx.db, fx.repo, fx.note, {}, MAC);
  fx.repo.createPlacement({ parent_id: 'home', child_id: fx.note, order_idx: 1 }, MAC);
  fx.repo.createPlacement({ parent_id: fx.note, child_id: 'lent', order_idx: 1 }, MAC);
  const inside = (parentId) => listPlacements(fx.db, { parentId }).map((p) => p.child_id);
  const gone = fx.table.deletes();
  const place = listPlacements(fx.db, { parentId: 'home' }).find((p) => p.child_id === 'lent');
  softDeletePlacement(fx.db, place.id, { ...MAC, txId: 'taken-out' });
  const back = putBackNode(fx.db, fx.id, MAC).entry;
  assert.deepEqual([inside('home'), inside(fx.note)], [[fx.note], []]);
  fx.undo(back);
  fx.undo('taken-out');
  const { status, stayed } = fx.undo(gone);
  assert.deepEqual([status, stayed, inside(fx.note)], ['done', 1, []]);
});

test('Undo of adding rows says that they have notes now', (t) => {
  const fx = withNote(t);
  const added = fx.add([['Spade', '9']]);
  const { note } = fx.give(4).answers[0];
  const asked = fx.undo(added.entry);
  assert.equal(asked.status, 'changed');
  assert.match(JSON.stringify(asked.parts), /the note .*Spade/);
  assert.equal(fx.undo(added.entry, { pick: 'earlier', seen: asked.seen }).status, 'done');
  assert.equal(fx.isLive(note), 0);
  assert.equal(fx.redo(added.entry).status, 'done');
  assert.deepEqual([fx.isLive(note), fx.noteOf(4)], [1, note]);
});

test('an export and an import keep which note a row has, and what goes with it', (t) => {
  const fx = withNote(t);
  const other = fx.give(2).answers[0].note;
  fx.remove([2]);
  exportCanonicalBundle(fx.db, path.join(fx.dir, 'out'));
  const copy = fx.open('copy');
  t.after(() => copy.close());
  importCanonicalBundle(path.join(fx.dir, 'out'), copy);
  const repo = new CoreRepository(copy);
  const rows = () => repo.readData(fx.id, { limit: 10 }, MAC).rows.map((row) => row.note);
  assert.deepEqual(rows(), [fx.note, undefined]);
  assert.equal(listBin(copy).items.length, 0);
  const back = { op: 'put_back_rows', table: fx.id, rows: [2] };
  repo.changeData({ request_id: 'after-import', requests: [back] }, MAC);
  assert.deepEqual(rows(), [fx.note, other, undefined]);
});

test('Undo and Put back in every order never get stuck, and take what came later along or ask', (t) => {
  const fx = withNote(t);
  const back = () => fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] }).entry;
  const removal = fx.remove([1, 2]).entry;
  const shown = back();
  assert.equal(fx.undo(shown).status, 'done');
  assert.equal(fx.undo(removal).status, 'done');
  assert.deepEqual([fx.rows().length, fx.noteOf()], [3, fx.note]);
  // Words and a comment since, on a row that was put back.
  fx.remove([1]);
  const again = back();
  addComment(fx.repo, { id: 'comment-1', node_id: fx.note, body: 'Ask' }, MAC);
  const asked = fx.undo(again);
  assert.equal(asked.status, 'changed');
  fx.write('More words');
  assert.equal(fx.undo(again, { pick: 'earlier', seen: asked.seen }).status, 'changed', 'agreed to less than there is');
  assert.equal(fx.undo(again, { pick: 'earlier', seen: fx.undo(again).seen }).status, 'done');
  assert.deepEqual([fx.isLive(), fx.isLive('comment-1')], [0, 0]);
  fx.empty();
  assert.deepEqual([fx.isLive(), fx.isLive('comment-1')], [undefined, undefined]);
});

test('Undo of a removal works when the note that held the note of the row is gone', (t) => {
  const fx = withNote(t);
  fx.repo.createNode({ id: 'home', role: 'container', kind: 'note', title: 'Home', topic: 'workspace-main' }, MAC);
  fx.repo.createPlacement({ id: 'place-1', parent_id: 'home', child_id: fx.note, order_idx: 1 }, MAC);
  const { entry } = fx.remove([1, 2]);
  fx.repo.softDeleteNode('home', MAC);
  assert.equal(fx.undo(entry).status, 'done');
  assert.equal(fx.rows().length, 3);
  putBackNode(fx.db, 'home', MAC);
  const live = fx.db.db.prepare("SELECT deleted_at IS NULL FROM placements WHERE id = 'place-1'").pluck().get();
  assert.equal(live, 1);
});

test('redo of making a note leaves the note that another device made since', (t) => {
  const fx = withNote(t);
  fx.undo(fx.made.entry);
  const theirs = fx.give(1, PHONE).answers[0].note;
  fx.redo(fx.made.entry);
  assert.deepEqual([fx.noteOf(), fx.isLive()], [theirs, 0]);
});

test('History says that a note was made, and that it was taken off', (t) => {
  const fx = withNote(t);
  const said = () => listChanges(fx.db, MAC).changes[0].label;
  assert.equal(said(), 'Made a note for 1 row in "Prices"');
  fx.undo(fx.made.entry);
  const all = fx.db.db.prepare(
    "SELECT diff_json FROM revisions WHERE table_name = 'datasets' ORDER BY rev_id DESC LIMIT 1",
  );
  assert.match(dataWords(all.all()), /^Took the note off 1 row in/);
});

test('several notes that go together each take only their own comments', (t) => {
  const fx = withNote(t);
  const other = fx.give(2).answers[0].note;
  addComment(fx.repo, { id: 'comment-1', node_id: fx.note, body: 'One' }, MAC);
  addComment(fx.repo, { id: 'comment-2', node_id: other, body: 'Two' }, MAC);
  fx.remove([1, 2]);
  assert.deepEqual([fx.isLive('comment-1'), fx.isLive('comment-2')], [0, 0]);
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [2] });
  assert.deepEqual([fx.isLive('comment-1'), fx.isLive('comment-2')], [0, 1]);
});

test('a table with notes inside each other goes and comes back whole', (t) => {
  const fx = withNote(t);
  const other = fx.give(2).answers[0].note;
  const places = () => fx.db.db.prepare('SELECT parent_id, child_id FROM placements WHERE deleted_at IS NULL ORDER BY 1, 2').all(); // prettier-ignore
  for (const id of ['home', 'x']) {
    fx.repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'workspace-main' }, MAC);
  }
  placeItem(fx.repo, { parent_id: 'home', child_id: fx.note }, MAC);
  placeItem(fx.repo, { parent_id: fx.note, child_id: other }, MAC);
  placeItem(fx.repo, { parent_id: other, child_id: 'x' }, MAC);
  const before = places();
  const entry = fx.table.deletes();
  assert.equal(fx.undo(entry).status, 'done');
  assert.deepEqual(places(), before);
  fx.table.deletes();
  putBackNode(fx.db, fx.id, MAC);
  assert.deepEqual(places(), before);
  fx.remove([1]);
  fx.remove([2]);
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [2] });
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.deepEqual(places(), before);
});

test('a note that comes back by itself brings its comments, and the row finds it again', (t) => {
  const fx = withNote(t);
  addComment(fx.repo, { id: 'comment-1', node_id: fx.note, body: 'Ask' }, MAC);
  fx.remove([1]);
  assert.equal(putBackNode(fx.db, fx.note, MAC).complete, true);
  assert.equal(fx.isLive('comment-1'), 1);
  fx.send({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.equal(fx.noteOf(), fx.note);
});

test('the note of a row can not become a group', (t) => {
  const fx = withNote(t);
  const { rev } = fx.repo.getNode(fx.note);
  assert.throws(() => convertGroup(fx.db, { id: fx.note, to: 'group', expected_rev: rev }, MAC), { code: 'schema' });
});
