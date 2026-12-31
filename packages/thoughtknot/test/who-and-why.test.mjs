// proves: change_history
// The history says which assistant made a change, why, and for what job (#3457).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { windowPass } from '../src/app-window.mjs';
import { compactRevisions, logRevision } from '../src/core-revisions.mjs';
import { createHotReloadDispatcher, createStudioMcpHandler, resolveMcpScope } from '../src/mcp-server.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { whoWrites, writingAs } from '../src/who-writes.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const KEY = 'c3'.repeat(32);

function openApp(t, { hello = { name: 'Grok', version: '1' }, scope = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-who-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vaultRoot = path.join(dir, 'vault');
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'server', keyHex: KEY });
  t.after(() => coordinator.close());
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0 });
  const settingsStore = new AppSettingsStore({ configDir: path.join(dir, 'config') });
  const handler = createStudioMcpHandler({ vaultRoot, store, coordinator, settingsStore, scope });
  const ask = (method, params) => handler.handleRequest({ jsonrpc: '2.0', id: 1, method, params });
  const call = async (name, args) => {
    const { result, error } = await ask('tools/call', { name, arguments: args });
    assert.ok(!error && !result.isError, JSON.stringify(error ?? result.content));
    return result.structuredContent;
  };
  const db = coordinator.researchDb;
  const log = (id) => db.db.prepare('SELECT * FROM revisions WHERE record_id = ? ORDER BY rev_id').all(id).map(who);
  const start = () => ask('initialize', { clientInfo: hello });
  return { ask, call, db, log, start, repo: coordinator.researchRepo, pass: () => windowPass(settingsStore.configDir) };
}

const who = (r) => [r.actor_kind, r.agent_name, r.why, r.job];
const NOTE = { topic: 'garden', title: 'Roses', kind: 'note', id: 'roses' };
const WHY = { change_reason: 'The guide says so.', change_job: 'Check the roses' };
const patchTitle = (rev, title, more) => ({
  method: 'PATCH',
  path: '/nodes/roses',
  body: { expected_rev: rev, patch: { title } },
  ...more,
});

test('a change by an assistant keeps its name, its reason and its job, by every kind of tool', async (t) => {
  const app = openApp(t);
  await app.start();
  await app.call('thoughtknot_propose_container', { ...NOTE, ...WHY });
  await app.call('thoughtknot_core_request', patchTitle(1, 'Red roses', WHY));
  await app.call('thoughtknot_propose_note', { id: 'tulips', topic: 'garden', name: 'Tulips', note: 'May', ...WHY });
  const mine = ['ai', 'Grok', 'The guide says so.', 'Check the roses'];
  assert.deepEqual(app.log('roses'), [mine, mine]);
  const from = app.db.db.prepare("SELECT from_rev FROM revisions WHERE record_id = 'roses'").pluck().all();
  assert.deepEqual(from, [null, 1], 'and the version it started from');
  const all = app.db.db.prepare("SELECT * FROM revisions WHERE diff_json LIKE '%Tulips%'").all().map(who);
  assert.ok(all.length > 0 && all.every((r) => String(r) === String(mine)), JSON.stringify(all));
  const stored = app.db.db.prepare('SELECT content_json FROM nodes').pluck().all().join();
  assert.doesNotMatch(stored, /change_reason|change_job|guide says/, 'the reason is not part of the note');
});

test('the version it started from is only there when the assistant said it', async (t) => {
  const app = openApp(t);
  const from = () => app.db.db.prepare('SELECT from_rev FROM revisions WHERE op = ? ORDER BY rev_id').pluck();
  await app.call('thoughtknot_propose_container', NOTE);
  await app.call('thoughtknot_propose_container', { ...NOTE, title: 'Red roses' });
  await app.call('thoughtknot_propose_note', { id: 'tulips', topic: 'garden', name: 'Tulips' });
  await app.call('thoughtknot_propose_note', { id: 'tulips', topic: 'garden', name: 'Red tulips' });
  const unsaid = from().all('update');
  assert.ok(unsaid.length >= 2 && unsaid.every((rev) => rev === null), JSON.stringify(unsaid));
  await app.call('thoughtknot_core_request', patchTitle(app.repo.getNode('roses').rev, 'Old roses'));
  await app.call('thoughtknot_core_request', patchTitle(app.repo.getNode('roses').rev, 'Tea roses'));
  assert.deepEqual(from().all('update').slice(-2), [2, 3]);
  compactRevisions(app.db, { olderThanIso: '2100-01-01T00:00:00.000Z', keepNewest: 0 });
  assert.equal(from().all('update').at(-1), 2, 'a tidied run starts where its first change did');
});

test('an assistant reads who made a change, and not the reason, which may name what the user deleted', async (t) => {
  const app = openApp(t);
  await app.start();
  await app.call('thoughtknot_propose_container', { ...NOTE, ...WHY });
  const out = await app.call('thoughtknot_core_request', { method: 'GET', path: '/revisions?record_id=roses' });
  const text = JSON.stringify(out);
  assert.match(text, /Grok/);
  assert.doesNotMatch(text, /guide says|Check the roses|"why"|"job"/);
});

test('an assistant that gives no name or reason is still logged as one', async (t) => {
  const app = openApp(t);
  await app.call('thoughtknot_propose_container', NOTE);
  assert.deepEqual(app.log('roses'), [['ai', null, null, null]]);
});

test('a change made in the app window or by the user has no assistant on it', async (t) => {
  const app = openApp(t);
  await app.start();
  app.repo.createNode({ id: 'roses', role: 'element', kind: 'note', topic: 'garden', title: 'Roses' });
  await app.call('thoughtknot_core_request', patchTitle(1, 'Red roses', { window_pass: app.pass(), ...WHY }));
  assert.deepEqual(app.log('roses'), [
    ['human', null, null, null],
    ['ai', null, null, null],
  ]);
});

test('the name that the user gave a connection comes before its own', async (t) => {
  const scope = resolveMcpScope({
    profile: 'external-research',
    topics: ['garden'],
    topicPrefix: 'ext-',
    allowPropose: true,
    allowCreateTopics: true,
    clientId: 'grokbot',
  });
  const app = openApp(t, { scope, hello: { name: 'Roger' } });
  await app.start();
  await app.call('thoughtknot_propose_container', { ...NOTE, id: 'ext-roses', topic: 'ext-garden' });
  const names = app.db.db.prepare("SELECT DISTINCT agent_name FROM revisions WHERE actor_kind = 'ai'").pluck().all();
  assert.deepEqual(names, ['grokbot']);
});

test('names and reasons are one short line, without signs that hide or turn the text', async () => {
  const said = await writingAs(
    { kind: 'assistant', name: ` Gr\u202eok\n\u200b2 `, why: 'x'.repeat(900), job: 7 },
    whoWrites,
  );
  assert.deepEqual([said.name, said.why.length, said.job], ['Grok 2', 500, null]);
  assert.equal(whoWrites().name, null, 'nothing is left over after the call');
});

test('two assistants at once each keep their own name', async () => {
  const slow = (name, ms) =>
    writingAs({ kind: 'assistant', name }, async () => {
      await new Promise((done) => setTimeout(done, ms));
      return whoWrites().name;
    });
  assert.deepEqual(await Promise.all([slow('Grok', 6), slow('Sara', 1)]), ['Grok', 'Sara']);
});

test('changes for different reasons are never folded into one', async (t) => {
  const { db, log } = openApp(t);
  const change = (name, why, more = {}) =>
    writingAs({ kind: 'assistant', name, why }, () =>
      db.writeImmediate((inner) =>
        logRevision(inner, {
          recordRev: 1,
          tableName: 'nodes',
          recordId: 'roses',
          op: 'update',
          diff: [{ op: 'replace', path: '/title', before: why, after: `${why}!` }],
          actorKind: 'ai',
          actorId: 'mcp',
          recordedAt: '2026-01-01T00:00:00.000Z',
          ...more,
        }),
      ),
    );
  const quick = { coalesceWindowMs: 60_000 };
  for (const [name, why] of [
    ['Grok', 'a'],
    ['Grok', 'a'],
    ['Grok', 'b'],
    ['Sara', 'b'],
  ])
    change(name, why, quick);
  const rows = [
    ['Grok', 'a'],
    ['Grok', 'b'],
    ['Sara', 'b'],
  ].map((r) => ['ai', ...r, null]);
  assert.deepEqual(log('roses'), rows, 'while typing');
  change('Sara', 'b');
  compactRevisions(db, { olderThanIso: '2027-01-01T00:00:00.000Z', keepNewest: 0 });
  assert.deepEqual(log('roses'), rows, 'when the history is tidied');
});

test('each tool that can change something asks why, and the others do not', async (t) => {
  const { tools } = (await openApp(t).ask('tools/list')).result;
  const asks = tools.filter((tool) => tool.inputSchema.properties.change_reason).map((tool) => tool.name);
  // A new tool belongs in this list when it changes nothing in the notes. Otherwise it has to ask.
  const changesNothing =
    /^(?:open_thoughtknot|thoughtknot_(?:search|list|get|get_derived|workback_plan|list_types|core_query|app_snapshot|app_language|link|compose_page|search_lists|list_watchers|backup_status|backup_now|test_connection|change_fastmail_key|problem))$/;
  const others = tools.map((tool) => tool.name).filter((name) => !changesNothing.test(name));
  assert.deepEqual(asks.sort(), others.sort());
  assert.ok(asks.includes('thoughtknot_run_watcher') && asks.includes('thoughtknot_intake_run'));
});

test('an effect or a timeline that is added is in the history', (t) => {
  const { repo, db } = openApp(t);
  repo.createNode({ id: 'roses', role: 'container', kind: 'note', topic: 'garden', title: 'Roses' });
  repo.createTimelineTrack({ id: 'tour', container_id: 'roses', name: 'Tour' });
  repo.createTimelineCue({ id: 'show', track_id: 'tour', target_node_id: 'roses' });
  const rows = db.db.prepare("SELECT record_id, op FROM revisions WHERE table_name LIKE 'timeline%'").all();
  assert.deepEqual(rows.map(Object.values), [
    ['tour', 'insert'],
    ['show', 'insert'],
  ]);
});

test('the name is told again to a handler that was loaded afresh', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-hello-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'mcp-handlers.mjs');
  const write = (extra) =>
    fs.writeFileSync(
      file,
      `let name = null;${extra}
      export const createStudioMcpHandler = () => ({ handleRequest: async (m) => {
        if (m.method === 'initialize') name = m.params.clientInfo.name;
        return { result: { name, tools: [] } };
      } });`,
    );
  write('');
  const dispatch = await createHotReloadDispatcher({ handlersPath: file, srcDir: dir });
  t.after(() => dispatch.close());
  await dispatch({ id: 1, method: 'initialize', params: { clientInfo: { name: 'Grok' } } });
  write('// changed');
  assert.equal((await dispatch({ id: 2, method: 'x' })).result.name, 'Grok');
});
