// proves: security_contract
// Saved views, and what the user tries on one (#3851): how they are kept, and that no assistant learns of one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { windowPass } from '../src/app-window.mjs';
import { freezePlace } from '../src/baseline-places.mjs';
import { namedCopies } from '../src/core-data-copies-kept.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { softDeleteViewOverride, updateViewOverride } from '../src/core-repo-crud.mjs';
import { mergeFields } from '../src/core-repo-field-merge.mjs';
import { purgeUserViews } from '../src/core-repo-view-rules.mjs';
import { createField, deleteField } from '../src/core-repo-fields.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { closeEphemeralSurface, sweepEphemeralSurfaces } from '../src/ephemeral-surfaces.mjs';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { keepLastView, readLastViews } from '../src/last-views.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { collect } from '../src/space-copy-read.mjs';
import { listViewOverrides } from '../src/user-views.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const ME = { actorKind: 'human', actorId: 'human' };
const CORE = 'thoughtknot_core_request';
/** A route that refuses says so in its answer. */
const isRefused = (answer) => answer.isError || answer.structuredContent.status === 403;
const WORDS = /Zebra|Okapi|Tapir|user_views|left_out/;

function start(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-user-views-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  const configPath = path.join(dir, 'config', 'studio.json');
  const handler = createStudioMcpHandler({ vaultRoot: dir, coordinator, configPath });
  t.after(() => {
    handler.close();
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { researchDb: studioDb, researchRepo: repo } = coordinator;
  const note = (id, title, more) =>
    repo.createNode({ id, role: 'container', kind: 'note', title, topic: 'garden', ...more }, ME);
  note('jobs', 'Jobs');
  const make = (owner, deltas, more = {}, ctx = ME) =>
    repo.createViewOverride(
      { target_container_id: 'jobs', owner_id: owner, persistence: 'saved', deltas_json: deltas, ...more },
      ctx,
    );
  const live = (owner) =>
    studioDb.db.prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL').all(owner);
  const call = async (name, args, opts = {}) => {
    const params = { name, arguments: args };
    const { result } = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }, opts);
    return result;
  };
  const core = (at, { method = 'GET', body, ...opts } = {}) => call(CORE, { path: at, method, body }, opts);
  const pass = windowPass(path.dirname(configPath));
  const inWindow = (at, { method = 'GET', body, ...opts } = {}) =>
    call(CORE, { path: at, method, body, window_pass: pass }, opts);
  return { studioDb, repo, note, make, live, call, core, inWindow };
}

const filter = (value, field = 'name') => ({ any: false, rules: [{ id: 'rule-0', field, op: 'has', value }] });

/** A view, a draft of it and a name of the first tab, each with a word that is nowhere else. */
function withViews(fx) {
  const view = fx.make('app:view', { v: 1, filter: filter('Okapi') }, { name: 'Zebra' });
  const draft = fx.make('app:draft', { v: 1, of: view.id, filter: filter('Tapir') });
  const first = fx.make('app:first', { v: 1 }, { name: 'Zebra first' });
  return { view, draft, first };
}

test('an assistant finds no view, draft or name of a tab, with nothing else left out', async (t) => {
  const fx = start(t);
  const { view, draft, first } = withViews(fx);
  softDeleteViewOverride(fx.studioDb, fx.make('app:view', { v: 1 }, { name: 'Zebra gone' }).id, ME);
  const ids = [view.id, draft.id, first.id];
  const places = ['/view-overrides', '/revisions?limit=500', '/nodes/jobs', '/nodes?limit=100', '/steps', '/history'];
  for (const owner of ['app:view', 'app:draft', 'app:first']) places.push(`/view-overrides?owner_id=${owner}`);
  // Several can be named in one call, and one that it may see takes no other along.
  places.push('/view-overrides?owner_id=app:options,app:draft,app:view,app:first');
  for (const at of places) {
    const text = JSON.stringify(await fx.core(at));
    assert.doesNotMatch(text, WORDS, at);
    for (const id of ids) assert.ok(!text.includes(id), at);
  }
  const { structuredContent: list } = await fx.core('/view-overrides?owner_id=app:view');
  assert.equal(list.data?.count ?? list.count, 0);
  assert.match(JSON.stringify(await fx.call('thoughtknot_search', { query: 'Zebra' })), /Found 0 /);
  assert.doesNotMatch(JSON.stringify(await fx.call('thoughtknot_core_query', { query: { limit: 200 } })), WORDS);
});

test('an assistant gets the same answer for a view as for a wrong id, and changes none', async (t) => {
  const fx = start(t);
  const { view, draft, first } = withViews(fx);
  const was = JSON.stringify(['app:view', 'app:draft', 'app:first'].map(fx.live));
  const same = async (method, at, body) => {
    const say = async (id) => JSON.stringify(await fx.core(at(id), { method, body: body(id) })).replaceAll(id, 'ID');
    const wrong = await say('vo-wrong');
    for (const { id } of [view, draft, first]) assert.equal(await say(id), wrong, `${method} ${at('ID')}`);
  };
  const one = (id) => `/view-overrides/${id}`;
  await same('PATCH', one, () => ({ expected_rev: 1, patch: { name: 'x' } }));
  await same('PATCH', one, () => ({ expected_rev: 7, patch: { name: 'x' } }));
  await same('DELETE', one, () => ({}));
  for (const owner of ['app:view', 'app:draft', 'app:first']) {
    const body = { target_container_id: 'jobs', owner_id: owner, deltas_json: { v: 1, of: 'first' } };
    const answer = await fx.core('/view-overrides', { method: 'POST', body });
    assert.ok(isRefused(answer), JSON.stringify(answer));
  }
  assert.equal(JSON.stringify(['app:view', 'app:draft', 'app:first'].map(fx.live)), was);
});

test('an assistant deletes a note with views as it deletes any other', async (t) => {
  const fx = start(t);
  fx.note('plain', 'Plain');
  const remove = async (id) => {
    const body = { expected_rev: fx.repo.getNode(id).rev };
    const answer = await fx.core(`/nodes/${id}`, { method: 'DELETE', body });
    return JSON.stringify(answer)
      .replaceAll(id, 'ID')
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'AT')
      .replace(/[0-9a-f-]{36}/g, 'TX');
  };
  const plain = await remove('plain');
  withViews(fx);
  assert.equal(await remove('jobs'), plain);
  assert.equal(fx.repo.getNode('jobs')?.deleted_at === null, false);
});

test("the app's window beside an assistant gets the views and never a draft", async (t) => {
  const fx = start(t);
  const { view } = withViews(fx);
  const views = JSON.stringify(await fx.inWindow('/view-overrides?owner_id=app:view'));
  assert.match(views, /Zebra/);
  for (const at of ['/view-overrides?owner_id=app:draft', '/revisions?limit=500'])
    assert.doesNotMatch(JSON.stringify(await fx.inWindow(at)), /Tapir/, at);
  const patch = { method: 'PATCH', body: { expected_rev: view.rev, patch: { name: 'x' } } };
  assert.ok(isRefused(await fx.inWindow(`/view-overrides/${view.id}`, patch)));
  assert.equal(fx.live('app:view')[0].name, 'Zebra');
});

test('a view that names something of a kind of work that is left out goes whole', async (t) => {
  const fx = start(t);
  fx.repo.createNode({ id: 'lease', role: 'element', kind: 'contracts', title: 'Quokka', topic: 'garden' }, ME);
  const fee = createField(fx.studioDb, { name: 'Fee', kind: 'number' }, {}).id;
  const key = fx.studioDb.db.prepare('SELECT storage_key FROM fields WHERE id = ?').pluck().get(fee);
  fx.studioDb.db
    .prepare("UPDATE nodes SET properties_json = json_set(properties_json, '$.' || ?, 5) WHERE id = 'lease'")
    .run(key);
  const names = {
    'By id': { tree: { under: { lease: 'x' } } },
    'By field': { sort: [{ field: fee, down: true }] },
    'By value': { filter: filter('the quokka bill') },
    'About Quokka': {},
    'All fine': { filter: filter('Okapi') },
  };
  const made = Object.entries(names).map(([name, deltas]) => fx.make('app:view', { v: 1, ...deltas }, { name }));
  for (const { id } of made) fx.make('app:pin', { v: 1, of: id, at: 1 });
  const text = JSON.stringify(await fx.inWindow('/view-overrides?owner_id=app:view', { leaveOut: ['finance'] }));
  const shown = Object.keys(names).filter((name) => text.includes(name));
  assert.deepEqual(shown, ['All fine']);
  // A pin would still say that there is such a view.
  const pins = JSON.stringify(await fx.inWindow('/view-overrides?owner_id=app:pin', { leaveOut: ['finance'] }));
  assert.deepEqual(
    made.filter(({ id }) => pins.includes(id)).map((view) => view.name),
    ['All fine'],
  );
  assert.match(JSON.stringify(await fx.inWindow('/view-overrides?owner_id=app:view')), /By value/);
});

test('a view has one draft, and two windows put theirs together', (t) => {
  const fx = start(t);
  const { id } = fx.make('app:view', { v: 1 }, { name: 'Zebra' });
  fx.make('app:draft', { v: 1, of: id, space: 2 });
  fx.make('app:draft', { v: 1, of: id, widths: { name: 200 } });
  fx.make('app:draft', { v: 1, of: 'first', space: 3 });
  const drafts = fx.live('app:draft').map((row) => JSON.parse(row.deltas_json));
  assert.deepEqual(
    drafts.find((one) => one.of === id),
    { v: 1, of: id, space: 2, widths: { name: 200 } },
  );
  assert.equal(drafts.length, 2);
  assert.throws(() => fx.make('app:draft', { v: 1, of: 'vo-wrong' }), { code: 'not_found' });
});

test('removing a view takes its draft along, and Undo brings back both', (t) => {
  const fx = start(t);
  const { view } = withViews(fx);
  softDeleteViewOverride(fx.studioDb, view.id, { ...ME, txId: 'away' });
  assert.deepEqual([fx.live('app:view').length, fx.live('app:draft').length], [0, 0]);
  assert.equal(undoStep(fx.studioDb, { step: 'away' }, ME).status, 'done');
  assert.deepEqual([fx.live('app:view').length, fx.live('app:draft').length], [1, 1]);
});

test('the history lists what was saved, and not what was tried', (t) => {
  const fx = start(t);
  withViews(fx);
  const said = (words) => listHistory(fx.studioDb, { words }).changes.length;
  assert.equal(said('Okapi'), 1);
  assert.equal(said('Tapir'), 0);
});

test('merging two fields goes for views and drafts too', (t) => {
  const fx = start(t);
  const [from, into] = ['Cost', 'Price'].map((name) => createField(fx.studioDb, { name, kind: 'number' }, {}).id);
  const { id } = fx.make('app:view', { v: 1, sort: [{ field: from }] }, { name: 'Zebra' });
  fx.make('app:draft', { v: 1, of: id, widths: { [from]: 90 } });
  mergeFields(fx.studioDb, into, { from }, ME);
  const text = [...fx.live('app:view'), ...fx.live('app:draft')].map((row) => row.deltas_json).join();
  assert.ok(text.includes(into) && !text.includes(from));
});

test('emptying the Bin takes the words of removed views, drafts and fields for good', (t) => {
  const fx = start(t);
  const field = createField(fx.studioDb, { name: 'Client', kind: 'text' }, {});
  const kept = fx.make('app:view', { v: 1, filter: filter('Okapi', field.id) }, { name: 'Stays' });
  updateViewOverride(
    fx.studioDb,
    kept.id,
    kept.rev,
    { deltas_json: { v: 1, filter: filter('Okapi 2', field.id) } },
    ME,
  );
  const gone = fx.make('app:view', { v: 1, filter: filter('Tapir') }, { name: 'Zebra' });
  fx.make('app:draft', { v: 1, of: gone.id, filter: filter('Tapir 2') });
  softDeleteViewOverride(fx.studioDb, gone.id, ME);
  deleteField(fx.studioDb, field.id, ME);
  const asAt = fx.studioDb.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-user-views-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  emptyBin(fx.studioDb, { asAt, zoneDir: dir, blobsDir: path.join(dir, 'blobs') }, ME);
  const all = fx.studioDb.db
    .prepare('SELECT name || deltas_json FROM view_overrides UNION ALL SELECT diff_json FROM revisions')
    .pluck()
    .all();
  assert.doesNotMatch(all.join(), WORDS);
  assert.equal(fx.live('app:view')[0].name, 'Stays');
});

test('the view that was open last is kept without a change, and only for the user', async (t) => {
  const fx = start(t);
  const { view } = withViews(fx);
  const count = () => fx.studioDb.db.prepare('SELECT COUNT(*) FROM revisions').pluck().get();
  const was = count();
  keepLastView(fx.studioDb.db, 'jobs', view.id);
  assert.deepEqual(readLastViews(fx.studioDb.db), { jobs: view.id });
  assert.equal(count(), was);
  // The route isn't there for an assistant.
  assert.equal((await fx.core('/last-views')).structuredContent.status, 404);
  assert.ok(isRefused(await fx.inWindow('/last-views')));
  keepLastView(fx.studioDb.db, 'jobs', null);
  assert.deepEqual(readLastViews(fx.studioDb.db), {});
});

test('one call can name several owners, and the first tab keeps the name that is sent after it was made', (t) => {
  const fx = start(t);
  fx.make('app:view', { v: 1, at: 1 }, { name: 'Zebra' });
  fx.make('app:first', { v: 1, icon: '🔨' });
  fx.make('app:first', { v: 1 }, { name: 'Invoices' });
  const [first, ...more] = fx.live('app:first');
  assert.deepEqual([first.name, JSON.parse(first.deltas_json).icon, more.length], ['Invoices', '🔨', 0]);
  const named = listViewOverrides(fx.studioDb, { ownerId: 'app:view,app:first' }).map((row) => row.owner_id);
  assert.deepEqual(named.sort(), ['app:first', 'app:view']);
});

test('the views of a note that stays in the Bin stay with it, and come back with it', (t) => {
  const fx = start(t);
  const { view, draft, first } = withViews(fx);
  const count = () => ['app:view', 'app:draft', 'app:first'].map((owner) => fx.live(owner).length);
  fx.repo.softDeleteNode('jobs', ME);
  assert.deepEqual(count(), [0, 0, 0]);
  // Emptying keeps a note that a frozen place still shows, or that something else holds.
  assert.equal(purgeUserViews(fx.studioDb.db, Number.MAX_SAFE_INTEGER), 0);
  const step = fx.studioDb.db.prepare('SELECT tx_id FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();
  assert.equal(undoStep(fx.studioDb, { step }, ME).status, 'done');
  assert.deepEqual(
    ['app:view', 'app:draft', 'app:first'].map((owner) => fx.live(owner)[0].id),
    [view.id, draft.id, first.id],
  );
});

test('a copy in another workspace has no draft, and an export does not say which view was open last', (t) => {
  const fx = start(t);
  const { view } = withViews(fx);
  keepLastView(fx.studioDb.db, 'jobs', view.id);
  const owners = collect(fx.studioDb.db, { ids: ['jobs'] }).rows.view_overrides.map((row) => row.owner_id);
  assert.deepEqual(owners.sort(), ['app:first', 'app:view']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-user-views-out-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(fx.studioDb, dir);
  const meta = fs.readFileSync(path.join(dir, 'tables', 'vault_meta.jsonl'), 'utf8');
  assert.match(meta, /schema_version/);
  assert.doesNotMatch(meta, new RegExp(`last_views|${view.id}`));
});

test('a draft stays with its view when it is changed', (t) => {
  const fx = start(t);
  const { draft, view } = withViews(fx);
  const to = (deltas) => () => updateViewOverride(fx.studioDb, draft.id, draft.rev, { deltas_json: deltas }, ME);
  assert.throws(to({ v: 1, of: 'first' }), { code: 'schema' });
  assert.throws(to({ v: 1 }), { code: 'schema' });
  assert.equal(JSON.parse(to({ v: 1, of: view.id, space: 2 })().deltas_json).space, 2);
});

test('a pin is one of its kind, goes with its view, and comes back with it', (t) => {
  const fx = start(t);
  const { view } = withViews(fx);
  const pin = fx.make('app:pin', { v: 1, of: view.id, at: 1 });
  assert.equal(fx.make('app:pin', { v: 1, of: view.id, at: 2 }).id, pin.id, 'the same one again');
  fx.make('app:pin', { v: 1, of: null, at: 3 });
  assert.equal(fx.live('app:pin').length, 2);
  assert.throws(() => fx.make('app:pin', { v: 1, of: 'no-such-view', at: 4 }), { code: 'not_found' });
  softDeleteViewOverride(fx.studioDb, view.id, ME);
  assert.deepEqual(
    fx.live('app:pin').map((row) => JSON.parse(row.deltas_json).of),
    [null],
  );
  const step = fx.studioDb.db.prepare('SELECT tx_id FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();
  undoStep(fx.studioDb, { step }, ME);
  assert.equal(fx.live('app:pin').length, 2);
});

test('Undo of taking a pin off leaves one pin when it was pinned again since', (t) => {
  const fx = start(t);
  const first = fx.make('app:pin', { v: 1, of: null, at: 1 });
  softDeleteViewOverride(fx.studioDb, first.id, ME);
  const step = fx.studioDb.db.prepare('SELECT tx_id FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();
  const again = fx.make('app:pin', { v: 1, of: null, at: 2 });
  assert.notEqual(again.id, first.id);
  undoStep(fx.studioDb, { step }, ME);
  assert.equal(fx.live('app:pin').length, 1);
});

test('no assistant finds a pin or can make one, it is no change of the note, and a copy has none', async (t) => {
  const fx = start(t);
  const pin = fx.make('app:pin', { v: 1, of: null, at: 1 });
  for (const at of [
    '/view-overrides',
    '/view-overrides?owner_id=app:pin',
    '/revisions?limit=500',
    '/history',
    '/steps',
  ]) {
    const answer = await fx.core(at);
    assert.ok(!JSON.stringify(answer).includes(pin.id), at);
  }
  assert.throws(() => fx.make('app:pin', { v: 1, of: null }, {}, { actorKind: 'ai', actorId: 'grok' }));
  assert.ok(!JSON.stringify(listHistory(fx.studioDb, {})).includes(pin.id));
  assert.deepEqual(collect(fx.studioDb.db, { ids: ['jobs'] }).rows.view_overrides, []);
});

const pointer = (fx, to, of = null, more = {}) =>
  fx.make('app:pointer', { v: 1, to, of, at: 1 }, { target_container_id: 'house', name: 'Zebra bills', ...more });
/** Jobs, with a view, is in House. */
function withHouse(t) {
  const fx = start(t);
  fx.note('house', 'House');
  return { fx, ...withViews(fx) };
}

test('a pointer goes to something that is there, is one of its kind, and keeps what it goes to', (t) => {
  const { fx, view } = withHouse(t);
  const first = pointer(fx, 'jobs', view.id);
  const one = pointer(fx, 'jobs', view.id);
  assert.equal(one.id, first.id, 'the same one again');
  assert.notEqual(pointer(fx, 'jobs').id, one.id, 'the note itself is another one');
  assert.equal(pointer(fx, 'jobs', 'first').owner_id, 'app:pointer');
  for (const [to, of] of [['no-such-note'], ['house'], [null], [7], ['jobs', 'no-such-view'], ['house', view.id]])
    assert.throws(() => pointer(fx, to, of), { code: 'not_found' }, `${to} ${of}`);
  // The view is one of Jobs, and not of the level that the pointer is at.
  fx.note('other', 'Other');
  assert.throws(() => pointer(fx, 'other', view.id), { code: 'not_found' });
  const to = (deltas) => () => updateViewOverride(fx.studioDb, one.id, one.rev, { deltas_json: deltas }, ME);
  assert.throws(to({ v: 1, to: 'other', of: view.id }), { code: 'schema' });
  assert.throws(to({ v: 1, to: 'jobs', of: null }), { code: 'schema' });
  assert.equal(JSON.parse(to({ v: 1, to: 'jobs', of: view.id, at: 5 })().deltas_json).at, 5);
});

test('a pointer goes with its view from every level, and one Undo brings all of it back', (t) => {
  const { fx, view } = withHouse(t);
  fx.note('street', 'Street');
  pointer(fx, 'jobs', view.id);
  pointer(fx, 'jobs', view.id, { target_container_id: 'street' });
  pointer(fx, 'jobs');
  softDeleteViewOverride(fx.studioDb, view.id, ME);
  assert.deepEqual(
    fx.live('app:pointer').map((row) => JSON.parse(row.deltas_json).of),
    [null],
  );
  const step = fx.studioDb.db.prepare('SELECT tx_id FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();
  undoStep(fx.studioDb, { step }, ME);
  assert.equal(fx.live('app:pointer').length, 3);
  assert.equal(fx.live('app:view').length, 1);
});

test('no assistant finds a pointer or can make one, it is no change of a note, and a copy has none', async (t) => {
  const { fx, view } = withHouse(t);
  const ids = [pointer(fx, 'jobs', view.id).id, pointer(fx, 'jobs').id];
  const places = ['/view-overrides', '/view-overrides?owner_id=app:pointer', '/revisions?limit=500', '/history'];
  for (const at of [...places, '/steps', '/nodes/house', '/nodes/jobs']) {
    const text = JSON.stringify(await fx.core(at));
    assert.doesNotMatch(text, WORDS, at);
    for (const id of ids) assert.ok(!text.includes(id), at);
  }
  const body = { target_container_id: 'house', owner_id: 'app:pointer', deltas_json: { v: 1, to: 'jobs', of: null } };
  assert.ok(isRefused(await fx.core('/view-overrides', { method: 'POST', body })));
  assert.ok(isRefused(await fx.inWindow('/view-overrides', { method: 'POST', body })));
  assert.doesNotMatch(JSON.stringify(listHistory(fx.studioDb, {})), /Zebra bills/);
  assert.deepEqual(collect(fx.studioDb.db, { ids: ['house'] }).rows.view_overrides, []);
  assert.equal(fx.live('app:pointer').length, 2);
});

test('the window beside an assistant shows a pointer, but none to what is left out', async (t) => {
  const { fx, view } = withHouse(t);
  fx.repo.createNode({ id: 'lease', role: 'element', kind: 'contracts', title: 'Quokka', topic: 'garden' }, ME);
  const named = fx.make('app:view', { v: 1, tree: { under: { lease: 'x' } } }, { name: 'By id' });
  const shown = pointer(fx, 'jobs', view.id);
  const hidden = [pointer(fx, 'lease', null, { name: 'Bill' }), pointer(fx, 'jobs', named.id, { name: 'Other' })];
  const list = async (more) => JSON.stringify(await fx.inWindow('/view-overrides?owner_id=app:pointer', more));
  const text = await list({ leaveOut: ['finance'] });
  assert.ok(text.includes(shown.id));
  for (const { id } of hidden) assert.ok(!text.includes(id));
  const all = await list();
  for (const { id } of hidden) assert.ok(all.includes(id));
});

test('a pointer goes for good with what it goes to, and nothing of it stays in the change log', (t) => {
  const { fx } = withHouse(t);
  const { studioDb, repo } = fx;
  // An id with a digit, as the app makes them: those are taken out of all options too.
  fx.note('rent-7', 'Rent');
  const { id } = pointer(fx, 'rent-7', null, { name: 'Zebra rent' });
  repo.softDeleteNode('rent-7', repo.getNode('rent-7').rev, ME);
  assert.equal(fx.live('app:pointer').length, 1, 'it waits for the note to be put back');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-pointer-bin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asAt = studioDb.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  emptyBin(studioDb, { asAt, zoneDir: dir, blobsDir: path.join(dir, 'blobs') }, ME);
  for (const table of ['view_overrides', 'revisions'])
    assert.doesNotMatch(
      JSON.stringify(studioDb.db.prepare(`SELECT * FROM ${table}`).all()),
      new RegExp(`Zebra rent|${id}`),
      table,
    );
});

const lastStep = (fx) =>
  fx.studioDb.db.prepare('SELECT tx_id FROM revisions ORDER BY rev_id DESC LIMIT 1').pluck().get();

test('a removed view comes back also when a level that it was saved in is gone', (t) => {
  const { fx, view } = withHouse(t);
  fx.note('street', 'Street');
  pointer(fx, 'jobs', view.id);
  pointer(fx, 'jobs', view.id, { target_container_id: 'street' });
  softDeleteViewOverride(fx.studioDb, view.id, ME);
  const step = lastStep(fx);
  fx.repo.softDeleteNode('house', fx.repo.getNode('house').rev, ME);
  undoStep(fx.studioDb, { step }, ME);
  assert.equal(fx.live('app:view').length, 1);
  assert.deepEqual(
    fx.live('app:pointer').map((row) => row.target_container_id),
    ['street'],
  );
});

test('a pointer that was taken off does not come back to a view that is gone', (t) => {
  const { fx, view } = withHouse(t);
  const { id } = pointer(fx, 'jobs', view.id);
  softDeleteViewOverride(fx.studioDb, id, ME);
  const step = lastStep(fx);
  softDeleteViewOverride(fx.studioDb, view.id, ME);
  const out = undoStep(fx.studioDb, { step }, ME);
  assert.equal(out.status, 'stuck');
  assert.match(out.why, /no longer there/);
  assert.equal(fx.live('app:pointer').length, 0);
});

test('a temporary note that was saved at a level is kept, as one that is pinned', (t) => {
  const { fx } = withHouse(t);
  const [day0, day31] = ['2027-01-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z'];
  for (const id of ['draft-1', 'draft-2']) {
    fx.note(id, id, { persistence: 'ephemeral' });
    closeEphemeralSurface(fx.studioDb, { table: 'nodes', id, now: day0 });
  }
  pointer(fx, 'draft-1');
  sweepEphemeralSurfaces(fx.studioDb, { now: day31 });
  assert.deepEqual(
    ['draft-1', 'draft-2'].map((id) => fx.repo.getNode(id)?.persistence),
    ['saved', undefined],
  );
});

test('a dated copy is of the note that it says, and stays while something names it', (t) => {
  const { fx } = withHouse(t);
  const { kept } = freezePlace(fx.studioDb, { note: 'jobs' }, ME);
  const make = (to, more = {}) =>
    fx.make(
      'app:pointer',
      { v: 1, to, of: null, kept, at: 1, ...more },
      { target_container_id: 'house', name: 'Zebra then' },
    );
  assert.throws(() => make('jobs', { kept: 'no-such-copy' }), { code: 'not_found' });
  fx.note('other', 'Other');
  assert.throws(() => make('other'), { code: 'not_found' }, 'a copy of another note');
  const own = { v: 1, to: 'jobs', of: null, at: 1 };
  assert.throws(() => fx.make('app:pointer', own), { code: 'not_found' }, 'a note does not point to itself');
  assert.ok(fx.make('app:pointer', { ...own, kept }).id, 'but it can hold a copy of itself');
  const { id } = make('jobs');
  assert.notEqual(pointer(fx, 'jobs').id, id, 'the live one is another');
  assert.ok(namedCopies(fx.studioDb.db).has(kept));
  for (const row of fx.live('app:pointer')) softDeleteViewOverride(fx.studioDb, row.id, ME);
  assert.ok(namedCopies(fx.studioDb.db).has(kept), 'Undo can bring it back');
});

test('the number of a place is a small whole number, of a saved view', (t) => {
  const { fx } = withHouse(t);
  const at = { target_container_id: 'house', name: null };
  for (const more of [{ n: -1 }, { n: 1.5 }, { n: '1' }, { n: 1000 }])
    assert.throws(() => fx.make('app:pointer', { v: 1, to: 'jobs', of: 'first', ...more }, at), { code: 'schema' });
  assert.throws(() => fx.make('app:pointer', { v: 1, to: 'jobs', of: null, n: 1 }, at), { code: 'schema' });
});

test('a view that changed since it was seen is not removed', async (t) => {
  const fx = await openRealScreen(t);
  const row = { target_container_id: 'jobs', owner_id: 'app:view', persistence: 'saved', deltas_json: { v: 1 } };
  const view = fx.repo.createViewOverride({ ...row, name: 'Mine' }, ME);
  const { rev } = updateViewOverride(fx.db, view.id, view.rev, { name: 'Mine again' }, ME);
  const remove = (expected_rev) =>
    fx.api(`/api/core/research/view-overrides/${view.id}`, { method: 'DELETE', body: { expected_rev } });
  const live = () => fx.db.db.prepare('SELECT COUNT(*) AS n FROM view_overrides WHERE id = ? AND deleted_at IS NULL');
  await assert.rejects(async () => remove(view.rev), /Revision mismatch|changed/);
  assert.equal(live().get(view.id).n, 1);
  await remove(rev);
  assert.equal(live().get(view.id).n, 0);
});
