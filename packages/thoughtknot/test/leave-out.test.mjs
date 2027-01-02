// proves: security_contract
// What an AI without Finance can't reach, down to the tables (#3584). What each tool says is in assistant-boundaries.
import assert from 'node:assert/strict';
import Database from 'better-sqlite3-multiple-ciphers';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { windowPass } from '../src/app-window.mjs';
import { checkItems, withFingerprint } from '../src/core-repo-checks.mjs';
import { setFieldValues } from '../src/core-repo-field-values.mjs';
import { createField } from '../src/core-repo-fields.mjs';
import { setFinanceTopics } from '../src/finance-topics.mjs';
import { guardOptions, placeToTell } from '../src/leave-out-options.mjs';
import { updateViewOverride } from '../src/core-repo-crud.mjs';
import { listReview } from '../src/core-repo-review.mjs';
import { compactRevisions, logRevision } from '../src/core-revisions.mjs';
import { listDrafts, putDraft } from '../src/kept-drafts.mjs';
import { addReminder, listReminders } from '../src/reminders.mjs';
import { answerWithout } from '../src/leave-out.mjs';
import { ROWS } from '../src/leave-out-rows.mjs';
import { guardChanges, hideBehindViews } from '../src/leave-out-views.mjs';
import { needsWithoutTables } from '../src/only-for-user.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { resolveMcpScope } from '../src/mcp-scope.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { contentTables, fillVault } from './full-vault-fixture.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const LEFT = { leaveOut: ['finance'] };
const HUMAN = { actorKind: 'human', actorId: 'human' };

function start(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-leave-out-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  const configPath = path.join(dir, 'config', 'studio.json');
  const handler = createStudioMcpHandler({ vaultRoot: dir, coordinator, configPath, ...options });
  t.after(() => {
    handler.close();
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { researchDb, researchRepo: repo } = coordinator;
  fillVault(researchDb.db, 'tier2_research');
  repo.createNode({ id: 'lease', role: 'element', kind: 'contracts', title: 'Quokka', topic: 'garden' });
  const call = async (name, args, opts = LEFT) => {
    const params = { name, arguments: args };
    const { result } = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }, opts);
    return { text: JSON.stringify(result), result };
  };
  const connect = (t, prepare, readonly) => {
    const own = researchDb.openAnother({ readonly });
    t.after(() => own.close());
    prepare(own.db, ['finance']);
    return own.db;
  };
  return { dir, handler, repo, researchDb, call, connect };
}

test('a table that nobody has thought about is empty for an AI without Finance', (t) => {
  const { researchDb, connect } = start(t);
  const own = contentTables(researchDb.db).filter((name) => !name.startsWith('ds_'));
  assert.deepEqual(own, Object.keys(ROWS).sort(), 'each table needs a line in ROWS');
  researchDb.db.exec("CREATE TABLE new_one (id TEXT PRIMARY KEY); INSERT INTO new_one VALUES ('a')");
  const db = connect(t, hideBehindViews, true);
  const count = (table) => db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();
  assert.equal(count('new_one'), 0);
  assert.equal(count('main.new_one'), 1);
  assert.equal(count('ds_sheet'), 2);
  assert.equal(count('data_pastes'), 0);
  assert.ok(count('main.data_pastes') > 0);
  for (const table of own.filter((name) => name !== 'data_pastes'))
    assert.ok(count(table) > 0, `${table} shows what isn't finance`);
});

test('the database itself refuses a change to what is left out', (t) => {
  const { connect, repo, researchDb } = start(t);
  repo.createPlacement({ id: 'in-page', parent_id: 'everything', child_id: 'lease', order_idx: 3 });
  const db = connect(t, guardChanges, false);
  const before = repo.getNode('lease');
  for (const sql of [
    "UPDATE nodes SET title = 'x' WHERE id = 'lease'",
    "DELETE FROM nodes WHERE id = 'lease'",
    "UPDATE nodes SET kind = 'Assets' WHERE id = 'plain'",
    'UPDATE nodes SET properties_json = \'{"_legacy_collection":"spend_one_off"}\' WHERE id = \'plain\'',
    "INSERT INTO nodes (id, role, kind, topic, privacy_tier, created_at, updated_at) VALUES ('n', 'element', 'assets', 't', 'tier2_research', 'a', 'a')",
    "INSERT INTO edges (id, from_id, to_id, kind, created_at) VALUES ('e', 'plain', 'lease', 'related', 'a')",
    "UPDATE edges SET to_id = 'lease' WHERE id = 'edge-1'",
    "UPDATE placements SET deleted_at = 'now' WHERE id = 'in-page'",
    "DELETE FROM placements WHERE id = 'in-page'",
    "INSERT INTO node_tags (node_id, tag, created_at) VALUES ('lease', 'x', 'a')",
  ]) {
    assert.throws(() => db.exec(sql), { code: 'not_found' }, sql);
  }
  assert.deepEqual(repo.getNode('lease'), before);
  db.exec("UPDATE placements SET order_idx = 4 WHERE id = 'in-page'");
  db.exec("UPDATE nodes SET title = 'Mine' WHERE id = 'plain'");
  assert.equal(researchDb.db.prepare("SELECT title FROM nodes WHERE id = 'plain'").pluck().get(), 'Mine');
});

test('a total of what is in a note counts only what the AI may see, also in its history', async (t) => {
  const { repo, researchDb, call } = start(t);
  const [cost, total] = ['Fee', 'Sum'].map((name) => createField(researchDb, { name, kind: 'number' }, {}).id);
  repo.createNode({ id: 'shed', role: 'container', kind: 'note', title: 'Shed', topic: 'garden' });
  repo.createNode({ id: 'roof', role: 'element', kind: 'note', title: 'Roof', topic: 'garden' });
  for (const child of ['roof', 'lease']) {
    repo.createPlacement({ id: `shed>${child}`, parent_id: 'shed', child_id: child, order_idx: 0 });
  }
  const set = (id, values) =>
    setFieldValues(repo, { changes: [{ node_id: id, expected_rev: repo.getNode(id).rev, set: values }] }, {});
  set('roof', { [cost]: 100.25 });
  set('lease', { [cost]: 7000.5 });
  set('shed', { [total]: '=SUM(inside [Fee])' });
  repo.updateNode('shed', repo.getNode('shed').rev, { title: 'Old shed' }, {});
  assert.match(repo.getNode('shed').properties_json, /7100\.75/);
  const calls = [
    ...['/nodes/shed', '/nodes?limit=100', '/revisions?limit=500', '/search?q=shed', '/search?q=7100'],
    ...['/revisions?record_id=shed', '/fields', '/placements?parent_id=shed'],
  ].map((at) => ['thoughtknot_core_request', { path: at }]);
  calls.push(['thoughtknot_search', { query: 'Shed' }], ['thoughtknot_core_query', { query: { limit: 200 } }]);
  let seen = 0;
  for (const [name, args] of calls) {
    const { text } = await call(name, args);
    assert.doesNotMatch(text, /7100\.75|7000\.5|Quokka/, JSON.stringify(args));
    seen += Number(/7100\.75/.test((await call(name, args, {})).text));
  }
  assert.ok(seen >= 3, 'the total is there to be found');
  assert.match((await call('thoughtknot_core_request', { path: '/nodes/shed' })).text, /100\.25/);

  // The answer to a change comes from the tables themselves, where the total has everything in it.
  const change = async (method, at, body, opts) =>
    (await call('thoughtknot_core_request', { method, path: at, body }, opts)).text;
  const rev = () => repo.getNode('shed').rev;
  const sum = (formula) => ({ changes: [{ node_id: 'shed', expected_rev: rev(), set: { [total]: formula } }] });
  assert.match(await change('POST', '/fields/values', sum('=SUM(inside [Fee])+0'), {}), /7100\.75/);
  const own = await change('POST', '/fields/values', sum('=SUM(inside [Fee])'));
  assert.match(own, /100\.25/);
  const answers = [
    own,
    await change('PATCH', '/nodes/shed', { expected_rev: rev(), patch: { title: 'New shed' } }),
    await change('POST', '/snapshots', { root_node_id: 'shed' }),
    await change('DELETE', '/nodes/shed', { expected_rev: rev() }),
  ];
  for (const text of answers) assert.doesNotMatch(text, /7100\.75|7000\.5|Quokka/);
  assert.match(answers[1], /New shed/);
});

test('a note keeps everything that it says itself, so that saving it again loses nothing', async (t) => {
  const { dir, repo, researchDb, call } = start(t);
  const window_pass = windowPass(path.join(dir, 'config'));
  const record = { id: 'hose', name: 'Hose', topic: 'garden', related: ['lease', 'plain'], rank: 3, see: 'lease' };
  await call('thoughtknot_app_save', { collection: 'items', record }, {});
  const content = JSON.stringify({ body: 'keepme', see: 'lease' });
  const reset = researchDb.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'plain'");
  for (const pass of [{}, { window_pass }]) {
    reset.run(content);
    const id = pass.window_pass ? 'window' : 'assistant';
    const { result } = await call('thoughtknot_get', { collection: 'items', id: 'hose', ...pass });
    const { related, rank, see } = result.structuredContent.record;
    assert.deepEqual({ related, rank, see }, { related: record.related, rank: 3, see: 'lease' });
    const node = await call('thoughtknot_core_request', { path: '/nodes/plain', ...pass });
    assert.equal(node.result.structuredContent.data.node.content_json, content);
    const body = { expected_rev: repo.getNode('plain').rev, patch: { title: `Plain ${pass.window_pass ? 1 : 2}` } };
    const saved = await call('thoughtknot_core_request', { method: 'PATCH', path: '/nodes/plain', body, ...pass });
    assert.equal(saved.result.structuredContent.data.node.content_json, repo.getNode('plain').content_json);

    // What was read is sent back as it was, with the id still in it.
    const words = JSON.stringify({ body: 'cancel lease today', see: 'lease', to: `tk:note/lease?as=${id}` });
    const next = { expected_rev: repo.getNode('plain').rev, patch: { content_json: words } };
    const again = await call('thoughtknot_core_request', {
      method: 'PATCH',
      path: '/nodes/plain',
      body: next,
      ...pass,
    });
    assert.equal(
      again.result.structuredContent.data?.node.content_json,
      repo.getNode('plain').content_json,
      again.text,
    );
    assert.match(repo.getNode('plain').content_json, /cancel lease today/);
    const full = { ...result.structuredContent.record, note: `lease ${id}` };
    const args = pass.window_pass ? { collection: 'items', record: full, ...pass } : { collection: 'items', record: { ...full, id: 'own' } }; // prettier-ignore
    const kept = await call(pass.window_pass ? 'thoughtknot_app_save' : 'thoughtknot_propose_record', args);
    assert.equal(kept.result.isError, undefined, kept.text);
    assert.notEqual(kept.result.content[0].text, 'Done.');
  }
});

test('the answer to a change says only that it is done when a finance title would be in it', async (t) => {
  const { dir, researchDb } = start(t);
  const at = { leaveOut: ['finance'], studioDb: researchDb, vaultRoot: dir };
  const msg = { id: 1, params: { name: 'thoughtknot_propose_note', arguments: { name: 'New' } } };
  const say = async (text, isError) => {
    const call = async () => ({ result: { isError, content: [{ type: 'text', text }] } });
    return (await answerWithout({ ...at, msg, call })).result.content[0].text;
  };
  assert.equal(await say('Saved New.'), 'Saved New.');
  assert.equal(await say('Saved New beside Quokka.'), 'Done.');
  assert.equal(await say('Quokka is in the way.', true), 'That was not done.');
  const sums = { id: 1, params: { name: 'thoughtknot_get_derived', arguments: { section: 'assets' } } };
  const refused = await answerWithout({ ...at, msg: sums, call: () => assert.fail('nothing is opened for it') });
  assert.equal(refused.result.isError, true);
});

test("the app's own window beside such an AI works, and has no finance in it", async (t) => {
  const { dir, repo, handler, call } = start(t);
  const pass = windowPass(path.join(dir, 'config'));
  const click = (name, args) => call(name, { ...args, window_pass: pass });
  const core = (path, more) => click('thoughtknot_core_request', { path, ...more });
  repo.createNode({ id: 'car', role: 'element', kind: 'assets', title: 'Car', topic: 'garden' });
  repo.createNode({ id: 'park', role: 'element', kind: 'note', title: 'Car park', topic: 'garden' });
  repo.createNode({ id: 'old-lease', role: 'element', kind: 'contracts', title: 'Quokka two', topic: 'garden' });
  repo.softDeleteNode('old-lease', {});
  const record = { id: 'hose', name: 'Hose for the Car', topic: 'garden', note: 'About contracts and assets' };
  const saved = await click('thoughtknot_app_save', { collection: 'items', record });
  assert.equal(saved.result.isError, undefined, saved.text);
  assert.match(JSON.stringify(saved.result.structuredContent), /Hose/, 'the window gets what is there now');
  const shown = await click('thoughtknot_app_snapshot', { topic: 'garden' });
  assert.match(shown.text, /Hose/);
  assert.doesNotMatch(shown.text, /Quokka|"Car"/);
  assert.match(shown.text, /Finance isn't included/);
  const body = { expected_rev: repo.getNode('park').rev, patch: { title: 'Car park contracts' } };
  assert.match((await core('/nodes/park', { method: 'PATCH', body })).text, /"ok":true/);
  assert.equal(repo.getNode('park').title, 'Car park contracts');
  assert.match((await click('thoughtknot_app_language', {})).text, /language/);
  // "Car" is also in the words of another note, and a frozen copy with the car in it still says nothing of it.
  repo.createPlacement({ id: 'car-in', parent_id: 'everything', child_id: 'car', order_idx: 5 });
  const frozen = await core('/snapshots', { method: 'POST', body: { root_node_id: 'everything' } });
  assert.doesNotMatch(frozen.text, /"car\W/i);

  const before = ['lease', 'car', 'old-lease'].map((id) => repo.getNode(id, { includeDeleted: true }));
  for (const [name, args] of [
    ['thoughtknot_app_save', { collection: 'contracts', record: { id: 'new', name: 'New', topic: 'garden' } }],
    ['thoughtknot_app_save', { collection: 'contracts', record: { id: 'lease', name: 'Mine', topic: 'garden' } }],
    ['thoughtknot_app_delete', { collection: 'contracts', id: 'lease' }],
    ['thoughtknot_get', { collection: 'contracts', id: 'lease' }],
  ]) {
    const { result, text } = await click(name, args);
    assert.equal(result.isError, true, text);
    assert.doesNotMatch(text, /Quokka/);
  }
  for (const [at, more] of [
    ['/nodes/lease'],
    ['/nodes/lease', { method: 'PATCH', body: { expected_rev: 1, patch: { title: 'Mine' } } }],
    ['/nodes/lease', { method: 'DELETE', body: { expected_rev: 1 } }],
  ]) {
    const { text } = await core(at, more);
    assert.match(text, /"ok":false/, at);
    assert.doesNotMatch(text, /Quokka/);
  }
  const after = ['lease', 'car', 'old-lease'].map((id) => repo.getNode(id, { includeDeleted: true }));
  assert.deepEqual(after, before);
  assert.equal(repo.getNode('new'), null);

  // An assistant has none of these tools, with a wrong pass or without one.
  assert.match((await call('thoughtknot_app_snapshot', { window_pass: 'f'.repeat(64) })).text, /can't do that/);
  assert.match((await call('thoughtknot_app_snapshot', {})).text, /can't do that/);
  assert.deepEqual(handler.canLeaveOut, ['finance']);
  await assert.rejects(call('thoughtknot_search', { query: 'a' }, { leaveOut: ['research'] }), { code: 'forbidden' });
});

test('a change to a note that the user ticked still keeps the version that was ticked', async (t) => {
  const { repo, researchDb, call } = start(t);
  repo.createNode({ id: 'ticked', role: 'element', kind: 'note', title: 'As ticked', topic: 'garden' }, HUMAN);
  const { id, fingerprint } = withFingerprint(repo.getNode('ticked'));
  assert.deepEqual(checkItems(researchDb, { noteId: id, items: [{ id, fingerprint }] }, HUMAN).changed, []);
  const body = { expected_rev: repo.getNode('ticked').rev, patch: { title: 'By an assistant' } };
  const { text } = await call('thoughtknot_core_request', { method: 'PATCH', path: '/nodes/ticked', body });
  assert.equal(repo.getNode('ticked').title, 'By an assistant', text);
  const kept = researchDb.db.prepare("SELECT * FROM baselines WHERE node_id = 'ticked' AND is_current = 1").get();
  assert.equal(JSON.parse(kept.node_json).title, 'As ticked');
  assert.ok(kept.waiting_since);
});

test('typing that waits for a finance record is left out, and other typing is kept as before', async (t) => {
  const { dir, researchDb, call } = start(t);
  const window_pass = windowPass(path.join(dir, 'config'));
  const { db } = researchDb;
  const day = 24 * 60 * 60 * 1000;
  putDraft(db, 'form/record/contracts/new~w0', { name: 'Quokka' }, { now: Date.now() - 40 * day });
  putDraft(db, 'title/lease~w1', { kind: 'title', id: 'lease', title: 'Quokka' });
  putDraft(db, 'words/step-1~w1', { kind: 'words', id: 'lease', words: 'Quokka' });
  putDraft(db, 'field//api/core/research/lease/f1~w1', { kind: 'field', value: { text: 'Quokka' } });
  putDraft(db, 'form/record/contracts/new~w1', { kind: 'form', values: { name: { now: 'Quokka' } } });
  const before = listDrafts(db);
  assert.equal(before.length, 4);
  const drafts = async (body) => {
    const more = body ? { method: 'POST', body } : {};
    const { result, text } = await call('thoughtknot_core_request', { path: '/drafts', window_pass, ...more });
    assert.doesNotMatch(text, /Quokka/);
    return result.structuredContent;
  };
  const mine = { id: 'title/plain~w2', data: { kind: 'title', id: 'plain', title: 'lease' } };
  // The first one that is kept also clears away the old one.
  for (const title of ['lease', 'contracts', 'lease of the shed']) {
    assert.equal((await drafts({ ...mine, data: { ...mine.data, title } })).ok, true, title);
  }
  assert.deepEqual(
    (await drafts()).data.drafts.map(({ id, data }) => [id, data.title]),
    [[mine.id, 'lease of the shed']],
  );
  assert.equal((await drafts({ id: 'title/lease~w1', drop: true })).ok, false);
  assert.equal((await drafts({ id: 'title/lease~w1', data: null })).ok, false);
  assert.deepEqual(
    listDrafts(db).filter((one) => one.id !== mine.id),
    before,
  );
  assert.equal(db.prepare("SELECT count(*) FROM vault_meta WHERE key LIKE '%~w0'").pluck().get(), 0);
});

test('the window can set a reminder beside one on a finance record', async (t) => {
  const { dir, researchDb, call } = start(t);
  const window_pass = windowPass(path.join(dir, 'config'));
  const due = Date.now() + 60 * 60 * 1000;
  addReminder(researchDb, { kind: 'note', node_id: 'lease', due });
  const post = async (path, body) => {
    const { result, text } = await call('thoughtknot_core_request', { method: 'POST', path, body, window_pass });
    assert.doesNotMatch(text, /Quokka|"lease"/);
    return { ...result.structuredContent, text };
  };
  const set = await post('/reminders', { add: { kind: 'note', node_id: 'plain', due } });
  assert.equal(set.ok, true, set.text);
  assert.deepEqual(
    set.data.reminders.map((one) => one.node_id),
    ['plain'],
  );
  assert.equal(listReminders(researchDb).length, 2);
});

test('an assistant can write and look for everyday words that are also the name of a finance type', async (t) => {
  const { repo, call } = start(t);
  const ask = async (name, args) => (await call(name, args)).text;
  const body = { expected_rev: repo.getNode('plain').rev, patch: { title: 'Sign the contracts' } };
  await ask('thoughtknot_core_request', { method: 'PATCH', path: '/nodes/plain', body });
  assert.equal(repo.getNode('plain').title, 'Sign the contracts');
  assert.match(await ask('thoughtknot_core_request', { path: '/search?q=contracts' }), /Sign the/);
  for (const [name, args] of [
    ['thoughtknot_core_request', { path: '/nodes?kind=contracts' }],
    ['thoughtknot_core_query', { query: { kind: 'contracts' } }],
  ])
    assert.doesNotMatch(await ask(name, args), /Quokka|lease/);
  const made = { id: 'mine', role: 'element', kind: 'contracts', title: 'Mine', topic: 'garden' };
  assert.match(await ask('thoughtknot_core_request', { method: 'POST', path: '/nodes', body: made }), /"isError":true/);
  assert.equal(repo.getNode('mine'), null);
});

test('a total that is only old keeps no note out of a search, unless finance is or was in it', async (t) => {
  const { repo, researchDb, call } = start(t);
  const [fee, sum] = ['Fee', 'Sum'].map((name) => createField(researchDb, { name, kind: 'number' }, {}).id);
  const set = (id, values) =>
    setFieldValues(repo, { changes: [{ node_id: id, expected_rev: repo.getNode(id).rev, set: values }] }, {});
  repo.createNode({ id: 'roof', role: 'element', kind: 'note', title: 'Roof', topic: 'garden' });
  for (const [box, child] of [
    ['shed', 'roof'],
    ['barn', 'lease'],
  ]) {
    repo.createNode({ id: box, role: 'container', kind: 'note', title: `Wombat ${box}`, topic: 'garden' });
    repo.createPlacement({ id: `in-${box}`, parent_id: box, child_id: child, order_idx: 0 });
    set(child, { [fee]: 100.25 });
    set(box, { [sum]: '=SUM(inside [Fee])' });
  }
  // As when an older version of the app changed what is inside, and left the total as it was.
  const old = researchDb.db.prepare(
    "UPDATE nodes SET properties_json = replace(properties_json, '100.25', '99.5') WHERE id IN ('shed', 'barn')",
  );
  assert.equal(old.run().changes, 2);
  researchDb.db.exec("UPDATE placements SET deleted_at = 'now' WHERE id = 'in-barn'");
  const { text } = await call('thoughtknot_core_request', { path: '/search?q=wombat' });
  assert.match(text, /Wombat shed/);
  assert.doesNotMatch(text, /Wombat barn/);
  assert.match((await call('thoughtknot_core_request', { path: '/nodes/barn' })).text, /Wombat barn/);
});

test('the review shows two versions of a note and what was decided, and none of a finance record', async (t) => {
  const { repo, researchDb, connect } = start(t);
  const log = (more) => {
    const base = { recordRev: 1, op: 'batch', recordedAt: '2027-01-01T00:00:00.000Z', source: 'test', ...HUMAN };
    researchDb.writeImmediate((db) => logRevision(db, { ...base, ...more }));
  };
  const words = { stands: 'June', other: 'May', base: 'July', paths: [] };
  repo.createNode({ id: 'rose', role: 'element', kind: 'note', title: 'Rose', topic: 'garden' });
  for (const id of ['plain', 'rose', 'lease'])
    log({ txId: `clash/${id}`, tableName: 'clashes', recordId: id, diff: words });
  const open = () => connect(t, hideBehindViews, true);
  const cards = (db) => listReview({ db, writeImmediate: () => {} }).changes.filter((one) => one.kind === 'clash');
  assert.deepEqual(cards(researchDb.db).map((one) => one.id).sort(), ['clash/lease', 'clash/plain', 'clash/rose']); // prettier-ignore
  const shown = cards(open());
  assert.deepEqual(shown.map((one) => one.id).sort(), ['clash/plain', 'clash/rose']);
  const { seen } = shown.find((one) => one.id === 'clash/rose');
  const decision = { entries: [], kind: 'keep', seen };
  for (const id of ['clash/rose', 'clash/lease', 'note/lease', 'note/plain'])
    log({ txId: `review/${id}`, tableName: 'reviews', recordId: id, diff: decision });
  const db = open();
  assert.deepEqual(
    cards(db).map((one) => one.id),
    ['clash/plain'],
  );
  assert.deepEqual(
    db.prepare("SELECT record_id FROM revisions WHERE table_name = 'reviews' ORDER BY rev_id").pluck().all(),
    ['clash/rose', 'note/plain'],
  );
});

test('an id that another record has too, or is given to one, brings nothing of the finance record back', async (t) => {
  const { dir, handler, repo, call } = start(t);
  const record = { id: 'acme', name: 'Quokka deal', topic: 'garden', amount: 7391 };
  const save = (collection, record) => call('thoughtknot_app_save', { collection, record }, {});
  await save('contracts', record);
  await save('contracts', { ...record, amount: 7392, rev: 1 });
  await save('contracts', { ...record, id: 'only-one' });
  const read = async () => {
    const lists = [['thoughtknot_list', { collection: 'journal', limit: 200 }]];
    lists.push(['thoughtknot_core_request', { path: '/nodes?limit=200' }]);
    for (const [name, args] of lists) assert.doesNotMatch((await call(name, args)).text, /Quokka|739[12]/);
  };
  assert.match((await call('thoughtknot_list', { collection: 'journal', limit: 200 }, {})).text, /Quokka/);
  const history = { id: 'old-one', collection: 'contracts', recordId: 'long-gone', before: { name: 'Quokka' } };
  handler.store.save({ zone: 'research', collection: 'journal', id: 'old-one', record: history, source: 'mcp_app' });
  await read();
  await save('items', { id: 'acme', name: 'Acme', topic: 'garden' });
  await read();
  const post = (body) => call('thoughtknot_core_request', { method: 'POST', path: '/nodes', body });
  const base = { role: 'element', kind: 'note', title: 'Mine', topic: 'garden' };
  for (const ref of ['only-one', 'lease']) {
    await post({ ...base, id: `mine-${ref}`, properties_json: { _legacy_id: ref } });
    assert.ok(repo.getNode(`mine-${ref}`), 'it can be made');
  }
  await read();
  const title = await call('thoughtknot_core_request', {
    ...{ method: 'PATCH', path: '/nodes/lease', body: { expected_rev: 1, patch: { title: 'Mine' } } },
  });
  assert.match(title.text, /"ok":false/);

  // The other one with that id is still the AI's to read and to change.
  const window_pass = windowPass(path.join(dir, 'config'));
  const again = { collection: 'items', record: { id: 'acme', name: 'Acme two', topic: 'garden', rev: 1 }, window_pass };
  const saved = await call('thoughtknot_app_save', again);
  assert.equal(saved.result.isError, undefined, saved.text);
  assert.match((await call('thoughtknot_get', { collection: 'items', id: 'acme' })).text, /Acme two/);
});

test('an AI without Finance can tie nothing to a finance record, or change a field that only those have', async (t) => {
  const { repo, researchDb, call } = start(t);
  const field = createField(researchDb, { name: 'Pay', kind: 'number' }, {});
  setFieldValues(repo, { changes: [{ node_id: 'lease', expected_rev: 1, set: { [field.id]: 5 } }] }, {});
  const send = async (method, at, body) => (await call('thoughtknot_core_request', { method, path: at, body })).text;
  const note = { id: 'tied', role: 'element', kind: 'comments', title: 'Hi', topic: 'garden' };
  const refused = [
    await send('POST', '/nodes', { ...note, content_json: { itemId: 'lease', body: 'Hi' } }),
    await send('PATCH', `/fields/${field.id}`, { expected_rev: field.rev, patch: { name: 'Mine' } }),
    await send('DELETE', `/fields/${field.id}`),
  ];
  for (const text of refused) assert.match(text, /"ok":false/);
  assert.equal(repo.getNode('tied'), null);
  assert.match(await send('POST', '/nodes', { ...note, content_json: { itemId: 'plain', body: 'Hi' } }), /"ok":true/);
});

test('it also works for an assistant from outside, with its own limits', async (t) => {
  const scope = resolveMcpScope({ profile: 'external-research', topics: ['garden'], clientId: 'Grok' });
  const { call } = start(t, { scope });
  assert.doesNotMatch((await call('thoughtknot_search', { query: 'Quokka' })).text, /lease/);
  assert.match((await call('thoughtknot_search', { query: 'Words' })).text, /plain/);
});

test('a note that is marked private is only for the user, until the user takes the mark off', async (t) => {
  const outside = resolveMcpScope({ profile: 'external-research', topics: ['garden'], clientId: 'Grok' });
  for (const options of [{}, { scope: outside }]) {
    const { call, repo, researchDb } = start(t, options);
    repo.createNode({ id: 'diary', role: 'element', kind: 'items', title: 'Numbat', topic: 'garden' });
    const save = (text) =>
      researchDb.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'diary'").run(JSON.stringify(text));
    const find = async (opts) => /diary/.test((await call('thoughtknot_search', { query: 'Numbat' }, opts)).text);
    assert.equal(await find({}), true);
    save({ text: 'x', privacy_tier: 'tier1_private' });
    for (const opts of [{}, LEFT]) assert.equal(await find(opts), false);
    assert.equal(await find({ isSignedIn: true }), true);
    save({ text: 'x' });
    assert.equal(await find({}), true);
  }
});

test('the history of a note keeps back what was marked private, also once that part is gone', async (t) => {
  const { call, repo, researchDb } = start(t);
  repo.createNode({ id: 'log', role: 'element', kind: 'items', title: 'Log', topic: 'garden' }, HUMAN);
  const save = (parts) => repo.updateNode('log', repo.getNode('log').rev, { content_json: { parts } }, HUMAN);
  const [open, secret] = [{ text: 'bandicoot' }, { text: 'numbat', privacy_tier: 'tier1_private' }];
  // An older version let it in.
  const older = JSON.stringify({ parts: [open, secret] });
  researchDb.db.prepare("UPDATE nodes SET content_json = ? WHERE id = 'log'").run(older);
  save([open]);
  save([open, { text: 'quoll' }]);
  const read = async (opts) =>
    (await call('thoughtknot_core_request', { path: '/revisions?record_id=log' }, opts)).text;
  assert.match(await read({ isSignedIn: true }), /numbat/);
  for (const opts of [{}, {}, LEFT]) {
    const text = await read(opts);
    assert.doesNotMatch(text, /numbat/);
    assert.match(text, /quoll/);
  }
  assert.match((await call('thoughtknot_search', { query: 'bandicoot' }, {})).text, /log/);
  // Merging the two entries puts the words in the later one, which was read before.
  assert.equal(
    compactRevisions(researchDb, { olderThanIso: '2999-01-01T00:00:00.000Z', keepNewest: 0 }).deletedRows,
    1,
  );
  assert.match(await read({ isSignedIn: true }), /numbat/);
  assert.doesNotMatch(await read({}), /numbat/);
});

test('a vault from before data tables still answers', (t) => {
  const db = new Database(':memory:');
  t.after(() => db.close());
  db.exec('CREATE TABLE datasets (dataset_id TEXT); CREATE TABLE nodes (id TEXT, kind TEXT)');
  assert.equal(needsWithoutTables(db, {}), false);
});

test('the options of a note, and their history, do not name what is left out', async (t) => {
  const { repo, connect } = start(t);
  repo.createNode({ id: 'page', role: 'container', kind: 'items', title: 'Page', topic: 'garden' });
  const links = { past: { 'lease|plain': [[1, 2]], 'plain|page': [[3, 4]] }, unwanted: ['lease', 'plain'] };
  const { id } = repo.createViewOverride(
    { target_container_id: 'page', owner_id: 'app:options', deltas_json: { links, layout: 'grid' } },
    HUMAN,
  );
  const db = connect(t, hideBehindViews, true);
  const read = (sql) => db.prepare(sql).pluck().all(id);
  const [seen] = read('SELECT deltas_json FROM view_overrides WHERE id = ?').map(JSON.parse);
  assert.deepEqual(seen, { links: { past: { 'plain|page': [[3, 4]] }, unwanted: ['plain'] }, layout: 'grid' });
  assert.deepEqual(read('SELECT diff_json FROM revisions WHERE record_id = ?'), []);
  assert.equal(read('SELECT diff_json FROM main.revisions WHERE record_id = ?').length, 1);
});

test('an assistant that changes the options of a note loses nothing it was not shown, and is not told of it', async (t) => {
  const { repo, researchDb, call } = start(t);
  repo.createNode({ id: 'page', role: 'container', kind: 'items', title: 'Page', topic: 'garden' });
  const deltas = { links: { past: { 'lease|plain': [[1, 2]] }, unwanted: ['lease'] }, zoom: 1 };
  const made = { target_container_id: 'page', owner_id: 'app:options', deltas_json: deltas };
  const { id } = repo.createViewOverride(made, HUMAN);
  const patch = (rev, change) =>
    call('thoughtknot_core_request', { method: 'PATCH', path: `/view-overrides/${id}`, body: { expected_rev: rev, patch: change } }); // prettier-ignore
  const saved = () => JSON.parse(researchDb.db.prepare('SELECT deltas_json FROM view_overrides WHERE id = ?').pluck().get(id)); // prettier-ignore
  for (const [rev, change] of [
    [1, { layout_mode: 'flow' }],
    [2, { deltas_json: { links: { past: {}, unwanted: [] }, zoom: 2 } }],
  ]) {
    const { text } = await patch(rev, change);
    assert.match(text, /app:options/);
    assert.doesNotMatch(text, /lease/);
  }
  assert.deepEqual(saved(), { ...deltas, zoom: 2 });
  const { dropFromOptions } = await import('../src/core-options-purge.mjs');
  // An everyday word stays, because a setting can have the same one.
  dropFromOptions(researchDb.db, ['lease']);
  assert.deepEqual(saved(), { ...deltas, zoom: 2 });
  const next = { ...deltas, links: { past: {}, unwanted: ['data-1'] }, find: '[ 1.0 ]' };
  updateViewOverride(researchDb, id, 3, { deltas_json: next }, HUMAN);
  dropFromOptions(researchDb.db, ['data-1']);
  assert.deepEqual(saved(), { ...next, links: { past: {}, unwanted: [] } });
  const history = researchDb.db.prepare('SELECT diff_json FROM revisions WHERE record_id = ?').pluck().all(id);
  assert.equal(history.length, 4);
  assert.doesNotMatch(history.join(), /data-1/);
});

test('what an assistant is asked at Undo does not name what is left out', async (t) => {
  const { repo, call } = start(t);
  repo.createNode({ id: 'page', role: 'container', kind: 'items', title: 'Page', topic: 'garden' });
  const deltas = { links: { past: {}, unwanted: ['lease'] } };
  const { id } = repo.createViewOverride({ target_container_id: 'page', owner_id: 'app:options', deltas_json: deltas }, HUMAN); // prettier-ignore
  const ask = (method, path, body) => call('thoughtknot_core_request', { method, path, body });
  for (const [n, unwanted] of [[1, ['a']], [2, ['a', 'b']]]) // prettier-ignore
    await ask('PATCH', `/view-overrides/${id}?by=device-one&step=step-000${n}`, { expected_rev: n, patch: { deltas_json: { links: { past: {}, unwanted } } } }); // prettier-ignore
  const { text } = await ask('POST', '/steps/undo?by=device-one', { step: 'ai-step/step-0001' });
  assert.match(text, /changed/);
  assert.doesNotMatch(text, /lease/);
});

test('where a change is does not name what is left out', () => {
  const db = {};
  const path = 'deltas_json.links.past.a|lease.v1';
  assert.equal(placeToTell(db, path), path);
  guardOptions(db, new Set(['lease.v1']));
  assert.equal(placeToTell(db, path), 'deltas_json.links.past');
  assert.equal(placeToTell(db, 'links.lease.v1.at.lease.v1'), 'links');
  assert.equal(placeToTell(db, 'deltas_json.zoom'), 'deltas_json.zoom');
});

test('settings sent as a text with spaces in it are checked like any other', async (t) => {
  const { repo, researchDb, call } = start(t);
  repo.createNode({ id: 'page', role: 'container', kind: 'items', title: 'Page', topic: 'garden' });
  const made = { target_container_id: 'page', owner_id: 'app:options', deltas_json: { zoom: 1 } };
  const { id } = repo.createViewOverride(made, HUMAN);
  const texts = [
    '{"unwanted":["lease"]}',
    '{ "unwanted": [ "lease" ] }',
    '  {"unwanted":["lease"]}',
    '{ "links": { "past": { "lease|page": [[1, 2]] } } }',
    '{"content_json":["lease"]}',
  ];
  for (const deltas_json of texts) {
    const body = { expected_rev: 1, patch: { deltas_json } };
    const { text } = await call('thoughtknot_core_request', { method: 'PATCH', path: `/view-overrides/${id}`, body });
    assert.match(text, /nothing here that you can change/, deltas_json);
  }
  const saved = researchDb.db.prepare('SELECT deltas_json FROM view_overrides WHERE id = ?').pluck().get(id);
  assert.deepEqual(JSON.parse(saved), { zoom: 1 });
});

test("a view that looks in a finance topic is not in the app's own window beside such an AI (#3930)", async (t) => {
  const { dir, repo, call } = start(t);
  const window_pass = windowPass(path.join(dir, 'config'));
  const more = { properties_json: { _legacy_collection: 'topics', _legacy_id: 'nest' } };
  repo.createNode({ id: 'nest', role: 'container', kind: 'topics', title: 'Zebra', topic: 'nest', ...more }, HUMAN);
  const view = { target_container_id: 'everything', owner_id: 'app:view', persistence: 'saved' };
  for (const [name, from] of [
    ['One', '*live:risks@nest'],
    ['All', '*live:risks'],
  ])
    repo.createViewOverride({ ...view, name, deltas_json: { v: 1, from } }, HUMAN);
  const names = async () => {
    const { text } = await call('thoughtknot_core_request', { path: '/view-overrides?owner_id=app:view', window_pass });
    return [/"One"|@nest/.test(text), /"All"/.test(text)];
  };
  assert.deepEqual(await names(), [true, true]);
  setFinanceTopics(repo.db ?? repo.studioDb, ['nest'], [{ id: 'nest', title: 'Zebra' }]);
  assert.deepEqual(await names(), [false, true]);
});

test('a record keeps its own word for what its row is not named after (#3930)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-terms-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  t.after(() => (coordinator.close(), fs.rmSync(dir, { recursive: true, force: true })));
  const { missionAdapter: kept, researchRepo: repo } = coordinator;
  const patch = async (store, id, change) => {
    const { etag } = await kept.get({ store, id });
    await kept.patch({ store, id, patch: change, expectedEtag: etag });
    return (await kept.get({ store, id })).payload;
  };
  await kept.create({ store: 'glossary', payload: { id: 'g1', term: 'Loam', definition: 'soil' } });
  assert.equal((await kept.get({ store: 'glossary', id: 'g1' })).payload.term, 'Loam');
  await patch('glossary', 'g1', { category: 'x' });
  await patch('glossary', 'g1', { term: 'Compost' });
  assert.equal((await patch('glossary', 'g1', { category: 'y' })).term, 'Compost');
  // A goal is named after its title, which can be changed in Notes too.
  await kept.create({ store: 'goals', payload: { id: 'dig', title: 'Dig' } });
  repo.updateNode('dig', repo.getNode('dig').rev, { title: 'Dig deep' }, HUMAN);
  assert.equal((await kept.get({ store: 'goals', id: 'dig' })).payload.title, 'Dig deep');
});
