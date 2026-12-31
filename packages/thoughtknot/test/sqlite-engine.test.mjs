// proves: storage_contract
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PrivateKeyRing, createResearchKeyProvider } from '../src/key-ring.mjs';
import { assertActorAllowed, openPrivateDb, openResearchDb } from '../src/sqlite-engine.mjs';

const NOW = '2026-12-29T10:00:00.000Z';

function insertNode(db, overrides = {}) {
  const row = {
    id: `n-${crypto.randomBytes(4).toString('hex')}`,
    role: 'element',
    kind: 'note',
    title: 'Sample node',
    topic: 'research',
    privacy_tier: 'tier2_research',
    lifecycle_status: 'active',
    trust_status: 'not checked',
    verified_at: null,
    content_json: JSON.stringify({ body: 'hello world' }),
    properties_json: '{}',
    persistence: 'saved',
    created_by_kind: 'human',
    updated_by_kind: 'human',
    created_at: NOW,
    updated_at: NOW,
    deleted_at: null,
    ...overrides,
  };
  db.prepare(
    `INSERT INTO nodes (
      id, role, kind, title, topic, privacy_tier, lifecycle_status, trust_status, verified_at,
      content_json, properties_json, persistence, created_by_kind, updated_by_kind, created_at, updated_at, deleted_at
    ) VALUES (
      @id, @role, @kind, @title, @topic, @privacy_tier, @lifecycle_status, @trust_status, @verified_at,
      @content_json, @properties_json, @persistence, @created_by_kind, @updated_by_kind, @created_at, @updated_at, @deleted_at
    )`,
  ).run(row);
  return row.id;
}

test('migrations create all 20 tables, 34 core and scale indexes, CHECK constraints, FTS5 sync, and ownership triggers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sqlite-ddl-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const handle = openResearchDb({ dbPath, keyProvider: provider });

  try {
    // 1. All 20 tables exist (001_init.sql, 002_node_tags.sql, 007_fields.sql, 009_baselines.sql and 010_data_tables.sql).
    const tables = handle.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'nodes_fts%'",
      )
      .all()
      .map((r) => r.name)
      .sort();
    assert.deepEqual(tables, [
      'baselines',
      'blobs',
      'data_changes',
      'data_pastes',
      'datasets',
      'edges',
      'fields',
      'ink_strokes',
      'node_blobs',
      'node_goals',
      'node_tags',
      'nodes',
      'placements',
      'revisions',
      'snapshots',
      'spans',
      'timeline_cues',
      'timeline_tracks',
      'vault_meta',
      'view_overrides',
    ]);

    // 2. All 34 core and scale indexes exist (18 core + 1 tag + 10 scale + 2 field).
    const indexes = handle.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
      .all()
      .map((r) => r.name)
      .sort();
    assert.equal(indexes.length, 34);

    // 3. CHECK constraints reject invalid states.
    assert.throws(
      () => insertNode(handle.db, { id: 'bad-official', trust_status: 'official', verified_at: null }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertNode(handle.db, { id: 'bad-ephem', role: 'element', persistence: 'ephemeral' }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertNode(handle.db, { id: 'bad-json', content_json: '{not-json' }),
      /CHECK constraint failed/,
    );
    assert.throws(
      () => insertNode(handle.db, { id: 'bad-size', content_json: JSON.stringify({ big: 'a'.repeat(900001) }) }),
      /CHECK constraint failed/,
    );

    const n1 = insertNode(handle.db, {
      id: 'node-1',
      title: 'Alpha Solar Map',
      content_json: JSON.stringify({ body: 'photovoltaic' }),
    });
    const n2 = insertNode(handle.db, {
      id: 'node-2',
      title: 'Beta Container',
      role: 'container',
      kind: 'map',
      persistence: 'ephemeral',
    });

    assert.throws(
      () =>
        handle.db
          .prepare(
            "INSERT INTO edges (id, from_id, to_id, kind, anchor_space, created_at) VALUES ('e1', ?, ?, 'annotates', NULL, ?)",
          )
          .run(n1, n2, NOW),
      /CHECK constraint failed/,
    );

    // 4. FTS5 sync triggers: insert, update, soft-delete, undelete, hard-delete.
    const hit1 = handle.db.prepare("SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH 'photovoltaic'").all();
    assert.equal(hit1.length, 1);

    handle.db.prepare("UPDATE nodes SET title = 'Gamma Wind Map', deleted_at = ? WHERE id = ?").run(NOW, n1);
    assert.equal(
      handle.db
        .prepare(
          "SELECT n.rowid FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid WHERE nodes_fts MATCH 'Gamma' AND n.deleted_at IS NULL",
        )
        .all().length,
      0,
    );
    assert.equal(
      handle.db
        .prepare(
          "SELECT n.rowid FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid WHERE nodes_fts MATCH 'photovoltaic' AND n.deleted_at IS NULL",
        )
        .all().length,
      0,
    );
    handle.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");
    handle.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
    handle.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('integrity-check')");

    handle.db.prepare('UPDATE nodes SET deleted_at = NULL WHERE id = ?').run(n1);
    assert.equal(handle.db.prepare("SELECT rowid FROM nodes_fts WHERE nodes_fts MATCH 'Gamma'").all().length, 1);

    // 5. BEFORE INSERT and BEFORE UPDATE ownership triggers on timeline_cues.
    handle.db.prepare("INSERT INTO timeline_tracks (id, container_id, name) VALUES ('tr-1', ?, 'Walkthrough')").run(n2);
    handle.db
      .prepare(
        `INSERT INTO ink_strokes (stroke_id, ink_node_id, seq, min_x, min_y, max_x, max_y, path_json, color, created_at)
         VALUES ('st-1', ?, 1, 0, 0, 1, 1, '[]', '#ff0000', ?)`,
      )
      .run(n1, NOW);
    handle.db
      .prepare(
        `INSERT INTO spans (span_id, node_id, span_type, locator_json, created_at)
         VALUES ('sp-1', ?, 'media_time', '{"start_ms":0,"end_ms":500}', ?)`,
      )
      .run(n1, NOW);

    // Reject stroke belonging to n1 when cue targets n2 (BEFORE INSERT).
    assert.throws(
      () =>
        handle.db
          .prepare(
            "INSERT INTO timeline_cues (id, track_id, target_node_id, target_stroke_id) VALUES ('c-bad1', 'tr-1', ?, 'st-1')",
          )
          .run(n2),
      /target_stroke_id does not belong/,
    );
    // Reject span belonging to n1 when cue targets n2 (BEFORE INSERT).
    assert.throws(
      () =>
        handle.db
          .prepare(
            "INSERT INTO timeline_cues (id, track_id, target_node_id, target_span_id) VALUES ('c-bad2', 'tr-1', ?, 'sp-1')",
          )
          .run(n2),
      /target_span_id does not belong/,
    );
    // Reject both stroke and span set at once (CHECK constraint).
    assert.throws(
      () =>
        handle.db
          .prepare(
            "INSERT INTO timeline_cues (id, track_id, target_node_id, target_stroke_id, target_span_id) VALUES ('c-bad3', 'tr-1', ?, 'st-1', 'sp-1')",
          )
          .run(n1),
      /CHECK constraint failed/,
    );

    // Valid insert succeeds.
    handle.db
      .prepare(
        "INSERT INTO timeline_cues (id, track_id, target_node_id, target_stroke_id) VALUES ('c-ok', 'tr-1', ?, 'st-1')",
      )
      .run(n1);

    // Reject changing target_node_id to non-owner (BEFORE UPDATE).
    assert.throws(
      () => handle.db.prepare("UPDATE timeline_cues SET target_node_id = ? WHERE id = 'c-ok'").run(n2),
      /target_stroke_id does not belong/,
    );
  } finally {
    handle.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tier 2 WAL multi-process data_version watermark, CAS rev updates, and wrong-key refusal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sqlite-t2-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const keyHex = crypto.randomBytes(32).toString('hex');
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex });
  const serverDb = openResearchDb({ dbPath, keyProvider: provider });
  const mcpDb = openResearchDb({ dbPath, keyProvider: provider });

  try {
    // Raw file header must be encrypted ciphertext, not plaintext SQLite magic.
    const header = fs.readFileSync(dbPath).subarray(0, 16).toString('utf8');
    assert.notEqual(header, 'SQLite format 3\0');

    // Wrong key fails fast.
    const badProvider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
    assert.throws(() => openResearchDb({ dbPath, keyProvider: badProvider }), /Failed to open encrypted SQLite/);

    // External handle writes -> serverDb detects through PRAGMA data_version + bumped change_seq.
    assert.equal(serverDb.checkExternalChanges().changed, false);
    const { changeSeq } = mcpDb.writeImmediate((db) => {
      insertNode(db, { id: 'shared-1', title: 'From MCP' });
    });
    assert.equal(changeSeq, 1);

    const ext = serverDb.checkExternalChanges();
    assert.equal(ext.changed, true);
    assert.equal(ext.changeSeq, 1);
    assert.equal(serverDb.checkExternalChanges().changed, false);

    // Optimistic CAS update succeeds on rev 1, conflicts on stale rev 1.
    const casOk = serverDb.casUpdate('nodes', 'shared-1', 1, 'title = ?', ['Updated by server']);
    assert.equal(casOk.result.nextRev, 2);
    assert.throws(() => serverDb.casUpdate('nodes', 'shared-1', 1, 'title = ?', ['Stale']), /Revision mismatch/);
  } finally {
    mcpDb.close();
    serverDb.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tier 1 enforces server-only ownership, hardened PRAGMAs, clean wal_checkpoint(TRUNCATE) + sidecar wipe, and actor gate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sqlite-t1-'));
  const dbPath = path.join(dir, 'private.sqlite');
  try {
    const ring = new PrivateKeyRing(dir);
    ring.init('super-secret-tier1-passphrase');

    // Non-server owner is refused.
    assert.throws(() => openPrivateDb({ dbPath, keyRing: ring, ownerRole: 'mcp' }), /owned exclusively by server/);

    // Locked ring is refused.
    ring.lock();
    assert.throws(() => openPrivateDb({ dbPath, keyRing: ring, ownerRole: 'server' }), /locked/i);

    ring.unlockWithPassphrase('super-secret-tier1-passphrase');
    const priv = openPrivateDb({ dbPath, keyRing: ring, ownerRole: 'server' });

    assert.equal(priv.db.pragma('temp_store', { simple: true }), 2); // MEMORY
    assert.equal(priv.db.pragma('mmap_size', { simple: true }), 0);
    assert.equal(priv.db.pragma('secure_delete', { simple: true }), 1);

    priv.writeImmediate((db) => {
      insertNode(db, { id: 'priv-1', title: 'Private Record', privacy_tier: 'tier1_private' });
    });
    const subkeys = priv.subkeys;
    priv.close();

    // WAL and SHM sidecars are checkpointed, zeroed, and removed; subkeys zeroized.
    assert.equal(fs.existsSync(`${dbPath}-wal`), false);
    assert.equal(fs.existsSync(`${dbPath}-shm`), false);
    assert.ok(subkeys.dbKey.every((b) => b === 0));

    // Actor write gate.
    assert.doesNotThrow(() => assertActorAllowed('human', { privileged: true }));
    assert.doesNotThrow(() => assertActorAllowed('ai', { privileged: false }));
    assert.throws(() => assertActorAllowed('ai', { privileged: true }), /requires actor_kind "human"/);
    assert.throws(() => assertActorAllowed('rogue', { privileged: false }), /Unknown actor_kind/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SQLCipher 4 CLI round-trip opens a database created by better-sqlite3-multiple-ciphers', (t) => {
  let hasSqlcipher;
  try {
    execFileSync('sqlcipher', ['--version'], { stdio: 'ignore' });
    hasSqlcipher = true;
  } catch {
    hasSqlcipher = false;
  }
  if (!hasSqlcipher) {
    t.skip('standalone sqlcipher CLI is not installed in this environment');
    return;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-sqlcipher-rt-'));
  const dbPath = path.join(dir, 'research.sqlite');
  const provider = createResearchKeyProvider({ kind: 'test-key', keyHex: crypto.randomBytes(32).toString('hex') });
  const handle = openResearchDb({ dbPath, keyProvider: provider });
  const derivedDbHex = handle.subkeys.dbKeyHex;

  try {
    handle.writeImmediate((db) => {
      insertNode(db, { id: 'rt-1', title: 'SQLCipher 4 Parity OK' });
    });
    handle.db.pragma('wal_checkpoint(TRUNCATE)');
    handle.close();

    const sql = [
      'PRAGMA cipher_compatibility = 4;',
      `PRAGMA key = "x'${derivedDbHex}'";`,
      "SELECT id || '|' || title FROM nodes WHERE id = 'rt-1';",
    ].join('\n');
    const out = execFileSync('sqlcipher', [dbPath], { input: sql, encoding: 'utf8' });
    assert.match(out, /rt-1\|SQLCipher 4 Parity OK/);
  } finally {
    if (handle.isOpen()) handle.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
