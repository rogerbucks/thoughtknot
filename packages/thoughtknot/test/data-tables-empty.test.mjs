// Emptying the Bin of single rows and columns, and of whole tables, of a data table (#3542).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { finishEmptying } from '../src/core-data-clean.mjs';
import { isEmptying, jobsIn, largeOf, markGoing } from '../src/core-data-empty.mjs';
import { emptyBin, endEmptying, goOnEmptying } from '../src/core-repo-bin-empty.mjs';
import { listBin } from '../src/core-repo-bin-lists.mjs';
import { showNode } from '../src/core-repo-bin.mjs';
import { runDualTierBackup } from '../src/backup-run.mjs';
import { dataTable } from '../src/core-data-store.mjs';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { guardChanges } from '../src/leave-out-views.mjs';
import { DATA_TABLES } from '../src/only-for-user.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { createVaultBackup } from '../src/vault-backup.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { MAC, start } from './data-tables-fixture.mjs';

const dirsOf = (fx) => ({ zoneDir: fx.dir, blobsDir: fx.dir });
const bin = (fx) => listBin(fx.db);
const empty = (fx, asAt = bin(fx).as_at) => emptyBin(fx.db, { asAt, ...dirsOf(fx) }, MAC);
/** Everything that says a value: the history, and the rows of the tables, also the hidden ones. */
const history = ({ db: { db } }) => {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'ds\\_%' ESCAPE '\\'");
  const rows = tables.pluck().all().flatMap((name) => db.prepare(`SELECT * FROM ${name}`).all()); // prettier-ignore
  return [...db.prepare('SELECT changes_json FROM data_changes').pluck().all(), JSON.stringify(rows)].join('\n');
};
const removeColumn = (fx, column) =>
  fx.send({ op: 'remove_column', table: fx.id, column: fx.col(column), as_at: fx.last() });
/** Marks as `emptyBin` does and stops there, as when the app is closed right after. */
const markOnly = (fx, whole = []) =>
  fx.db.writeImmediate(
    (db) =>
    markGoing(db, { asAt: fx.last(), whole }, { txId: 'empty/x', recordedAt: new Date().toISOString(), source: 'host', actorKind: 'human', actorId: 'mac' }), // prettier-ignore
  ).result;
test('the Bin lists the rows and the columns of a table, and Put back brings them', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1'], ['b', '2'], ['c', '3']]); // prettier-ignore
  const { entry } = fx.remove([1, 2]);
  removeColumn(fx, 'c_2');
  const [column, rows] = bin(fx).parts;
  assert.deepEqual([column.kind, column.name, column.title], ['column', 'Cost', 'Prices']);
  assert.deepEqual([rows.kind, rows.count, rows.table, rows.actor_id], ['rows', 2, fx.id, MAC.actorId]);
  assert.equal(rows.removed_at !== null, true);
  fx.one({ op: 'put_back_rows', table: fx.id, removed_by: rows.removed_by });
  fx.one({ op: 'put_back_column', table: fx.id, column: column.column });
  assert.deepEqual([bin(fx).parts, fx.rows().length, fx.names()], [[], 3, ['Item', 'Cost']]);
  assert.ok(entry);
});

test('emptying leaves no trace of the values and names, and the rest stays as it was', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['zebra', 'okapi'], ['kept', 'tapir']]); // prettier-ignore
  const edit = fx.set(1, 'c_1', 'zebra', 'gnu').entry;
  const both = fx.send({ op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows: [{ row: 1, set: ['ibex'], was: ['gnu'] }, { row: 2, set: ['stays'], was: ['kept'] }] }).entry; // prettier-ignore
  fx.send({ op: 'change_column', table: fx.id, column: fx.col('c_2'), changes: [{ what: 'name', to: 'Quagga', was: 'Cost' }] }); // prettier-ignore
  removeColumn(fx, 'c_2');
  fx.one({ op: 'put_back_column', table: fx.id, column: 'c_2' });
  const column = removeColumn(fx, 'c_2').entry;
  const rows = fx.remove([1]).entry;
  const out = empty(fx);
  assert.deepEqual([out.rows, out.columns, out.emptying], [1, 1, undefined]);
  assert.equal(fs.statSync(path.join(fx.dir, 'research.sqlite-wal')).size, 0, 'the journal is cleared');
  const registry = fx.db.db.prepare('SELECT columns_json, row_count, size_bytes FROM datasets').get();
  const words = /zebra|okapi|tapir|gnu|ibex|Quagga|Cost/;
  assert.doesNotMatch(history(fx) + registry.columns_json, words);
  assert.deepEqual([registry.row_count, registry.size_bytes], [1, 5]);
  assert.deepEqual([fx.rows(), bin(fx).parts], [[[2, 'stays']], []]);
  for (const step of [rows, column, edit]) assert.equal(fx.undo(step).status, 'stuck');
  const half = fx.undo(both);
  assert.deepEqual([half.status, half.left_out, fx.rows()], ['done', 1, [[2, 'kept']]]);
  assert.throws(() => fx.one({ op: 'put_back_column', table: fx.id, column: 'c_2' }), /removed for good/);
  assert.equal(fx.one({ op: 'add_column', table: fx.id, name: 'Cost' }).column, 'c_3', 'a number is used once');
});

test('what was removed after the user opened the Bin stays', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b'], ['c']]);
  fx.remove([1]);
  const back = fx.one({ op: 'put_back_rows', table: fx.id, rows: [1] }) && fx.last();
  const entry = fx.db.db.prepare('SELECT tx_id FROM revisions WHERE rev_id = ?').pluck().get(back);
  const seen = bin(fx).as_at;
  fx.undo(entry);
  assert.equal(fx.rows().length, 2);
  const out = empty(fx, seen);
  assert.deepEqual([out.rows, out.tables_kept], [undefined, 1]);
  assert.equal(bin(fx).parts.length, 1);
  assert.equal(empty(fx).rows, 1);
});

test('from the moment it is marked, nothing brings it back, and it is finished after a restart', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['zebra', '1'], ['b', '2']]); // prettier-ignore
  const gone = fx.remove([1]).entry;
  assert.deepEqual(markOnly(fx), { rows: 1, columns: 0, tables_kept: 0 });
  assert.equal(isEmptying(fx.db.db), true);
  assert.deepEqual([bin(fx).parts, bin(fx).emptying], [[], true]);
  assert.equal(fx.undo(gone).status, 'stuck');
  fx.one({ op: 'put_back_rows', table: fx.id, rows: [1] });
  assert.equal(fx.rows().length, 1);
  const again = fx.open();
  t.after(() => again.close());
  finishEmptying(again, () => assert.fail('no whole table goes'));
  assert.equal(isEmptying(fx.db.db), false);
  assert.doesNotMatch(history(fx), /zebra/);
});

test('a large table goes a little at a time, and is out of reach at once', (t) => {
  const fx = start(t);
  fx.make(['Item']);
  for (let i = 0; i < 3; i += 1) fx.add(Array.from({ length: 4000 }, (_, n) => [`zebra ${i} ${n}`]));
  fx.repo.softDeleteNode(fx.id);
  const last = "SELECT tx_id FROM revisions WHERE tx_id LIKE 'delete/%'";
  const step = fx.db.db.prepare(last).pluck().get();
  const asAt = bin(fx).as_at;
  assert.deepEqual(largeOf(fx.db.db, [fx.id]), [fx.id]);
  markOnly(fx, [fx.id]);
  assert.deepEqual([bin(fx).count, bin(fx).emptying], [0, true]);
  assert.throws(() => showNode(fx.db.db, fx.id, fx.repo._ctx(MAC)), { code: 'not_found' });
  assert.equal(fx.undo(step).status, 'stuck');
  assert.equal(empty(fx, asAt).removed, 0, 'it is not counted twice');
  endEmptying(fx.db, dirsOf(fx));
  const left = ['nodes', 'datasets', 'data_changes'].map((name) =>
    fx.db.db
      .prepare(`SELECT COUNT(*) FROM ${name} ${name === 'nodes' ? "WHERE kind = 'dataset'" : ''}`)
      .pluck()
      .get(),
  );
  assert.deepEqual(left, [0, 0, 0]);
  assert.equal(isEmptying(fx.db.db), false);
});

test('a backup and an export hold nothing of what was removed for good', async (t) => {
  for (const save of [
    (fx) => createVaultBackup({ vaultRoot: fx.dir, backupDir: path.join(fx.dir, 'backups'), studioDb: fx.db }),
    (fx) => exportCanonicalBundle(fx.db, path.join(fx.dir, 'out')),
  ]) {
    const fx = start(t);
    fx.make(['Item'], [['zebra'], ['b']]);
    fx.remove([1]);
    markOnly(fx);
    await save(fx);
    assert.equal(isEmptying(fx.db.db), false);
    assert.doesNotMatch(history(fx), /zebra/);
  }
});

test('the backup that runs by itself finishes it first', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['zebra'], ['b']]);
  fx.remove([1]);
  markOnly(fx);
  runDualTierBackup({ vaultRoot: fx.dir, backupDir: path.join(fx.dir, 'backups'), keyProvider: fx.keyProvider });
  assert.equal(isEmptying(fx.db.db), false);
  assert.doesNotMatch(history(fx), /zebra/);
});

test('rows of a table that was put back after the user opened the Bin stay', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']]);
  fx.remove([1]);
  fx.repo.softDeleteNode(fx.id);
  const seen = bin(fx);
  assert.deepEqual([seen.count, seen.parts], [1, []]);
  showNode(fx.db.db, fx.id, fx.repo._ctx(MAC));
  assert.deepEqual([empty(fx, seen.as_at).tables_kept, bin(fx).parts.length], [1, 1]);
});

test('a number that is too high takes nothing that is removed later', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']]);
  fx.remove([1]);
  const log = { txId: 'empty/x', recordedAt: new Date().toISOString(), source: 'host', actorKind: 'human', actorId: 'mac' }; // prettier-ignore
  fx.db.writeImmediate((db) => markGoing(db, { asAt: 1e9 }, log));
  fx.remove([2]);
  endEmptying(fx.db, dirsOf(fx));
  assert.equal(bin(fx).parts.length, 1);
});

test('a damaged table, or a false job from an import, holds up nothing else', (t) => {
  const fx = start(t);
  fx.make(['Item'], [['a'], ['b']]);
  const damaged = fx.id;
  fx.remove([1]);
  fx.make(['Item', 'Cost'], [['zebra', '1'], ['b', '2']]); // prettier-ignore
  fx.remove([1]);
  markOnly(fx);
  const broken = JSON.stringify([{ col: 'x y' }]);
  fx.db.db.prepare('UPDATE datasets SET columns_json = ? WHERE dataset_id = ?').run(broken, damaged);
  endEmptying(fx.db, dirsOf(fx));
  assert.equal(isEmptying(fx.db.db), false);
  assert.doesNotMatch(history(fx), /zebra/);
  assert.deepEqual([bin(fx).parts, fx.rows()], [[], [[2, 'b', '2']]]);
  const keep = fx.db.db.prepare("INSERT OR REPLACE INTO vault_meta (key, value) VALUES ('data_emptying', ?)");
  const job = { id: fx.id, up_to: 0, row: 0, at: null };
  for (const value of [
    'nonsense',
    '7',
    '{"tables":7}',
    JSON.stringify({ tables: [{ ...job, columns: ['c_1', 'c_9"'] }, { ...job, whole: true }, null] }),
  ]) {
    // prettier-ignore
    keep.run(value);
    endEmptying(fx.db, dirsOf(fx));
    assert.deepEqual([isEmptying(fx.db.db), fx.rows()], [false, [[2, 'b', '2']]], value);
  }
});

test('many small tables go in steps too, and long rows a few at a time', (t) => {
  const fx = start(t);
  const ids = Array.from({ length: 25 }, () => (fx.make(['Item'], [['a']]), fx.id));
  assert.equal(largeOf(fx.db.db, ids).length, 5);
  for (const id of ids) fx.repo.softDeleteNode(id);
  empty(fx);
  endEmptying(fx.db, dirsOf(fx));
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) FROM datasets').pluck().get(), 0);
  assert.equal(bin(fx).count, 0);
  fx.make(['Item'], Array.from({ length: 9 }, () => ['x'.repeat(10_000)])); // prettier-ignore
  fx.remove([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(empty(fx).rows, 8);
  endEmptying(fx.db, dirsOf(fx));
  assert.deepEqual(Object.values(fx.db.db.prepare('SELECT row_count, size_bytes FROM datasets').get()), [1, 10_000]);
});

test('Undo of a call that put a column back, changed and removed it leaves it as it was', (t) => {
  const fx = start(t);
  fx.make(['Item', 'Cost'], [['a', '1']]); // prettier-ignore
  removeColumn(fx, 'c_2');
  const before = fx.whole();
  const { entry } = fx.send([
    { op: 'put_back_column', table: fx.id, column: 'c_2' },
    { op: 'change_column', table: fx.id, column: 'c_2', changes: [{ what: 'name', to: 'Zoo', was: 'Cost' }] },
    { op: 'change_rows', table: fx.id, columns: [fx.col('c_2')], rows: [{ row: 1, set: ['9'], was: ['1'] }] },
    { op: 'remove_column', table: fx.id, column: 'c_2', as_at: fx.last() },
  ]);
  const done = fx.undo(entry);
  assert.deepEqual([done.status, done.left_out, fx.whole()], ['done', 0, before]);
  assert.equal(fx.one({ op: 'put_back_column', table: fx.id, column: 'c_2' }).name, 'Cost');
});

test('damaged history of one table holds up no backup and no other table', (t) => {
  const fx = start(t);
  const tables = [1, 2, 3].map(() => (fx.make(['Item'], [['zebra'], ['b']]), fx.remove([1]), fx.id));
  markOnly(fx);
  fx.db.db.prepare("UPDATE data_changes SET changes_json = '5' WHERE dataset_id = ?").run(tables[0]);
  fx.db.db.exec(`DROP TABLE ${dataTable(fx.db.db, tables[1]).table}`);
  runDualTierBackup({ vaultRoot: fx.dir, backupDir: path.join(fx.dir, 'backups'), keyProvider: fx.keyProvider });
  assert.equal(isEmptying(fx.db.db), false);
  assert.deepEqual(bin(fx).parts, []);
  const kept = fx.db.db.prepare('SELECT changes_json FROM data_changes WHERE dataset_id = ?').pluck();
  assert.doesNotMatch(kept.all(tables[2]).join(), /zebra/);
});

test('what an entry added in one part and changed in the next counts once', (t) => {
  const fx = start(t);
  fx.make(['Item']);
  const long = (n) => 'x'.repeat(9000) + n;
  const from = Array.from({ length: 120 }, (_, i) => i + 1);
  const { entry } = fx.send([
    { op: 'add_rows', table: fx.id, columns: [fx.col('c_1')], rows: from.map((n) => [`a${n}`]) },
    { op: 'change_rows', table: fx.id, columns: [fx.col('c_1')], rows: from.map((n) => ({ row: n, set: [long(n)], was: [`a${n}`] })) }, // prettier-ignore
  ]);
  fx.remove(from.slice(1));
  empty(fx);
  endEmptying(fx.db, dirsOf(fx));
  assert.equal(fx.undo(entry).left_out, 119);
});

/** A vault with values that are marked to go, as when the app was closed right after the Bin was emptied. */
function marked(t, count = 2) {
  const fx = start(t);
  fx.make(['Item'], Array.from({ length: count }, (_, i) => [`zebra ${i}`])); // prettier-ignore
  fx.remove(Array.from({ length: count - 1 }, (_, i) => i + 1));
  markOnly(fx);
  assert.match(history(fx), /zebra 0/);
  return fx;
}
const isCleared = (fx) => !isEmptying(fx.db.db) && !/zebra 0/.test(history(fx));
async function until(isSo) {
  const end = Date.now() + 10_000;
  while (!isSo() && Date.now() < end) await new Promise((done) => setTimeout(done, 10));
  assert.ok(isSo());
}
const open = (t, fx, ownerRole) => {
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: fx.dir, ownerRole, keyProvider: fx.keyProvider });
  t.after(() => coordinator.close());
  return coordinator;
};

test('a backup that an assistant asks for holds nothing of it either', async (t) => {
  const fx = marked(t);
  const coordinator = open(t, fx, 'cli');
  assert.equal(isCleared(fx), false, 'a command does not start on it');
  const handler = createStudioMcpHandler({ vaultRoot: fx.dir, coordinator, configPath: path.join(fx.dir, 'c.json') });
  t.after(() => handler.close());
  const params = { name: 'thoughtknot_backup_now', arguments: {} };
  const { result } = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
  assert.ok(!result.isError, JSON.stringify(result));
  assert.ok(isCleared(fx));
  const root = path.join(fx.dir, 'backups');
  const [name] = fs.readdirSync(root);
  const copy = openResearchDb({
    dbPath: path.join(root, name, 'research.sqlite'),
    keyProvider: fx.keyProvider,
    readonly: true,
  });
  t.after(() => copy.close());
  assert.doesNotMatch(history({ db: copy }), /zebra 0/);
  assert.equal(isEmptying(copy.db), false);
});

test('a connection that may not touch data tables sets none aside as damaged', (t) => {
  const fx = marked(t);
  const own = fx.db.openAnother({ readonly: false });
  t.after(() => own.close());
  guardChanges(own.db, [DATA_TABLES], fx.db);
  assert.throws(() => finishEmptying(own, () => {}), { code: 'not_found' });
  assert.deepEqual([jobsIn(fx.db.db).tables.length, jobsIn(fx.db.db).aside], [1, []]);
  endEmptying(own, dirsOf(fx));
  assert.ok(isCleared(fx));
});

for (const role of ['server', 'mcp'])
  test(`what is left of an emptying goes by itself when the ${role} starts again`, async (t) => {
    const fx = marked(t, 3000);
    open(t, fx, role);
    assert.equal(isEmptying(fx.db.db), true);
    await until(() => isCleared(fx));
    assert.equal(fx.rows().length, 1);
  });

test('it goes on after the call that asked for it has closed its connection', async (t) => {
  const fx = marked(t, 3000);
  const own = fx.db.openAnother({ readonly: true });
  goOnEmptying(own, dirsOf(fx));
  own.close();
  await until(() => isCleared(fx));
});

test('a journal that another program was reading is cleared later', (t) => {
  const fx = marked(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reader = fx.db.openAnother({ readonly: true });
  reader.db.exec('BEGIN');
  reader.db.prepare('SELECT COUNT(*) FROM nodes').get();
  const size = () => fs.statSync(path.join(fx.dir, 'research.sqlite-wal')).size;
  endEmptying(fx.db, dirsOf(fx));
  assert.ok(isCleared(fx) && size() > 0);
  goOnEmptying(fx.db, dirsOf(fx));
  t.mock.timers.tick(30);
  assert.ok(size() > 0);
  reader.db.exec('COMMIT');
  reader.close();
  t.mock.timers.tick(5000);
  assert.equal(size(), 0);
});
