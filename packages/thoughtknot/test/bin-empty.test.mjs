// Requirements: storage_contract
// Emptying the bin (#3359): what is removed is gone from every table and file, and nothing else is touched.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { foldersWithBackups } from '../src/backup-folders.mjs';
import { emptyBin, frozenCopiesOfBin } from '../src/core-repo-bin-empty.mjs';
import { listBin, listNotInAnyNote } from '../src/core-repo-bin-lists.mjs';
import { applyBackupImport } from '../src/backup-import.mjs';
import { WITHOUT_BIN } from '../src/core-repo-bin-log.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { freezeContainerSnapshot } from '../src/core-repo-snapshots.mjs';
import { listTimelineTracks } from '../src/core-repo-timelines.mjs';
import { ResearchBlobStore } from '../src/blob-store.mjs';
import { logRevision } from '../src/core-revisions.mjs';
import { captureReference } from '../src/references.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { writingAs } from '../src/who-writes.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { listStoredFiles, readStoredFile, storeAssetFile } from '../src/stored-files.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
/** A word that is only ever in what gets deleted. */
const WORD = 'zucchini';

function start(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-empty-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: root, keyHex: 'c3'.repeat(32) });
  const store = new SqliteVaultStore(root, { coordinator, autoLockMs: 0 });
  t.after(() => {
    store.close?.();
    coordinator.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { researchDb: db, researchRepo: repo } = coordinator;
  const dirs = { zoneDir: path.join(root, 'research'), blobsDir: path.join(root, 'blobs', 'research') };
  const note = (id, more = {}) =>
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', ...more });
  const place = (parent_id, child_id) => repo.createPlacement({ id: `${parent_id}>${child_id}`, parent_id, child_id });
  const file = (words) => {
    const buf = Buffer.from(words);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return storeAssetFile(store, 'research', { sha256, filename: 'a.png', ext: '.png', kind: 'image', buf }).rel;
  };
  const isKept = (rel) => Boolean(readStoredFile(store, 'research', rel));
  const empty = (asAt = listBin(db).as_at) => emptyBin(db, { asAt, ...dirs });
  /** Every row of every table, the search index included, as text. */
  const everything = () => {
    const tables = db.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
    return tables.map((name) => `${name} ${JSON.stringify(db.db.prepare(`SELECT * FROM "${name}"`).all())}`).join('\n');
  };
  const loose = () => listNotInAnyNote(db).items.map((n) => n.id);
  return { root, db, repo, store, dirs, note, place, file, isKept, empty, everything, loose };
}

test('an item with everything on it leaves no trace of its words, and its contents are kept', (t) => {
  const fx = start(t);
  const { db, repo, note, place } = fx;
  const rel = fx.file(`photo of a ${WORD}`);
  note('plan');
  note('beds', { title: WORD, content_json: { text: WORD }, representations: { original: rel } });
  note('gate');
  place('plan', 'beds');
  place('beds', 'gate');
  repo.updateNode('beds', 1, { title: `${WORD} beds` });
  db.db.prepare("INSERT INTO node_tags (node_id, tag, created_at) VALUES ('beds', ?, '2026-01-01')").run(WORD);
  repo.createEdge({ from_id: 'beds', to_id: 'plan', kind: 'related', properties_json: { why: WORD } });
  const locator_json = { start_line: 1, end_line: 2 };
  repo.createSpan({ span_id: 's1', node_id: 'beds', span_type: 'text_block_range', locator_json, source_file: rel });
  repo.createNode({ id: 'ring', role: 'element', kind: 'ink', title: WORD, topic: 'garden' });
  repo.createEdge({ from_id: 'ring', to_id: 'beds', kind: 'annotates', anchor_space: 'element' });
  const box = { min_x: 0, min_y: 0, max_x: 1, max_y: 1, path_json: [[0, 0]] };
  repo.createInkStrokes([{ stroke_id: `k-${WORD}`, ink_node_id: 'ring', seq: 1, ...box }]);
  repo.createTimelineTrack({ id: 'walk', container_id: 'beds', name: WORD });
  repo.createTimelineCue({
    track_id: 'walk',
    target_node_id: 'gate',
    props_json: { fx: { v: 1, id: 'fx', name: WORD } },
  });
  repo.createViewOverride({ target_container_id: 'beds', name: WORD, layout_mode: 'grid', persistence: 'saved' });
  repo.createSnapshot({ rootNodeId: 'beds', payload: { title: WORD, representations: { original: rel } } });
  const journal = { collection: 'note', recordId: 'beds', before: { title: WORD } };
  repo.createNode({ id: 'v1', role: 'element', kind: 'journal', title: WORD, topic: 'garden', content_json: journal });
  const blob = new ResearchBlobStore(path.dirname(fx.dirs.blobsDir)).put(Buffer.from(WORD), { ext: 'png' });
  repo.registerBlob(blob);
  repo.attachBlobToNode('beds', blob.blobId);
  const blobFile = path.join(path.dirname(fx.dirs.blobsDir), blob.relPath);

  repo.softDeleteNode('beds');
  assert.ok(fx.isKept(rel) && fs.existsSync(blobFile), 'in the bin, its files are kept');
  assert.deepEqual(fx.empty(), { removed: 1, kept: 0, media_kept: 0, files_left: 0 });
  assert.doesNotMatch(fx.everything(), new RegExp(WORD));
  assert.deepEqual([fx.isKept(rel), fs.existsSync(blobFile)], [false, false]);
  assert.equal(listBin(db).count, 0);
  assert.ok(repo.getNode('gate') && repo.getNode('plan'));
  assert.deepEqual(db.db.pragma('foreign_key_check'), []);
  db.db.exec("INSERT INTO nodes_fts(nodes_fts, rank) VALUES ('integrity-check', 1)");
  assert.throws(() => putBackNode(db, 'beds'), /no longer in the bin/);
});

test('what was inside is still listed as in no note, until it is put somewhere or removed itself', (t) => {
  const fx = start(t);
  for (const id of ['beds', 'gate', 'rake', 'shed']) fx.note(id);
  fx.place('beds', 'gate');
  fx.place('beds', 'rake');
  fx.repo.softDeleteNode('rake');
  fx.repo.softDeleteNode('beds');
  assert.deepEqual(fx.loose(), ['gate']);
  const { as_at } = listBin(fx.db);
  putBackNode(fx.db, 'rake');
  assert.equal(fx.empty(as_at).removed, 1, 'an item that was put back is not removed');
  assert.deepEqual(fx.loose().toSorted(), ['gate', 'rake']);
  fx.place('shed', 'gate');
  fx.repo.softDeleteNode('rake');
  fx.empty();
  assert.deepEqual(fx.loose(), []);
  assert.doesNotMatch(fx.everything(), /"child_id\\?":\\?"rake/);
});

test('only what was in the list goes, so an item deleted since then stays', (t) => {
  const fx = start(t);
  for (const id of ['beds', 'gate']) fx.note(id);
  fx.repo.softDeleteNode('beds');
  const { as_at } = listBin(fx.db);
  fx.repo.softDeleteNode('gate', { actorKind: 'ai' });
  assert.equal(fx.empty(as_at).removed, 1);
  assert.deepEqual(
    listBin(fx.db).items.map((n) => n.id),
    ['gate'],
  );
  for (const bad of [undefined, null, '5', -1, 1.5]) {
    assert.throws(() => emptyBin(fx.db, { asAt: bad, ...fx.dirs }), /as_at is required/);
  }
  assert.throws(() => emptyBin(fx.db, { asAt: 99, ...fx.dirs }, { actorKind: 'ai' }), /ai|human|allowed/i);
  assert.equal(listBin(fx.db).count, 1);
});

test('a file stays while anything else uses it: a note, an item still in the bin, an older version or a frozen copy', (t) => {
  const fx = start(t);
  const uses = {
    note: (rel) => fx.note('n', { content_json: { picture: rel } }),
    version: (rel) =>
      fx.note('v', { kind: 'journal', content_json: { before: { representations: { original: rel } } } }),
    frozen: (rel) => {
      fx.note('f');
      const nodes = [{ content_json: JSON.stringify({ representations: { original: rel } }) }];
      fx.repo.createSnapshot({ rootNodeId: 'f', payload: { nodes } });
    },
    bin: () => {},
  };
  const files = Object.entries(uses).map(([name, use]) => {
    const rel = fx.file(name);
    fx.note(`beds-${name}`, { representations: { original: rel } });
    fx.repo.softDeleteNode(`beds-${name}`);
    use(rel);
    return rel;
  });
  const { as_at } = listBin(fx.db);
  fx.note('late', { representations: { original: files[3] } });
  fx.repo.softDeleteNode('late');
  fx.empty(as_at);
  assert.deepEqual(files.map(fx.isKept), [true, true, true, true]);
  fx.empty();
  assert.deepEqual(files.map(fx.isKept), [true, true, true, false]);
});

test('a file stays while only the version that the user stands behind has it, and goes with the note', (t) => {
  const fx = start(t);
  const rel = fx.file('rose');
  for (const id of ['roses', 'beds']) fx.note(id, { representations: { original: rel } });
  const { id, fingerprint } = withFingerprint(fx.repo.getNode('roses'));
  writingAs({ kind: 'owner' }, () => checkItems(fx.db, { noteId: 'roses', items: [{ id, fingerprint }] }));
  fx.repo.updateNode('roses', 2, { representations: {} });
  fx.repo.softDeleteNode('beds');
  fx.empty();
  assert.equal(fx.isKept(rel), true);
  fx.repo.softDeleteNode('roses');
  fx.empty();
  assert.equal(fx.isKept(rel), false);
});

test('media that a frozen copy may need stays and is said to, and goes once no frozen copy is left', (t) => {
  const fx = start(t);
  const blob = new ResearchBlobStore(path.dirname(fx.dirs.blobsDir)).put(Buffer.from('rose'), { ext: 'png' });
  const isThere = () => fs.existsSync(path.join(path.dirname(fx.dirs.blobsDir), blob.relPath));
  for (const id of ['beds', 'other']) fx.note(id);
  fx.repo.registerBlob(blob);
  fx.repo.attachBlobToNode('beds', blob.blobId);
  freezeContainerSnapshot(fx.db, { rootNodeId: 'beds' });
  freezeContainerSnapshot(fx.db, { rootNodeId: 'other' });
  fx.repo.softDeleteNode('beds');
  assert.deepEqual([fx.empty().media_kept, isThere()], [1, true]);
  assert.deepEqual([fx.empty().media_kept, isThere()], [0, true], 'it is only said once');
  fx.repo.softDeleteNode('other');
  assert.deepEqual([fx.empty().media_kept, isThere()], [0, false]);
});

test('what another program deletes while the list is being made is not removed with it', (t) => {
  const fx = start(t);
  for (const id of ['seen', 'late']) fx.note(id);
  fx.repo.softDeleteNode('seen');
  const prepare = fx.db.db.prepare.bind(fx.db.db);
  const mock = t.mock.method(fx.db.db, 'prepare', (sql) => {
    const query = prepare(sql);
    if (!sql.includes('WHERE deleted_at IS NOT NULL ORDER BY')) return query;
    return { all: () => (mock.mock.restore(), [query.all(), fx.repo.softDeleteNode('late')][0]) };
  });
  const { items, as_at } = listBin(fx.db);
  assert.deepEqual(
    items.map((n) => n.id),
    ['seen'],
  );
  assert.equal(fx.empty(as_at).removed, 1);
  assert.deepEqual(
    listBin(fx.db).items.map((n) => n.id),
    ['late'],
  );
});

test('another note keeps its timeline when the sound it played is removed', (t) => {
  const fx = start(t);
  for (const id of ['plan', 'gate']) fx.note(id);
  fx.repo.createNode({ id: 'song', role: 'element', kind: 'audio', title: 'Song', topic: 'garden' });
  fx.repo.createTimelineTrack({ id: 'tour', container_id: 'plan', name: 'Tour', audio_node_id: 'song' });
  fx.repo.createTimelineCue({ id: 'c1', track_id: 'tour', target_node_id: 'gate' });
  fx.repo.softDeleteNode('song');
  fx.empty();
  const log = fx.db.db.prepare(`SELECT count(*) AS n FROM revisions WHERE ${WITHOUT_BIN} AND tx_id LIKE 'empty/%'`);
  assert.equal(log.get().n, 0, 'an assistant can not see that the bin was emptied');
  const [tour] = listTimelineTracks(fx.db);
  assert.deepEqual([tour.id, tour.audio_node_id], ['tour', null]);
  assert.equal(fx.db.db.prepare('SELECT count(*) AS n FROM timeline_cues').get().n, 1);
});

test('an item stays while a place on show is held to a frozen copy of it', (t) => {
  const fx = start(t);
  for (const id of ['plan', 'beds', 'gate']) fx.note(id);
  const snap = fx.repo.createSnapshot({ rootNodeId: 'beds', payload: { title: 'Beds' } });
  fx.repo.createPlacement({ id: 'p', parent_id: 'plan', child_id: 'gate', frozen_snapshot_id: snap.id });
  fx.repo.softDeleteNode('beds');
  assert.deepEqual(fx.empty(), { removed: 0, kept: 1, media_kept: 0, files_left: 0 });
  fx.repo.softDeleteNode('gate');
  assert.deepEqual(fx.empty(), { removed: 2, kept: 0, media_kept: 0, files_left: 0 });
});

test('a failure half way changes nothing, and a file that could not be removed goes the next time', (t) => {
  const fx = start(t);
  const rel = fx.file('one');
  fx.note('beds', { representations: { original: rel } });
  fx.note('gate');
  for (const id of ['beds', 'gate']) fx.repo.softDeleteNode(id);
  fx.db.db.exec(
    "CREATE TEMP TRIGGER stop BEFORE DELETE ON nodes WHEN OLD.id = 'beds' BEGIN SELECT RAISE(ABORT, 'stop'); END",
  );
  const before = fx.everything();
  assert.throws(() => fx.empty(), /stop/);
  assert.equal(fx.everything(), before);
  assert.ok(fx.isKept(rel));
  fx.db.db.exec('DROP TRIGGER stop');

  t.mock.method(fs, 'rmSync', () => {
    throw new Error('busy');
  });
  assert.deepEqual(fx.empty(), { removed: 2, kept: 0, media_kept: 0, files_left: 1 });
  t.mock.restoreAll();
  assert.ok(fx.isKept(rel));
  assert.equal(fx.empty().files_left, 0);
  assert.equal(fx.isKept(rel), false);
});

test('a note deleted after the list was shown comes back whole, though something it shared was removed', (t) => {
  const fx = start(t);
  const { db, repo } = fx;
  for (const id of ['plan', 'a', 'b', 'song']) fx.note(id);
  repo.createTimelineTrack({ id: 'tour', container_id: 'plan', name: 'Tour', audio_node_id: 'song' });
  repo.createNode({ id: 'ring', role: 'element', kind: 'ink', title: 'ring', topic: 'garden' });
  for (const id of ['a', 'b'])
    repo.createEdge({ from_id: 'ring', to_id: id, kind: 'annotates', anchor_space: 'element' });
  for (const id of ['song', 'b', 'a']) repo.softDeleteNode(id);
  putBackNode(db, 'b');
  const { as_at } = listBin(db);
  for (const id of ['plan', 'b']) repo.softDeleteNode(id);
  assert.equal(fx.empty(as_at).removed, 2);
  assert.equal(putBackNode(db, 'plan').restored.timeline_tracks, 1);
  putBackNode(db, 'b');
  assert.ok(repo.getNode('ring'));
});

test('an older file of the item goes too, and one that another note had before stays', (t) => {
  const fx = start(t);
  const [older, shared] = [fx.file('older'), fx.file('shared')];
  fx.note('beds', { representations: { original: older } });
  fx.repo.updateNode('beds', 1, { representations: { original: shared } });
  fx.note('gate', { representations: { original: shared } });
  fx.repo.updateNode('gate', 1, { representations: {} });
  fx.repo.softDeleteNode('beds');
  fx.empty();
  assert.deepEqual([fx.isKept(older), fx.isKept(shared)], [false, true]);
});

test('frozen copies of other notes that hold a deleted item are counted, so the message can say so', (t) => {
  const fx = start(t);
  for (const id of ['plan', 'beds']) fx.note(id);
  fx.place('plan', 'beds');
  assert.equal(frozenCopiesOfBin(fx.db.db), 0);
  freezeContainerSnapshot(fx.db, { rootNodeId: 'plan' });
  fx.repo.softDeleteNode('beds');
  assert.equal(frozenCopiesOfBin(fx.db.db), 1);
});

test('what an old import kept of a removed item goes, and the rest stays', (t) => {
  const fx = start(t);
  fx.note('beds');
  const row = (recordId) => ({ collection: 'note', recordId, before: { id: recordId, name: WORD } });
  const put = fx.db.db.prepare("INSERT INTO vault_meta (key, value) VALUES ('backup_history_versions', ?)");
  put.run(JSON.stringify([row('beds'), row('other')]));
  fx.repo.softDeleteNode('beds');
  fx.empty();
  const left = fx.db.db.prepare("SELECT value FROM vault_meta WHERE key = 'backup_history_versions'").get().value;
  assert.deepEqual(JSON.parse(left), [row('other')]);
});

test('a job that reads a removed mail again writes no file of it', (t) => {
  const fx = start(t);
  const capture = (source) =>
    captureReference(fx.store, { topic: 'garden', filename: 'a.txt', bodyText: `Mail about ${WORD}`, source });
  const files = () => listStoredFiles(fx.dirs.zoneDir);
  const { record } = capture('fastmail_intake');
  assert.ok(files().length > 0);
  fx.store.delete('research', 'sources', record.id);
  const inBin = files();
  assert.deepEqual([capture('fastmail_intake').status, files()], ['duplicate', inBin]);
  fx.empty();
  assert.deepEqual(files(), []);
  assert.deepEqual([capture('fastmail_intake').status, files()], ['duplicate', []]);
  assert.equal(capture('http_reference_capture').status, 'captured');
});

test('a file that is added again while the bin is emptied from another window is still there after', (t) => {
  const fx = start(t);
  const add = () =>
    captureReference(fx.store, { topic: 'garden', filename: 'a.txt', bodyText: 'Soil', source: 'reference_capture' });
  const { record } = add();
  fx.store.delete('research', 'sources', record.id);
  fx.empty();
  const save = fx.store.save.bind(fx.store);
  t.mock.method(fx.store, 'save', (request) => {
    if (request.collection === 'sources') fs.rmSync(path.join(fx.dirs.zoneDir, 'notes'), { recursive: true });
    return save(request);
  });
  assert.ok(fx.isKept(add().record.representations.original));
});

test('many items go in one quick step, and nothing made to find them is left behind', (t) => {
  const fx = start(t);
  fx.note('plan');
  for (let i = 0; i < 60; i += 1) {
    fx.note(`n${i}`);
    fx.place('plan', `n${i}`);
    fx.repo.softDeleteNode(`n${i}`);
  }
  const indexes = () => fx.db.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").pluck().all();
  const before = indexes();
  assert.equal(fx.empty().removed, 60);
  assert.deepEqual(indexes(), before);
});

test('a table of data goes with its item', (t) => {
  const fx = start(t);
  fx.note('sheet');
  fx.db.writeImmediate((db) => {
    db.exec(
      `CREATE TABLE ds_sheet (row_id INTEGER PRIMARY KEY, crop TEXT); INSERT INTO ds_sheet (crop) VALUES ('${WORD}')`,
    );
    db.prepare(
      "INSERT INTO datasets (dataset_id, table_name, columns_json, created_at) VALUES ('sheet', 'ds_sheet', '[]', '2026-01-01')",
    ).run();
    const log = { txId: 'x', recordRev: 1, recordId: 'sheet' };
    logRevision(db, { ...log, tableName: 'datasets', op: 'insert', diff: { table_name: 'ds_sheet', columns: [WORD] } });
    logRevision(db, { ...log, tableName: 'ds_sheet', op: 'batch', diff: { inserted_count: 1 } });
  });
  const seen = () =>
    fx.db.db.prepare(`SELECT count(*) AS n FROM revisions WHERE tx_id = 'x' AND ${WITHOUT_BIN}`).get().n;
  assert.equal(seen(), 0, 'an assistant can not read its headings');
  fx.repo.softDeleteNode('sheet');
  assert.equal(seen(), 0, 'nor while it is in the bin');
  fx.empty();
  assert.doesNotMatch(fx.everything(), new RegExp(`${WORD}|ds_sheet`));
});

test('a job that runs by itself does not bring back what was removed, and the user can make it again', (t) => {
  const { store, repo, empty } = start(t);
  const save = (source, rev = 1) =>
    store.save({
      zone: 'research',
      collection: 'sources',
      id: 'mail',
      record: { id: 'mail', name: 'Mail', topic: 'garden', rev },
      source,
    }).status;
  save('host');
  store.delete('research', 'sources', 'mail');
  empty();
  assert.equal(save('fastmail_intake'), 'left_out');
  assert.equal(repo.getNode('mail'), null);
  assert.equal(save('host'), 'saved');
  assert.equal(save('fastmail_intake', 2), 'saved');
});

test('a window that is behind does not bring a deleted note back over a newer change', (t) => {
  const { store, repo, db } = start(t);
  const save = (words, rev) =>
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'gate',
      record: { id: 'gate', name: 'Gate', topic: 'garden', note: words, rev },
      source: 'page',
    }).status;
  const words = () => store.get('research', 'items', 'gate')?.note;
  save('old', 1);
  save('newer', 2);
  store.delete('research', 'items', 'gate');
  assert.throws(() => save('old', 2), /newer copy of this/);
  assert.equal(words(), undefined);
  assert.equal(JSON.parse(repo.getNode('gate', { includeDeleted: true }).content_json).note, 'newer');
  // The older copy can also lack something that was added since.
  assert.throws(() => save(undefined, 1), /newer copy of this/);
  // The same words again, and an undo, which counts on from the last change, still bring it back.
  assert.equal(save('newer', 1), 'saved');
  assert.equal(words(), 'newer');
  store.delete('research', 'items', 'gate');
  // If the second half of the save fails, the first half is not kept.
  db.db.exec(`CREATE TRIGGER full BEFORE UPDATE OF content_json ON nodes WHEN NEW.content_json LIKE '%undone%'
    BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  assert.throws(() => save('undone', 3), /disk full/);
  assert.equal(listBin(db).count, 1);
  assert.equal(save('undo', 3), 'saved');
  assert.deepEqual([words(), listBin(db).count], ['undo', 0]);
});

test('a new name or words from another screen count as newer, although the record keeps its number', (t) => {
  const { store, repo } = start(t);
  const record = { id: 'gate', name: 'Gate', topic: 'garden', note: 'old', rev: 1 };
  const save = (more = {}) =>
    store.save({ zone: 'research', collection: 'items', id: 'gate', record: { ...record, ...more }, source: 'page' });
  const change = (patch) => repo.updateNode('gate', repo.getNode('gate').rev, patch);
  save();
  change({ title: 'Front gate' });
  const upToDate = store.get('research', 'items', 'gate');
  assert.equal(upToDate.name, 'Front gate');
  store.delete('research', 'items', 'gate');
  assert.equal(save({ ...upToDate, rev: 2 }).status, 'saved', 'an undo from a window that has the new name');
  assert.equal(repo.getNode('gate').title, 'Front gate');
  change({ title: 'Back gate' });
  store.delete('research', 'items', 'gate');
  for (const more of [{}, { rev: 3 }]) assert.throws(() => save(more), /newer copy of this/);
  assert.equal(
    store.save({ zone: 'research', collection: 'items', id: 'gate', record, source: 'restore' }).status,
    'saved',
  );
  change({ content_json: { ...JSON.parse(repo.getNode('gate').content_json), note: 'newer' } });
  store.delete('research', 'items', 'gate');
  assert.throws(() => save({ rev: 2 }), /newer copy of this/);
  assert.equal(save({ note: 'newer', rev: 2 }).status, 'saved', 'an undo of the deletion says the same');
});

test('a reference that was deleted can be captured again', (t) => {
  const { store } = start(t);
  const capture = () =>
    captureReference(store, {
      title: 'Leaflet',
      bodyText: 'Water weekly',
      topic: 'garden',
      zone: 'research',
      source: 'http_reference_capture',
    });
  capture();
  const [{ id }] = store.list('research', 'sources');
  store.save({
    zone: 'research',
    collection: 'sources',
    id,
    record: { ...store.get('research', 'sources', id), note: 'Read it', rev: 5 },
  });
  store.delete('research', 'sources', id);
  capture();
  assert.ok(store.get('research', 'sources', id));
});

test('an older version comes back from a backup, and the rest of the backup too', (t) => {
  const { store } = start(t);
  const record = { id: 'gate', name: 'Gate', topic: 'garden', note: 'old', rev: 1, properties: { b: 1, a: [2] } };
  const save = (more) =>
    store.save({ zone: 'research', collection: 'items', id: 'gate', record: { ...record, ...more } });
  save({});
  // The same words, with their parts in another order, are not an older version.
  store.delete('research', 'items', 'gate');
  save({ properties: { a: [2], b: 1 }, classification: { topics: ['garden'], status: 'active', goal_ids: [] } });
  save({ note: 'newer', rev: 2 });
  store.delete('research', 'items', 'gate');
  assert.throws(() => save({}), /newer copy of this/);
  const other = { id: 'shed', name: 'Shed', topic: 'garden', rev: 1 };
  const backup = { format: 'thoughtknot-backup', version: 1, items: [record, other] };
  assert.equal(applyBackupImport(store, backup, { zone: 'research' }).counts.added, 2);
  assert.equal(store.get('research', 'items', 'gate').note, 'old');
  assert.ok(store.get('research', 'items', 'shed'));
});

test('the message can name each folder that holds a copy', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const vault = path.join(home, '.thoughtknot', 'vault');
  fs.mkdirSync(vault, { recursive: true });
  const at = { home, temp: path.join(home, 'temp') };
  assert.deepEqual(foldersWithBackups(vault, at), []);
  for (const dir of [
    path.join(vault, 'backups', 'one'),
    path.join(home, '.thoughtknot', 'release-backups', 'release-1'),
    path.join(home, '.thoughtknot', 'practice', 'kept-1'),
  ])
    fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(vault, 'backups', 'one', 'backup-manifest.json'), '{}');
  fs.writeFileSync(path.join(vault, 'research.sqlite.pre-mig-v5.bak'), '');
  fs.mkdirSync(path.join(vault, '.legacy-rollback', 'one'), { recursive: true });
  assert.deepEqual(foldersWithBackups(vault, at), [
    '~/.thoughtknot/vault/backups',
    '~/.thoughtknot/vault',
    '~/.thoughtknot/vault/.legacy-rollback',
    '~/.thoughtknot/release-backups',
    '~/.thoughtknot/practice',
  ]);
  assert.equal(
    foldersWithBackups(vault, { home, temp: home }).length,
    3,
    'a throwaway vault has no copy from an update',
  );
});
