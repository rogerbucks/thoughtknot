// proves: storage_contract
// Deleting and putting back: nothing is lost, everything returns as it was, and only the user sees the bin (#3359).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listBin, listNotInAnyNote } from '../src/core-repo-bin-lists.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import {
  listEdges,
  listInkStrokes,
  listPlacements,
  softDeletePlacement,
  updatePlacement,
} from '../src/core-repo-crud.mjs';
import { listViewOverrides } from '../src/user-views.mjs';
import { searchCoreNodes } from '../src/core-repo-search-groupings.mjs';
import { getSnapshot, listSnapshots } from '../src/core-repo-snapshots.mjs';
import { listAllTags } from '../src/core-repo-tags-focus.mjs';
import { listTimelineCues, listTimelineTracks } from '../src/core-repo-timelines.mjs';
import { CoreRepository } from '../src/core-repo.mjs';
import { sweepEphemeralSurfaces } from '../src/ephemeral-surfaces.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
import { handleCoreRoutes } from '../src/server-core-routes.mjs';
import { createStudioServer } from '../src/server.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const TABLES = [
  'nodes',
  'edges',
  'placements',
  'spans',
  'ink_strokes',
  'timeline_tracks',
  'timeline_cues',
  'view_overrides',
  'node_tags',
  'snapshots',
];

function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bin-'));
  const keyProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const db = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider });
  t.after(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const repo = new CoreRepository(db);
  const holder = (id, more = {}) =>
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', ...more });
  const plain = (id, more = {}) =>
    repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', ...more });
  const place = (parent_id, child_id, order_idx = 0) =>
    repo.createPlacement({ id: `${parent_id}>${child_id}`, parent_id, child_id, order_idx });
  const link = (from_id, to_id) => repo.createEdge({ id: `${from_id}-${to_id}`, from_id, to_id, kind: 'related' });
  const inside = (id) => listPlacements(db, { parentId: id }).map((p) => p.child_id);
  /** Every row that shows, without its version number and without ids that are made afresh. */
  const showing = () =>
    Object.fromEntries(
      TABLES.map((table) => {
        const rows = db.db.prepare(`SELECT * FROM ${table}`).all();
        return [table, rows.filter((r) => !r.deleted_at).map(({ rev: _rev, ...row }) => row)];
      }),
    );
  return { db, repo, holder, plain, place, link, inside, showing };
}

/** A note with one of everything on it, inside a plan. */
function full(fx) {
  const { db, repo, holder, plain, place, link } = fx;
  holder('plan');
  holder('jobs', { content_json: { note: 'Prune first.' } });
  for (const id of ['before', 'gate', 'seeds', 'after']) plain(id);
  place('plan', 'before', 1);
  place('plan', 'jobs', 2);
  place('plan', 'after', 3);
  place('jobs', 'gate', 1);
  place('jobs', 'seeds', 2);
  link('jobs', 'after');
  link('gate', 'jobs');
  db.writeImmediate((d) =>
    d.prepare("INSERT INTO node_tags (node_id, tag, created_at) VALUES ('jobs', 'spring', '2026-01-01')").run(),
  );
  repo.createSpan({
    span_id: 's1',
    node_id: 'jobs',
    span_type: 'text_block_range',
    locator_json: { start_line: 1, end_line: 2 },
  });
  plain('ring', { kind: 'ink' });
  repo.createEdge({ id: 'ring-on', from_id: 'ring', to_id: 'jobs', kind: 'annotates', anchor_space: 'element' });
  const box = { min_x: 0, min_y: 0, max_x: 1, max_y: 1 };
  repo.createInkStrokes([
    { stroke_id: 'k1', ink_node_id: 'ring', seq: 1, ...box, path_json: [[0, 0]] },
    { stroke_id: 'k2', ink_node_id: 'ring', seq: 2, ...box, path_json: [[1, 1]] },
  ]);
  repo.createTimelineTrack({ id: 'tl', container_id: 'jobs', name: 'Walk' });
  repo.createTimelineTrack({ id: 'tl-plan', container_id: 'plan', name: 'Tour' });
  const cue = (id, more) => repo.createTimelineCue({ id, track_id: 'tl-plan', at_ms: 1, ...more });
  cue('c-note', { target_node_id: 'jobs' });
  cue('c-mark', { target_node_id: 'jobs', target_span_id: 's1' });
  cue('c-stroke', { target_node_id: 'ring', target_stroke_id: 'k1' });
  cue('c-own', { track_id: 'tl', target_node_id: 'gate' });
  cue('c-stays', { target_node_id: 'after' });
  repo.createViewOverride({ id: 'vo', target_container_id: 'jobs', layout_mode: 'grid', persistence: 'saved' });
  repo.createSnapshot({ id: 'snap', rootNodeId: 'jobs', payload: { a: 1 } });
}

test('deleting hides every related row in every query', (t) => {
  const fx = start(t);
  const { db, repo } = fx;
  full(fx);
  repo.softDeleteNode('jobs');
  assert.equal(repo.getNode('jobs'), null);
  assert.equal(repo.getNode('ring'), null, 'a drawing on the note goes with it');
  assert.deepEqual(listEdges(db), []);
  assert.deepEqual(listPlacements(db, { childId: 'jobs' }), []);
  assert.deepEqual(listPlacements(db, { parentId: 'jobs' }), []);
  assert.deepEqual(listInkStrokes(db), []);
  assert.deepEqual(listViewOverrides(db), []);
  assert.deepEqual(listAllTags(db), []);
  assert.deepEqual(
    listTimelineTracks(db).map((r) => r.id),
    ['tl-plan'],
  );
  assert.deepEqual(
    listTimelineCues(db).map((r) => r.id),
    ['c-stays'],
  );
  assert.deepEqual([listSnapshots(db), getSnapshot(db, 'snap')], [[], null]);
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM spans WHERE deleted_at IS NULL').get().n, 0);
  const found = searchCoreNodes(db, { q: 'Prune' });
  assert.equal(JSON.stringify(found).includes('jobs'), false);
});

test('what was inside moves up to where the note was, and putting back returns every row as it was', (t) => {
  const fx = start(t);
  const { db, repo, inside, showing } = fx;
  full(fx);
  const before = showing();
  const out = repo.softDeleteNode('jobs');
  assert.deepEqual(inside('plan'), ['before', 'gate', 'seeds', 'after']);
  assert.equal(new Set(repo.listRevisions({ txId: out.entry }).map((r) => r.table_name)).size, 7);

  repo.compactRevisions({ olderThanIso: '2999-01-01T00:00:00.000Z' });
  const back = putBackNode(db, 'jobs');
  assert.deepEqual([back.complete, back.waiting, back.stayed], [true, 0, []]);
  assert.deepEqual(showing(), before);

  repo.softDeleteNode('jobs');
  putBackNode(db, 'jobs');
  assert.deepEqual(showing(), before, 'and again');
});

test('contents go to every note that held it, are never doubled, and come back', (t) => {
  const { db, repo, holder, plain, place, inside, showing } = start(t);
  for (const id of ['plan', 'shed', 'jobs']) holder(id);
  for (const id of ['gate', 'seeds']) plain(id);
  place('plan', 'jobs');
  place('shed', 'jobs');
  place('shed', 'gate', 5);
  place('jobs', 'gate', 1);
  place('jobs', 'seeds', 2);
  const before = showing();
  repo.softDeleteNode('jobs');
  assert.deepEqual(
    [inside('plan'), inside('shed')],
    [
      ['gate', 'seeds'],
      ['seeds', 'gate'],
    ],
  );
  putBackNode(db, 'jobs');
  assert.deepEqual(showing(), before);
});

test('with no note above, contents are listed as not in any note', (t) => {
  const { db, repo, holder, plain, place } = start(t);
  holder('jobs');
  plain('gate');
  plain('loose');
  place('jobs', 'gate');
  repo.softDeleteNode('jobs');
  const ids = () => listNotInAnyNote(db).items.map((n) => n.id);
  assert.deepEqual(ids(), ['gate'], 'a note made at the top level is not listed');
  putBackNode(db, 'jobs');
  assert.deepEqual(ids(), []);
  softDeletePlacement(db, 'jobs>gate');
  assert.deepEqual(ids(), ['gate'], 'taken out of its only note');
});

test('what the user moved by hand stays there', (t) => {
  const { db, repo, holder, plain, place, inside } = start(t);
  for (const id of ['plan', 'shed', 'jobs', 'lone']) holder(id);
  for (const id of ['gate', 'seeds', 'rake']) plain(id);
  place('plan', 'jobs');
  place('jobs', 'gate', 1);
  place('jobs', 'seeds', 2);
  place('lone', 'rake');
  repo.softDeleteNode('jobs');
  const [gate, seeds] = listPlacements(db, { parentId: 'plan' });
  softDeletePlacement(db, gate.id);
  place('shed', 'gate');
  updatePlacement(db, seeds.id, seeds.rev, { order_idx: 40 });
  assert.deepEqual(putBackNode(db, 'jobs').stayed, ['gate']);
  assert.deepEqual([inside('plan'), inside('jobs'), inside('shed')], [['jobs'], ['seeds'], ['gate']]);

  repo.softDeleteNode('lone');
  place('shed', 'rake', 9);
  assert.deepEqual(putBackNode(db, 'lone').stayed, ['rake']);
  assert.deepEqual([inside('lone'), inside('shed')], [[], ['gate', 'rake']]);

  repo.softDeleteNode('gate');
  putBackNode(db, 'gate');
  assert.deepEqual([inside('jobs'), inside('shed')], [['seeds'], ['gate', 'rake']], 'still where the user put it');
});

test('only the user moving an item keeps it where it is, not an assistant', (t) => {
  const { db, repo, holder, plain, place, inside } = start(t);
  for (const id of ['plan', 'shed', 'jobs', 'lone']) holder(id);
  for (const id of ['gate', 'rake']) plain(id);
  place('plan', 'jobs');
  place('jobs', 'gate');
  place('lone', 'rake');
  repo.softDeleteNode('lone');
  repo.createPlacement({ parent_id: 'shed', child_id: 'rake' }, { actorKind: 'ai', actorId: 'ai' });
  repo.softDeleteNode('jobs');
  softDeletePlacement(db, listPlacements(db, { parentId: 'plan' })[0].id, { actorKind: 'ai' });
  assert.deepEqual([putBackNode(db, 'lone').stayed, putBackNode(db, 'jobs').stayed], [[], []]);
  assert.deepEqual([inside('lone'), inside('shed'), inside('jobs')], [['rake'], ['rake'], ['gate']]);
});

test('a place that was moved to another note in one step counts as moved by hand', (t) => {
  const { db, repo, holder, plain, place, inside } = start(t);
  for (const id of ['plan', 'shed', 'jobs']) holder(id);
  plain('gate');
  place('plan', 'jobs');
  place('jobs', 'gate');
  repo.softDeleteNode('jobs');
  db.db.prepare("UPDATE placements SET parent_id = 'shed' WHERE child_id = 'gate' AND deleted_at IS NULL").run();
  assert.deepEqual(putBackNode(db, 'jobs').stayed, ['gate']);
  assert.deepEqual([inside('jobs'), inside('shed')], [[], ['gate']]);
});

test('what was inside a note does not join a saved set that the note was in', (t) => {
  const { db, repo, holder, plain, place, inside, showing } = start(t);
  holder('jobs');
  holder('set', { kind: 'grouping' });
  plain('gate');
  place('set', 'jobs');
  place('jobs', 'gate');
  const before = showing();
  repo.softDeleteNode('jobs');
  assert.deepEqual(inside('set'), []);
  assert.deepEqual(
    listNotInAnyNote(db).items.map((n) => n.id),
    ['gate'],
  );
  putBackNode(db, 'jobs');
  assert.deepEqual(showing(), before);
});

test('a link comes back only when both its ends are back, in either order', (t) => {
  for (const order of [
    ['a', 'b'],
    ['b', 'a'],
  ]) {
    const { db, repo, plain, link } = start(t);
    plain('a');
    plain('b');
    link('a', 'b');
    repo.softDeleteNode('a');
    repo.softDeleteNode('b');
    assert.equal(putBackNode(db, order[0]).waiting, 1);
    assert.equal(listEdges(db).length, 0);
    putBackNode(db, order[1]);
    assert.equal(listEdges(db).length, 1);
  }
});

test('notes deleted one inside the other come back in either order, with nothing doubled', (t) => {
  for (const deleted of [
    ['jobs', 'plan'],
    ['plan', 'jobs'],
  ]) {
    for (const back of [
      ['jobs', 'plan'],
      ['plan', 'jobs'],
    ]) {
      const { db, repo, holder, plain, place, showing } = start(t);
      for (const id of ['top', 'plan', 'jobs']) holder(id);
      plain('gate');
      place('top', 'plan');
      place('plan', 'jobs');
      place('jobs', 'gate');
      const before = showing();
      for (const id of deleted) repo.softDeleteNode(id);
      assert.deepEqual(
        showing().placements.map((p) => [p.parent_id, p.child_id]),
        [['top', 'gate']],
      );
      putBackNode(db, back[0]);
      const places = showing().placements.map((p) => `${p.parent_id}>${p.child_id}`);
      assert.equal(places.filter((p) => p.endsWith('>gate')).length, 1, `one gate after ${back[0]}: ${places}`);
      putBackNode(db, back[1]);
      assert.deepEqual(showing(), before, `deleted ${deleted}, put back ${back}`);
    }
  }
});

test('putting back never makes a note hold itself, or shows an item twice', (t) => {
  const { db, repo, holder, place, inside } = start(t);
  for (const id of ['jobs', 'shed']) holder(id);
  place('jobs', 'shed');
  repo.softDeleteNode('shed');
  putBackNode(db, 'shed');
  assert.deepEqual(inside('jobs'), ['shed']);
  repo.softDeleteNode('jobs');
  const spare = holder('spare').id;
  place(spare, 'shed');
  assert.deepEqual(putBackNode(db, 'jobs').stayed, ['shed']);
  assert.deepEqual([inside('jobs'), inside(spare)], [[], ['shed']]);
});

test('a drawing that is also on another note stays', (t) => {
  const { repo, plain } = start(t);
  for (const id of ['a', 'b']) plain(id);
  plain('ring', { kind: 'ink' });
  for (const id of ['a', 'b'])
    repo.createEdge({ from_id: 'ring', to_id: id, kind: 'annotates', anchor_space: 'element' });
  repo.softDeleteNode('a');
  assert.ok(repo.getNode('ring'));
  repo.softDeleteNode('b');
  assert.equal(repo.getNode('ring'), null);
});

test('removing an item for good clears what the change log says about everything on it', (t) => {
  const { db, repo, holder, plain, place, link } = start(t);
  holder('plan');
  plain('gate');
  place('plan', 'gate');
  link('gate', 'plan');
  repo.createSpan({
    span_id: 's1',
    node_id: 'gate',
    span_type: 'text_block_range',
    source_file: 'secret-plan.txt',
    locator_json: { start_line: 1, end_line: 2 },
  });
  repo.softDeleteNode('gate');
  repo.purgeRecord({ tableName: 'nodes', recordId: 'gate' });
  const left = db.db.prepare("SELECT table_name, record_id, op FROM revisions WHERE record_id <> 'plan'").all();
  assert.deepEqual(left, [{ table_name: 'nodes', record_id: 'gate', op: 'purge' }]);
});

test('a failure half way changes nothing', (t) => {
  const fx = start(t);
  const { db, repo, showing } = fx;
  full(fx);
  const before = showing();
  const log = () => db.db.prepare('SELECT COUNT(*) AS n FROM revisions').get().n;
  const entries = log();
  db.db.exec(`CREATE TRIGGER stop_it BEFORE INSERT ON revisions WHEN NEW.table_name = 'view_overrides'
              BEGIN SELECT RAISE(ABORT, 'disk is full'); END`);
  assert.throws(() => repo.softDeleteNode('jobs'), /disk is full/);
  assert.deepEqual([showing(), log()], [before, entries]);
  db.db.exec('DROP TRIGGER stop_it');
  repo.softDeleteNode('jobs');
  const gone = showing();
  db.db.exec(`CREATE TRIGGER stop_it BEFORE INSERT ON revisions WHEN NEW.table_name = 'view_overrides'
              BEGIN SELECT RAISE(ABORT, 'disk is full'); END`);
  assert.throws(() => putBackNode(db, 'jobs'), /disk is full/);
  assert.deepEqual(showing(), gone);
});

test('the bin says what each item was in and held, and an older deletion brings back only the note', (t) => {
  const fx = start(t);
  const { db, repo, holder, plain, place, inside } = fx;
  full(fx);
  repo.softDeleteNode('jobs', { now: '2026-02-01T00:00:00.000Z' });
  const [jobs, ...rest] = listBin(db).items;
  assert.equal(rest.length, 0, 'its drawing is not listed apart from it');
  assert.deepEqual(
    [jobs.id, jobs.was_in, jobs.held, jobs.complete, jobs.deleted_by],
    ['jobs', [{ id: 'plan', title: 'plan', deleted: false }], 2, true, 'human'],
  );

  holder('old');
  plain('leaf');
  place('old', 'leaf');
  // What an older version did: the rows are hidden, and the log names only the note.
  db.writeImmediate((d) => {
    d.prepare("UPDATE nodes SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE id = 'old'").run();
    d.prepare("UPDATE placements SET deleted_at = '2026-01-01T00:00:00.000Z' WHERE parent_id = 'old'").run();
    d.prepare(
      `INSERT INTO revisions (tx_id, entry_kind, record_rev, table_name, record_id, op, diff_json, recorded_at, source, actor_kind, actor_id)
       VALUES ('x', 'diff', 2, 'nodes', 'old', 'delete', '[]', '2026-01-01T00:00:00.000Z', 'http', 'human', 'human')`,
    ).run();
  });
  assert.deepEqual(
    listBin(db).items.map((n) => [n.id, n.complete]),
    [
      ['jobs', true],
      ['old', false],
    ],
  );
  assert.equal(putBackNode(db, 'old').complete, false);
  assert.ok(repo.getNode('old'));
  assert.deepEqual(inside('old'), []);
  assert.throws(() => putBackNode(db, 'old'), /already back/);
  assert.throws(() => putBackNode(db, 'nothing'), /no longer in the bin/);
});

test('a temporary screen that ran out of time keeps its contents, and stays once it is put back', (t) => {
  const { db, repo, holder, plain, place, inside } = start(t);
  holder('plan');
  plain('gate');
  holder('temp', { persistence: 'ephemeral', bin_state: 'binned', expires_at: '2026-01-01T00:00:00.000Z' });
  repo.createPlacement({ parent_id: 'plan', child_id: 'temp' }, { actorKind: 'ai' });
  place('temp', 'gate');
  const sweep = () => sweepEphemeralSurfaces(db, { now: '2026-03-01T00:00:00.000Z' });
  sweep();
  assert.equal(repo.getNode('temp'), null);
  assert.deepEqual(inside('plan'), ['gate']);
  putBackNode(db, 'temp');
  assert.deepEqual([inside('plan'), inside('temp')], [['temp'], ['gate']]);
  sweep();
  assert.ok(repo.getNode('temp'));
});

test('a move is noticed after two deletions, and when it was made through the older store', (t) => {
  const { db, repo, holder, plain, place, inside } = start(t);
  for (const id of ['top', 'plan', 'jobs', 'shed']) holder(id);
  plain('gate');
  place('top', 'plan');
  place('plan', 'jobs');
  place('jobs', 'gate');
  repo.softDeleteNode('jobs');
  repo.softDeleteNode('plan');
  const [moved] = listPlacements(db, { parentId: 'top' });
  db.writeImmediate((d) => d.prepare("UPDATE placements SET deleted_at = '2026-01-01' WHERE id = ?").run(moved.id));
  place('shed', 'gate');
  putBackNode(db, 'jobs');
  putBackNode(db, 'plan');
  assert.deepEqual([inside('top'), inside('plan'), inside('jobs'), inside('shed')], [['plan'], ['jobs'], [], ['gate']]);
});

test('a drawing on two notes comes back with whichever returns first', (t) => {
  for (const first of ['a', 'b']) {
    const { db, repo, plain } = start(t);
    for (const id of ['a', 'b']) plain(id);
    plain('ring', { kind: 'ink' });
    for (const id of ['a', 'b']) {
      repo.createEdge({ id: `on-${id}`, from_id: 'ring', to_id: id, kind: 'annotates', anchor_space: 'element' });
    }
    repo.createInkStrokes([
      { ink_node_id: 'ring', seq: 1, min_x: 0, min_y: 0, max_x: 1, max_y: 1, path_json: [[0, 0]] },
    ]);
    repo.softDeleteNode('a');
    repo.softDeleteNode('b');
    putBackNode(db, first);
    assert.deepEqual([listEdges(db).map((e) => e.to_id), listInkStrokes(db).length], [[first], 1]);
    putBackNode(db, first === 'a' ? 'b' : 'a');
    assert.equal(listEdges(db).length, 2);
  }
});

test('moved-up places keep their owner and settings, so a tool that tidies its own leaves them alone', (t) => {
  const { db, repo, holder, plain, place } = start(t);
  for (const id of ['plan', 'jobs']) holder(id);
  plain('gate');
  place('plan', 'jobs');
  repo.createPlacement({ parent_id: 'jobs', child_id: 'gate', col_span: 2, properties_json: { pinned: true } });
  repo.softDeleteNode('jobs', { actorKind: 'ai' });
  const [moved] = listPlacements(db, { parentId: 'plan' });
  assert.deepEqual(
    [moved.child_id, moved.created_by_kind, moved.col_span, JSON.parse(moved.properties_json)],
    ['gate', 'human', 2, { pinned: true }],
  );
});

test('an item placed twice in a note comes back twice', (t) => {
  const { db, repo, holder, plain, place, inside, showing } = start(t);
  for (const id of ['plan', 'jobs']) holder(id);
  plain('gate');
  place('plan', 'jobs');
  place('jobs', 'gate');
  repo.createPlacement({ parent_id: 'jobs', child_id: 'gate', order_idx: 3 });
  const before = showing();
  repo.softDeleteNode('jobs');
  assert.deepEqual(inside('plan'), ['gate']);
  putBackNode(db, 'jobs');
  assert.deepEqual(showing(), before);
});

test('saving an item that is in the bin: the user gets it back whole, an assistant is refused', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-bin-store-'));
  const srv = createStudioServer({
    vaultRoot: path.join(dir, 'vault'),
    configDir: path.join(dir, 'config'),
    accessSecret: 'made-up-test-secret-0123456789',
    researchKeyHex: crypto.randomBytes(32).toString('hex'),
    dbPollMs: 0,
  });
  t.after(() => {
    srv.store.close?.();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { store } = srv;
  const { researchDb: db } = store.coordinator;
  const save = (collection, id, record, source) =>
    store.save({ zone: 'research', collection, id, record: { id, topic: 'garden', ...record }, source });
  save('topics', 'garden', { name: 'Garden' }, 'page');
  for (const id of ['rose', 'fern']) save('items', id, { title: id, kind: 'note' }, 'page');
  save('relations', 'r1', { from: 'items/rose', to: 'items/fern', kind: 'relates_to' }, 'page');
  store.delete('research', 'items', 'rose');
  assert.equal(listEdges(db).length, 0);
  assert.throws(() => save('items', 'rose', { title: 'Mine now', kind: 'note' }, 'ai'), /Use another one/);
  assert.throws(() => save('relations', 'r1', { from: 'items/rose', to: 'items/fern' }, 'ai'));
  assert.equal(listEdges(db).length, 0);
  assert.equal(listBin(db).count, 1);
  save('items', 'rose', { title: 'Rose again', kind: 'note' }, 'page');
  assert.deepEqual([listBin(db).count, listEdges(db).length], [0, 1]);
  store.delete('research', 'relations', 'r1');
  const log = db.db.prepare("SELECT op FROM revisions WHERE table_name = 'edges' ORDER BY rev_id DESC LIMIT 1").get();
  assert.equal(log.op, 'delete');
});

test('an assistant reads nothing about a data table in the change log, and the user does', async (t) => {
  const { db, repo } = start(t);
  const make = { op: 'create_table', as: 'prices', title: 'Prices', columns: [{ as: 'c', name: 'Secret column' }] };
  const fill = { op: 'add_rows', table: '$prices', columns: ['$c'], rows: [['12.50']] };
  const sheet = repo.changeData(
    { request_id: 'secret-table', requests: [make, fill] },
    { actorKind: 'human', actorId: 'test' },
  ).answers[0].table;
  const mine = repo.listRevisions({ recordId: sheet }).map((r) => r.table_name);
  assert.deepEqual(mine, ['nodes', 'datasets']);
  const ctx = { coordinator: { researchDb: db, researchRepo: repo } };
  for (const filter of ['limit=2000', `record_id=${sheet}`, 'table_name=datasets', 'table_name=data_changes']) {
    const answer = await dispatchMcpCoreRequest(1, { path: `/revisions?${filter}`, method: 'GET' }, ctx);
    const { ok, data } = answer.result.structuredContent;
    assert.equal(ok, true, filter);
    const seen = data.revisions.filter((r) => r.table_name !== 'nodes');
    assert.deepEqual([seen, /Secret column/.test(JSON.stringify(answer))], [[], false], filter);
  }
});

test('an assistant never learns what the bin holds, and cannot put anything back', async (t) => {
  const fx = start(t);
  const { db, repo } = fx;
  full(fx);
  const ctx = { coordinator: { researchDb: db, researchRepo: repo } };
  const ask = async (p, method = 'GET', body = undefined) =>
    (await dispatchMcpCoreRequest(1, { path: p, method, body }, ctx)).result.structuredContent;
  const { entry } = repo.softDeleteNode('jobs');
  for (const [p, method] of [
    ['/bin', 'GET'],
    ['/bin/not-in-any-note', 'GET'],
    ['/BIN', 'GET'],
    ['/%62in', 'GET'],
    ['/bin/put-back', 'POST'],
  ]) {
    assert.equal((await ask(p, method, method === 'POST' ? { id: 'jobs' } : undefined)).ok, false, p);
  }
  assert.throws(() => putBackNode(db, 'jobs', { actorKind: 'ai' }), /human/);
  assert.equal((await ask('/nodes/jobs?include_deleted=true')).ok, false);

  const traces = async () => {
    const seen = JSON.stringify([
      await ask('/revisions?limit=2000'),
      await ask('/revisions?table_name=nodes&record_id=jobs'),
      await ask(`/revisions?tx_id=${encodeURIComponent(entry)}`),
      await ask('/snapshots'),
      await ask('/timeline-cues'),
    ]);
    return seen.match(/"delete"|delete\/|putback\/|deleted_at|Prune first/g) || [];
  };
  assert.deepEqual(await traces(), []);
  assert.equal((await ask('/revisions?limit=5')).data.count, 5, 'no gap that would give a count');
  const strokes = [{ ink_node_id: 'ring', seq: 9, min_x: 0, min_y: 0, max_x: 1, max_y: 1, path_json: [[0, 0]] }];
  const gone = await ask('/ink-strokes', 'POST', { strokes });
  const unknown = await ask('/ink-strokes', 'POST', { strokes: [{ ...strokes[0], ink_node_id: 'never' }] });
  assert.deepEqual([gone.ok, gone.status], [false, unknown.status]);
  putBackNode(db, 'jobs');
  assert.deepEqual([...new Set(await traces())], ['Prune first'], 'its words show again, and nothing of where it was');
  assert.equal((await ask('/nodes/jobs')).ok, true);
});

test('the user reaches the bin over HTTP', async (t) => {
  const fx = start(t);
  full(fx);
  const coordinator = { researchDb: fx.db, researchRepo: fx.repo };
  const call = async (method, p, body) => {
    const { Readable } = await import('node:stream');
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method,
      headers: { 'content-type': 'application/json' },
    });
    const res = { writeHead: (code) => void (res.code = code), end: (text) => void (res.text = String(text)) };
    const url = new URL(`/api/core/research${p}`, 'http://localhost');
    await handleCoreRoutes({ req, res, method, pathname: url.pathname, url, coordinator });
    return JSON.parse(res.text);
  };
  await call('DELETE', '/nodes/jobs');
  assert.equal((await call('GET', '/bin')).count, 1);
  assert.equal((await call('POST', '/bin/put-back', { id: 'jobs' })).complete, true);
  assert.equal((await call('GET', '/bin')).count, 0);
  assert.equal((await call('GET', '/bin/not-in-any-note')).count, 0);
  assert.ok((await call('GET', '/revisions?limit=2000')).revisions.some((r) => r.op === 'delete'));
  await call('DELETE', '/nodes/gate');
  const { as_at, backups } = await call('GET', '/bin');
  assert.deepEqual(backups, []);
  assert.deepEqual(await call('POST', '/bin/empty', { as_at }), { removed: 1, kept: 0, media_kept: 0, files_left: 0 });
  assert.equal((await call('GET', '/bin')).count, 0);
});

test('the version entry an assistant writes for a note it proposed is hidden with the note, whatever its kind', (t) => {
  const { db, repo, holder } = start(t);
  for (const kind of ['note', 'map', 'page']) {
    holder(kind, { kind });
    const summary = `Proposed container "${kind}"`;
    const content_json = { collection: 'containers', recordId: kind, summary };
    repo.createNode({ id: `v-${kind}`, role: 'element', kind: 'journal', topic: 'garden', content_json });
    repo.softDeleteNode(kind);
    assert.equal(repo.getNode(`v-${kind}`), null);
    putBackNode(db, kind);
    assert.ok(repo.getNode(`v-${kind}`));
  }
});
