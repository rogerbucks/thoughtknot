// proves: security_contract
// Saved views, and what the user tries on one (#3851): how they are kept, and that no assistant learns of one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { windowPass } from '../src/app-window.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { softDeleteViewOverride, updateViewOverride } from '../src/core-repo-crud.mjs';
import { mergeFields } from '../src/core-repo-field-merge.mjs';
import { purgeUserViews } from '../src/core-repo-view-rules.mjs';
import { createField, deleteField } from '../src/core-repo-fields.mjs';
import { listHistory } from '../src/core-repo-history.mjs';
import { undoStep } from '../src/core-repo-undo.mjs';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { keepLastView, readLastViews } from '../src/last-views.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { collect } from '../src/space-copy-read.mjs';
import { listViewOverrides } from '../src/user-views.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';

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
