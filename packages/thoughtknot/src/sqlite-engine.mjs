// Tier-split SQLite3 Multiple Ciphers storage engine for ThoughtKnot Studio (#3115 Slice 1).
// Enforces SQLCipher 4 PRAGMA order, WAL multi-process Tier 2, and server-exclusive hardened Tier 1.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3-multiple-ciphers';
import { deriveSubkeys, parseHexKey } from './key-ring.mjs';
import { Refusal } from './schema.mjs';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
const VALID_ACTORS = new Set(['human', 'ai', 'importer', 'system']);
const CAS_TABLES = Object.freeze({
  nodes: 'id',
  edges: 'id',
  placements: 'id',
  ink_strokes: 'stroke_id',
  timeline_tracks: 'id',
  timeline_cues: 'id',
  view_overrides: 'id',
});

/** Fail-closed actor_kind write gate: only human actors may perform privileged mutations. */
export function assertActorAllowed(actorKind, { privileged = false } = {}) {
  if (!VALID_ACTORS.has(actorKind)) {
    throw new Refusal('forbidden', `Unknown actor_kind: ${String(actorKind)}`);
  }
  if (privileged && actorKind !== 'human') {
    throw new Refusal('forbidden', `Privileged write requires actor_kind "human", got "${actorKind}".`);
  }
}

function listMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .map((file) => {
      const m = /^(\d+)_.*\.sql$/.exec(file);
      return m ? { version: Number(m[1]), file, fullPath: path.join(MIGRATIONS_DIR, file) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.version - b.version);
}

/** Overwrites -wal and -shm sidecar files with zeroes and removes them after a clean checkpoint. */
export function zeroizeSidecars(dbPath) {
  for (const suffix of ['-wal', '-shm']) {
    const filePath = `${dbPath}${suffix}`;
    if (!fs.existsSync(filePath)) continue;
    try {
      const stat = fs.statSync(filePath);
      if (stat.size > 0) {
        const fd = fs.openSync(filePath, 'r+');
        try {
          const zeros = Buffer.alloc(Math.min(stat.size, 65536), 0);
          let pos = 0;
          while (pos < stat.size) {
            const len = Math.min(zeros.length, stat.size - pos);
            fs.writeSync(fd, zeros, 0, len, pos);
            pos += len;
          }
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
      }
      fs.unlinkSync(filePath);
    } catch {
      // Best-effort cleanup if SQLite already unlinked the sidecar on close.
    }
  }
}

/** Opens an encrypted SQLite3MC database enforcing SQLCipher 4 PRAGMAs before PRAGMA key. */
export function openEncryptedSqlite(dbPath, dbKeyHex, { isPrivate = false } = {}) {
  const checked = parseHexKey(dbKeyHex, 'db_key');
  const cleanHex = checked.toString('hex');
  checked.fill(0);

  const absPath = path.resolve(dbPath);
  const existed = fs.existsSync(absPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true, mode: isPrivate ? 0o700 : 0o755 });

  const db = new Database(absPath);
  try {
    // Mandatory SQLCipher 4 PRAGMA contract: cipher + legacy MUST precede key.
    db.pragma("cipher = 'sqlcipher'");
    db.pragma('legacy = 4');
    db.pragma(`key = "x'${cleanHex}'"`);

    // Verify key immediately so wrong-key opens fail fast instead of deferring errors.
    db.prepare('SELECT count(*) AS n FROM sqlite_master').get();

    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    db.pragma('foreign_keys = ON');
    if (isPrivate) {
      db.pragma('temp_store = MEMORY');
      db.pragma('mmap_size = 0');
      db.pragma('secure_delete = ON');
    } else {
      db.pragma('cache_size = -16000');
      db.pragma('temp_store = MEMORY');
    }
    if (isPrivate && !existed && fs.existsSync(absPath)) {
      fs.chmodSync(absPath, 0o600);
    }
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      // Ignore close error during failed open.
    }
    if (err instanceof Refusal) throw err;
    throw new Refusal('auth', `Failed to open encrypted SQLite database: ${err?.message || 'invalid key'}`);
  }
}

/** Applies pending SQL migrations and validates the vault_meta identity header. */
export function applyMigrations(db, { privacyTier, vaultId = null } = {}) {
  if (privacyTier !== 'tier1_private' && privacyTier !== 'tier2_research') {
    throw new Refusal('schema', `Invalid privacy_tier: ${String(privacyTier)}`);
  }
  const hasMeta = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vault_meta'").get());
  let currentVersion = 0;
  if (hasMeta) {
    const existingTier = db.prepare("SELECT value FROM vault_meta WHERE key = 'privacy_tier'").get()?.value;
    if (existingTier && existingTier !== privacyTier) {
      throw new Refusal('privacy', `Database privacy_tier "${existingTier}" does not match expected "${privacyTier}".`);
    }
    currentVersion = Number(db.prepare("SELECT value FROM vault_meta WHERE key = 'schema_version'").get()?.value || 0);
  }

  const pending = listMigrations().filter((m) => m.version > currentVersion);
  if (pending.length > 0) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const mig of pending) {
        db.exec(fs.readFileSync(mig.fullPath, 'utf8'));
        currentVersion = mig.version;
      }
      const upsert = db.prepare(
        'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      );
      const insertOnce = db.prepare('INSERT OR IGNORE INTO vault_meta (key, value) VALUES (?, ?)');
      insertOnce.run('vault_id', vaultId || crypto.randomUUID());
      insertOnce.run('privacy_tier', privacyTier);
      insertOnce.run('blob_format_ver', '1');
      insertOnce.run('change_seq', '0');
      upsert.run('schema_version', String(currentVersion));
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const rows = db.prepare('SELECT key, value FROM vault_meta').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** Managed SQLite3MC connection for a single privacy tier with change watermarks and clean lock/close. */
export class StudioSqliteDb {
  constructor({ db, dbPath, privacyTier, subkeys }) {
    this.db = db;
    this.dbPath = path.resolve(dbPath);
    this.privacyTier = privacyTier;
    this._subkeys = subkeys;
    this._closed = false;
    this._lastDataVersion = this.dataVersion();
  }

  get subkeys() {
    if (this._closed) throw new Refusal('locked', 'Database handle is closed.');
    return this._subkeys;
  }

  isOpen() {
    return !this._closed && this.db.open;
  }

  meta() {
    const rows = this.db.prepare('SELECT key, value FROM vault_meta').all();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  changeSeq() {
    const row = this.db.prepare("SELECT value FROM vault_meta WHERE key = 'change_seq'").get();
    return Number(row?.value || 0);
  }

  dataVersion() {
    return Number(this.db.pragma('data_version', { simple: true }));
  }

  /** Checks PRAGMA data_version to detect cross-process commits (for example, MCP or CLI writes to research.sqlite). */
  checkExternalChanges() {
    const current = this.dataVersion();
    const changed = current !== this._lastDataVersion;
    this._lastDataVersion = current;
    return { changed, dataVersion: current, changeSeq: this.changeSeq() };
  }

  /** Runs a mutating callback inside BEGIN IMMEDIATE and atomically bumps vault_meta.change_seq. */
  writeImmediate(fn) {
    if (this._closed) throw new Refusal('locked', 'Database handle is closed.');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(this.db);
      this.db
        .prepare("UPDATE vault_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'change_seq'")
        .run();
      const changeSeq = this.changeSeq();
      this.db.exec('COMMIT');
      return { result, changeSeq };
    } catch (err) {
      if (this.db.inTransaction) this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** Optimistic WHERE rev = ? compare-and-swap update inside BEGIN IMMEDIATE. */
  casUpdate(table, id, expectedRev, setClause, params = []) {
    const pkCol = CAS_TABLES[table];
    if (!pkCol) throw new Refusal('schema', `Table does not support CAS rev updates: ${String(table)}`);
    if (!Number.isInteger(expectedRev) || expectedRev < 1) {
      throw new Refusal('precondition', 'expectedRev must be a positive integer.');
    }
    return this.writeImmediate((db) => {
      const info = db
        .prepare(`UPDATE ${table} SET ${setClause}, rev = rev + 1 WHERE ${pkCol} = ? AND rev = ?`)
        .run(...params, id, expectedRev);
      if (info.changes === 0) {
        throw new Refusal('conflict', `Revision mismatch on ${table}/${id} (expected rev ${expectedRev}).`);
      }
      return { changes: info.changes, nextRev: expectedRev + 1 };
    });
  }

  /** Runs wal_checkpoint(TRUNCATE) once and retries once cleanly if uncheckpointed frames remain. */
  _checkpointTruncateCleanly() {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const ck = this.db.pragma('wal_checkpoint(TRUNCATE)');
      const row = Array.isArray(ck) ? ck[0] : null;
      if (row && row.busy === 0 && row.log === row.checkpointed) return { ok: true, row };
    }
    return { ok: false, row: null };
  }

  /** Closes the DB cleanly; for Tier 1 verifies wal_checkpoint(TRUNCATE) before zeroizing WAL/SHM sidecars. */
  close() {
    if (this._closed) return;
    this._closed = true;
    let safeToZeroize = false;
    try {
      if (this.db.open) {
        try {
          this.db.pragma('optimize');
        } catch {
          // Best-effort query planner maintenance on close.
        }
      }
      if (this.privacyTier === 'tier1_private' && this.db.open) {
        const res = this._checkpointTruncateCleanly();
        safeToZeroize = res.ok;
        if (!res.ok) {
          console.error(
            `[sqlite-engine] Refusing to zeroize WAL/SHM for ${this.dbPath}: wal_checkpoint(TRUNCATE) remained busy or incomplete.`,
          );
        }
      }
    } catch (err) {
      if (this.privacyTier === 'tier1_private') {
        safeToZeroize = false;
        console.error(
          `[sqlite-engine] Refusing to zeroize WAL/SHM for ${this.dbPath}: checkpoint failed (${err?.message || 'unknown error'}).`,
        );
      }
    } finally {
      if (this.db.open) this.db.close();
      if (this.privacyTier === 'tier1_private' && safeToZeroize) {
        zeroizeSidecars(this.dbPath);
      }
      this._subkeys.zeroize();
    }
  }
}

/** Opens the Tier 2 research.sqlite database using a pluggable key provider or explicit 32-byte master key. */
export function openResearchDb({ dbPath, keyProvider = null, masterKey = null, vaultId = null } = {}) {
  if (!dbPath) throw new Refusal('schema', 'dbPath is required to open research.sqlite.');
  let ownKey = false;
  let dek = masterKey;
  if (!dek) {
    if (!keyProvider) throw new Refusal('auth', 'A keyProvider or masterKey is required for research.sqlite.');
    dek = keyProvider.getMasterKey();
    ownKey = true;
  }
  const subkeys = deriveSubkeys(dek, 'tier2_research');
  if (ownKey) dek.fill(0);

  try {
    const db = openEncryptedSqlite(dbPath, subkeys.dbKeyHex, { isPrivate: false });
    applyMigrations(db, { privacyTier: 'tier2_research', vaultId });
    return new StudioSqliteDb({ db, dbPath, privacyTier: 'tier2_research', subkeys });
  } catch (err) {
    subkeys.zeroize();
    throw err;
  }
}

/** Opens the Tier 1 private.sqlite database exclusively for the local server host using an unlocked PrivateKeyRing. */
export function openPrivateDb({ dbPath, keyRing, ownerRole = 'server', vaultId = null } = {}) {
  if (ownerRole !== 'server') {
    throw new Refusal('privacy', `private.sqlite is owned exclusively by server.mjs; refused owner "${ownerRole}".`);
  }
  if (!dbPath) throw new Refusal('schema', 'dbPath is required to open private.sqlite.');
  if (!keyRing || typeof keyRing.requireKey !== 'function') {
    throw new Refusal('auth', 'An unlocked PrivateKeyRing is required for private.sqlite.');
  }
  const dek = keyRing.requireKey();
  const subkeys = deriveSubkeys(dek, 'tier1_private');

  try {
    const db = openEncryptedSqlite(dbPath, subkeys.dbKeyHex, { isPrivate: true });
    applyMigrations(db, { privacyTier: 'tier1_private', vaultId });
    return new StudioSqliteDb({ db, dbPath, privacyTier: 'tier1_private', subkeys });
  } catch (err) {
    subkeys.zeroize();
    throw err;
  }
}
