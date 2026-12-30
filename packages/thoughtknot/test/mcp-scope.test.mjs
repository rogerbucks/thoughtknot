import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  EXTERNAL_DEFAULT_COLLECTIONS,
  EXTERNAL_HARD_BLOCKED_COLLECTIONS,
  EXTERNAL_PROPOSE_TOOLS,
  EXTERNAL_READ_TOOLS,
  parseMcpCliArgs,
  resolveMcpScope,
} from '../src/mcp-scope.mjs';
import { APP_URI, createStudioMcpHandler } from '../src/mcp-server.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { deriveCollectionLists } from '../src/type-registry.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const MCP_SERVER_PATH = path.resolve(THIS_DIR, '..', 'src', 'mcp-server.mjs');
const ZONE = 'research';
const UNIFORM_REFUSAL = 'Record not found or out of scope.';

const HARD_DISABLED_TOOLS = [
  'open_thoughtknot',
  'thoughtknot_app_snapshot',
  'thoughtknot_app_save',
  'thoughtknot_app_restore',
  'thoughtknot_app_delete',
  'thoughtknot_backup_status',
  'thoughtknot_backup_now',
  'thoughtknot_core_query',
  'thoughtknot_core_request',
  'thoughtknot_get_derived',
  'thoughtknot_draft_mission',
  'thoughtknot_workback_plan',
  'thoughtknot_workback_propose_steps',
  'thoughtknot_intake_run',
  'thoughtknot_capture_reference',
  'thoughtknot_cite_reference',
  'thoughtknot_list_watchers',
  'thoughtknot_save_watcher',
  'thoughtknot_run_watcher',
  'thoughtknot_test_connection',
  'thoughtknot_propose_record',
  'thoughtknot_propose_page',
  'thoughtknot_compose_page',
  'thoughtknot_propose_container',
  'thoughtknot_propose_placements',
];

function makeKeyHex() {
  return crypto.randomBytes(32).toString('hex');
}

function seedEncryptedVault(vaultRoot, keyHex) {
  const coord = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'mcp', keyHex });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0, disablePrivate: true });
  const vaultId = coord.researchDb.meta().vault_id;
  store.save({
    zone: ZONE,
    collection: 'topics',
    id: 'topic-a',
    record: { id: 'topic-a', name: 'Topic Alpha', role: 'container', default_layout: 'spatial', rev: 1 },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'topics',
    id: 'topic-b',
    record: { id: 'topic-b', name: 'Topic Beta', role: 'container', default_layout: 'spatial', rev: 1 },
    source: 'host',
  });
  const clsKey = 'classification';
  store.save({
    zone: ZONE,
    collection: 'items',
    id: 'note-a1',
    record: {
      id: 'note-a1',
      topic: 'topic-a',
      kind: 'note',
      name: 'Allowed Alpha Note',
      note: 'Contains alphaquery secret-free research detail',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
      [clsKey]: { goal_ids: ['goal-ref-01'], topics: ['topic-a', 'topic-b'], status: 'active' },
      spans: [
        { span_id: 'sp-ok', source_file: 'items/note-a1.md', type: 'text_block_range', start_line: 1, end_line: 2 },
        {
          span_id: 'sp-src',
          source_file: 'sources/ref-01.pdf',
          type: 'text_block_range',
          start_line: 1,
          end_line: 2,
        },
      ],
      source_ids: ['ref-01'],
      email_message_id: 'msg-id-token-01',
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'items',
    id: 'note-a2',
    record: {
      id: 'note-a2',
      topic: 'topic-a',
      kind: 'note',
      name: 'Second Alpha Note',
      note: 'Sibling note in topic-a',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'items',
    id: 'note-b1',
    record: {
      id: 'note-b1',
      topic: 'topic-b',
      kind: 'note',
      name: 'Hidden Beta Note',
      note: 'Contains alphaquery cross-topic text',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'goals',
    id: 'goal-secret',
    record: {
      id: 'goal-secret',
      topic: 'topic-a',
      title: 'Private Mission Goal alphaquery',
      status: 'active',
      trust_status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'sources',
    id: 'ref-secret',
    record: {
      id: 'ref-secret',
      topic: 'topic-a',
      name: 'Imported Email alphaquery',
      note: 'Sensitive email text',
      trust_status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'relations',
    id: 'rel-in-scope',
    record: {
      id: 'rel-in-scope',
      topic: 'topic-a',
      from: 'note-a1',
      to: 'note-a2',
      label: 'supports',
      why: 'In-scope alphaquery relation',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'relations',
    id: 'rel-cross-topic',
    record: {
      id: 'rel-cross-topic',
      topic: 'topic-a',
      from: 'note-a1',
      to: 'note-b1',
      label: 'cross',
      why: 'Cross-topic alphaquery leak',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  store.save({
    zone: ZONE,
    collection: 'relations',
    id: 'rel-to-source',
    record: {
      id: 'rel-to-source',
      topic: 'topic-a',
      from: 'note-a1',
      to: 'sources/ref-secret',
      label: 'cites',
      why: 'Blocked source alphaquery leak',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  coord.close();
  return vaultId;
}

test('CLI flag parser fails closed on invalid profiles, missing topics, conflicts, and blocked collections', () => {
  const def = parseMcpCliArgs([]);
  assert.equal(def.profile, 'trusted');
  assert.equal(def.isExternal, false);
  assert.equal(def.readOnly, false);

  assert.throws(() => parseMcpCliArgs(['--profile', 'unknown']), /Unknown --profile/);
  assert.throws(() => parseMcpCliArgs(['--bogus']), /Unknown CLI flag/);
  assert.throws(() => parseMcpCliArgs(['--profile']), /Missing value/);
  assert.throws(() => parseMcpCliArgs(['--profile', 'external-research']), /requires an explicit --topics/);
  assert.throws(() => parseMcpCliArgs(['--profile', 'external-research', '--topics', ' , ']), /non-empty --topics/);
  assert.throws(() => parseMcpCliArgs(['--profile', 'external-research', '--topics', '../escape']), /Invalid topic id/);
  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 'topic-a', '--read-only', '--allow-propose']),
    /Conflicting flags/,
  );
  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 'topic-a', '--expect-vault-id', ' ']),
    /--expect-vault-id/,
  );
  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 'topic-a', '--client-id', 'bad id!']),
    /--client-id/,
  );

  // Every single one of the 16 LIVE_MISSION_STORES + 7 extra blocked stores is rejected even in --collections.
  const missionStores = deriveCollectionLists().LIVE_MISSION_STORES;
  assert.equal(missionStores.length, 16);
  for (const col of [...new Set([...missionStores, ...EXTERNAL_HARD_BLOCKED_COLLECTIONS])]) {
    assert.throws(
      () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 'topic-a', '--collections', col]),
      /hard-blocked/,
      `Expected ${col} to be hard-blocked`,
    );
  }

  const extDefault = parseMcpCliArgs(['--profile', 'external-research', '--topics', 'topic-a,topic-b']);
  assert.equal(extDefault.readOnly, true);
  assert.equal(extDefault.allowPropose, false);
  assert.deepEqual([...extDefault.collectionList], [...EXTERNAL_DEFAULT_COLLECTIONS]);
  assert.deepEqual([...extDefault.allowedTools], [...EXTERNAL_READ_TOOLS]);

  const extNarrow = parseMcpCliArgs([
    '--profile=external-research',
    '--topics=topic-a',
    '--collections=items,questions',
    '--allow-propose',
    '--client-id=cli-test',
  ]);
  assert.equal(extNarrow.readOnly, false);
  assert.equal(extNarrow.allowPropose, true);
  assert.equal(extNarrow.clientId, 'cli-test');
  assert.deepEqual([...extNarrow.collectionList], ['items', 'questions']);
  assert.deepEqual([...extNarrow.allowedTools], [...EXTERNAL_READ_TOOLS, ...EXTERNAL_PROPOSE_TOOLS]);
});

test('trusted profile default behavior remains unchanged', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-scope-trusted-'));
  try {
    const { handleRequest, close } = createStudioMcpHandler({
      vaultRoot: dir,
      configPath: path.join(dir, 'missing-config.json'),
    });
    try {
      const init = await handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
      assert.ok(init.result.capabilities.resources);
      assert.ok(init.result.capabilities.tools);

      const resList = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'resources/list', params: {} });
      assert.equal(resList.result.resources[0].uri, APP_URI);

      const tools = await handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} });
      const names = new Set(tools.result.tools.map((t) => t.name));
      assert.ok(names.has('open_thoughtknot'));
      assert.ok(names.has('thoughtknot_propose_container'));
      assert.ok(names.has('thoughtknot_propose_placements'));
    } finally {
      close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('external-research enforces fail-closed vault-id, zero ambient config, read-only SQLite, tool/resource blocks, isolation, and audit logs', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-scope-ext-'));
  const cfgDir = path.join(dir, 'ambient-config');
  fs.mkdirSync(cfgDir, { recursive: true });
  const cfgPath = path.join(cfgDir, 'thoughtknot.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      vaultRoot: '/nonexistent-ambient-vault',
      sqlcipherUrl: 'http://127.0.0.1:8788',
      sqlcipherKeychainService: 'ambient.service',
      sqlcipherKeychainAccount: 'ambient.account',
    }),
  );
  const keyHex = makeKeyHex();
  const vaultRoot = path.join(dir, 'vault');
  const vaultId = seedEncryptedVault(vaultRoot, keyHex);

  // Mismatching --expect-vault-id refuses startup.
  const badScope = resolveMcpScope({
    profile: 'external-research',
    topics: 'topic-a',
    vaultRoot,
    expectVaultId: 'wrong-vault-id',
  });
  assert.throws(
    () =>
      createStudioMcpHandler({
        scope: badScope,
        researchKeyHex: keyHex,
        configPath: cfgPath,
      }),
    /Vault identity mismatch/,
  );

  // Subprocess CLI refuses missing --topics and mismatched --expect-vault-id cleanly with exit 1.
  const cliNoTopics = spawnSync(process.execPath, [MCP_SERVER_PATH, '--profile', 'external-research'], {
    encoding: 'utf8',
    env: { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' },
  });
  assert.equal(cliNoTopics.status, 1);
  assert.match(cliNoTopics.stderr, /--topics/);

  const cliBadId = spawnSync(
    process.execPath,
    [
      MCP_SERVER_PATH,
      '--profile',
      'external-research',
      '--topics',
      'topic-a',
      '--vault',
      vaultRoot,
      '--expect-vault-id',
      'wrong-id',
    ],
    { encoding: 'utf8', env: { ...process.env, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', THOUGHTKNOT_RESEARCH_KEY: keyHex } },
  );
  assert.equal(cliBadId.status, 1);
  assert.match(cliBadId.stderr, /Vault identity mismatch/);

  // Valid read-only external-research handler with ambient config & fetch trap.
  let fetchCalled = false;
  const auditEvents = [];
  const scope = resolveMcpScope({
    profile: 'external-research',
    topics: 'topic-a',
    vaultRoot,
    expectVaultId: vaultId,
    clientId: 'ext-cli-1',
  });
  const handler = createStudioMcpHandler({
    scope,
    researchKeyHex: keyHex,
    configPath: cfgPath,
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error('Must never fetch ambient SQLCipher adapter');
    },
    auditWriter: (e) => auditEvents.push(e),
  });
  try {
    // Zero ambient config, no missionAdapter, no private/, SQLite truly read-only.
    assert.equal(fetchCalled, false);
    assert.equal(handler.coordinator.missionAdapter, null);
    assert.equal(handler.coordinator.researchDb.db.readonly, true);
    assert.equal(fs.existsSync(path.join(vaultRoot, 'private')), false);
    assert.throws(
      () => handler.coordinator.researchDb.db.exec("UPDATE vault_meta SET value = 'x' WHERE key = 'change_seq'"),
      /readonly|SQLITE_READONLY/i,
    );

    // Initialize omits resources capability; resources/* are rejected.
    const init = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.deepEqual(init.result.capabilities, { tools: { listChanged: true } });
    const rl = await handler.handleRequest({ jsonrpc: '2.0', id: 2, method: 'resources/list', params: {} });
    assert.equal(rl.error.code, -32601);
    const rr = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/read',
      params: { uri: APP_URI },
    });
    assert.equal(rr.error.code, -32601);

    // tools/list contains ONLY the 4 read tools.
    const tools = await handler.handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} });
    assert.deepEqual(tools.result.tools.map((t) => t.name).sort(), [...EXTERNAL_READ_TOOLS].sort());

    // Every hard-disabled tool (including #3263 container/placement tools and propose tools) is rejected.
    for (const toolName of [...HARD_DISABLED_TOOLS, ...EXTERNAL_PROPOSE_TOOLS]) {
      const resp = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 100,
        method: 'tools/call',
        params: { name: toolName, arguments: { topic: 'topic-a' } },
      });
      assert.equal(resp.error?.code, -32602, `Expected ${toolName} to be rejected on direct tools/call`);
    }

    // thoughtknot_list_types filters strictly to allowed collections.
    const typesRes = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'thoughtknot_list_types', arguments: {} },
    });
    const returnedTypeIds = typesRes.result.structuredContent.types.map((t) => t.id);
    assert.ok(returnedTypeIds.includes('items'));
    for (const blocked of EXTERNAL_HARD_BLOCKED_COLLECTIONS) {
      assert.ok(!returnedTypeIds.includes(blocked), `Expected ${blocked} excluded from list_types`);
    }

    // Uniform refusal (no existence oracle) across missing, cross-topic, and hard-blocked lookups.
    const cases = [
      { collection: 'items', id: 'does-not-exist' },
      { collection: 'items', id: 'note-b1' },
      { collection: 'goals', id: 'goal-secret' },
      { collection: 'sources', id: 'ref-secret' },
    ];
    for (const c of cases) {
      const r = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'thoughtknot_get', arguments: c },
      });
      assert.equal(r.result.isError, true);
      assert.equal(r.result.content[0].text, UNIFORM_REFUSAL);
    }

    // Allowed thoughtknot_get strips Mission/source references and cross-topic tags.
    const okGet = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: { name: 'thoughtknot_get', arguments: { collection: 'items', id: 'note-a1' } },
    });
    const got = okGet.result.structuredContent.record;
    assert.equal(got.id, 'note-a1');
    assert.deepEqual(got.classification.goal_ids, []);
    assert.deepEqual(got.classification.topics, ['topic-a']);
    assert.equal(got.source_ids, undefined);
    assert.equal(got.email_message_id, undefined);
    assert.deepEqual(
      got.spans.map((s) => s.span_id),
      ['sp-ok'],
    );

    // thoughtknot_list filters cross-topic & blocked relations and refuses blocked collections.
    const relList = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: { name: 'thoughtknot_list', arguments: { collection: 'relations' } },
    });
    assert.deepEqual(
      relList.result.structuredContent.records.map((r) => r.id),
      ['rel-in-scope'],
    );
    const blockedList = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'thoughtknot_list', arguments: { collection: 'goals' } },
    });
    assert.equal(blockedList.result.isError, true);
    assert.equal(blockedList.result.content[0].text, UNIFORM_REFUSAL);

    // FTS5 thoughtknot_search isolates topics & collections (edges live in `edges`, not `nodes_fts`).
    const srch = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'thoughtknot_search', arguments: { query: 'alphaquery' } },
    });
    const hitIds = srch.result.structuredContent.results.map((r) => `${r.collection}/${r.record_id}`).sort();
    assert.deepEqual(hitIds, ['items/note-a1']);

    const srchBlocked = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'thoughtknot_search', arguments: { query: 'alphaquery', collection: 'sources' } },
    });
    assert.equal(srchBlocked.result.isError, true);
    assert.equal(srchBlocked.result.content[0].text, UNIFORM_REFUSAL);

    const srchGoal = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/call',
      params: { name: 'thoughtknot_search', arguments: { query: 'alphaquery', goalId: 'goal-secret' } },
    });
    assert.equal(srchGoal.result.isError, true);
    assert.equal(srchGoal.result.content[0].text, UNIFORM_REFUSAL);

    // Audit log contains metadata only — never record bodies or search queries.
    assert.ok(auditEvents.length > 0);
    for (const evt of auditEvents) {
      assert.equal(evt.profile, 'external-research');
      assert.equal(evt.client_id, 'ext-cli-1');
      assert.ok(evt.ts && evt.tool && evt.status);
      const serialized = JSON.stringify(evt);
      assert.ok(!serialized.includes('alphaquery'));
      assert.ok(!serialized.includes('secret-free'));
      assert.ok(!serialized.includes(keyHex));
    }
  } finally {
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('external-research --allow-propose enforces not checked, topic scoping, and --client-id provenance', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-scope-prop-'));
  const keyHex = makeKeyHex();
  const vaultRoot = path.join(dir, 'vault');
  const vaultId = seedEncryptedVault(vaultRoot, keyHex);

  const scope = resolveMcpScope({
    profile: 'external-research',
    topics: 'topic-a',
    allowPropose: true,
    vaultRoot,
    expectVaultId: vaultId,
    clientId: 'ext-writer-2',
  });
  const handler = createStudioMcpHandler({
    scope,
    researchKeyHex: keyHex,
    configPath: path.join(dir, 'missing.json'),
  });
  try {
    assert.equal(handler.coordinator.researchDb.db.readonly, false);
    const tools = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    assert.deepEqual(
      tools.result.tools.map((t) => t.name).sort(),
      [...EXTERNAL_READ_TOOLS, ...EXTERNAL_PROPOSE_TOOLS].sort(),
    );

    // Out-of-scope topic write & overwrite refused uniformly.
    const badTopic = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'thoughtknot_propose_note', arguments: { name: 'Leak', topic: 'topic-b' } },
    });
    assert.equal(badTopic.result.isError, true);
    assert.equal(badTopic.result.content[0].text, UNIFORM_REFUSAL);

    const overwriteBeta = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'thoughtknot_propose_note', arguments: { id: 'note-b1', name: 'Hijack', topic: 'topic-a' } },
    });
    assert.equal(overwriteBeta.result.isError, true);
    assert.equal(overwriteBeta.result.content[0].text, UNIFORM_REFUSAL);

    // Official spoof refused.
    const spoof = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'thoughtknot_propose_note', arguments: { name: 'Bad', status: 'official' } },
    });
    assert.equal(spoof.result.isError, true);

    // Valid note proposal forces not checked, strips goal_ids, and stamps provenance.
    const created = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_propose_note',
        arguments: {
          id: 'note-ext-1',
          name: 'External Draft',
          note: 'Draft body',
          goal_ids: ['goal-secret'],
        },
      },
    });
    assert.equal(created.result.structuredContent.trust_status, 'not checked');
    const storedNote = handler.store.get(ZONE, 'items', 'note-ext-1');
    assert.equal(storedNote.topic, 'topic-a');
    assert.equal(storedNote.trust_status, 'not checked');
    assert.equal(storedNote.created_by_kind, 'ai');
    assert.equal(storedNote.client_id, 'ext-writer-2');
    assert.equal(storedNote.properties.external_client_id, 'ext-writer-2');
    assert.deepEqual(storedNote.classification.goal_ids, []);

    // Valid connector works; cross-topic or blocked endpoint refused uniformly.
    const goodRel = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_propose_connector',
        arguments: { id: 'rel-ext-1', from: 'note-ext-1', to: 'note-a1', label: 'relates' },
      },
    });
    assert.equal(goodRel.result.structuredContent.trust_status, 'not checked');
    const storedRel = handler.store.get(ZONE, 'relations', 'rel-ext-1');
    assert.equal(storedRel.properties.external_client_id, 'ext-writer-2');
    assert.equal(storedRel.properties.created_by_kind, 'ai');

    const badRelCross = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_propose_connector',
        arguments: { id: 'rel-bad-1', from: 'note-ext-1', to: 'note-b1', label: 'leak' },
      },
    });
    assert.equal(badRelCross.result.isError, true);
    assert.equal(badRelCross.result.content[0].text, UNIFORM_REFUSAL);

    const badRelSrc = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_propose_connector',
        arguments: { id: 'rel-bad-2', from: 'note-ext-1', to: 'sources/ref-secret', label: 'leak' },
      },
    });
    assert.equal(badRelSrc.result.isError, true);
    assert.equal(badRelSrc.result.content[0].text, UNIFORM_REFUSAL);

    // Container and placement proposals remain hard-disabled even when --allow-propose is enabled.
    for (const blockedTool of ['thoughtknot_propose_container', 'thoughtknot_propose_placements']) {
      const resp = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: blockedTool, arguments: { title: 'Blocked', parent_id: 'topic-a', placements: [] } },
      });
      assert.equal(resp.error?.code, -32602);
    }
  } finally {
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
