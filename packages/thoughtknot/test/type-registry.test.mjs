// proves: type_registry_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { applyBackupImport } from '../src/backup-import.mjs';
import { CoreRepository, validateDeclarativeQuery } from '../src/core-repo.mjs';
import { searchCoreNodes } from '../src/core-repo-search-groupings.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { ALLOWED_READ_COLLECTIONS, APP_WRITABLE_COLLECTIONS, LIVE_MISSION_STORES } from '../src/mcp-tools-schema.mjs';
import { PLANNING_CITING_COLLECTIONS, RESEARCH_CITING_COLLECTIONS } from '../src/references.mjs';
import {
  ALL_COLLECTIONS,
  LATER_COLLECTIONS,
  MISSION_COLLECTIONS,
  RESTORED_COLLECTIONS,
  REV_CHECKED_COLLECTIONS,
  TRUSTED_COLLECTIONS,
  WORKSPACE_COLLECTIONS,
} from '../src/schema.mjs';
import { createResearchKeyProvider } from '../src/key-ring.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import {
  BUILTIN_TYPES,
  buildDefaultRecord,
  deriveCollectionLists,
  extractSearchableText,
  getQueryableFieldKeys,
  getTypeDef,
  listTypes,
  registerDataType,
} from '../src/type-registry.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(THIS_DIR, '..', 'src');
const T0 = '2026-12-30T00:00:00.000Z';

const EXPECTED_LIVE_MISSION = [
  'now',
  'goals',
  'outcomes',
  'objectives',
  'strategic_goals',
  'outcome_specs',
  'recurring_items',
  'schedule',
  'spend_ongoing',
  'spend_one_off',
  'assets',
  'contracts',
  'people',
  'glossary',
  'risks',
  'issues',
  'situations',
];

function makeResearchRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-typereg-core-'));
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const studioDb = openResearchDb({ dbPath: path.join(dir, 'research.sqlite'), keyProvider: provider });
  return { dir, studioDb, repo: new CoreRepository(studioDb) };
}

test('type-registry covers all 48 collections with 100% allowlist parity and all 17 live Mission stores r/w', () => {
  assert.equal(BUILTIN_TYPES.length, 48);
  assert.equal(ALL_COLLECTIONS.length, 48);
  assert.equal(new Set(ALL_COLLECTIONS).size, 48);
  assert.equal(WORKSPACE_COLLECTIONS.length, 17);
  assert.equal(LATER_COLLECTIONS.length, 10);
  assert.equal(MISSION_COLLECTIONS.length, 16);
  assert.equal(RESTORED_COLLECTIONS.length, 27);
  assert.equal(MISSION_COLLECTIONS.includes('goals'), false);
  assert.equal(ALL_COLLECTIONS.includes('goals'), true);

  const derived = deriveCollectionLists();
  assert.deepEqual(WORKSPACE_COLLECTIONS, derived.WORKSPACE_COLLECTIONS);
  assert.deepEqual(LATER_COLLECTIONS, derived.LATER_COLLECTIONS);
  assert.deepEqual(MISSION_COLLECTIONS, derived.MISSION_COLLECTIONS);
  assert.deepEqual(RESTORED_COLLECTIONS, derived.RESTORED_COLLECTIONS);
  assert.deepEqual(ALL_COLLECTIONS, derived.ALL_COLLECTIONS);
  assert.deepEqual([...REV_CHECKED_COLLECTIONS].sort(), [...derived.REV_CHECKED_COLLECTIONS].sort());
  assert.deepEqual([...TRUSTED_COLLECTIONS].sort(), [...derived.TRUSTED_COLLECTIONS].sort());
  assert.deepEqual([...ALLOWED_READ_COLLECTIONS].sort(), [...derived.ALLOWED_READ_COLLECTIONS].sort());
  assert.deepEqual([...APP_WRITABLE_COLLECTIONS].sort(), [...derived.APP_WRITABLE_COLLECTIONS].sort());
  assert.deepEqual(LIVE_MISSION_STORES, EXPECTED_LIVE_MISSION);
  assert.deepEqual([...RESEARCH_CITING_COLLECTIONS].sort(), [...derived.RESEARCH_CITING_COLLECTIONS].sort());
  assert.deepEqual([...PLANNING_CITING_COLLECTIONS].sort(), [...derived.PLANNING_CITING_COLLECTIONS].sort());

  // Critical fix: ALL 16 LIVE_MISSION_STORES must be both readable and writable.
  for (const store of EXPECTED_LIVE_MISSION) {
    const def = getTypeDef(store);
    assert.ok(def, `Missing type definition for ${store}`);
    assert.equal(def.liveMission, true, `${store} must have liveMission: true`);
    assert.equal(def.readable, true, `${store} must be readable`);
    assert.equal(def.writable, true, `${store} must be writable`);
    assert.equal(ALLOWED_READ_COLLECTIONS.has(store), true, `${store} missing from ALLOWED_READ_COLLECTIONS`);
    assert.equal(APP_WRITABLE_COLLECTIONS.has(store), true, `${store} missing from APP_WRITABLE_COLLECTIONS`);
  }

  assert.equal(listTypes({ trusted: true }).length, 37);
  assert.equal(TRUSTED_COLLECTIONS.has('decisions'), true);
  for (const store of EXPECTED_LIVE_MISSION) {
    assert.equal(TRUSTED_COLLECTIONS.has(store), true, `${store} must be trust-gated by default`);
  }
  for (const optOut of ['journal', 'provenance', 'layout', 'layouts', 'placements', 'outputs', 'captures', 'copies']) {
    assert.equal(TRUSTED_COLLECTIONS.has(optOut), false, `${optOut} must opt out of trust gating`);
  }
  assert.equal(listTypes({ revChecked: true }).length, 16);
  assert.equal(listTypes({ citable: 'research' }).length, 5);
  assert.equal(listTypes({ citable: 'planning' }).length, 16);
});

test('backup-import covers all 48 collections and explicitly reports unknown collections', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-typereg-backup-'));
  try {
    const store = new VaultStore(dir, { autoLockMs: 0 });
    const collections = {};
    for (const col of ALL_COLLECTIONS) {
      if (col === 'topics') {
        collections[col] = [{ id: 't-all', name: 'All Types', rev: 1 }];
      } else if (RESTORED_COLLECTIONS.includes(col)) {
        collections[col] = [
          { id: `rec-${col}`, topic: 't-all', title: `Sample ${col}`, name: `Sample ${col}`, rev: 1 },
        ];
      } else {
        collections[col] = [{ id: `rec-${col}`, title: `Sample ${col}`, name: `Sample ${col}`, rev: 1 }];
      }
    }
    collections.bogus_future_store = [{ id: 'x1', title: 'Ignored' }];

    const dry = applyBackupImport(store, { format: 'thoughtknot-backup', version: 2, collections }, { dryRun: true });
    assert.equal(dry.counts.totalInFile, 48);
    assert.equal(dry.counts.add, 48);
    assert.equal(dry.counts.skipped, 0);
    assert.equal(dry.counts.skippedCollections, 1);
    assert.deepEqual(dry.skippedCollections, [
      { collection: 'bogus_future_store', count: 1, reason: 'Unknown collection not in registry.' },
    ]);

    const applied = applyBackupImport(
      store,
      { format: 'thoughtknot-backup', version: 2, collections },
      { dryRun: false },
    );
    assert.equal(applied.counts.added, 48);
    assert.equal(applied.counts.skippedCollections, 1);
    assert.ok(store.get('research', 'goals', 'rec-goals'));
    assert.ok(store.get('research', 'spend_one_off', 'rec-spend_one_off'));
    assert.ok(store.get('research', 'files', 'rec-files'));
    assert.ok(store.get('research', 'entities', 'rec-entities'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('registerDataType updates allowlists, defaults, queryable field keys, and searchable text', () => {
  registerDataType({
    id: 'custom_widget_tmp',
    label: 'Widget',
    icon: '🧩',
    group: 'system',
    readable: true,
    writable: true,
    liveMission: false,
    citable: false,
    revChecked: false,
    trusted: false,
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true, searchable: true },
      { key: 'widget_rank', label: 'Rank', type: 'number', queryable: true },
      { key: 'widget_blurb', label: 'Blurb', type: 'textarea', searchable: true },
      { key: 'widget_enabled', label: 'Enabled', type: 'boolean' },
      { key: 'tags', label: 'Tags', type: 'tags' },
    ],
  });

  const derived = deriveCollectionLists();
  assert.equal(derived.ALL_COLLECTIONS.includes('custom_widget_tmp'), true);
  assert.equal(derived.ALLOWED_READ_COLLECTIONS.has('custom_widget_tmp'), true);
  assert.equal(derived.APP_WRITABLE_COLLECTIONS.has('custom_widget_tmp'), true);

  const defRec = buildDefaultRecord('custom_widget_tmp', { id: 'w-1', topic: 't1' });
  assert.equal(defRec.id, 'w-1');
  assert.equal(defRec.title, 'New Widget');
  assert.equal(defRec.widget_enabled, false);
  assert.deepEqual(defRec.tags, []);
  assert.equal(defRec.rev, 1);

  assert.equal(getQueryableFieldKeys().has('widget_rank'), true);
  assert.equal(
    extractSearchableText('custom_widget_tmp', { title: 'Dial', widget_blurb: 'Fine tuned', secret: 'skip' }),
    'Dial\nFine tuned',
  );

  assert.throws(() => registerDataType({ id: 'Bad-Id', group: 'system', fields: [] }), TypeError);
  assert.throws(
    () =>
      registerDataType({
        id: 'bad_qkey',
        group: 'system',
        fields: [{ key: 'badKey', label: 'Bad', type: 'text', queryable: true }],
      }),
    TypeError,
  );
});

test('safe guard_v1 and kv_v1 json_extract filtering works on queryable fields and blocks injection', () => {
  const { dir, studioDb, repo } = makeResearchRepo();
  try {
    repo.createNode(
      {
        id: 'n-alice',
        role: 'element',
        kind: 'note',
        title: 'Vendor Review',
        topic: 'ops',
        content_json: { owner: 'Alice', amount: 150, summary: 'Annual cloud renewal' },
        properties_json: { severity: 'high', widget_rank: 7 },
      },
      { now: T0 },
    );
    repo.createNode(
      {
        id: 'n-bob',
        role: 'element',
        kind: 'note',
        title: 'Minor Note',
        topic: 'ops',
        content_json: { owner: 'Bob', amount: 25 },
        properties_json: { severity: 'low', widget_rank: 2 },
      },
      { now: T0 },
    );

    // kv_v1 bare & scoped queryable JSON filters
    assert.deepEqual(
      repo.queryNodes('owner=Alice limit=10', 'kv_v1').map((r) => r.id),
      ['n-alice'],
    );
    assert.deepEqual(
      repo.queryNodes('content.amount>=100 limit=10', 'kv_v1').map((r) => r.id),
      ['n-alice'],
    );
    assert.deepEqual(
      repo.queryNodes('properties.severity=high limit=10', 'kv_v1').map((r) => r.id),
      ['n-alice'],
    );

    // guard_v1 queryable JSON filters + sort
    const gRes = repo.queryNodes(
      {
        where: [{ field: 'properties.widget_rank', op: '>=', value: 5 }],
        sort: { field: 'content.amount', dir: 'desc' },
        limit: 10,
      },
      'guard_v1',
    );
    assert.deepEqual(
      gRes.map((r) => r.id),
      ['n-alice'],
    );

    // searchCoreNodes safe filters
    const sRes = searchCoreNodes(studioDb, { q: 'cloud', filters: { owner: 'Alice' } });
    assert.deepEqual(
      sRes.results.map((r) => r.id),
      ['n-alice'],
    );
    assert.throws(
      () => searchCoreNodes(studioDb, { filters: { 'secret_field); DROP TABLE nodes;--': 'x' } }),
      /not in the declarative query allowlist/,
    );

    // Reject unknown keys and SQL injection in both grammars and sort
    assert.throws(
      () =>
        validateDeclarativeQuery({ where: [{ field: 'not_queryable', op: '=', value: 'x' }], limit: 5 }, 'guard_v1', {
          privacyTier: 'tier2_research',
        }),
      /not in the declarative query allowlist/,
    );
    assert.throws(
      () =>
        validateDeclarativeQuery(
          { where: [{ field: 'content.owner', op: '=', value: 'Alice' }], sort: { field: 'evil_col' }, limit: 5 },
          'guard_v1',
          { privacyTier: 'tier2_research' },
        ),
      /not in the declarative query allowlist/,
    );
    assert.throws(
      () => validateDeclarativeQuery('content.not_allowed=x limit=5', 'kv_v1', { privacyTier: 'tier2_research' }),
      /not in the declarative query allowlist/,
    );
    assert.throws(
      () =>
        validateDeclarativeQuery("owner=Alice' OR 1=1;-- limit=5", 'kv_v1', {
          privacyTier: 'tier2_research',
        }),
      /Raw SQL is banned/,
    );
  } finally {
    studioDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildMcpAppHtml inlines window.__TK_TYPE_REGISTRY__, stays free of unsafe sinks and Studio copy, and obeys line cap', () => {
  const html = buildMcpAppHtml();
  assert.ok(html.includes('window.__TK_TYPE_REGISTRY__'), 'buildMcpAppHtml must inline __TK_TYPE_REGISTRY__');
  assert.equal(html.includes('{{TYPE_REGISTRY_JS}}'), false, 'placeholder must be replaced');

  // Execute the inlined type-registry IIFE inside a sandboxed VM context to confirm browser compatibility.
  const start = html.lastIndexOf('<script>', html.indexOf('window.__TK_TYPE_REGISTRY__ = {'));
  assert.ok(start >= 0, 'inlined type-registry script block must be present');
  const scriptEnd = html.indexOf('</script>', start);
  const scriptSrc = html.slice(html.indexOf('>', start) + 1, scriptEnd);
  const sandbox = { window: {} };
  vm.runInNewContext(scriptSrc, sandbox);
  const reg = sandbox.window.__TK_TYPE_REGISTRY__;
  assert.ok(reg, 'sandbox must expose window.__TK_TYPE_REGISTRY__');
  assert.equal(reg.BUILTIN_TYPES.length, 48);
  assert.equal(reg.listTypes({ liveMission: true }).length, 17);
  assert.equal(reg.getQueryableFieldKeys().has('owner'), true);

  for (const name of [
    'type-registry-defs.mjs',
    'type-registry.mjs',
    'schema.mjs',
    'mcp-tools-schema.mjs',
    'references.mjs',
    'backup-import.mjs',
    'core-repo-helpers.mjs',
    'core-repo-search-groupings.mjs',
    'mcp-html.mjs',
  ]) {
    const text = fs.readFileSync(path.join(SRC_DIR, name), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 385, `${name} has ${lines} lines (> 385)`);
    assert.equal(
      /\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\s*[=(]/.test(text),
      false,
      `${name} uses unsafe sink`,
    );
  }

  // Zero "Studio" copy in new registry modules.
  for (const name of ['type-registry-defs.mjs', 'type-registry.mjs']) {
    const text = fs.readFileSync(path.join(SRC_DIR, name), 'utf8');
    assert.equal(/\bstudio\b/i.test(text), false, `${name} must not contain Studio copy`);
  }
});
