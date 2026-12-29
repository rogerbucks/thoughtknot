// Open-file two-zone vault store (research/ plain JSON, private/ AES-256-GCM).
// - Research search index lives in research/.cache/studio.sqlite (distinct from intake caches)
//   and auto-invalidates on every save/delete.
// - Private search index lives strictly in RAM (:memory:) while unlocked.
//   Tier 1 plaintext never touches disk and clears on Lock Now, timeout, or exit.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PrivateKeyRing, sealBuffer, unsealBuffer } from './crypto-vault.mjs';
import {
  ALL_COLLECTIONS,
  Refusal,
  TRUSTED_COLLECTIONS,
  TRUST_LABELS,
  checkRecordSave,
  isSafeId,
  tierForZone,
} from './schema.mjs';
import { closeSqlite, openSqlite, sqliteSchemaVersion } from './sqlite-kit.mjs';
import {
  FTS_SCHEMA_VERSION,
  atomicWriteText,
  createFtsSchema,
  deleteFtsDoc,
  populateFtsIndex,
  runFtsQuery,
  sanitizeFtsQuery,
  upsertFtsDoc,
} from './vault-fts.mjs';

export class VaultStore {
  constructor(vaultRoot, { autoLockMs = 30 * 60 * 1000, keepIndexOpen = false } = {}) {
    this.vaultRoot = path.resolve(vaultRoot);
    this.researchRoot = path.join(this.vaultRoot, 'research');
    this.privateRoot = path.join(this.vaultRoot, 'private');
    fs.mkdirSync(this.researchRoot, { recursive: true });
    fs.mkdirSync(this.privateRoot, { recursive: true, mode: 0o700 });

    this.keyRing = new PrivateKeyRing(this.privateRoot, { autoLockMs });
    this._pendingConfirms = new Map();
    this._listeners = new Set();
    this._dirty = { research: true, private: true };
    this._keepIndexOpen = Boolean(keepIndexOpen);
    this._researchDb = null;
    this._privateMemDb = null;
    this._rebuildCounts = { research: 0, private: 0 };

    // Ensure auto-lock timer also drops the in-memory private FTS5 index.
    const origLock = this.keyRing.lock.bind(this.keyRing);
    this.keyRing.lock = () => {
      this._closePrivateMemDb();
      this._dirty.private = true;
      return origLock();
    };
  }

  _researchDbPath() {
    return path.join(this.researchRoot, '.cache', 'studio.sqlite');
  }

  _closeResearchDb({ truncateWal = false } = {}) {
    if (!this._researchDb) return;
    try {
      closeSqlite(this._researchDb, { optimize: true, truncateWal });
    } catch {
      // Best-effort close.
    }
    this._researchDb = null;
  }

  _closePrivateMemDb() {
    if (this._privateMemDb) {
      try {
        closeSqlite(this._privateMemDb, { optimize: false });
      } catch {
        // Best-effort close.
      }
      this._privateMemDb = null;
    }
  }

  /** Optimises and closes any open SQLite index handles held by this store. */
  close() {
    this._closeResearchDb({ truncateWal: false });
    this._closePrivateMemDb();
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(evt) {
    for (const fn of this._listeners) {
      try {
        fn(evt);
      } catch {
        // Listener errors must never break storage writes.
      }
    }
  }

  zoneDir(zone) {
    tierForZone(zone);
    return zone === 'private' ? this.privateRoot : this.researchRoot;
  }

  recordPath(zone, collection, id) {
    if (!ALL_COLLECTIONS.includes(collection)) {
      throw new Refusal('schema', `Unknown collection: ${collection}`);
    }
    if (!isSafeId(id)) {
      throw new Refusal('schema', `Invalid record id: ${String(id)}`);
    }
    const ext = zone === 'private' ? '.sealed.json' : '.json';
    return path.join(this.zoneDir(zone), collection, `${id}${ext}`);
  }

  _readFile(zone, collection, id) {
    const filePath = this.recordPath(zone, collection, id);
    if (!fs.existsSync(filePath)) return null;
    const rawText = fs.readFileSync(filePath, 'utf8');
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Refusal('unavailable', `Corrupt JSON in ${zone}/${collection}/${id}.`);
    }
    if (zone === 'private') {
      const key = this.keyRing.requireKey();
      const plainBuf = unsealBuffer(parsed, key, collection, id);
      return JSON.parse(plainBuf.toString('utf8'));
    }
    return parsed;
  }

  _writeFile(zone, collection, id, record) {
    const filePath = this.recordPath(zone, collection, id);
    const plainJson = JSON.stringify(record, null, 2) + '\n';
    if (zone === 'private') {
      const key = this.keyRing.requireKey();
      const envelope = sealBuffer(Buffer.from(plainJson, 'utf8'), key, collection, id);
      atomicWriteText(filePath, JSON.stringify(envelope, null, 2) + '\n', 0o600);
      return;
    }
    atomicWriteText(filePath, plainJson, 0o644);
  }

  get(zone, collection, id) {
    if (zone === 'private') this.keyRing.requireKey();
    return this._readFile(zone, collection, id);
  }

  list(zone, collection, filter = null) {
    if (zone === 'private') this.keyRing.requireKey();
    if (!ALL_COLLECTIONS.includes(collection)) {
      throw new Refusal('schema', `Unknown collection: ${collection}`);
    }
    const dir = path.join(this.zoneDir(zone), collection);
    if (!fs.existsSync(dir)) return [];
    const ext = zone === 'private' ? '.sealed.json' : '.json';
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith(ext))
      .sort();
    const out = [];
    for (const file of files) {
      const id = file.slice(0, -ext.length);
      if (!isSafeId(id)) continue;
      const rec = this._readFile(zone, collection, id);
      if (!rec) continue;
      if (filter && filter.field && rec[filter.field] !== filter.value) continue;
      out.push(rec);
    }
    return out;
  }

  save({ zone, collection, id, record, source = 'page', confirmedByHost = false }) {
    if (zone === 'private') this.keyRing.requireKey();
    const stored = this._readFile(zone, collection, id);

    try {
      const checked = checkRecordSave({
        collection,
        id,
        record,
        zone,
        source,
        stored,
        confirmedByHost,
      });
      this._writeFile(zone, collection, id, checked);
      this._syncIndexChange(zone, 'upsert', collection, id, checked);
      this._emit({ type: 'save', zone, collection, id, rev: checked.rev ?? null });
      return { status: 'saved', record: checked };
    } catch (err) {
      if (err instanceof Refusal && err.code === 'confirm_required' && source === 'page') {
        const confirmId = `cfm_${crypto.randomBytes(8).toString('hex')}`;
        const proposed = { ...record, id };
        const proposedDigest = crypto.createHash('sha256').update(JSON.stringify(proposed)).digest('hex').slice(0, 12);
        const pending = {
          confirmId,
          zone,
          collection,
          id,
          proposed,
          proposedDigest,
          storedSnapshot: stored ? JSON.stringify(stored) : null,
          createdAt: new Date().toISOString(),
        };
        this._pendingConfirms.set(confirmId, pending);
        this._emit({ type: 'confirm_queued', confirmId, zone, collection, id });
        return { status: 'confirm_required', confirmId, proposedDigest, pending };
      }
      throw err;
    }
  }

  listPendingConfirms() {
    return [...this._pendingConfirms.values()].map(
      ({ confirmId, zone, collection, id, proposed, proposedDigest, createdAt }) => ({
        confirmId,
        zone,
        collection,
        id,
        title: proposed.name || proposed.title || proposed.label || id,
        nextStatus: proposed.trust_status || proposed.status,
        proposedDigest,
        createdAt,
      }),
    );
  }

  /**
   * Host-only Confirm action. Refuses with "aborted" if the stored record changed
   * or if the presented digest does not match the exact record shown to the person.
   */
  resolveConfirm(confirmId, action, { expectedDigest = null } = {}) {
    const pending = this._pendingConfirms.get(confirmId);
    if (!pending) throw new Refusal('not_found', `No pending confirm with id ${confirmId}.`);

    if (action === 'cancel') {
      this._pendingConfirms.delete(confirmId);
      this._emit({ type: 'confirm_cancelled', confirmId });
      throw new Refusal('cancelled', 'Confirm was cancelled by the person.');
    }
    if (action !== 'confirm') {
      throw new Refusal('schema', 'Action must be "confirm" or "cancel".');
    }
    if (expectedDigest !== null && expectedDigest !== pending.proposedDigest) {
      throw new Refusal('aborted', 'Confirm digest mismatch — review the latest record before confirming.');
    }

    const current = this.get(pending.zone, pending.collection, pending.id);
    const currentSnap = current ? JSON.stringify(current) : null;
    if (currentSnap !== pending.storedSnapshot) {
      this._pendingConfirms.delete(confirmId);
      throw new Refusal('aborted', 'The stored record changed while waiting for Confirm.');
    }

    const stamped = {
      ...pending.proposed,
      trust_status: 'official',
      verifiedAt: new Date().toISOString(),
    };
    if (
      TRUSTED_COLLECTIONS.has(pending.collection) ||
      pending.proposed.status === undefined ||
      TRUST_LABELS.includes(pending.proposed.status)
    ) {
      stamped.status = 'official';
    }
    const saved = this.save({
      zone: pending.zone,
      collection: pending.collection,
      id: pending.id,
      record: stamped,
      source: 'host',
      confirmedByHost: true,
    });
    this._pendingConfirms.delete(confirmId);
    return saved;
  }

  delete(zone, collection, id) {
    if (zone === 'private') this.keyRing.requireKey();
    const filePath = this.recordPath(zone, collection, id);
    if (!fs.existsSync(filePath)) return { deleted: false };
    fs.unlinkSync(filePath);
    this._syncIndexChange(zone, 'delete', collection, id, null);
    this._emit({ type: 'delete', zone, collection, id });
    return { deleted: true };
  }

  _syncIndexChange(zone, kind, collection, id, record) {
    if (this._dirty[zone]) return;
    if (zone === 'private') {
      if (!this._privateMemDb) {
        this._dirty.private = true;
        return;
      }
      try {
        if (kind === 'upsert') upsertFtsDoc(this._privateMemDb, collection, record);
        else deleteFtsDoc(this._privateMemDb, collection, id);
      } catch {
        this._dirty.private = true;
      }
      return;
    }

    const dbPath = this._researchDbPath();
    if (!fs.existsSync(dbPath)) {
      this._dirty.research = true;
      return;
    }
    let tempDb = null;
    try {
      const db = this._researchDb ?? (tempDb = openSqlite(dbPath, { profile: 'cache' }));
      if (sqliteSchemaVersion(db) !== FTS_SCHEMA_VERSION) {
        this._dirty.research = true;
        return;
      }
      if (kind === 'upsert') upsertFtsDoc(db, collection, record);
      else deleteFtsDoc(db, collection, id);
    } catch {
      this._dirty.research = true;
    } finally {
      if (tempDb) closeSqlite(tempDb, { optimize: true });
    }
  }

  _populateIndex(db, zone) {
    return populateFtsIndex(db, (z, col) => this.list(z, col), zone);
  }

  /**
   * Rebuilds the derived FTS5 index:
   * - private/: strictly in-memory (:memory:), zero plaintext on disk.
   * - research/: atomic swap into research/.cache/studio.sqlite.
   */
  rebuildIndex(zone) {
    if (zone === 'private') {
      this.keyRing.requireKey();
      this._closePrivateMemDb();
      const db = openSqlite(':memory:', { profile: 'memory' });
      createFtsSchema(db);
      const indexed = this._populateIndex(db, 'private');
      this._privateMemDb = db;
      this._dirty.private = false;
      this._rebuildCounts.private += 1;
      return { zone: 'private', indexed, storage: ':memory:' };
    }

    this._closeResearchDb({ truncateWal: true });
    const cacheDir = path.join(this.researchRoot, '.cache');
    fs.mkdirSync(cacheDir, { recursive: true, mode: 0o755 });
    const dbPath = this._researchDbPath();
    const tmpPath = `${dbPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

    const db = openSqlite(tmpPath, { profile: 'ephemeral-build' });
    try {
      createFtsSchema(db);
      const indexed = this._populateIndex(db, 'research');
      closeSqlite(db, { optimize: true });
      for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
        if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
      }
      fs.renameSync(tmpPath, dbPath);
      if (this._keepIndexOpen) {
        this._researchDb = openSqlite(dbPath, { profile: 'cache' });
      }
      this._dirty.research = false;
      this._rebuildCounts.research += 1;
      return { zone: 'research', indexed, storage: dbPath };
    } catch (err) {
      try {
        closeSqlite(db, { optimize: false });
      } catch {
        // Ignore close errors.
      }
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      throw err;
    }
  }

  search(zone, rawQuery, { collection = null, goalId = null, limit = 25 } = {}) {
    if (zone === 'private') this.keyRing.requireKey();
    const fts = sanitizeFtsQuery(rawQuery);
    if (!fts) return [];

    const runQuery = (db) => runFtsQuery(db, fts, { collection, goalId, limit });

    if (zone === 'private') {
      if (!this._privateMemDb || this._dirty.private) this.rebuildIndex('private');
      return runQuery(this._privateMemDb);
    }

    const dbPath = this._researchDbPath();
    if (!fs.existsSync(dbPath) || this._dirty.research) this.rebuildIndex('research');
    if (this._researchDb) return runQuery(this._researchDb);
    const db = openSqlite(dbPath, { profile: 'readonly', readOnly: true });
    try {
      return runQuery(db);
    } finally {
      closeSqlite(db, { optimize: false });
    }
  }

  lockPrivate() {
    this._closePrivateMemDb();
    this._dirty.private = true;
    const status = this.keyRing.lock();
    this._emit({ type: 'vault_locked', zone: 'private' });
    return status;
  }

  summary(zone) {
    if (zone === 'private' && !this.keyRing.isUnlocked()) {
      return { zone, locked: true, collections: {}, total: 0 };
    }
    const collections = {};
    let total = 0;
    for (const col of ALL_COLLECTIONS) {
      const dir = path.join(this.zoneDir(zone), col);
      if (!fs.existsSync(dir)) continue;
      const ext = zone === 'private' ? '.sealed.json' : '.json';
      const count = fs.readdirSync(dir).filter((f) => f.endsWith(ext)).length;
      if (count > 0) {
        collections[col] = count;
        total += count;
      }
    }
    return { zone, locked: false, collections, total };
  }
}
