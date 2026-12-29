// Automated SQLite quality gate: PRAGMA profiles, user_version migrations, incremental Studio FTS5 updates,
// nodeSqliteEngine prepared-statement adapter, and EXPLAIN QUERY PLAN regression checks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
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

test('nodeSqliteEngine caches prepared statements, runs transactions atomically, and closes cleanly', () => {
  const db = openSqlite(':memory:', { profile: 'memory' });
  const engine = nodeSqliteEngine(db);
  try {
    engine.run('CREATE TABLE entries (id TEXT PRIMARY KEY, body TEXT NOT NULL);');
    engine.run('CREATE INDEX entries_body ON entries (body);');
    engine.transaction(() => {
      engine.run('INSERT INTO entries (id, body) VALUES (?, ?)', ['a', 'alpha']);
      engine.run('INSERT INTO entries (id, body) VALUES (?, ?)', ['b', 'beta']);
    });
    assert.deepEqual(
      engine.run('SELECT id, body FROM entries ORDER BY id').map((r) => [r.id, r.body]),
      [
        ['a', 'alpha'],
        ['b', 'beta'],
      ],
    );
    assert.equal(engine.run('SELECT body FROM entries WHERE id = ?', ['b'])[0].body, 'beta');
    assert.throws(() =>
      engine.transaction(() => {
        engine.run('INSERT INTO entries (id, body) VALUES (?, ?)', ['c', 'gamma']);
        throw new Error('simulated failure');
      }),
    );
    assert.deepEqual(engine.run('SELECT body FROM entries WHERE id = ?', ['c']), []);
  } finally {
    engine.close({ optimize: false });
  }
});
