// Tier-split SQLite3 Multiple Ciphers storage engine for ThoughtKnot Studio (#3115 Slice 1).
// Enforces SQLCipher 4 PRAGMA order, WAL multi-process Tier 2, and server-exclusive hardened Tier 1.

import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3-multiple-ciphers';
import { forgetUnsaved, guardBaselines, settleBaselines } from './baseline-guard.mjs';
import { rebuildOldTables } from './core-data-store.mjs';
import { deriveSubkeys, parseHexKey } from './key-ring.mjs';
import { Refusal } from './schema.mjs';
import { holdPlace } from './space-locks.mjs';
import { checkBeforeSave } from './space-recheck.mjs';
import {
  applyMigrations,
  assertKnownSchemaVersion,
  getLatestSchemaVersion,
  rebuildTableWithForeignKeysOff,
} from './sqlite-migrations.mjs';
import { BEING_PUT_BACK, settleRestore } from './swap-files.mjs';

export { applyMigrations, getLatestSchemaVersion, rebuildTableWithForeignKeysOff };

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
          for (let pos = 0; pos < stat.size; pos += zeros.length) {
            fs.writeSync(fd, zeros, 0, Math.min(zeros.length, stat.size - pos), pos);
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
export function openEncryptedSqlite(dbPath, dbKeyHex, { isPrivate = false, readonly = false } = {}) {
  const checked = parseHexKey(dbKeyHex, 'db_key');
  const cleanHex = checked.toString('hex');
  checked.fill(0);

  const absPath = path.resolve(dbPath);
  const existed = fs.existsSync(absPath);
  if (readonly && !existed) {
    throw new Refusal('not_found', `Database file not found: ${absPath}`);
  }
  if (!readonly) {
    fs.mkdirSync(path.dirname(absPath), { recursive: true, mode: isPrivate ? 0o700 : 0o755 });
  }

  const db = readonly ? new Database(absPath, { readonly: true }) : new Database(absPath);
  try {
    // Mandatory SQLCipher 4 PRAGMA contract: cipher + legacy MUST precede key.
    db.pragma("cipher = 'sqlcipher'");
    db.pragma('legacy = 4');
    db.pragma(`key = "x'${cleanHex}'"`);

    // Verify key immediately so wrong-key opens fail fast instead of deferring errors.
    db.prepare('SELECT count(*) AS n FROM sqlite_master').get();

    if (!readonly) db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
    db.pragma('foreign_keys = ON');
    if (isPrivate) {
      db.pragma('temp_store = MEMORY');
      db.pragma('mmap_size = 0');
      if (!readonly) db.pragma('secure_delete = ON');
    } else {
      db.pragma('cache_size = -16000');
      db.pragma('temp_store = MEMORY');
    }
    if (isPrivate && !readonly && !existed && fs.existsSync(absPath)) {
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
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    if (code === 'SQLITE_CORRUPT' || /database disk image is malformed/i.test(msg)) {
      throw new Refusal('corrupt', `Encrypted SQLite database is corrupt: ${msg || code}`);
    }
    if (code === 'SQLITE_FULL' || /database or disk is full/i.test(msg)) {
      throw new Refusal('unavailable', `Database or disk is full while opening SQLite database: ${msg || code}`);
    }
    const refusal = new Refusal('auth', `Failed to open encrypted SQLite database: ${msg || 'invalid key'}`);
    // For who has to know a wrong key from another fault, such as a file that is in use.
    throw Object.assign(refusal, { isWrongKey: code === 'SQLITE_NOTADB' });
  }
}

/** Managed SQLite3MC connection for a single privacy tier with change watermarks and clean lock/close. */
export class StudioSqliteDb {
  constructor({ db, dbPath, privacyTier, subkeys, release = null, openedFrom = null }) {
    this.db = db;
    /** The connection that this one was made beside. It stays when this one closes, and nothing is left out in it. */
    this.openedFrom = openedFrom;
    this._release = release;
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

  /** Another connection to the same research database, with the keys of this one. The caller closes it. */
  openAnother({ readonly }) {
    if (this.privacyTier !== 'tier2_research') throw new Refusal('privacy', 'Private notes have one connection.');
    const { dbKeyHex, blobKey, blobIdKey } = this.subkeys;
    const db = openEncryptedSqlite(this.dbPath, dbKeyHex, { readonly });
    if (!readonly) guardBaselines(db);
    const subkeys = { dbKeyHex, blobKey, blobIdKey, zeroize() {} };
    return new StudioSqliteDb({ db, dbPath: this.dbPath, privacyTier: this.privacyTier, subkeys, openedFrom: this });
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
    checkBeforeSave();
    if (this._closed) throw new Refusal('locked', 'Database handle is closed.');
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(this.db);
      settleBaselines(this.db);
      this.db
        .prepare("UPDATE vault_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'change_seq'")
        .run();
      const changeSeq = this.changeSeq();
      this.db.exec('COMMIT');
      return { result, changeSeq };
    } catch (err) {
      if (this.db.inTransaction) this.db.exec('ROLLBACK');
      forgetUnsaved(this.db);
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
      if (this.db.open && !this.db.readonly) {
        try {
          this.db.pragma('optimize');
        } catch {
          // Best-effort query planner maintenance on close.
        }
      }
      if (this.privacyTier === 'tier1_private' && this.db.open && !this.db.readonly) {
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
      this._release?.();
      if (this.privacyTier === 'tier1_private' && safeToZeroize) {
        zeroizeSidecars(this.dbPath);
      }
      this._subkeys.zeroize();
    }
  }
}

/** Keeps a restore away from these notes until the function that it returns is called. */
function holdNotes(dbPath, { readonly = false, mode = 0o755 }) {
  const root = path.dirname(dbPath);
  settleRestore(root);
  if (readonly) return null;
  fs.mkdirSync(root, { recursive: true, mode });
  const release = holdPlace(root);
  if (!release) throw new Refusal('unavailable', BEING_PUT_BACK);
  return release;
}

/** Opens the Tier 2 research.sqlite database using a pluggable key provider or explicit 32-byte master key. */
export function openResearchDb({
  dbPath,
  keyProvider = null,
  masterKey = null,
  vaultId = null,
  readonly = false,
  // Leaves an older format as it is. Only for a note in vault_meta, which every format has.
  isAsItIs = false,
} = {}) {
  if (!dbPath) throw new Refusal('schema', 'dbPath is required to open research.sqlite.');
  const absPath = path.resolve(dbPath);
  const dbExists = fs.existsSync(absPath);
  if (readonly && !dbExists) {
    throw new Refusal('not_found', `Database file not found: ${absPath}`);
  }
  let ownKey = false;
  let dek = masterKey;
  if (!dek) {
    if (!keyProvider) throw new Refusal('auth', 'A keyProvider or masterKey is required for research.sqlite.');
    dek = keyProvider.getMasterKey({ createIfMissing: !dbExists });
    ownKey = true;
  }
  const subkeys = deriveSubkeys(dek, 'tier2_research');
  if (ownKey) dek.fill(0);

  let release = null;
  try {
    release = holdNotes(absPath, { readonly });
    const db = openEncryptedSqlite(absPath, subkeys.dbKeyHex, { isPrivate: false, readonly });
    assertKnownSchemaVersion(db);
    if (!readonly && !isAsItIs) {
      applyMigrations(db, { privacyTier: 'tier2_research', vaultId });
      rebuildOldTables(db);
      guardBaselines(db);
    }
    return new StudioSqliteDb({ db, dbPath: absPath, privacyTier: 'tier2_research', subkeys, release });
  } catch (err) {
    release?.();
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

  let release = null;
  try {
    release = holdNotes(path.resolve(dbPath), { mode: 0o700 });
    const db = openEncryptedSqlite(dbPath, subkeys.dbKeyHex, { isPrivate: true });
    assertKnownSchemaVersion(db);
    applyMigrations(db, { privacyTier: 'tier1_private', vaultId });
    rebuildOldTables(db);
    guardBaselines(db);
    return new StudioSqliteDb({ db, dbPath, privacyTier: 'tier1_private', subkeys, release });
  } catch (err) {
    release?.();
    subkeys.zeroize();
    throw err;
  }
}
