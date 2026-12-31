// Drop-in SQLCipher 4 VaultStore backed by StudioSqliteCoordinator (research.sqlite / private.sqlite).
// Stores every collection as encrypted `nodes` rows with ZERO .json files written to research/ or private/.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { repeatsCheckedRecord } from './checked-records.mjs';
import { staysOut } from './core-repo-bin-empty.mjs';
import { putBackNode } from './core-repo-bin.mjs';
import { softDeleteEdge, softDeletePlacement } from './core-repo-crud.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { wordsToFind } from './field-privacy.mjs';
import { PrivateKeyRing } from './crypto-vault.mjs';
import { ALL_COLLECTIONS, Refusal, TRUST_LABELS, checkRecordSave, isSafeId, tierForZone } from './schema.mjs';
import {
  COL_EXPR,
  mapLegacyEdge,
  mapLegacyPlacement,
  rowCollection,
  rowToRecord,
  safeJson,
  writeVaultEdge,
  writeVaultNode,
  writeVaultPlacement,
} from './sqlite-vault-helpers.mjs';

/** The user deleted this record, so a job that runs by itself did not save it again. */
const leftOut = (record) => ({ status: 'left_out', record });

/** Drop-in SQLCipher-backed VaultStore over research.sqlite (Tier 2) and private.sqlite (Tier 1). */
export class SqliteVaultStore {
  constructor(vaultRoot, { coordinator, autoLockMs = 30 * 60 * 1000, disablePrivate = false } = {}) {
    if (!coordinator) throw new Refusal('schema', 'SqliteVaultStore requires a StudioSqliteCoordinator.');
    this.vaultRoot = path.resolve(vaultRoot);
    this.researchRoot = path.join(this.vaultRoot, 'research');
    this.privateRoot = path.join(this.vaultRoot, 'private');
    this.coordinator = coordinator;
    this.isSqliteBacked = true;
    this.disablePrivate = Boolean(disablePrivate);
    this._pendingConfirms = new Map();
    this._listeners = new Set();
    if (this.disablePrivate) {
      this.keyRing = null;
      return;
    }
    fs.mkdirSync(this.privateRoot, { recursive: true, mode: 0o700 });
    this.keyRing = new PrivateKeyRing(this.privateRoot, { autoLockMs });
    const origLock = this.keyRing.lock.bind(this.keyRing);
    this.keyRing.lock = () => {
      this.coordinator.lockPrivate();
      return origLock();
    };
  }

  zoneDir(zone) {
    tierForZone(zone);
    return zone === 'private' ? this.privateRoot : this.researchRoot;
  }

  _requireRepo(zone) {
    tierForZone(zone);
    if (zone === 'private') {
      if (this.disablePrivate || !this.keyRing) {
        throw new Refusal('privacy', 'private.sqlite access is disabled in this session.');
      }
      this.keyRing.requireKey();
      if (!this.coordinator.privateDb?.isOpen() || !this.coordinator.privateRepo) {
        this.coordinator.openPrivate(this.keyRing);
      }
      return { studioDb: this.coordinator.privateDb, repo: this.coordinator.privateRepo };
    }
    if (!this.coordinator.researchDb?.isOpen() || !this.coordinator.researchRepo) {
      throw new Refusal('unavailable', 'Research SQLite3MC database is not open.');
    }
    return { studioDb: this.coordinator.researchDb, repo: this.coordinator.researchRepo };
  }

  _findNode(studioDb, collection, id, includeDeleted = false) {
    const del = includeDeleted ? '' : 'AND deleted_at IS NULL';
    const direct = studioDb.db.prepare(`SELECT * FROM nodes WHERE id = ? ${del}`).get(id);
    if (direct && rowCollection(direct) === collection) return direct;
    return (
      studioDb.db
        .prepare(
          `SELECT * FROM nodes WHERE (json_extract(properties_json,'$._legacy_collection')=? OR json_extract(properties_json,'$._mission_store')=?)
           AND (json_extract(properties_json,'$._legacy_id')=? OR id=?) ${del} LIMIT 1`,
        )
        .get(collection, collection, id, id) || null
    );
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
        /* Listener errors must never break storage writes. */
      }
    }
  }

  get(zone, collection, id) {
    if (!ALL_COLLECTIONS.includes(collection)) throw new Refusal('schema', `Unknown collection: ${collection}`);
    if (!isSafeId(id)) throw new Refusal('schema', `Invalid record id: ${String(id)}`);
    const { studioDb } = this._requireRepo(zone);
    if (collection === 'relations' || collection === 'placements') {
      const tbl = collection === 'relations' ? 'edges' : 'placements';
      const mapper = collection === 'relations' ? mapLegacyEdge : mapLegacyPlacement;
      const r = studioDb.db
        .prepare(
          `SELECT * FROM ${tbl} WHERE deleted_at IS NULL AND (id=? OR json_extract(properties_json,'$._legacy_id')=?) LIMIT 1`,
        )
        .get(id, id);
      if (r) return mapper(r);
    }
    const row = this._findNode(studioDb, collection, id);
    return row ? rowToRecord(row) : null;
  }

  list(zone, collection, filter = null) {
    if (!ALL_COLLECTIONS.includes(collection)) throw new Refusal('schema', `Unknown collection: ${collection}`);
    const { studioDb } = this._requireRepo(zone);
    const out = [];
    const seen = new Set();
    if (collection === 'relations' || collection === 'placements') {
      const tbl = collection === 'relations' ? 'edges' : 'placements';
      const mapper = collection === 'relations' ? mapLegacyEdge : mapLegacyPlacement;
      for (const r of studioDb.db.prepare(`SELECT * FROM ${tbl} WHERE deleted_at IS NULL ORDER BY id ASC`).all()) {
        const m = mapper(r);
        out.push(m);
        seen.add(m.id);
      }
    }
    const rows = studioDb.db
      .prepare(
        `SELECT * FROM nodes WHERE deleted_at IS NULL
         AND (json_extract(properties_json,'$._legacy_collection')=? OR json_extract(properties_json,'$._mission_store')=?)
         ORDER BY id ASC`,
      )
      .all(collection, collection);
    for (const row of rows) {
      const rec = rowToRecord(row);
      if (!seen.has(rec.id)) out.push(rec);
    }
    return filter?.field ? out.filter((rec) => rec[filter.field] === filter.value) : out;
  }

  listRecent(zone, collection, limit = 60) {
    if (!ALL_COLLECTIONS.includes(collection)) throw new Refusal('schema', `Unknown collection: ${collection}`);
    const { studioDb } = this._requireRepo(zone);
    const cap = Math.max(1, Math.min(Number(limit) || 60, 500));
    const rows = studioDb.db
      .prepare(
        `SELECT * FROM nodes WHERE deleted_at IS NULL
         AND (json_extract(properties_json,'$._legacy_collection')=? OR json_extract(properties_json,'$._mission_store')=?)
         ORDER BY COALESCE(json_extract(content_json,'$.ts'), updated_at) DESC, id DESC
         LIMIT ?`,
      )
      .all(collection, collection, cap);
    return rows.map(rowToRecord);
  }

  isLeftOut(zone, collection, id, source) {
    const { studioDb: at } = this._requireRepo(zone);
    return staysOut(at.db, this._findNode(at, collection, id, true), { collection, id, source });
  }

  save({ zone, collection, id, record, source = 'page', confirmedByHost = false }) {
    const { studioDb, repo } = this._requireRepo(zone);
    const stored = this.get(zone, collection, id);
    try {
      const checked = checkRecordSave({ collection, id, record, zone, source, stored, confirmedByHost });
      if (source === 'ai' && repeatsCheckedRecord(stored, checked, zone)) return { status: 'saved', record: stored };
      if (collection === 'relations') {
        if (!writeVaultEdge({ studioDb, id, checked, source, confirmedByHost })) return leftOut(checked);
      } else if (collection === 'placements') {
        if (!writeVaultPlacement({ studioDb, id, checked, source })) return leftOut(checked);
      } else {
        if (this.isLeftOut(zone, collection, id, source)) return leftOut(checked);
        let existing = this._findNode(studioDb, collection, id, true);
        if (existing?.deleted_at) {
          // Its places, links and marks come back with it, so a saved item is never left half in the bin (#3359).
          putBackNode(studioDb, existing.id, { source });
          existing = this._findNode(studioDb, collection, id, true);
        }
        writeVaultNode({ studioDb, repo, existing, collection, id, checked, source, confirmedByHost });
      }
      this._emit({ type: 'save', zone, collection, id, rev: checked.rev ?? null });
      return { status: 'saved', record: checked };
    } catch (err) {
      if (err instanceof Refusal && err.code === 'confirm_required' && source === 'page') {
        const confirmId = `cfm_${crypto.randomBytes(8).toString('hex')}`;
        const proposed = { ...record, id };
        const proposedDigest = sha256Canonical(proposed);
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
    return [...this._pendingConfirms.values()].map((p) => ({
      confirmId: p.confirmId,
      zone: p.zone,
      collection: p.collection,
      id: p.id,
      title: p.proposed.name || p.proposed.title || p.proposed.label || p.id,
      nextStatus: p.proposed.trust_status || p.proposed.status,
      proposedDigest: p.proposedDigest,
      createdAt: p.createdAt,
    }));
  }

  resolveConfirm(confirmId, action, { expectedDigest = null } = {}) {
    const pending = this._pendingConfirms.get(confirmId);
    if (!pending) throw new Refusal('not_found', `No pending confirm with id ${confirmId}.`);
    if (action === 'cancel') {
      this._pendingConfirms.delete(confirmId);
      this._emit({ type: 'confirm_cancelled', confirmId });
      throw new Refusal('cancelled', 'Confirm was cancelled by the person.');
    }
    if (action !== 'confirm') throw new Refusal('schema', 'Action must be "confirm" or "cancel".');
    if (expectedDigest !== null && expectedDigest !== pending.proposedDigest) {
      throw new Refusal('aborted', 'Confirm digest mismatch — review the latest record before confirming.');
    }
    const current = this.get(pending.zone, pending.collection, pending.id);
    if ((current ? JSON.stringify(current) : null) !== pending.storedSnapshot) {
      this._pendingConfirms.delete(confirmId);
      throw new Refusal('aborted', 'The stored record changed while waiting for Confirm.');
    }
    const stamped = { ...pending.proposed, trust_status: 'official', verifiedAt: new Date().toISOString() };
    if (pending.proposed.status === undefined || TRUST_LABELS.includes(pending.proposed.status)) {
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

  delete(zone, collection, id, { actorKind = 'human' } = {}) {
    if (!ALL_COLLECTIONS.includes(collection)) throw new Refusal('schema', `Unknown collection: ${collection}`);
    if (!isSafeId(id)) throw new Refusal('schema', `Invalid record id: ${String(id)}`);
    const { studioDb, repo } = this._requireRepo(zone);
    let deleted = false;
    if (collection === 'relations' || collection === 'placements') {
      const tbl = collection === 'relations' ? 'edges' : 'placements';
      const hit = studioDb.db
        .prepare(
          `SELECT id FROM ${tbl} WHERE deleted_at IS NULL AND (id=? OR json_extract(properties_json,'$._legacy_id')=?) LIMIT 1`,
        )
        .get(id, id);
      if (hit) {
        const remove = collection === 'relations' ? softDeleteEdge : softDeletePlacement;
        remove(studioDb, hit.id, { actorKind, source: 'vault_store' });
        deleted = true;
      }
    }
    const existing = this._findNode(studioDb, collection, id);
    if (existing) {
      repo.softDeleteNode(existing.id, { actorKind, source: 'vault_store' });
      deleted = true;
    }
    if (!deleted) return { deleted: false };
    this._emit({ type: 'delete', zone, collection, id });
    return { deleted: true };
  }

  search(
    zone,
    rawQuery,
    { collection = null, goalId = null, limit = 25, allowedCollections = null, allowedTopics = null } = {},
  ) {
    const { studioDb } = this._requireRepo(zone);
    const fts = wordsToFind(studioDb.db, rawQuery);
    if (!fts) return [];
    const clauses = ['nodes_fts MATCH ?', 'n.deleted_at IS NULL'];
    const params = [fts];
    if (Array.isArray(allowedCollections)) {
      if (allowedCollections.length === 0) return [];
      const colExpr =
        "COALESCE(json_extract(n.properties_json,'$._legacy_collection'),json_extract(n.properties_json,'$._mission_store'),n.kind)";
      clauses.push(`${colExpr} IN (${allowedCollections.map(() => '?').join(',')})`);
      params.push(...allowedCollections);
    }
    if (Array.isArray(allowedTopics)) {
      if (allowedTopics.length === 0) return [];
      clauses.push(`n.topic IN (${allowedTopics.map(() => '?').join(',')})`);
      params.push(...allowedTopics);
    }
    if (collection) {
      const colExpr =
        "COALESCE(json_extract(n.properties_json,'$._legacy_collection'),json_extract(n.properties_json,'$._mission_store'),n.kind)";
      clauses.push(`${colExpr} = ?`);
      params.push(collection);
    }
    if (goalId) {
      clauses.push(
        '(EXISTS (SELECT 1 FROM node_goals ng WHERE ng.node_id=n.id AND ng.goal_id=?) OR n.content_json LIKE ?)',
      );
      params.push(String(goalId), `%"${String(goalId).replace(/[%_]/g, '')}"%`);
    }
    params.push(Math.max(1, Math.min(Number(limit) || 25, 100)));
    const rows = studioDb.db
      .prepare(
        `SELECT n.id,n.kind,n.title,n.topic,n.trust_status,n.properties_json,
                snippet(nodes_fts,1,'[',']','...',14) AS snippet, bm25(nodes_fts) AS rank
         FROM nodes_fts JOIN nodes n ON n.rowid=nodes_fts.rowid
         WHERE ${clauses.join(' AND ')} ORDER BY rank LIMIT ?`,
      )
      .all(...params);
    return rows.map((r) => {
      const props = safeJson(r.properties_json, {});
      return {
        collection: String(props._legacy_collection || props._mission_store || r.kind || ''),
        record_id: String(props._legacy_id || r.id),
        title: r.title,
        topic: r.topic,
        status: r.trust_status || 'not checked',
        snippet: r.snippet || '',
        rank: r.rank,
      };
    });
  }

  rebuildIndex(zone) {
    const { studioDb } = this._requireRepo(zone);
    studioDb.db.exec("INSERT INTO nodes_fts(nodes_fts) VALUES ('rebuild')");
    const indexed = studioDb.db.prepare('SELECT count(*) AS n FROM nodes WHERE deleted_at IS NULL').get().n;
    return { zone, indexed, storage: studioDb.dbPath };
  }

  summary(zone) {
    if (zone === 'private' && (!this.keyRing.isUnlocked() || !this.coordinator.privateDb?.isOpen())) {
      return { zone, locked: true, collections: {}, total: 0 };
    }
    const { studioDb } = this._requireRepo(zone);
    const collections = {};
    let total = 0;
    const rows = studioDb.db
      .prepare(`SELECT ${COL_EXPR} AS col, count(*) AS n FROM nodes WHERE deleted_at IS NULL GROUP BY col`)
      .all();
    for (const r of rows) {
      if (r.col && r.n > 0) {
        collections[r.col] = r.n;
        total += r.n;
      }
    }
    return { zone, locked: false, collections, total };
  }

  lockPrivate() {
    this.coordinator.lockPrivate();
    const status = this.keyRing.lock();
    this._emit({ type: 'vault_locked', zone: 'private' });
    return status;
  }

  close() {
    // Coordinator owns and closes the underlying SQLite3MC handles.
  }
}
