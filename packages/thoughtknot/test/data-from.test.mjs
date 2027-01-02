// proves: security_contract
// "Data from" (#3841): what a saved view may show, that no assistant learns of it, and that it goes for good with its source.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { windowPass } from '../src/app-window.mjs';
import { putBackNode } from '../src/core-repo-bin.mjs';
import { emptyBin } from '../src/core-repo-bin-empty.mjs';
import { softDeleteViewOverride, updateViewOverride } from '../src/core-repo-crud.mjs';
import { dropSourced, viewsOfBin } from '../src/core-view-source.mjs';
import { sweepEphemeralSurfaces } from '../src/ephemeral-surfaces.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { collect } from '../src/space-copy-read.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const ME = { actorKind: 'human', actorId: 'human' };
const CORE = 'thoughtknot_core_request';
/** A route that refuses says so in its answer. */
const isRefused = (answer) => answer.isError || answer.structuredContent.status === 403;
const WORDS = /Zebra|Okapi|Tapir|bills|user_views|left_out/;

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
  // Only small letters, as an import can have it.
  note('bills', 'Bills');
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

const gone = (fx, id) => fx.repo.softDeleteNode(id, fx.repo.getNode(id).rev, ME);
const change = (fx, row, deltas) => updateViewOverride(fx.studioDb, row.id, row.rev, { deltas_json: deltas }, ME);
function empty(t, fx, at = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-data-from-files-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const asAt = at ?? fx.studioDb.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  emptyBin(fx.studioDb, { asAt, zoneDir: dir, blobsDir: path.join(dir, 'blobs') }, ME);
  const all =
    'SELECT name || deltas_json FROM view_overrides UNION ALL SELECT diff_json FROM revisions WHERE table_name = ?';
  return fx.studioDb.db.prepare(all).pluck().all('view_overrides').join();
}

test('a view shows a live note that holds items, and anything else gets one answer', (t) => {
  const fx = start(t);
  fx.note('old', 'Old');
  gone(fx, 'old');
  fx.repo.createNode({ id: 'item', role: 'element', kind: 'note', title: 'Item', topic: 'garden' }, ME);
  const view = fx.make('app:view', { v: 1, from: 'bills' });
  const no = { code: 'not_found', message: 'What the view should show is not there any more.' };
  for (const from of ['nowhere', 'old', 'item', 'jobs', 7, { id: 'bills' }]) {
    assert.throws(() => fx.make('app:view', { v: 1, from }), no, JSON.stringify(from));
    assert.throws(() => fx.make('app:draft', { v: 1, of: view.id, from }), no);
    assert.throws(() => change(fx, view, { v: 1, from }), no);
  }
  assert.equal(fx.live('app:view').length, 1);
  assert.equal(fx.make('app:draft', { v: 1, of: view.id, from: null }).owner_id, 'app:draft');
});

test('a view whose source is in the Bin can still be renamed, and waits for it', (t) => {
  const fx = start(t);
  const view = fx.make('app:view', { v: 1, from: 'bills' }, { name: 'Unpaid' });
  gone(fx, 'bills');
  const next = change(fx, view, { v: 1, from: 'bills', icon: 'x' });
  assert.equal(JSON.parse(next.deltas_json).from, 'bills');
});

test('the options of a note take no source, with the same answer for every id and for everyone', async (t) => {
  const fx = start(t);
  const own = fx.make('app:options', { v: 1, sort: [] });
  fx.note('other', 'Other');
  const answers = [];
  for (const from of ['bills', 'nowhere', null]) {
    assert.throws(() => change(fx, own, { v: 1, from }), { code: 'schema' });
    assert.throws(() => fx.make('app:options', { v: 1, from }), { code: 'schema' });
    const body = { target_container_id: 'other', owner_id: 'app:options', deltas_json: { v: 1, from } };
    const patch = { expected_rev: own.rev, patch: { deltas_json: JSON.stringify({ v: 1, from }) } };
    const made = await fx.core('/view-overrides', { method: 'POST', body });
    const changed = await fx.core(`/view-overrides/${own.id}`, { method: 'PATCH', body: patch });
    answers.push(JSON.stringify([made, changed]));
  }
  assert.equal(new Set(answers).size, 1);
  assert.doesNotMatch(answers[0], /bills|nowhere/);
  assert.equal(fx.live('app:options').length, 1);
});

test('an assistant gets the same answers with such a view as without one, and can make none', async (t) => {
  const fx = start(t);
  const ask = async () => {
    const paths = ['/view-overrides', '/view-overrides?owner_id=app:options', '/view-overrides?owner_id=app:view', '/nodes?limit=50', '/history?limit=50']; // prettier-ignore
    return JSON.stringify(await Promise.all(paths.map((at) => fx.core(at)))).replaceAll(
      /\d{4}-\d\d-\d\dT[\d:.]+Z/g,
      'then',
    );
  };
  fx.note('prices', 'Quoll', { kind: 'dataset' });
  const before = await ask();
  assert.doesNotMatch(before, /Quoll/);
  const view = fx.make('app:view', { v: 1, from: 'bills', filter: filter('Okapi') }, { name: 'Zebra' });
  fx.make('app:draft', { v: 1, of: view.id, filter: filter('Tapir') });
  fx.make('app:view', { v: 1, from: 'prices', filter: filter('Numbat', 'c_1') }, { name: 'Dingo' });
  assert.equal(await ask(), before);
  const refusals = [];
  for (const from of ['bills', 'nowhere']) {
    const body = {
      target_container_id: 'jobs',
      owner_id: 'app:view',
      persistence: 'saved',
      deltas_json: { v: 1, from },
    };
    const answer = await fx.core('/view-overrides', { method: 'POST', body });
    assert.ok(isRefused(answer));
    refusals.push(JSON.stringify(answer));
  }
  assert.equal(refusals[0], refusals[1]);
});

test("the app's window beside an assistant gets no view of a source that is left out", async (t) => {
  const fx = start(t);
  fx.note('money', 'Quokka', { kind: 'contracts' });
  fx.make('app:view', { v: 1, from: 'money' }, { name: 'Hidden one' });
  fx.make('app:view', { v: 1, from: 'bills' }, { name: 'Shown one' });
  const seen = async (leaveOut) =>
    JSON.stringify(await fx.inWindow('/view-overrides?owner_id=app:view', leaveOut ? { leaveOut } : {}));
  assert.match(await seen(), /Hidden one/);
  const text = await seen(['finance']);
  const isLeftOut = !JSON.stringify(await fx.inWindow('/nodes?limit=50', { leaveOut: ['finance'] })).includes('Quokka');
  assert.ok(isLeftOut);
  assert.doesNotMatch(text, /Hidden one|money/);
  assert.match(text, /Shown one/);
});

test('a view goes for good with its source: the words of its filter, its name, its draft and its history', (t) => {
  const fx = start(t);
  const view = fx.make('app:view', { v: 1, from: 'bills', filter: filter('Okapi') }, { name: 'Zebra' });
  fx.make('app:draft', { v: 1, of: view.id, filter: filter('Tapir') });
  fx.make('app:pin', { v: 1, of: view.id, at: 1 });
  const binned = fx.make('app:view', { v: 1, from: 'bills' }, { name: 'Zebra 2' });
  softDeleteViewOverride(fx.studioDb, binned.id, ME);
  // This one shows its own items by now. What it was before is in its history only.
  const other = fx.make('app:view', { v: 1, from: 'bills', filter: filter('Okapi') }, { name: 'Stays' });
  change(fx, other, { v: 1, layout: 'board' });
  // A draft alone can have it too.
  const third = fx.make('app:view', { v: 1 }, { name: 'Third' });
  fx.make('app:draft', { v: 1, of: third.id, from: 'bills', filter: filter('Tapir') });
  assert.equal(viewsOfBin(fx.studioDb.db), 0);
  gone(fx, 'bills');
  assert.equal(fx.live('app:view').length, 3, 'they wait for the note to be put back');
  assert.equal(viewsOfBin(fx.studioDb.db), 2, 'the user is told of the view, and of the change that is not saved');
  const left = empty(t, fx);
  assert.doesNotMatch(left, WORDS);
  assert.deepEqual(
    fx
      .live('app:view')
      .map((row) => row.name)
      .sort(),
    ['Stays', 'Third'],
  );
  assert.equal(fx.live('app:draft').length + fx.live('app:pin').length, 0);
});

test('a view that is in the Bin with its note comes back with it, also when what it once showed is gone for good', (t) => {
  const fx = start(t);
  const view = fx.make('app:view', { v: 1, from: 'bills', filter: filter('Okapi') }, { name: 'Zebra' });
  change(fx, view, { v: 1, layout: 'board' });
  gone(fx, 'bills');
  const asAt = fx.studioDb.db.prepare('SELECT MAX(rev_id) FROM revisions').pluck().get();
  gone(fx, 'jobs');
  const left = empty(t, fx, asAt);
  assert.doesNotMatch(left, /Okapi|bills/);
  putBackNode(fx.studioDb, 'jobs', ME);
  const [back] = fx.live('app:view');
  assert.deepEqual([back.id, JSON.parse(back.deltas_json)], [view.id, { v: 1, layout: 'board' }]);
});

test('a temporary note that a saved view shows is kept, as one with a pointer is', (t) => {
  const fx = start(t);
  const ai = { actorKind: 'ai', actorId: 'ai' };
  const short = { persistence: 'ephemeral', bin_state: 'binned', expires_at: '2020-01-01T00:00:00Z' };
  for (const id of ['seen', 'unseen'])
    fx.repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', ...short }, ai);
  fx.make('app:view', { v: 1, from: 'seen' });
  sweepEphemeralSurfaces(fx.studioDb, {});
  const now = (id) => fx.studioDb.db.prepare('SELECT persistence FROM nodes WHERE id = ?').pluck().get(id);
  assert.equal(now('seen'), 'saved');
  assert.notEqual(now('unseen'), 'saved');
});

test('a copy in another workspace takes such a view only together with its source', (t) => {
  const fx = start(t);
  fx.make('app:view', { v: 1, from: 'bills', filter: filter('Okapi') }, { name: 'Zebra' });
  fx.make('app:view', { v: 1 }, { name: 'Own' });
  const names = (ids) =>
    collect(fx.studioDb.db, { ids })
      .rows.view_overrides.map((row) => row.name)
      .sort();
  assert.deepEqual(names(['jobs']), ['Own']);
  assert.deepEqual(names(['jobs', 'bills']), ['Own', 'Zebra']);
});

test('a draft that was saved goes with the source it was about, also when its view shows something else by now', (t) => {
  const fx = start(t);
  fx.note('tools', 'Tools');
  const view = fx.make('app:view', { v: 1, from: 'bills' });
  const draft = fx.make('app:draft', { v: 1, of: view.id, filter: filter('Zebra') });
  softDeleteViewOverride(fx.studioDb, draft.id, ME);
  change(fx, view, { v: 1, from: 'tools' });
  dropSourced(fx.studioDb.db, ['bills']);
  const find = `SELECT deltas_json FROM view_overrides UNION ALL
    SELECT diff_json FROM revisions WHERE table_name = 'view_overrides'`;
  assert.doesNotMatch(fx.studioDb.db.prepare(find).pluck().all().join(), /Zebra|bills/);
  assert.equal(fx.live('app:view').length, 1);
});

test('the list of Undo cuts a line only after the title of a hidden note is out of it', async (t) => {
  const fx = start(t);
  const title = 'Quokka settlement of ninety thousand dollars, as agreed after the long audit';
  fx.note('lease', title, { kind: 'contracts' });
  const text = (more) => `Call them${more}. See [${title}](tk:note/lease) ok`;
  fx.note('calls', 'Calls', { content_json: { text: text('') } });
  const rev = fx.repo.getNode('calls').rev;
  const body = { expected_rev: rev, patch: { content_json: { text: text(' soon') } } };
  await fx.core('/nodes/calls', { method: 'PATCH', body, givenName: 'One' });
  const list = async (more) => JSON.stringify(await fx.core('/steps/list', { givenName: 'Two', ...more }));
  assert.match(await list(), /Quokka/, 'one that may read the note is told');
  const told = await list({ leaveOut: ['finance'] });
  assert.match(told, /Call them soon/);
  assert.doesNotMatch(told, /Quokka|settlement|lease/);
});
