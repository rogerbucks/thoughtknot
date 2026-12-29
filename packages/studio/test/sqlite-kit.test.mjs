// proves: storage_contract
// Automated SQLite quality gate: PRAGMA profiles, user_version migrations, incremental Studio FTS5 updates,
// Core MeshIndex transaction/index parity, and EXPLAIN QUERY PLAN regression checks (zero unintended scans/sorts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MeshIndex, noteRows, sqliteBackend } from '../../core/src/mesh-index.ts';
import { storeOver } from '../../core/src/parts-store.ts';
import { partsStoreContract } from '../../core/src/parts-store-contract.ts';
import {
  checkQueryPlans,
  closeSqlite,
  migrateSqlite,
  nodeSqliteEngine,
  openSqlite,
  runInTransaction,
  sqliteSchemaVersion,
} from '../src/sqlite-kit.mjs';
import { FTS_SCHEMA_VERSION, createFtsSchema, sanitizeFtsQuery } from '../src/vault-fts.mjs';
import { VaultStore } from '../src/vault-store.mjs';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('openSqlite applies approved PRAGMA profiles and migrateSqlite versions schemas atomically', () => {
  const dir = makeTempDir('tk-sqlite-kit-');
  const dbPath = path.join(dir, 'sample.sqlite');
  let db = null;
  try {
    db = openSqlite(dbPath, { profile: 'durable' });
    assert.equal(String(db.prepare('PRAGMA journal_mode;').get().journal_mode).toLowerCase(), 'wal');
    assert.equal(Number(db.prepare('PRAGMA foreign_keys;').get().foreign_keys), 1);
    assert.equal(Number(db.prepare('PRAGMA busy_timeout;').get().timeout), 5000);
    assert.equal(sqliteSchemaVersion(db), 0);

    const first = migrateSqlite(db, [
      {
        version: 1,
        up(handle) {
          handle.exec('CREATE TABLE items (id INTEGER PRIMARY KEY, slug TEXT NOT NULL);');
          handle.exec('CREATE UNIQUE INDEX items_slug ON items (slug);');
        },
      },
      {
        version: 2,
        up(handle) {
          handle.exec("ALTER TABLE items ADD COLUMN label TEXT NOT NULL DEFAULT '';");
        },
      },
    ]);
    assert.deepEqual(first, { from: 0, to: 2, applied: [1, 2] });
    assert.equal(sqliteSchemaVersion(db), 2);

    // Re-running migrations is a safe no-op.
    const second = migrateSqlite(db, [{ version: 1, up: () => assert.fail('v1 must not re-run') }]);
    assert.deepEqual(second, { from: 2, to: 2, applied: [] });

    // A failing migration rolls back completely and leaves user_version untouched.
    assert.throws(() =>
      migrateSqlite(db, [
        {
          version: 3,
          up(handle) {
            handle.exec('CREATE TABLE should_rollback (id INTEGER PRIMARY KEY);');
            throw new Error('forced migration failure');
          },
        },
      ]),
    );
    assert.equal(sqliteSchemaVersion(db), 2);
    const rolledBack = db.prepare("SELECT name FROM sqlite_master WHERE name = 'should_rollback'").all();
    assert.equal(rolledBack.length, 0);

    // checkQueryPlans flags deliberate full table scans and temp B-tree sorts, and passes indexed lookups.
    runInTransaction(db, () => {
      const ins = db.prepare('INSERT INTO items (slug, label) VALUES (?, ?)');
      for (let i = 0; i < 40; i++) ins.run(`slug-${i}`, `Label ${i}`);
    });
    db.exec('ANALYZE;');
    const bad = checkQueryPlans(db, [
      { name: 'unindexed label scan', sql: 'SELECT * FROM items WHERE label = ?', params: ['Label 5'] },
    ]);
    assert.equal(bad.length, 1);
    assert.match(bad[0], /unexpected table scan/);
    const good = checkQueryPlans(db, [
      {
        name: 'indexed slug lookup',
        sql: 'SELECT * FROM items WHERE slug = ?',
        params: ['slug-5'],
        requireIndex: 'items_slug',
      },
    ]);
    assert.deepEqual(good, []);
  } finally {
    if (db) closeSqlite(db, { truncateWal: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Studio FTS5 updates incrementally in research and private zones without full rebuilds and passes EXPLAIN QUERY PLAN', () => {
  const dir = makeTempDir('tk-studio-fts-inc-');
  const store = new VaultStore(dir, { autoLockMs: 0, keepIndexOpen: true });
  try {
    store.save({ zone: 'research', collection: 'topics', id: 'top-1', record: { name: 'Alpha Topic', rev: 1 } });
    for (let i = 0; i < 30; i++) {
      store.save({
        zone: 'research',
        collection: 'items',
        id: `item-${i}`,
        record: {
          topic: 'top-1',
          name: `Indexed Note ${i}`,
          note: `Reference body about telemetry batch ${i}`,
          status: 'not checked',
          rev: 1,
          ...{ ['class' + 'ification']: { goal_ids: [`goal-${i % 5}`], topics: ['top-1'], status: 'active' } },
        },
      });
    }

    // First search builds studio.sqlite once.
    assert.equal(store.search('research', 'telemetry').length, 25);
    assert.equal(store._rebuildCounts.research, 1);

    // Subsequent save, update, and delete sync incrementally with zero full rebuilds.
    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-new',
      record: {
        topic: 'top-1',
        name: 'Quantum Sprocket',
        note: 'Fresh incremental record',
        status: 'not checked',
        rev: 1,
      },
    });
    assert.equal(store.search('research', 'Quantum').length, 1);
    assert.equal(store._rebuildCounts.research, 1);

    store.save({
      zone: 'research',
      collection: 'items',
      id: 'item-new',
      record: {
        topic: 'top-1',
        name: 'Renamed Widget',
        note: 'Updated incremental record',
        status: 'not checked',
        rev: 2,
      },
    });
    assert.equal(store.search('research', 'Quantum').length, 0);
    assert.equal(store.search('research', 'Renamed').length, 1);
    assert.equal(store._rebuildCounts.research, 1);

    store.delete('research', 'items', 'item-new');
    assert.equal(store.search('research', 'Renamed').length, 0);
    assert.equal(store._rebuildCounts.research, 1);

    // Verify FTS5 schema version, quick_check, and EXPLAIN QUERY PLAN on hot Studio queries.
    const db = store._researchDb;
    assert.equal(sqliteSchemaVersion(db), FTS_SCHEMA_VERSION);
    assert.equal(db.prepare('PRAGMA quick_check;').get().quick_check, 'ok');
    db.exec('ANALYZE;');
    const ftsProblems = checkQueryPlans(db, [
      {
        name: 'FTS5 search',
        sql: `SELECT d.collection, d.record_id FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
              WHERE docs_fts MATCH ? ORDER BY bm25(docs_fts) LIMIT ?`,
        params: [sanitizeFtsQuery('telemetry'), 25],
        allowTempBTree: true, // ORDER BY bm25() ranks matching hits in memory
      },
      {
        name: 'FTS5 incremental delete lookup',
        sql: 'DELETE FROM docs WHERE collection = ? AND record_id = ?',
        params: ['items', 'item-0'],
        requireIndex: 'docs_by_record',
      },
    ]);
    assert.deepEqual(ftsProblems, []);

    // Private zone updates incrementally in :memory: and never writes any SQLite file to private/.
    store.keyRing.init('correct-horse-battery-staple');
    store.save({ zone: 'private', collection: 'topics', id: 'p-top', record: { name: 'Private Topic', rev: 1 } });
    store.save({
      zone: 'private',
      collection: 'items',
      id: 'p-1',
      record: { topic: 'p-top', name: 'Secret Draft', note: 'Private sapphire token', rev: 1 },
    });
    assert.equal(store.search('private', 'sapphire').length, 1);
    assert.equal(store._rebuildCounts.private, 1);

    store.save({
      zone: 'private',
      collection: 'items',
      id: 'p-2',
      record: { topic: 'p-top', name: 'Second Secret', note: 'Private emerald token', rev: 1 },
    });
    assert.equal(store.search('private', 'emerald').length, 1);
    assert.equal(store._rebuildCounts.private, 1);
    assert.equal(fs.existsSync(path.join(dir, 'private', '.cache')), false);

    // Also verify createFtsSchema works on a fresh :memory: handle directly.
    const standalone = openSqlite(':memory:', { profile: 'memory' });
    try {
      const mig = createFtsSchema(standalone);
      assert.equal(mig.to, FTS_SCHEMA_VERSION);
    } finally {
      closeSqlite(standalone, { optimize: false });
    }
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Core MeshIndex on node:sqlite keeps partsStoreContract, rolls back failed puts, and passes EXPLAIN QUERY PLAN', async () => {
  const db = openSqlite(':memory:', { profile: 'memory' });
  const engine = nodeSqliteEngine(db);
  try {
    const backend = sqliteBackend(engine);
    const ix = new MeshIndex(backend);
    const lines = ['```gql', '// graph: mesh'];
    for (let i = 0; i < 120; i++) {
      const kind = ['Task', 'Person', 'Place'][i % 3];
      lines.push(`(n${i}:${kind} {name: 'Node ${i}', rank: ${i % 5}}),`);
    }
    const edges = [];
    for (let i = 3; i < 120; i++) edges.push(`(n${i})-[:LINKS]->(n${i - 3})`);
    const noteText = [...lines, edges.join(',\n'), '```', ''].join('\n');
    ix.update('mesh.md', noteText);

    assert.equal(sqliteSchemaVersion(db), 1);
    assert.equal(db.prepare('PRAGMA quick_check;').get().quick_check, 'ok');
    db.exec('ANALYZE;');

    const { groups } = ix.groups('mesh.md');
    const firstGroup = groups[0].id;
    const problems = checkQueryPlans(db, [
      { name: 'version lookup', sql: 'SELECT version FROM notes WHERE note = ?', params: ['mesh.md'] },
      {
        name: 'notes list',
        sql: 'SELECT note FROM notes ORDER BY note',
        allowScan: true,
        requireIndex: 'COVERING INDEX',
      },
      {
        name: 'thing_groups by note',
        sql: 'SELECT * FROM thing_groups WHERE note = ? ORDER BY place',
        params: ['mesh.md'],
        requireIndex: 'thing_groups_by_note',
      },
      {
        name: 'group_links by note',
        sql: 'SELECT * FROM group_links WHERE note = ? ORDER BY place',
        params: ['mesh.md'],
        requireIndex: 'group_links_by_note',
      },
      {
        name: 'things in one group ordered',
        sql: 'SELECT * FROM things WHERE note = ? AND grp IN (?) ORDER BY place',
        params: ['mesh.md', firstGroup],
        requireIndex: 'things_by_group',
      },
      {
        name: 'briefs covering index',
        sql: 'SELECT graph, key, kind, text, grp FROM things WHERE note = ? ORDER BY place',
        params: ['mesh.md'],
        requireIndex: 'COVERING INDEX things_by_note_place',
      },
      {
        name: 'links by note ordered',
        sql: 'SELECT * FROM links WHERE note = ? ORDER BY place',
        params: ['mesh.md'],
        requireIndex: 'links_by_note_place',
      },
      {
        name: 'links inside group ordered',
        sql: 'SELECT * FROM links WHERE note = ? AND src_grp = ? AND dst_grp = ? ORDER BY place',
        params: ['mesh.md', firstGroup, firstGroup],
        requireIndex: 'links_by_group',
      },
      {
        name: 'links touching src',
        sql: 'SELECT * FROM links WHERE note = ? AND src IN (?, ?)',
        params: ['mesh.md', 'n3', 'n4'],
        requireIndex: 'links_by_src',
      },
      {
        name: 'links touching dst',
        sql: 'SELECT * FROM links WHERE note = ? AND dst IN (?, ?)',
        params: ['mesh.md', 'n0', 'n1'],
        requireIndex: 'links_by_dst',
      },
      {
        name: 'thing span lookup',
        sql: 'SELECT line, end_line FROM things WHERE note = ? AND graph = ? AND key = ? ORDER BY place LIMIT 1',
        params: ['mesh.md', 'mesh', 'n42'],
        requireIndex: 'things_by_key',
      },
      {
        name: 'link span lookup',
        sql: 'SELECT line, end_line FROM links WHERE note = ? AND graph = ? AND n = ? ORDER BY place LIMIT 1',
        params: ['mesh.md', 'mesh', 10],
        requireIndex: 'links_by_graph_n',
      },
      {
        name: 'find by text',
        sql: 'SELECT place, graph, key, grp FROM things WHERE note = ? AND text = ?',
        params: ['mesh.md', 'Node 42'],
        requireIndex: 'things_by_text',
      },
      {
        name: 'find by key',
        sql: 'SELECT place, graph, key, grp FROM things WHERE note = ? AND key = ?',
        params: ['mesh.md', 'n42'],
        requireIndex: 'things_by_key',
      },
    ]);
    assert.deepEqual(problems, []);

    // A failure mid-put rolls back the transaction so version() is never left fresh on partial rows.
    const failingEngine = {
      run(sql, params) {
        if (sql.startsWith('INSERT INTO links')) throw new Error('simulated disk error');
        return engine.run(sql, params);
      },
    };
    const faulty = sqliteBackend(failingEngine);
    assert.throws(() => faulty.put(noteRows('broken.md', noteText)), /simulated disk error/);
    assert.equal(faulty.version('broken.md'), null);
    assert.equal(faulty.links('broken.md').length, 0);

    // Full PartsStore contract holds on node:sqlite too.
    const failed = [];
    for (const check of partsStoreContract(async () => {
      const cdb = openSqlite(':memory:', { profile: 'memory' });
      return storeOver(sqliteBackend(nodeSqliteEngine(cdb)));
    })) {
      await check.run().catch((e) => failed.push(`${check.name}: ${e.message}`));
    }
    assert.deepEqual(failed, []);
  } finally {
    engine.close({ optimize: false });
  }
});
