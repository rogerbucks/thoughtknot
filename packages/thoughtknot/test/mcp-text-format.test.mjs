// proves: mcp_read_text_format_and_core_query_allowlist
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AppSettingsStore } from '../src/app-settings.mjs';
import { QUERY_ALLOWLIST } from '../src/core-repo-helpers.mjs';
import { createStudioMcpHandler } from '../src/mcp-handlers.mjs';
import {
  MAX_TEXT_BYTES,
  formatCoreQueryText,
  formatDerivedText,
  formatListText,
  formatRecordText,
  formatSearchText,
  formatTypesText,
  formatWatchersText,
} from '../src/mcp-text-format.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { saveWatcher } from '../src/watcher-engine.mjs';

process.env.THOUGHTKNOT_DISABLE_KEYCHAIN = '1';

const TEST_KEY = crypto.randomBytes(32).toString('hex');
const byteLen = (s) => Buffer.byteLength(s, 'utf8');

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-mcp-text-'));
  const vaultRoot = path.join(root, 'vault');
  const cfgDir = path.join(root, 'cfg');
  fs.mkdirSync(vaultRoot, { recursive: true });
  fs.mkdirSync(cfgDir, { recursive: true });
  const coord = new StudioSqliteCoordinator({ vaultRoot, keyHex: TEST_KEY });
  const store = new SqliteVaultStore(vaultRoot, { coordinator: coord, autoLockMs: 0 });
  const settingsStore = new AppSettingsStore({ configDir: cfgDir });
  const mcp = createStudioMcpHandler({ vaultRoot, coordinator: coord, store, settingsStore });
  const cleanup = () => {
    mcp.close();
    coord.close();
    fs.rmSync(root, { recursive: true, force: true });
  };
  return { coord, store, mcp, cleanup };
}

function callTool(mcp, id, name, args = {}) {
  return mcp.handleRequest({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
}

test('formatters preserve first summary line, include readable details, and cap at 12 KB', () => {
  const many = Array.from({ length: 200 }, (_, i) => ({
    id: `rec-${String(i).padStart(3, '0')}`,
    name: `Energy Storage Note ${i} ⚡`,
    topic: 'grid',
    trust_status: 'not checked',
    status: 'active',
    due_date: '2027-03-15',
    note: `Detailed grid note body ${'x'.repeat(110)}`,
  }));
  const listText = formatListText('items', many, { total: 200, offset: 0, limit: 200, hasMore: false });
  assert.ok(listText.startsWith('Listed 200 of 200 record(s) in items (offset=0, limit=200, hasMore=false).\n'));
  assert.match(
    listText,
    /- rec-000 \| Energy Storage Note 0 ⚡ \[topic=grid, trust=not checked, status=active, due=2027-03-15\] — /,
  );
  assert.ok(byteLen(listText) <= MAX_TEXT_BYTES, `listText exceeded 12 KB: ${byteLen(listText)}`);
  assert.match(listText, /\.\.\. \(\+\d+ more truncated; paginate with offset\/limit\)/);
  assert.equal(listText.includes('"records"'), false);

  const bigRec = { id: 'big-1', name: 'Oversized', note: '🔋'.repeat(5000) };
  const recText = formatRecordText('items', 'big-1', bigRec);
  assert.ok(recText.startsWith('Loaded items/big-1 from research/.\n'));
  assert.ok(byteLen(recText) <= MAX_TEXT_BYTES, `recText exceeded 12 KB: ${byteLen(recText)}`);
  assert.match(recText, /\.\.\. \(\+\d+ bytes truncated; paginate with offset\/limit\)/);

  const searchText = formatSearchText('grid', [
    { collection: 'items', record_id: 'n-1', title: 'Solar Inverter', snippet: 'Matched [grid] spec' },
  ]);
  assert.equal(
    searchText,
    'Found 1 research match(es) for "grid".\n- items/n-1 | Solar Inverter — Matched [grid] spec',
  );

  const coreText = formatCoreQueryText('kv_v1', [
    { id: 'c-1', role: 'element', kind: 'note', title: 'Grid Spec', topic: 'grid', trust_status: 'working' },
  ]);
  assert.equal(
    coreText,
    'Queried 1 core node(s) via kv_v1.\n- c-1 | element/note | Grid Spec [topic=grid, trust=working]',
  );

  const typesFull = formatTypesText(
    [{ id: 'items', group: 'workspace', writable: true, fields: [] }],
    [],
    'full',
    false,
  );
  assert.ok(typesFull.startsWith('Listed 1 data type(s) (full).\n'));
  assert.match(typesFull, /"items"/);

  const derivedSum = formatDerivedText('Net equity: AUD 1,000', {
    detail: 'summary',
    sectionCounts: { assets: { net_equity: 1000 }, spend_plan: { crunch_months: 0 } },
  });
  assert.ok(derivedSum.startsWith('Net equity: AUD 1,000\nSections: '));
  assert.match(derivedSum, /assets=/);

  const watchersText = formatWatchersText(
    [{ id: 'w-1', name: 'Grid Alerts', enabled: false, trust_level: 'not checked', source: { adapter: 'rss' } }],
    [{ template_id: 'cyber-cisa-kev' }],
  );
  assert.equal(
    watchersText,
    'Found 1 watcher(s) and 1 template(s).\n- w-1 | Grid Alerts [disabled, adapter=rss, trust=not checked]\nTemplates: cyber-cisa-kev',
  );
});

test('MCP read tools echo readable records in content[0].text while keeping structuredContent intact', async () => {
  const { coord, store, mcp, cleanup } = makeTempEnv();
  try {
    store.save({
      zone: 'research',
      collection: 'topics',
      id: 'topic-energy',
      record: { id: 'topic-energy', name: 'Energy Research' },
      source: 'mcp',
    });
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-alpha',
      record: {
        id: 'note-alpha',
        topic: 'topic-energy',
        name: 'Alpha Battery Spec',
        note: 'Lithium iron phosphate thermal threshold notes.',
        trust_status: 'not checked',
      },
      source: 'mcp',
    });
    saveWatcher(store, {
      zone: 'research',
      watcher: {
        id: 'watch-alpha',
        name: 'Alpha Feed Watcher',
        topic: 'topic-energy',
        enabled: false,
        source: { adapter: 'json_feed', url: 'https://example.com/feed.json', allowed_hosts: ['example.com'] },
      },
      source: 'mcp_watcher_config',
    });
    coord.researchRepo.createNode({
      id: 'core-node-1',
      role: 'element',
      kind: 'note',
      title: 'Core Energy Node',
      topic: 'topic-energy',
      actorKind: 'human',
      actorId: 'tester',
    });

    // tools/list confirms thoughtknot_list_types is registered and core_query documents allowlist
    const toolsRes = await mcp.handleRequest({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const tools = toolsRes.result.tools;
    assert.ok(
      tools.some((t) => t.name === 'thoughtknot_list_types'),
      'thoughtknot_list_types must be registered',
    );
    const coreTool = tools.find((t) => t.name === 'thoughtknot_core_query');
    assert.match(coreTool.description, /role\/kind/);
    assert.match(coreTool.description, /thoughtknot_list/);
    for (const field of QUERY_ALLOWLIST) {
      assert.ok(coreTool.description.includes(field), `core_query description missing field: ${field}`);
    }

    // thoughtknot_list
    const listRes = await callTool(mcp, 2, 'thoughtknot_list', { collection: 'items' });
    assert.match(listRes.result.content[0].text, /^Listed 1 of 1 record\(s\) in items/);
    assert.match(listRes.result.content[0].text, /note-alpha \| Alpha Battery Spec/);
    assert.equal(listRes.result.content[0].text.includes('"records"'), false);
    assert.equal(listRes.result.structuredContent.records[0].id, 'note-alpha');

    // thoughtknot_get
    const getRes = await callTool(mcp, 3, 'thoughtknot_get', { collection: 'items', id: 'note-alpha' });
    assert.match(getRes.result.content[0].text, /^Loaded items\/note-alpha from research\/\./);
    assert.match(getRes.result.content[0].text, /"Alpha Battery Spec"/);
    assert.equal(getRes.result.structuredContent.record.id, 'note-alpha');

    // thoughtknot_search
    const searchRes = await callTool(mcp, 4, 'thoughtknot_search', { query: 'thermal' });
    assert.match(searchRes.result.content[0].text, /^Found \d+ research match\(es\) for "thermal"\./);
    assert.match(searchRes.result.content[0].text, /items\/note-alpha \| Alpha Battery Spec/);
    assert.ok(searchRes.result.structuredContent.results.length >= 1);

    // thoughtknot_core_query (valid)
    const coreRes = await callTool(mcp, 5, 'thoughtknot_core_query', {
      grammar: 'kv_v1',
      query: 'kind:note topic:topic-energy limit:10',
    });
    assert.match(coreRes.result.content[0].text, /^Queried \d+ core node\(s\) via kv_v1\./);
    assert.match(coreRes.result.content[0].text, /core-node-1 \| .*\/note \| Core Energy Node/);
    assert.ok(coreRes.result.structuredContent.nodes.some((n) => n.id === 'core-node-1'));

    // thoughtknot_core_query rejecting type:topic lists allowlisted fields
    const badCore = await callTool(mcp, 6, 'thoughtknot_core_query', {
      grammar: 'kv_v1',
      query: 'type:topic limit:20',
    });
    assert.equal(badCore.result.isError, true);
    const errText = badCore.result.content[0].text;
    assert.match(errText, /Field "type" is not in the declarative query allowlist\./);
    for (const field of QUERY_ALLOWLIST) {
      assert.ok(errText.includes(field), `Error message missing allowlisted field: ${field}`);
    }
    assert.match(errText, /content\.\*\/properties\.\*/);

    // thoughtknot_list_types (summary and full)
    const typesSum = await callTool(mcp, 7, 'thoughtknot_list_types', {});
    assert.match(typesSum.result.content[0].text, /^Listed \d+ data type\(s\) and \d+ view\(s\) \(summary\)\./);
    assert.match(typesSum.result.content[0].text, /- items \(workspace, writable\)/);
    assert.match(typesSum.result.content[0].text, /Views:/);
    assert.ok(typesSum.result.structuredContent.types.length > 0);

    const typesFull = await callTool(mcp, 8, 'thoughtknot_list_types', {
      detail: 'full',
      group: 'workspace',
      includeViews: false,
    });
    assert.match(typesFull.result.content[0].text, /^Listed \d+ data type\(s\) \(full\)\./);
    assert.match(typesFull.result.content[0].text, /"items"/);
    assert.ok(byteLen(typesFull.result.content[0].text) <= MAX_TEXT_BYTES);

    // thoughtknot_get_derived (summary, full, and section)
    const derSum = await callTool(mcp, 9, 'thoughtknot_get_derived', {});
    assert.match(derSum.result.content[0].text, /Net equity:/);
    assert.match(derSum.result.content[0].text, /\nSections: /);
    assert.equal(derSum.result.structuredContent.detail, 'summary');

    const derFull = await callTool(mcp, 10, 'thoughtknot_get_derived', { detail: 'full' });
    assert.match(derFull.result.content[0].text, /Net equity:/);
    assert.match(derFull.result.content[0].text, /"spend_plan"/);
    assert.ok(byteLen(derFull.result.content[0].text) <= MAX_TEXT_BYTES);
    assert.equal(derFull.result.structuredContent.detail, 'full');

    const derSec = await callTool(mcp, 11, 'thoughtknot_get_derived', { section: 'assets' });
    assert.match(derSec.result.content[0].text, /"assets"/);
    assert.deepEqual(Object.keys(derSec.result.structuredContent.derived), ['assets']);

    // thoughtknot_list_watchers
    const watchRes = await callTool(mcp, 12, 'thoughtknot_list_watchers', {});
    assert.match(watchRes.result.content[0].text, /^Found 1 watcher\(s\) and \d+ template\(s\)\./);
    assert.match(watchRes.result.content[0].text, /watch-alpha \| Alpha Feed Watcher \[disabled, adapter=/);
    assert.match(watchRes.result.content[0].text, /Templates: /);
    assert.equal(watchRes.result.structuredContent.watchers[0].id, 'watch-alpha');
  } finally {
    cleanup();
  }
});
