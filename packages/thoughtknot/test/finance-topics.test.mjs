// proves: security_contract
// What is in a topic that the user marked as Finance is left out for an AI without Finance (#3584).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listHistory } from '../src/core-repo-history.mjs';
import { setFinanceTopics } from '../src/finance-topics.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

test('no answer, total or history tells an AI without Finance what is in a marked topic', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-finance-topics-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  const configPath = path.join(dir, 'config', 'studio.json');
  const handler = createStudioMcpHandler({ vaultRoot: dir, coordinator, configPath });
  t.after(() => {
    handler.close();
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { researchDb, researchRepo: repo } = coordinator;
  const add = (id, title, topic, more = {}) =>
    repo.createNode({ id, role: 'element', kind: 'note', title, topic, ...more });
  add('pay', 'Wombat salary', 'money');
  add('also', 'Wombat bonus', 'garden', { content_json: JSON.stringify({ classification: { topics: ['money'] } }) });
  add('rose', 'Numbat rose', 'garden');
  const call = async (name, args, opts) => {
    const params = { name, arguments: args };
    const { result } = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }, opts);
    return JSON.stringify(result);
  };
  const LEFT = { leaveOut: ['finance'] };
  const asks = [
    ['thoughtknot_search', { query: 'Wombat' }],
    ['thoughtknot_core_request', { path: '/nodes?limit=100' }],
    ['thoughtknot_core_request', { path: '/nodes/pay' }],
    ['thoughtknot_core_request', { path: '/revisions?limit=500' }],
    ['thoughtknot_core_request', { path: '/history' }],
    ['thoughtknot_core_query', { query: { limit: 200 } }],
  ];
  const read = async () => (await Promise.all(asks.map(([name, args]) => call(name, args, LEFT)))).join(' ');
  assert.match(await read(), /Wombat/, 'before the mark it is there to find');

  const topics = [{ id: 'money', title: 'Money' }];
  setFinanceTopics(researchDb, ['money'], topics);
  const seen = await read();
  assert.doesNotMatch(seen, /Wombat salary|Wombat bonus|finance_topics|Finance topic/);
  assert.match(seen, /Numbat/);
  // It can't change what is there, or put something new or old into the topic.
  await call(
    'thoughtknot_core_request',
    { method: 'POST', path: '/nodes', body: { id: 'new', role: 'element', kind: 'note', title: 'x', topic: 'money' } },
    LEFT,
  );
  await call(
    'thoughtknot_core_request',
    { method: 'PATCH', path: '/nodes/rose', body: { expected_rev: 1, topic: 'money' } },
    LEFT,
  );
  assert.equal(repo.getNode('rose').topic, 'garden');
  assert.equal(researchDb.db.prepare("SELECT count(*) FROM nodes WHERE id = 'new'").pluck().get(), 0);

  setFinanceTopics(researchDb, [], topics);
  assert.match(await read(), /Wombat salary/);
});

test('a topic whose id reads like a setting does not break the history', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-finance-words-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  t.after(() => {
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const topics = ['region', 'currency', 'language'].map((id) => ({ id, title: id }));
  setFinanceTopics(coordinator.researchDb, ['region', 'currency', 'language'], topics);
  const { changes } = listHistory(coordinator.researchDb, {});
  const said = changes.flatMap(({ setting, parts }) => (setting ? parts : [])).map(({ now }) => now);
  assert.deepEqual(said, ['Yes', 'Yes', 'Yes']);
});
