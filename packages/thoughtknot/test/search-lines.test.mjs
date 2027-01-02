// proves: storage_contract
// The first word of each line of a note is found, by every search that reads the index of a vault (#3482).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { searchVault } from '../src/vault-search.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';
const ME = { actorKind: 'human', actorId: 'human' };

test('the first word of a line is found by the app and by assistants, and no other word is', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-search-lines-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: dir, ownerRole: 'server', keyHex: 'c3'.repeat(32) });
  const handler = createStudioMcpHandler({
    vaultRoot: dir,
    coordinator,
    configPath: path.join(dir, 'c', 'studio.json'),
  });
  t.after(() => {
    handler.close();
    coordinator.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const { researchDb, researchRepo: repo } = coordinator;
  const note = (id, text, more) =>
    repo.createNode(
      { id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json: { text }, ...more },
      ME,
    );
  note('lines', 'Aardvark\n\nzebra one\n\tÉclair\nice-cream two');
  note('other', 'A nice trice and a path C:\\new\\table');
  note('money', 'Costs\nquokka', { kind: 'contracts' });
  note('asks', 'Ask about it\nquoll [Costs of the lease](tk:note/money)');

  const inVault = (query) => searchVault(researchDb.db, query).map((hit) => hit.record_id);
  const inMission = async (query) => (await coordinator.missionAdapter.search({ query })).items.map((one) => one.id);
  const asAssistant = async (query, more = {}) => {
    const params = { name: 'thoughtknot_core_request', arguments: { path: `/search?q=${encodeURIComponent(query)}` } };
    const { result } = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }, more);
    return JSON.stringify(result);
  };
  for (const query of ['zebra', 'ZEB', 'eclair', 'éclair', 'ice-cream', 'aardvark zebra', 'zebra two']) {
    assert.deepEqual(inVault(query), ['lines'], query);
  }
  for (const query of ['zebra', 'ZEB', 'éclair', 'ice-cream']) assert.match(await asAssistant(query), /"lines"/, query);
  for (const query of ['nzebra zebra one three', 'ebra', 'rice']) assert.deepEqual(inVault(query), [], query);
  assert.deepEqual(inVault('ice'), ['lines'], 'not "nice"');
  assert.deepEqual(inVault('new table'), ['other']);
  // A dash between words is nothing to look for, and alone it finds nothing.
  note('pay', 'Salary - 2024');
  assert.deepEqual(inVault('Salary - 2024'), ['pay']);
  for (const query of ['-', '_', '- -']) assert.deepEqual(inVault(query), [], query);
  assert.match(searchVault(researchDb.db, 'zebra')[0].snippet, /(^|[^\\n])\[zebra\]/);
  assert.equal((await inMission('zebra')).length, 1);

  // What an assistant may not read is still not found, and what stands beside it is.
  const without = { leaveOut: ['finance'] };
  assert.doesNotMatch(await asAssistant('quokka', without), /"money"/);
  assert.match(await asAssistant('quoll', without), /"asks"/);
  assert.doesNotMatch(await asAssistant('costs', without), /"asks"/);
});
