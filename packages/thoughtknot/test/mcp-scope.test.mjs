import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { HIDDEN } from '../src/embed-privacy.mjs';
import { writeEmbed } from '../web/note-embed-line.js';
import {
  EXTERNAL_DEFAULT_COLLECTIONS,
  EXTERNAL_HARD_BLOCKED_COLLECTIONS,
  EXTERNAL_PROPOSE_TOOLS,
  EXTERNAL_READ_TOOLS,
  parseMcpCliArgs,
  resolveMcpScope,
} from '../src/mcp-scope.mjs';
import { OPEN_TO_ASSISTANTS, dispatchMcpCoreRequest } from '../src/mcp-core-dispatch.mjs';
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
  'thoughtknot_app_language',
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
  'thoughtknot_change_fastmail_key',
  'thoughtknot_propose_page',
  'thoughtknot_compose_page',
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

  // Fail-closed checks for --allow-create-topics and --topic-prefix (#3285).
  assert.throws(
    () => parseMcpCliArgs(['--allow-create-topics', '--topic-prefix', 'ext-']),
    /require --profile external-research/,
  );
  assert.throws(() => parseMcpCliArgs(['--topic-prefix', 'ext-']), /require --profile external-research/);
  assert.throws(
    () => parseMcpCliArgs(['--profile', 'external-research', '--topics', 'topic-a', '--allow-create-topics']),
    /requires --allow-propose/,
  );
  assert.throws(
    () =>
      parseMcpCliArgs([
        '--profile',
        'external-research',
        '--topics',
        'topic-a',
        '--read-only',
        '--allow-create-topics',
        '--topic-prefix',
        'ext-',
      ]),
    /requires --allow-propose/,
  );
  assert.throws(
    () =>
      parseMcpCliArgs([
        '--profile',
        'external-research',
        '--topics',
        'topic-a',
        '--allow-propose',
        '--topic-prefix',
        'ext-',
      ]),
    /--topic-prefix requires --allow-create-topics/,
  );
  assert.throws(
    () =>
      parseMcpCliArgs([
        '--profile',
        'external-research',
        '--topics',
        'topic-a',
        '--allow-propose',
        '--allow-create-topics',
      ]),
    /--topic-prefix/,
  );
  for (const badPrefix of [
    '',
    'a-',
    'ext',
    'EXT-',
    '-ext-',
    'ext/*-',
    'ext/sub-',
    'ext with-',
    `a${'b'.repeat(32)}-`,
  ]) {
    assert.throws(
      () =>
        parseMcpCliArgs([
          '--profile',
          'external-research',
          '--topics',
          'topic-a',
          '--allow-propose',
          '--allow-create-topics',
          `--topic-prefix=${badPrefix}`,
        ]),
      /--topic-prefix/,
      `Expected invalid prefix "${badPrefix}" to be rejected`,
    );
  }
  const extTopics = parseMcpCliArgs([
    '--profile=external-research',
    '--topics=topic-a',
    '--allow-propose',
    '--allow-create-topics',
    '--topic-prefix=ext_1-',
  ]);
  assert.equal(extTopics.allowCreateTopics, true);
  assert.equal(extTopics.topicPrefix, 'ext_1-');
  assert.equal(EXTERNAL_PROPOSE_TOOLS.length, 5);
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
    env: { ...process.env, HOME: dir, THOUGHTKNOT_DISABLE_KEYCHAIN: '1' },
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
    {
      encoding: 'utf8',
      env: { ...process.env, HOME: dir, THOUGHTKNOT_DISABLE_KEYCHAIN: '1', THOUGHTKNOT_RESEARCH_KEY: keyHex },
    },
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

    // A note that isn't there gets the same answer as one that is hidden.
    for (const missing of ['note-none', 'items/note-none']) {
      for (const [name, args] of [
        ['thoughtknot_propose_connector', { from: 'note-ext-1', to: missing, label: 'none' }],
        ['thoughtknot_propose_note', { name: 'Child', parent_id: missing }],
        ['thoughtknot_propose_placements', { parent_id: 'note-ext-1', placements: [{ child_id: missing }] }],
      ]) {
        const params = { name, arguments: args };
        const answer = await handler.handleRequest({ jsonrpc: '2.0', id: 9, method: 'tools/call', params });
        assert.equal(answer.result.isError, true);
        assert.equal(answer.result.content[0].text, UNIFORM_REFUSAL, `${name} ${missing}`);
      }
    }

    // Hard-blocked tools (including propose_page and compose_page) remain disabled even with --allow-propose.
    for (const blockedTool of ['thoughtknot_propose_page', 'thoughtknot_compose_page', 'thoughtknot_get_derived']) {
      const resp = await handler.handleRequest({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: blockedTool, arguments: { title: 'Blocked', pageId: 'p1', topic: 'topic-a' } },
      });
      assert.equal(resp.error?.code, -32602);
    }

    // Without --allow-create-topics, creating topics via propose_record or propose_container is uniformly refused.
    const denyTopicRec = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: {
        name: 'thoughtknot_propose_record',
        arguments: { collection: 'topics', record: { id: 'ext-nope', name: 'Nope' } },
      },
    });
    assert.equal(denyTopicRec.result.isError, true);
    assert.equal(denyTopicRec.result.content[0].text, UNIFORM_REFUSAL);

    const denyTopicContainer = await handler.handleRequest({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'thoughtknot_propose_container', arguments: { kind: 'topic', id: 'ext-nope', title: 'Nope' } },
    });
    assert.equal(denyTopicContainer.result.isError, true);
    assert.equal(denyTopicContainer.result.content[0].text, UNIFORM_REFUSAL);
  } finally {
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('external-research --allow-create-topics enforces prefixed topic isolation, scoped proposals, provenance, and human placement protection', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-scope-pfx-'));
  const keyHex = makeKeyHex();
  const vaultRoot = path.join(dir, 'vault');
  const vaultId = seedEncryptedVault(vaultRoot, keyHex);

  // Seed a human-owned placement on topic-a and a lookalike topic to catch LIKE wildcard bugs (`_` vs `X`).
  const setupCoord = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'host', keyHex });
  const setupStore = new SqliteVaultStore(vaultRoot, { coordinator: setupCoord, autoLockMs: 0, disablePrivate: true });
  setupStore.save({
    zone: ZONE,
    collection: 'topics',
    id: 'extXp-secret',
    record: { id: 'extXp-secret', name: 'Wildcard Lookalike', role: 'container', default_layout: 'spatial', rev: 1 },
    source: 'host',
  });
  setupStore.save({
    zone: ZONE,
    collection: 'items',
    id: 'note-lookalike',
    record: {
      id: 'note-lookalike',
      topic: 'extXp-secret',
      kind: 'note',
      name: 'Wildcard Leak',
      note: 'pfxsearchtoken lookalike must stay hidden',
      trust_status: 'not checked',
      status: 'not checked',
      rev: 1,
    },
    source: 'host',
  });
  setupCoord.researchDb.writeImmediate((db) => {
    db.prepare(
      `INSERT INTO placements (id,parent_id,child_id,x,y,w,h,col,order_idx,col_span,row_span,tab_order,frozen_snapshot_id,properties_json,created_by_kind,rev)
       VALUES ('place-human-1','topic-a','note-a1',0,0,NULL,NULL,NULL,0,1,1,NULL,NULL,'{"source":"page"}','human',1)`,
    ).run();
  });
  setupCoord.close();

  const auditEvents = [];
  const scope = resolveMcpScope({
    profile: 'external-research',
    topics: 'topic-a',
    allowPropose: true,
    allowCreateTopics: true,
    topicPrefix: 'ext_p-',
    vaultRoot,
    expectVaultId: vaultId,
    clientId: 'ext-pfx-client',
  });
  const handler = createStudioMcpHandler({
    scope,
    researchKeyHex: keyHex,
    configPath: path.join(dir, 'missing.json'),
    auditWriter: (e) => auditEvents.push(e),
  });
  const call = (tool, args) =>
    handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } });

  try {
    // 1. Prefixed topic creation via propose_record works and is immediately readable.
    const tRec = await call('thoughtknot_propose_record', {
      collection: 'topics',
      record: { id: 'ext_p-lab', name: 'Prefixed Lab pfxsearchtoken' },
    });
    assert.ok(!tRec.result.isError, tRec.result.content[0].text);
    const gotTopic = await call('thoughtknot_get', { collection: 'topics', id: 'ext_p-lab' });
    assert.equal(gotTopic.result.structuredContent.record.id, 'ext_p-lab');
    assert.equal(gotTopic.result.structuredContent.record.trust_status, 'not checked');
    assert.equal(gotTopic.result.structuredContent.record.created_by_kind, 'ai');
    assert.equal(gotTopic.result.structuredContent.record.properties.external_client_id, 'ext-pfx-client');

    // 2. Omitted or unprefixed topic IDs are uniformly refused (no existence oracle).
    for (const badRec of [
      { name: 'No ID' },
      { id: 'unprefixed-topic', name: 'Bad' },
      { id: 'topic-b', name: 'Hijack' },
    ]) {
      const r = await call('thoughtknot_propose_record', { collection: 'topics', record: badRec });
      assert.equal(r.result.isError, true);
      assert.equal(r.result.content[0].text, UNIFORM_REFUSAL);
    }

    // 3. Prefixed topic creation via propose_container (explicit + auto-prefixed omitted ID).
    const tCont = await call('thoughtknot_propose_container', {
      kind: 'topic',
      title: 'Auto Prefixed Topic pfxsearchtoken',
    });
    assert.ok(!tCont.result.isError, tCont.result.content[0].text);
    const autoTopicId = tCont.result.structuredContent.id;
    assert.ok(autoTopicId.startsWith('ext_p-'), `Expected auto-prefixed topic id, got ${autoTopicId}`);
    assert.equal(tCont.result.structuredContent.trust_status, 'not checked');
    assert.equal(tCont.result.structuredContent.created_by_kind, 'ai');
    assert.equal(tCont.result.structuredContent.external_client_id, 'ext-pfx-client');

    const badContTopic = await call('thoughtknot_propose_container', {
      kind: 'topic',
      id: 'topic-b',
      title: 'Hijack',
    });
    assert.equal(badContTopic.result.isError, true);
    assert.equal(badContTopic.result.content[0].text, UNIFORM_REFUSAL);

    // 4. Hard-blocked collections & official spoof refused via propose_record.
    for (const blockedCol of ['goals', 'assets', 'sources', 'recipes', 'now']) {
      const r = await call('thoughtknot_propose_record', {
        collection: blockedCol,
        record: { id: `${blockedCol}-1`, title: 'Blocked', name: 'Blocked' },
      });
      assert.equal(r.result.isError, true);
      assert.equal(r.result.content[0].text, UNIFORM_REFUSAL, `Expected uniform refusal for ${blockedCol}`);
    }
    const spoofRec = await call('thoughtknot_propose_record', {
      collection: 'questions',
      record: { id: 'q-spoof', topic: 'ext_p-lab', question: 'Spoof?', status: 'official' },
    });
    assert.equal(spoofRec.result.isError, true);

    // 5. Out-of-scope record overwrite refused uniformly via propose_record.
    const hijackRec = await call('thoughtknot_propose_record', {
      collection: 'items',
      record: { id: 'note-b1', topic: 'ext_p-lab', name: 'Hijack' },
    });
    assert.equal(hijackRec.result.isError, true);
    assert.equal(hijackRec.result.content[0].text, UNIFORM_REFUSAL);

    // 6. Propose notes, questions, decisions, plans inside the new prefixed topic.
    const noteRes = await call('thoughtknot_propose_note', {
      id: 'note-pfx-1',
      topic: 'ext_p-lab',
      name: 'Prefixed Note',
      note: 'Body with pfxsearchtoken inside prefixed topic',
    });
    assert.ok(!noteRes.result.isError, noteRes.result.content[0].text);
    const relRes = await call('thoughtknot_propose_connector', {
      id: 'rel-pfx-1',
      topic: 'ext_p-lab',
      from: 'note-pfx-1',
      to: 'note-a1',
      label: 'links',
    });
    assert.ok(!relRes.result.isError, relRes.result.content[0].text);
    assert.equal(handler.store.get(ZONE, 'relations', 'rel-pfx-1').properties.external_client_id, 'ext-pfx-client');
    const qRes = await call('thoughtknot_propose_record', {
      collection: 'questions',
      record: { id: 'q-pfx-1', topic: 'ext_p-lab', question: 'Does pfxsearchtoken work?' },
    });
    assert.ok(!qRes.result.isError, qRes.result.content[0].text);
    const dRes = await call('thoughtknot_propose_record', {
      collection: 'decisions',
      record: { id: 'd-pfx-1', topic: 'ext_p-lab', title: 'Decision pfxsearchtoken' },
    });
    assert.ok(!dRes.result.isError, dRes.result.content[0].text);
    const pRes = await call('thoughtknot_propose_record', {
      collection: 'plans',
      record: { id: 'p-pfx-1', topic: 'ext_p-lab', title: 'Plan pfxsearchtoken' },
    });
    assert.ok(!pRes.result.isError, pRes.result.content[0].text);
    for (const [col, recId] of [
      ['items', 'note-pfx-1'],
      ['questions', 'q-pfx-1'],
      ['decisions', 'd-pfx-1'],
      ['plans', 'p-pfx-1'],
    ]) {
      const rec = handler.store.get(ZONE, col, recId);
      assert.equal(rec.topic, 'ext_p-lab');
      assert.equal(rec.trust_status, 'not checked');
      assert.equal(rec.created_by_kind, 'ai');
      assert.equal(rec.properties.external_client_id, 'ext-pfx-client');
    }

    // 7. FTS5 search includes live prefixed topics while blocking wildcard lookalike (`extXp-secret`).
    const srch = await call('thoughtknot_search', { query: 'pfxsearchtoken' });
    const hitIds = srch.result.structuredContent.results.map((r) => `${r.collection}/${r.record_id}`);
    assert.ok(hitIds.includes('items/note-pfx-1'));
    assert.ok(hitIds.includes('questions/q-pfx-1'));
    assert.ok(hitIds.includes('decisions/d-pfx-1'));
    assert.ok(hitIds.includes('plans/p-pfx-1'));
    assert.ok(hitIds.includes('topics/ext_p-lab'));
    assert.ok(hitIds.includes(`topics/${autoTopicId}`));
    assert.ok(!hitIds.includes('items/note-lookalike'), 'SQL LIKE underscore wildcard must not leak');
    const lookalikeGet = await call('thoughtknot_get', { collection: 'topics', id: 'extXp-secret' });
    assert.equal(lookalikeGet.result.isError, true);
    assert.equal(lookalikeGet.result.content[0].text, UNIFORM_REFUSAL);

    // 8. Scoped container creation with in-scope child succeeds; out-of-scope child or mission kind refuses atomically.
    const goodCont = await call('thoughtknot_propose_container', {
      id: 'grp-pfx-1',
      kind: 'grouping',
      title: 'Scoped Group',
      topic: 'ext_p-lab',
      children: [{ child_id: 'note-pfx-1' }],
    });
    assert.ok(!goodCont.result.isError, goodCont.result.content[0].text);
    const contProps = JSON.parse(goodCont.result.structuredContent.container.properties_json);
    assert.equal(contProps.external_client_id, 'ext-pfx-client');
    const childPlcProps = JSON.parse(goodCont.result.structuredContent.placements[0].properties_json);
    assert.equal(childPlcProps.external_client_id, 'ext-pfx-client');

    const badMission = await call('thoughtknot_propose_container', {
      id: 'msn-blocked',
      kind: 'mission',
      title: 'Blocked Mission',
      topic: 'ext_p-lab',
    });
    assert.equal(badMission.result.isError, true);
    assert.equal(badMission.result.content[0].text, UNIFORM_REFUSAL);

    const badContChild = await call('thoughtknot_propose_container', {
      id: 'grp-should-not-exist',
      kind: 'grouping',
      title: 'Atomic Fail',
      topic: 'ext_p-lab',
      children: [{ child_id: 'note-b1' }],
    });
    assert.equal(badContChild.result.isError, true);
    assert.equal(badContChild.result.content[0].text, UNIFORM_REFUSAL);
    assert.equal(handler.store.get(ZONE, 'containers', 'grp-should-not-exist'), null);

    // 9. Scoped placements enforce parent & child scope and preserve replace_ai_only human-placement protection.
    const badParent = await call('thoughtknot_propose_placements', {
      parent_id: 'topic-b',
      placements: [{ child_id: 'note-pfx-1' }],
    });
    assert.equal(badParent.result.isError, true);
    assert.equal(badParent.result.content[0].text, UNIFORM_REFUSAL);

    const badChildPlc = await call('thoughtknot_propose_placements', {
      parent_id: 'ext_p-lab',
      placements: [{ child_id: 'note-b1' }],
    });
    assert.equal(badChildPlc.result.isError, true);
    assert.equal(badChildPlc.result.content[0].text, UNIFORM_REFUSAL);

    const replaceRes = await call('thoughtknot_propose_placements', {
      parent_id: 'topic-a',
      mode: 'replace_ai_only',
      placements: [{ child_id: 'note-a2' }],
    });
    assert.ok(!replaceRes.result.isError, replaceRes.result.content[0].text);
    assert.ok(replaceRes.result.structuredContent.protected_placement_ids.includes('place-human-1'));
    const aiPlcProps = JSON.parse(
      replaceRes.result.structuredContent.placements.find((p) => p.child_id === 'note-a2').properties_json,
    );
    assert.equal(aiPlcProps.external_client_id, 'ext-pfx-client');
    assert.equal(aiPlcProps.created_by_kind, 'ai');

    // 10. Audit events cover all 5 propose tools cleanly without leaking bodies or queries.
    const auditedTools = new Set(auditEvents.map((e) => e.tool));
    for (const t of EXTERNAL_PROPOSE_TOOLS) {
      assert.ok(auditedTools.has(t), `Expected ${t} in audit events`);
    }
    const auditBlob = JSON.stringify(auditEvents);
    assert.ok(!auditBlob.includes('pfxsearchtoken'));
    assert.ok(!auditBlob.includes(keyHex));
  } finally {
    handler.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('external-research is told only that something is hidden where a text shows a note of another topic', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-scope-embed-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const keyHex = makeKeyHex();
  const vaultRoot = path.join(dir, 'vault');
  const vaultId = seedEncryptedVault(vaultRoot, keyHex);
  const coordinator = new StudioSqliteCoordinator({ vaultRoot, ownerRole: 'mcp', keyHex });
  const store = new SqliteVaultStore(vaultRoot, { coordinator, autoLockMs: 0, disablePrivate: true });
  const line = (id) => writeEmbed({ id, as: 'chart' });
  const note = `${line('note-a1')}\n\n${line('note-b1')}`;
  const record = { id: 'note-a9', topic: 'topic-a', kind: 'note', name: 'Shows two', note, rev: 1 };
  store.save({ zone: ZONE, collection: 'items', id: 'note-a9', record, source: 'host' });
  store.close();
  coordinator.close();
  const scope = resolveMcpScope({
    profile: 'external-research',
    topics: 'topic-a',
    vaultRoot,
    expectVaultId: vaultId,
    clientId: 'ext-embed',
  });
  const handler = createStudioMcpHandler({ scope, researchKeyHex: keyHex, configPath: path.join(dir, 'none.json') });
  t.after(() => handler.close());
  const params = { name: 'thoughtknot_get', arguments: { collection: 'items', id: 'note-a9' } };
  const answer = await handler.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/call', params });
  const text = JSON.stringify(answer);
  assert.ok(text.includes(line('note-a1')));
  assert.ok(text.includes(HIDDEN));
  assert.doesNotMatch(text, /note-b1/);
});

test('each route is open or closed to assistants by choice', () => {
  const dir = path.resolve(THIS_DIR, '..', 'src');
  const files = fs.readdirSync(dir).filter((name) => /^server-core-.*\.mjs$/.test(name));
  const code = files.map((name) => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n');
  const words = code.matchAll(/rest(?: [!=]== |\.startsWith\()['`]\/([a-z-]+)|\/\^\\\/([a-z-]+)/g);
  const found = [...new Set([...words].map((m) => m[1] ?? m[2]))];
  assert.ok(found.length > 20);
  // Let assistants in through OPEN_TO_ASSISTANTS once that is safe. Otherwise add the route here.
  const closed = [
    'api',
    'bin',
    'data',
    'checks',
    'groups',
    'reminders',
    'drafts',
    'typing-key',
    'look',
    'tables',
    'files',
    'loads',
    'exports',
    'places',
    'reasons',
    'review',
    'history',
    'latest-notes',
    'research',
  ];
  assert.deepEqual(
    found.filter((word) => OPEN_TO_ASSISTANTS.has(word) === closed.includes(word)),
    [],
  );
});

test("a closed route answers an assistant as if it wasn't there, and still works in the user's own window", async (t) => {
  // Without a database an open route gets as far as saying so.
  const status = async (isAppWindow) =>
    (await dispatchMcpCoreRequest(1, { path: '/nodes' }, { isAppWindow, coordinator: {} })).result.structuredContent
      .status;
  assert.deepEqual([await status(false), await status(true)], [503, 503]);
  OPEN_TO_ASSISTANTS.delete('nodes');
  t.after(() => OPEN_TO_ASSISTANTS.add('nodes'));
  assert.deepEqual([await status(false), await status(true)], [404, 503]);
});
