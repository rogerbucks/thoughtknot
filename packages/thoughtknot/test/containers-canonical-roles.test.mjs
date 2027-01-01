// proves: canonical_container_roles
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { CoreRepository, computeConfirmDigest } from '../src/core-repo.mjs';
import { buildCanonicalBundleFromLegacy } from '../src/legacy-migrate-map.mjs';
import { buildMcpAppHtml } from '../src/mcp-html.mjs';
import { ALLOWED_READ_COLLECTIONS, APP_WRITABLE_COLLECTIONS } from '../src/mcp-tools-schema.mjs';
import { applyMigrations, getLatestSchemaVersion, openEncryptedSqlite } from '../src/sqlite-engine.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import {
  BUILTIN_TYPES,
  defaultLayoutForCollection,
  getTypeDef,
  listTypes,
  roleForCollection,
} from '../src/type-registry.mjs';
import { VaultStore } from '../src/vault-store.mjs';

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(THIS_DIR, '..', 'src');
const MIGRATIONS_DIR = path.join(SRC_DIR, 'migrations');
const CONTAINER_COLS = ['topics', 'pages', 'containers', 'sections', 'missions'];
const T0 = '2026-12-30T00:00:00.000Z';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function openVault(prefix = 'tk-roles-') {
  const dir = makeTempDir(prefix);
  const keyHex = crypto.randomBytes(32).toString('hex');
  const coord = new StudioSqliteCoordinator({ vaultRoot: dir, keyHex });
  const store = new SqliteVaultStore(dir, { coordinator: coord, autoLockMs: 0 });
  return { dir, coord, store, db: coord.researchDb.db, repo: coord.researchRepo };
}

test('type-registry exposes canonical role and defaultLayout for all built-in types and r/w container collections', () => {
  assert.equal(BUILTIN_TYPES.length, 47);

  for (const def of BUILTIN_TYPES) {
    const registered = getTypeDef(def.id);
    if (CONTAINER_COLS.includes(def.id)) {
      assert.equal(registered.role, 'container', `${def.id} must have role=container`);
      assert.equal(roleForCollection(def.id), 'container');
      const expectedLayout = def.id === 'topics' ? 'spatial' : 'flow';
      assert.equal(registered.defaultLayout, expectedLayout);
      assert.equal(defaultLayoutForCollection(def.id), expectedLayout);
    } else if (def.id === 'livelists') {
      assert.equal(registered.role, 'lens');
      assert.equal(roleForCollection('livelists'), 'lens');
      assert.equal(defaultLayoutForCollection('livelists'), null);
    } else {
      assert.equal(registered.role, 'element', `${def.id} must default to role=element`);
      assert.equal(roleForCollection(def.id), 'element');
      assert.equal(defaultLayoutForCollection(def.id), null);
    }
  }

  assert.equal(roleForCollection('unknown_collection'), 'element');
  assert.equal(defaultLayoutForCollection('unknown_collection'), null);
  assert.deepEqual(
    listTypes({ role: 'container' })
      .map((t) => t.id)
      .sort(),
    [...CONTAINER_COLS].sort(),
  );
  assert.deepEqual(
    listTypes({ role: 'lens' }).map((t) => t.id),
    ['livelists'],
  );

  for (const col of ['containers', 'sections', 'missions']) {
    const def = getTypeDef(col);
    assert.equal(def.readable, true, `${col} must be readable`);
    assert.equal(def.writable, true, `${col} must be writable`);
    assert.equal(ALLOWED_READ_COLLECTIONS.has(col), true, `${col} missing from ALLOWED_READ_COLLECTIONS`);
    assert.equal(APP_WRITABLE_COLLECTIONS.has(col), true, `${col} missing from APP_WRITABLE_COLLECTIONS`);
    const fieldKeys = new Set(def.fields.map((f) => f.key));
    for (const key of ['default_layout', 'default_chrome', 'nesting_style']) {
      assert.ok(fieldKeys.has(key), `${col} missing field ${key}`);
    }
  }
});

test('legacy-migrate-map reuses registry helpers without duplicated role sets', () => {
  const src = fs.readFileSync(path.join(SRC_DIR, 'legacy-migrate-map.mjs'), 'utf8');
  assert.equal(/\bCONTAINER_COLS\b/.test(src), false, 'legacy-migrate-map must not duplicate CONTAINER_COLS');
  assert.equal(/\bLENS_COLS\b/.test(src), false, 'legacy-migrate-map must not duplicate LENS_COLS');
  assert.match(src, /roleForCollection/);

  const dir = makeTempDir('tk-roles-legmap-');
  const bundleDir = path.join(dir, 'bundle');
  const legacy = new VaultStore(dir, { autoLockMs: 0 });
  try {
    legacy.save({ zone: 'research', collection: 'topics', id: 't-1', record: { name: 'Topic One', rev: 1 } });
    legacy.save({
      zone: 'research',
      collection: 'pages',
      id: 'p-1',
      record: { topic: 't-1', title: 'Page One', rev: 1 },
    });
    legacy.save({
      zone: 'research',
      collection: 'containers',
      id: 'c-1',
      record: { topic: 't-1', title: 'Box One', rev: 1 },
    });
    legacy.save({
      zone: 'research',
      collection: 'sections',
      id: 's-1',
      record: { topic: 't-1', title: 'Sec One', rev: 1 },
    });
    legacy.save({
      zone: 'research',
      collection: 'missions',
      id: 'm-1',
      record: { topic: 't-1', name: 'Mission One', rev: 1 },
    });
    legacy.save({
      zone: 'research',
      collection: 'livelists',
      id: 'll-1',
      record: { topic: 't-1', title: 'Live List', rev: 1 },
    });
    legacy.save({
      zone: 'research',
      collection: 'items',
      id: 'i-1',
      record: { topic: 't-1', name: 'Item One', rev: 1 },
    });

    buildCanonicalBundleFromLegacy({ zoneDir: path.join(dir, 'research'), bundleDir, privacyTier: 'tier2_research' });
    const rows = fs
      .readFileSync(path.join(bundleDir, 'tables', 'nodes.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    const byId = new Map(rows.map((r) => [r.id, r]));

    assert.equal(byId.get('t-1').role, 'container');
    assert.equal(byId.get('t-1').default_layout, 'spatial');
    for (const id of ['p-1', 'c-1', 's-1', 'm-1']) {
      assert.equal(byId.get(id).role, 'container');
      assert.equal(byId.get(id).default_layout, 'flow');
    }
    assert.equal(byId.get('ll-1').role, 'lens');
    assert.equal(byId.get('ll-1').content_json, '{}');
    assert.equal(byId.get('i-1').role, 'element');
    assert.equal(byId.get('i-1').default_layout, null);
  } finally {
    legacy.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SqliteVaultStore persists container roles and layout metadata on create and update', () => {
  const ctx = openVault('tk-roles-store-');
  try {
    const samples = [
      { col: 'topics', id: 'top-1', rec: { name: 'Root Topic', rev: 1 }, layout: 'spatial' },
      { col: 'pages', id: 'pg-1', rec: { topic: 'top-1', title: 'Overview Page', rev: 1 }, layout: 'flow' },
      {
        col: 'containers',
        id: 'ctr-1',
        rec: {
          topic: 'top-1',
          title: 'Grid Box',
          default_layout: 'grid',
          default_chrome: 'boxed',
          nesting_style: 'indented',
          rev: 1,
        },
        layout: 'grid',
        chrome: 'boxed',
        nesting: 'indented',
      },
      {
        col: 'sections',
        id: 'sec-1',
        rec: { topic: 'top-1', title: 'Sec A', default_chrome: 'whisper', nesting_style: 'flush', rev: 1 },
        layout: 'flow',
        chrome: 'whisper',
        nesting: 'flush',
      },
      {
        col: 'missions',
        id: 'mis-1',
        rec: { topic: 'top-1', name: 'Launch Plan', default_layout: 'columns', default_chrome: 'unbounded', rev: 1 },
        layout: 'columns',
        chrome: 'unbounded',
      },
    ];

    for (const s of samples) {
      const saved = ctx.store.save({ zone: 'research', collection: s.col, id: s.id, record: s.rec, source: 'host' });
      assert.equal(saved.status, 'saved');
      const row = ctx.db
        .prepare('SELECT role, default_layout, default_chrome, nesting_style FROM nodes WHERE id = ?')
        .get(s.id);
      assert.equal(row.role, 'container', `${s.col}/${s.id} SQL role`);
      assert.equal(row.default_layout, s.layout, `${s.col}/${s.id} SQL default_layout`);
      assert.equal(row.default_chrome, s.chrome ?? null);
      assert.equal(row.nesting_style, s.nesting ?? null);

      const hydrated = ctx.store.get('research', s.col, s.id);
      assert.equal(hydrated.role, 'container');
      assert.equal(hydrated.default_layout, s.layout);
      if (s.chrome) assert.equal(hydrated.default_chrome, s.chrome);
      if (s.nesting) assert.equal(hydrated.nesting_style, s.nesting);
    }

    // Update layout metadata on existing container row and confirm persistence + round-trip.
    ctx.store.save({
      zone: 'research',
      collection: 'pages',
      id: 'pg-1',
      record: {
        topic: 'top-1',
        title: 'Overview Page v2',
        default_layout: 'columns',
        default_chrome: 'whisper',
        nesting_style: 'indented',
        rev: 2,
      },
      source: 'host',
    });
    const pgAfter = ctx.store.get('research', 'pages', 'pg-1');
    assert.equal(pgAfter.role, 'container');
    assert.equal(pgAfter.default_layout, 'columns');
    assert.equal(pgAfter.default_chrome, 'whisper');
    assert.equal(pgAfter.nesting_style, 'indented');

    // Canonical container collection refuses explicit downgrade to element.
    assert.throws(
      () =>
        ctx.store.save({
          zone: 'research',
          collection: 'topics',
          id: 'top-1',
          record: { name: 'Root Topic', role: 'element', rev: 2 },
          source: 'host',
        }),
      /downgrade|container/i,
    );
  } finally {
    ctx.coord.close();
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('a note that holds others stays able to while items are in it, also when an older page saves it', () => {
  const ctx = openVault('tk-roles-composite-');
  try {
    ctx.store.save({
      zone: 'research',
      collection: 'topics',
      id: 't-comp',
      record: { name: 'Composite Topic', rev: 1 },
      source: 'host',
    });
    ctx.store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-parent',
      record: { topic: 't-comp', name: 'Parent Note', role: 'container', default_layout: 'flow', rev: 1 },
      source: 'host',
    });
    ctx.store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-child',
      record: { topic: 't-comp', name: 'Child Note', rev: 1 },
      source: 'host',
    });

    assert.equal(ctx.db.prepare('SELECT role FROM nodes WHERE id = ?').get('note-parent').role, 'container');

    // Updating without specifying role keeps role='container'.
    ctx.store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-parent',
      record: { topic: 't-comp', name: 'Parent Note Edited', rev: 2 },
      source: 'host',
    });
    assert.equal(ctx.db.prepare('SELECT role FROM nodes WHERE id = ?').get('note-parent').role, 'container');

    // With an item in it, a page that still has it as a plain note saves its words, and it keeps its items (#3369).
    ctx.store.save({
      zone: 'research',
      collection: 'placements',
      id: 'pl-comp-1',
      record: { topic: 't-comp', parent_id: 'note-parent', child_id: 'note-child', order_idx: 0, rev: 1 },
      source: 'host',
    });
    ctx.store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-parent',
      record: { topic: 't-comp', name: 'From an older page', role: 'element', default_layout: null, rev: 3 },
      source: 'host',
    });
    const kept = ctx.db.prepare('SELECT title, role, default_layout FROM nodes WHERE id = ?').get('note-parent');
    assert.deepEqual({ ...kept }, { title: 'From an older page', role: 'container', default_layout: 'flow' });

    // Delete placement -> downgrade now succeeds cleanly.
    ctx.store.delete('research', 'placements', 'pl-comp-1');
    ctx.store.save({
      zone: 'research',
      collection: 'items',
      id: 'note-parent',
      record: { topic: 't-comp', name: 'Plain Note Again', role: 'element', rev: 4 },
      source: 'host',
    });
    assert.equal(ctx.db.prepare('SELECT role FROM nodes WHERE id = ?').get('note-parent').role, 'element');
  } finally {
    ctx.coord.close();
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('livelists persists role=lens with empty content_json, source_query/query_grammar, and keeps assertLensNoData intact', () => {
  const ctx = openVault('tk-roles-lens-');
  try {
    ctx.store.save({
      zone: 'research',
      collection: 'topics',
      id: 't-lens',
      record: { name: 'Lens Topic', rev: 1 },
      source: 'host',
    });
    ctx.store.save({
      zone: 'research',
      collection: 'livelists',
      id: 'll-kv',
      record: {
        topic: 't-lens',
        title: 'Active Items',
        view: 'table',
        query: 'store:items status:active',
        source_query: 'topic=t-lens limit=10',
        query_grammar: 'kv_v1',
        rev: 1,
      },
      source: 'host',
    });

    const sqlRow = ctx.db
      .prepare('SELECT role, content_json, source_query, query_grammar FROM nodes WHERE id = ?')
      .get('ll-kv');
    assert.equal(sqlRow.role, 'lens');
    assert.equal(sqlRow.content_json, '{}');
    assert.equal(sqlRow.source_query, 'topic=t-lens limit=10');
    assert.equal(sqlRow.query_grammar, 'kv_v1');

    const hydrated = ctx.store.get('research', 'livelists', 'll-kv');
    assert.equal(hydrated.role, 'lens');
    assert.equal(hydrated.title, 'Active Items');
    assert.equal(hydrated.view, 'table');
    assert.equal(hydrated.query, 'store:items status:active');
    assert.equal(hydrated.source_query, 'topic=t-lens limit=10');
    assert.equal(hydrated.query_grammar, 'kv_v1');

    // Update source_query with a second kv_v1 expression and guard_v1 JSON string while keeping content_json empty.
    ctx.store.save({
      zone: 'research',
      collection: 'livelists',
      id: 'll-kv',
      record: {
        topic: 't-lens',
        title: 'Active Items v2',
        source_query: 'topic=t-lens kind=items limit=5',
        query_grammar: 'kv_v1',
        rev: 2,
      },
      source: 'host',
    });
    const updatedRow = ctx.db
      .prepare('SELECT content_json, source_query, query_grammar FROM nodes WHERE id = ?')
      .get('ll-kv');
    assert.equal(updatedRow.content_json, '{}');
    assert.equal(updatedRow.source_query, 'topic=t-lens kind=items limit=5');
    assert.equal(updatedRow.query_grammar, 'kv_v1');

    const guardQ = JSON.stringify({ limit: 5 });
    ctx.store.save({
      zone: 'research',
      collection: 'livelists',
      id: 'll-kv',
      record: { topic: 't-lens', title: 'Active Items v3', source_query: guardQ, query_grammar: 'guard_v1', rev: 3 },
      source: 'host',
    });
    const guardRow = ctx.db
      .prepare('SELECT content_json, source_query, query_grammar FROM nodes WHERE id = ?')
      .get('ll-kv');
    assert.equal(guardRow.content_json, '{}');
    assert.equal(guardRow.source_query, guardQ);
    assert.equal(guardRow.query_grammar, 'guard_v1');

    // AI cannot set source_query on a lens node.
    assert.throws(
      () =>
        ctx.store.save({
          zone: 'research',
          collection: 'livelists',
          id: 'll-ai',
          record: { topic: 't-lens', title: 'AI Lens', source_query: 'topic=t-lens limit=5', query_grammar: 'kv_v1' },
          source: 'ai',
        }),
      /human|privileged/i,
    );

    // CoreRepository still refuses non-empty content_json on lens nodes.
    assert.throws(
      () =>
        ctx.repo.createNode(
          { id: 'll-bad', role: 'lens', kind: 'livelists', topic: 't-lens', content_json: { leak: 1 } },
          { actorKind: 'human', now: T0 },
        ),
      /Lens nodes.*must not hold inline content_json/i,
    );
  } finally {
    ctx.coord.close();
    fs.rmSync(ctx.dir, { recursive: true, force: true });
  }
});

test('006_container_roles.sql upgrades v5 research and private DBs idempotently and preserves historical confirm digests', () => {
  for (const privacyTier of ['tier2_research', 'tier1_private']) {
    const dir = makeTempDir(`tk-mig006-${privacyTier}-`);
    const dbPath = path.join(dir, privacyTier === 'tier1_private' ? 'private.sqlite' : 'research.sqlite');
    const keyHex = crypto.randomBytes(32).toString('hex');
    let db = null;
    try {
      db = openEncryptedSqlite(dbPath, keyHex);
      for (const file of [
        '001_init.sql',
        '002_node_tags.sql',
        '003_nodes_fts_integrity.sql',
        '004_scale_indexes.sql',
        '005_working_trust_tier.sql',
      ]) {
        db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
      }
      db.exec(`
        INSERT INTO vault_meta (key, value) VALUES
          ('vault_id', 'v5-test'),
          ('privacy_tier', '${privacyTier}'),
          ('blob_format_ver', '1'),
          ('change_seq', '0'),
          ('schema_version', '5');
        INSERT INTO nodes (id, role, kind, title, topic, privacy_tier, trust_status, verified_at, default_layout, content_json, properties_json, created_at, updated_at)
        VALUES
          ('t-old', 'element', 'topics', 'Old Topic', 't-old', '${privacyTier}', 'official', '${T0}', NULL, '{"name":"Old Topic"}', '{"_legacy_collection":"topics","_legacy_id":"t-old"}', '${T0}', '${T0}'),
          ('p-custom', 'element', 'pages', 'Grid Page', 't-old', '${privacyTier}', 'not checked', NULL, 'grid', '{"title":"Grid Page"}', '{"_legacy_collection":"pages","_legacy_id":"p-custom"}', '${T0}', '${T0}'),
          ('c-old', 'element', 'containers', 'Old Box', 't-old', '${privacyTier}', 'not checked', NULL, NULL, '{"title":"Old Box"}', '{}', '${T0}', '${T0}'),
          ('s-old', 'element', 'sections', 'Old Sec', 't-old', '${privacyTier}', 'not checked', NULL, NULL, '{"title":"Old Sec"}', '{"_legacy_collection":"sections","_legacy_id":"s-old"}', '${T0}', '${T0}'),
          ('m-old', 'element', 'missions', 'Old Mis', 't-old', '${privacyTier}', 'not checked', NULL, NULL, '{"name":"Old Mis"}', '{"_legacy_collection":"missions","_legacy_id":"m-old"}', '${T0}', '${T0}'),
          ('ll-old', 'element', 'livelists', 'Old Lens', 't-old', '${privacyTier}', 'not checked', NULL, NULL, '{"id":"ll-old","title":"Old Lens","view":"table"}', '{"_legacy_collection":"livelists","_legacy_id":"ll-old"}', '${T0}', '${T0}'),
          ('i-old', 'element', 'items', 'Plain Note', 't-old', '${privacyTier}', 'not checked', NULL, NULL, '{"name":"Plain Note"}', '{"_legacy_collection":"items","_legacy_id":"i-old"}', '${T0}', '${T0}');
      `);
      const preDigest = computeConfirmDigest(db.prepare('SELECT * FROM nodes WHERE id = ?').get('t-old'));
      db.prepare(
        `INSERT INTO revisions (tx_id, entry_kind, record_rev, table_name, record_id, op, diff_json, pinned_reason, recorded_at, source, actor_kind, actor_id, trust_status, confirm_digest, verified_at)
         VALUES ('tx-pre', 'snapshot', 1, 'nodes', 't-old', 'insert', '{}', 'official', ?, 'host', 'human', 'human', 'official', ?, ?)`,
      ).run(T0, preDigest, T0);

      const meta = applyMigrations(db, { privacyTier });
      assert.equal(Number(meta.schema_version), getLatestSchemaVersion());
      assert.match(meta.migration_checksum_6 || '', /^[a-f0-9]{64}$/);

      const tRow = db
        .prepare('SELECT role, default_layout, trust_status, verified_at, rev FROM nodes WHERE id = ?')
        .get('t-old');
      assert.equal(tRow.role, 'container');
      assert.equal(tRow.default_layout, 'spatial');
      assert.equal(tRow.trust_status, 'official');
      assert.equal(tRow.verified_at, T0);
      assert.equal(tRow.rev, 1);

      const revRow = db.prepare('SELECT confirm_digest FROM revisions WHERE record_id = ?').get('t-old');
      assert.equal(revRow.confirm_digest, preDigest, 'historical confirm_digest must remain untouched');

      const pRow = db.prepare('SELECT role, default_layout FROM nodes WHERE id = ?').get('p-custom');
      assert.equal(pRow.role, 'container');
      assert.equal(pRow.default_layout, 'grid', 'existing non-null default_layout must be preserved');

      for (const id of ['c-old', 's-old', 'm-old']) {
        const row = db.prepare('SELECT role, default_layout FROM nodes WHERE id = ?').get(id);
        assert.equal(row.role, 'container');
        assert.equal(row.default_layout, 'flow');
      }

      const llRow = db.prepare('SELECT role, content_json, properties_json FROM nodes WHERE id = ?').get('ll-old');
      assert.equal(llRow.role, 'lens');
      assert.equal(llRow.content_json, '{}');
      assert.equal(JSON.parse(llRow.properties_json)._lens_meta.view, 'table');

      assert.equal(db.prepare('SELECT role FROM nodes WHERE id = ?').get('i-old').role, 'element');
      assert.deepEqual(db.pragma('foreign_key_check'), []);
      assert.doesNotThrow(() => db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')"));

      // Re-running 006_container_roles.sql directly must be a 0-change no-op (100% idempotent).
      const beforeChanges = db.prepare('SELECT total_changes() AS n').get().n;
      db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, '006_container_roles.sql'), 'utf8'));
      assert.equal(db.prepare('SELECT total_changes() AS n').get().n, beforeChanges);

      // Post-migration official creation & promotion confirm_digest checks work with role='container'.
      const repo = new CoreRepository({
        db,
        privacyTier,
        writeImmediate: (fn) => {
          db.exec('BEGIN IMMEDIATE');
          try {
            const result = fn(db);
            db.exec('COMMIT');
            return { result };
          } catch (err) {
            if (db.inTransaction) db.exec('ROLLBACK');
            throw err;
          }
        },
      });
      const newCtr = repo.createNode(
        {
          id: 'c-new',
          role: 'container',
          kind: 'containers',
          title: 'New Box',
          topic: 't-old',
          default_layout: 'flow',
        },
        { actorKind: 'human', now: T0 },
      );
      const promoted = repo.updateNode(
        newCtr.id,
        newCtr.rev,
        { trust_status: 'official' },
        { actorKind: 'human', now: T0, confirmDigest: computeConfirmDigest(newCtr) },
      );
      assert.equal(promoted.role, 'container');
      assert.equal(promoted.trust_status, 'official');
    } finally {
      db?.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('inlined registry exposes role helpers and touched src files obey line-cap and sink invariants', () => {
  const html = buildMcpAppHtml();
  const start = html.lastIndexOf('<script>', html.indexOf('window.__TK_TYPE_REGISTRY__ = {'));
  assert.ok(start >= 0);
  const scriptSrc = html.slice(html.indexOf('>', start) + 1, html.indexOf('</script>', start));
  const sandbox = { window: {} };
  vm.runInNewContext(scriptSrc, sandbox);
  const reg = sandbox.window.__TK_TYPE_REGISTRY__;
  assert.equal(reg.roleForCollection('topics'), 'container');
  assert.equal(reg.defaultLayoutForCollection('topics'), 'spatial');
  assert.equal(reg.roleForCollection('livelists'), 'lens');
  assert.equal(reg.roleForCollection('items'), 'element');

  for (const name of [
    'type-registry-defs.mjs',
    'type-registry.mjs',
    'legacy-migrate-map.mjs',
    'sqlite-vault-helpers.mjs',
    'mcp-html.mjs',
  ]) {
    const text = fs.readFileSync(path.join(SRC_DIR, name), 'utf8');
    const lines = text.trimEnd().split('\n').length;
    assert.ok(lines <= 385, `${name} has ${lines} lines (> 385)`);
    assert.equal(
      /\b(innerHTML|outerHTML|insertAdjacentHTML|window\.prompt)\b/.test(text),
      false,
      `${name} unsafe sink`,
    );
  }
});
