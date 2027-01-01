// A frozen place that shows a data table (#3542, #3457): it stays as it was, whatever happens to the table.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { freezePlace, showPlaces } from '../src/baseline-places.mjs';
import { copiesOfBin } from '../src/core-data-copies.mjs';
import { emptyBin, endEmptying } from '../src/core-repo-bin-empty.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { exportCanonicalBundle, importCanonicalBundle } from '../src/exit-hatch.mjs';
import { changesSince, stayOn } from '../src/place-changes.mjs';
import { clearCopy, copiesLost } from '../src/core-data-copies-kept.mjs';
import { dropOldCopies, jobsIn } from '../src/core-data-empty.mjs';
import { MAC, start } from './data-tables-fixture.mjs';

function frozen(t) {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['Tap', '5'], ['Hose', '12'], ['Gate', '300']]); // prettier-ignore
  fx.who = { ...fx.repo._ctx(MAC), source: 'test' };
  fx.freeze = () => freezePlace(fx.db, { note: fx.id }, { ...fx.who }).kept;
  fx.show = (kept, db = fx.db) => showPlaces(db, { places: [{ note: fx.id, kept }] }).places[0];
  fx.then = (kept, asked = {}) => fx.repo.readData(fx.id, { ...asked, kept }, MAC);
  fx.rowsThen = (kept, asked) => fx.then(kept, asked).rows.map(({ row, c_1: a, c_2: b }) => [row, a, b]);
  fx.since = (kept) => changesSince(fx.db, { note: fx.id, kept });
  fx.said = (kept) =>
    fx.since(kept).changes.flatMap(({ parts }) => parts.map(({ name, was, now }) => [name, was, now]));
  /** Puts the place in the words of a note. */
  fx.place = (kept) => {
    const content_json = { body_md: `Costs\n\n[Shown here: table](tk:note/${fx.id}?as=table&kept=${kept})` };
    return fx.repo.createNode({ role: 'element', kind: 'note', title: 'Plan', topic: 'garden', content_json }, MAC).id;
  };
  fx.empty = () => {
    const dirs = { zoneDir: path.dirname(fx.db.dbPath), blobsDir: '/none' };
    const out = emptyBin(fx.db, { asAt: listBin(fx.db).as_at, ...dirs }, MAC);
    endEmptying(fx.db, dirs);
    return out;
  };
  /** Later than a copy that was just made, whose line can still be on its way. */
  let waited = 0;
  const now = Date.now.bind(Date);
  fx.wait = (ms = 11 * 60_000) => {
    if (waited === 0) t.mock.method(Date, 'now', () => now() + waited);
    waited += ms;
  };
  fx.copies = () =>
    fx.db.db.prepare("SELECT COUNT(DISTINCT rev_id) FROM data_changes WHERE kind = 'checkpoint'").pluck().get();
  return fx;
}

test('a frozen place keeps the rows, names and choices of then, and can be sorted, filtered and added up', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  assert.deepEqual([fx.show(kept).state, fx.show(kept).is_newer], ['frozen', false]);
  fx.set(1, 'c_2', '5', '6');
  fx.remove([2]);
  fx.add([['Lamp', '9']]);
  fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [{ what: 'name', to: 'Price', was: 'Cost' }] }); // prettier-ignore
  assert.deepEqual(fx.rowsThen(kept), [[1, 'Tap', '5'], [2, 'Hose', '12'], [3, 'Gate', '300']]); // prettier-ignore
  assert.deepEqual(fx.then(kept).columns.map(({ name }) => name), ['Item', 'Cost']); // prettier-ignore
  const asked = {
    sort: [{ column: 'c_1' }],
    filters: [{ column: 'c_1', op: 'has', value: 'a' }],
    totals: [{ column: 'c_1', total: 'count' }],
    limit: 1,
    from: 1,
  };
  const page = fx.then(kept, asked);
  assert.deepEqual([page.count, page.all, page.rows[0].c_1], [2, 3, 'Tap']);
  assert.equal(fx.show(kept).is_newer, true);
  assert.deepEqual(fx.said(kept), [
    ['Column', 'Cost', 'Price'],
    ['Rows added', '', '1'],
    ['Rows removed', '', '1'],
    ['Values changed', '', '1'],
    ['Price: Tap', '5', '6'],
  ]);
  assert.equal(fx.since(kept).changes[0].by !== undefined, true);
});

test('a change that was undone is nothing newer, and a table that is the same shares its copy', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  const { entry } = fx.set(1, 'c_2', '5', '6');
  fx.undo(entry);
  assert.equal(fx.show(kept).is_newer, false);
  assert.notEqual(fx.freeze(), kept);
  assert.equal(fx.copies(), 1);
  fx.add([['Lamp', '9']]);
  const second = fx.freeze();
  assert.deepEqual([fx.copies(), fx.rowsThen(second).length, fx.rowsThen(kept).length], [2, 4, 3]);
});

test('the user can stay on a copy until there is another change', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  fx.add([['Lamp', '9']]);
  const { seen } = fx.since(kept);
  stayOn(fx.db, { note: fx.id, kept, seen }, { ...fx.who });
  assert.deepEqual([fx.show(kept).stays, fx.copies()], [true, 1]);
  fx.add([['Rope', '2']]);
  assert.equal(fx.show(kept).stays, false);
  assert.throws(() => freezePlace(fx.db, { note: fx.id, seen }, { ...fx.who }), { code: 'precondition' });
});

/** A table whose second column links to the rows of another one. */
function linked(t) {
  const fx = frozen(t);
  fx.make(['Name'], [['Acme']]);
  const firms = fx.id;
  fx.make(['Item', 'Firm'], [['Tap', 'Acme']]);
  fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [{ what: 'kind', to: 'link', was: 'text', to_table: firms }] }); // prettier-ignore
  return { fx, firms, mine: fx.id };
}

test('a link says what its row was called then', (t) => {
  const { fx, firms, mine } = linked(t);
  const kept = fx.freeze();
  fx.id = firms;
  fx.set(1, 'c_1', 'Acme', 'Bolt');
  const then = fx.repo.readData(mine, { kept }, MAC);
  assert.equal(then.links[then.rows[0].c_2].name, 'Acme');
  assert.equal(then.columns[1].link.table, firms);
  assert.equal(showPlaces(fx.db, { places: [{ note: mine, kept }] }).places[0].is_newer, true);
  const [{ parts }] = changesSince(fx.db, { note: mine, kept }).changes;
  assert.deepEqual(parts.at(-1), { name: 'Firm: Tap', was: 'Acme', now: 'Bolt' });
});

test('emptying the Bin keeps what a frozen place shows, and nothing of a copy that no place shows', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  const plan = fx.place(kept);
  fx.add([['Secret', '7']]);
  const loose = fx.freeze();
  fx.remove([2, 4]);
  const gone = fx.send({ op: 'remove_column', table: fx.id, column: fx.col('c_2') });
  assert.equal(copiesOfBin(fx.db), 2, 'one that was just made stays too');
  fx.wait();
  assert.equal(copiesOfBin(fx.db), 1);
  fx.empty();
  assert.deepEqual(fx.rowsThen(kept).map(([, name, cost]) => [name, cost]), [['Tap', '5'], ['Hose', '12'], ['Gate', '300']]); // prettier-ignore
  assert.deepEqual([fx.show(kept).state, fx.show(loose).state, fx.copies()], ['frozen', 'gone', 1]);
  assert.throws(() => fx.then(loose), { code: 'not_found' });
  assert.equal(fx.undo(gone.entry).status !== 'done', true);
  // The place goes too, and then so does its copy.
  fx.repo.softDeleteNode(plan, MAC);
  fx.wait();
  fx.empty();
  assert.deepEqual([fx.show(kept).state, fx.copies()], ['gone', 0]);
});

test('a table in the Bin takes its copies along, and they come back with it', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  fx.place(kept);
  fx.repo.softDeleteNode(fx.id, MAC);
  assert.equal(fx.show(kept).state, 'gone');
  assert.throws(() => fx.then(kept), { code: 'not_found' });
  putBackNode(fx.db, fx.id, MAC);
  assert.deepEqual([fx.show(kept).state, fx.rowsThen(kept).length], ['frozen', 3]);
  fx.repo.softDeleteNode(fx.id, MAC);
  fx.empty();
  assert.equal(fx.copies(), 0);
});

test('the history, Undo and the size of a table take no notice of copies', (t) => {
  const fx = frozen(t);
  const { entry } = fx.add([['Lamp', '9']]);
  const kept = fx.freeze();
  const size = fx.db.db.prepare('SELECT row_count, size_bytes FROM datasets').get();
  fx.undo(entry);
  assert.equal(fx.rows().length, 3);
  assert.equal(fx.rowsThen(kept).length, 4);
  assert.equal(size.row_count, 4);
});

test('a save and a load of everything bring the copies along', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  fx.remove([1]);
  const other = fx.open('other');
  t.after(() => other.close());
  const dir = path.join(fx.dir, 'bundle');
  exportCanonicalBundle(fx.db, dir);
  importCanonicalBundle(dir, other);
  const got = fx.show(kept, other);
  assert.deepEqual([got.state, got.is_newer], ['frozen', true]);
});

test('a link keeps its name in a copy when its row or its table is removed for good, and the user is told', (t) => {
  for (const isWhole of [false, true]) {
    const { fx, firms, mine } = linked(t);
    const kept = fx.freeze();
    fx.place(kept);
    assert.equal(copiesOfBin(fx.db), 0);
    fx.id = firms;
    if (isWhole) fx.repo.softDeleteNode(firms, MAC);
    else fx.remove([1]);
    assert.equal(copiesOfBin(fx.db), 1);
    fx.empty();
    assert.equal(copiesOfBin(fx.db), 0, 'what is gone for good is not in the Bin');
    const then = fx.repo.readData(mine, { kept }, MAC);
    assert.deepEqual(then.links[then.rows[0].c_2], { name: 'Acme' });
  }
});

test('another name of a linked row since the user looked has to be looked at too', (t) => {
  const { fx, firms, mine } = linked(t);
  const kept = fx.freeze();
  fx.set(1, 'c_1', 'Tap', 'Tap 2');
  const { seen } = fx.since(kept);
  fx.id = firms;
  fx.set(1, 'c_1', 'Acme', 'Bolt');
  assert.throws(() => stayOn(fx.db, { note: mine, kept, seen }, { ...fx.who }), { code: 'precondition' });
});

test('a new copy never gets the number of one that is still being cleared', (t) => {
  const fx = frozen(t);
  fx.freeze();
  // As it is when the time of a step ran out just after the last part.
  fx.db.writeImmediate((db) => {
    db.exec("DELETE FROM snapshots; DELETE FROM data_changes WHERE kind = 'checkpoint'");
    const jobs = JSON.stringify({ copies: [{ id: fx.id, number: -1 }] });
    db.prepare("INSERT INTO vault_meta (key, value) VALUES ('data_emptying', ?)").run(jobs);
  });
  const kept = fx.freeze();
  fx.place(kept);
  endEmptying(fx.db, { zoneDir: fx.dir, blobsDir: '/none' });
  assert.equal(fx.rowsThen(kept).length, 3);
  assert.equal(fx.db.writeImmediate((db) => clearCopy(db, { id: fx.id, number: -2 })).result, false, 'nothing is left');
});

test('emptying leaves a copy whose line is on its way, and one that a frozen note shows', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  fx.empty();
  const plan = fx.place(kept);
  assert.equal(fx.rowsThen(kept).length, 3);
  const outer = freezePlace(fx.db, { note: plan }, { ...fx.who }).kept;
  const words = `[Shown here: table](tk:note/${plan}?as=card&kept=${outer})`;
  fx.repo.createNode({ role: 'element', kind: 'note', title: 'Report', topic: 'garden', content_json: { note: words } }, MAC); // prettier-ignore
  fx.repo.updateNode(plan, fx.repo.getNode(plan).rev, { content_json: { note: 'Nothing' } }, MAC);
  fx.wait();
  fx.empty();
  assert.equal(fx.rowsThen(kept).length, 3);
});

test('a copy that no place has shown for a day goes when the user looks in the Bin', (t) => {
  const fx = frozen(t);
  const [kept, loose] = [fx.freeze(), (fx.add([['Lamp', '9']]), fx.freeze())];
  fx.place(kept);
  dropOldCopies(fx.db);
  assert.equal(fx.rowsThen(loose).length, 4);
  fx.wait(25 * 60 * 60_000);
  dropOldCopies(fx.db);
  assert.deepEqual(jobsIn(fx.db.db).copies, [{ id: fx.id, number: -2 }]);
  assert.deepEqual([fx.show(kept).state, fx.show(loose).state], ['frozen', 'gone']);
});

test('a copy that was taken out comes back with Undo for a day, also after a look in the Bin', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  const plan = fx.place(kept);
  const age = (hours) => {
    const at = new Date(Date.now() - hours * 3_600_000).toISOString();
    for (const table of ['snapshots', 'revisions']) fx.db.db.prepare(`UPDATE ${table} SET recorded_at = ?`).run(at);
  };
  const look = () => {
    dropOldCopies(fx.db);
    endEmptying(fx.db, { zoneDir: fx.dir, blobsDir: '/none' });
  };
  age(72);
  fx.repo.updateNode(plan, fx.repo.getNode(plan).rev, { content_json: { note: 'Nothing' } }, MAC);
  const seq = () => fx.db.db.prepare('SELECT total_changes()').pluck().get();
  const before = seq();
  look();
  assert.equal(seq(), before, 'nothing is written when nothing goes');
  fx.empty();
  assert.equal(fx.rowsThen(kept).length, 3, 'and after an emptying just then');
  age(25);
  look();
  assert.equal(fx.show(kept).state, 'gone');
});

test('a setting that Undo puts back is nothing newer', (t) => {
  const fx = frozen(t);
  const change = (...changes) => fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes });
  change({ what: 'currency', to: 'AUD' }, { what: 'kind', to: 'money', was: 'text' });
  const kept = fx.freeze();
  const write = (flip) => {
    const all = JSON.parse(fx.db.db.prepare('SELECT columns_json FROM datasets').pluck().get());
    for (const one of all) one.settings = Object.fromEntries(flip(Object.entries({ ...one.settings })));
    fx.db.db.prepare('UPDATE datasets SET columns_json = ?').run(JSON.stringify(all));
  };
  write((list) => list.reverse());
  assert.equal(fx.show(kept).is_newer, false);
});

test('the user is told of copies that go with a table, and a damaged copy stops nothing', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  fx.place(kept);
  assert.equal(copiesLost(fx.db.db), 0);
  for (const z of ['AAAA', 'eJyrVgIAANUAkg==', '']) {
    fx.db.db.prepare("UPDATE data_changes SET changes_json = ? WHERE kind = 'checkpoint' AND part = 1").run(JSON.stringify([{ t: 'copy', z }])); // prettier-ignore
    assert.equal(copiesOfBin(fx.db), 0);
    assert.throws(() => fx.then(kept), { code: 'not_found' });
  }
  fx.repo.softDeleteNode(fx.id, MAC);
  assert.equal(copiesLost(fx.db.db), 1);
});

test('what changed names the kind of a column, counts a move, and has the time of the last change', (t) => {
  const fx = frozen(t);
  const kept = fx.freeze();
  fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [{ what: 'kind', to: 'number', was: 'text' }] }); // prettier-ignore
  fx.add([['Lamp', '9']]);
  assert.deepEqual(fx.said(kept), [['Kind of Cost', 'Text', 'Number'], ['Rows added', '', '1']]); // prettier-ignore
  const before = fx.since(kept).changes[0].at;
  fx.repo.updateNode(fx.id, fx.repo.getNode(fx.id).rev, { title: 'Costs' }, MAC);
  fx.db.db.prepare("UPDATE revisions SET recorded_at = '2020-01-01T00:00:00.000Z' WHERE table_name = 'nodes'").run();
  assert.equal(fx.since(kept).changes[0].at, before);
});

test('a frozen place keeps how the table was sorted and filtered', (t) => {
  const fx = frozen(t);
  const deltas_json = { v: 1, sort: [{ field: 'c_1', down: true }] };
  fx.repo.createViewOverride({ target_container_id: fx.id, owner_id: 'app:options', deltas_json }, MAC);
  const kept = fx.freeze();
  assert.deepEqual(fx.then(kept).options.sort, [{ field: 'c_1', down: true }]);
  assert.equal(fx.read().options, undefined);
});
