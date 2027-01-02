// Local SQLite3MC Mission adapter & two-tier DB lifecycle coordinator (#3115 Slice 3).
// Direct WAL research.sqlite access; Tier 1 private.sqlite stays server-exclusive with data_version polling.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { agreeWithRow, named } from './checked-records.mjs';
import { CoreRepository } from './core-repo.mjs';
import { EnvKeyProvider, createResearchKeyProvider } from './key-ring.mjs';
import { LIVE_MISSION_STORES } from './mcp-tools-schema.mjs';
import { computeMissionDerived } from './mission-derived.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { parseRevEtag } from './rev-etag.mjs';
import { goOnEmptying } from './core-repo-bin-empty.mjs';
import { openPrivateDb, openResearchDb } from './sqlite-engine.mjs';
import { wordsToFind } from './search-lines.mjs';
import { createVaultBackup, listVaultBackups } from './vault-backup.mjs';
import { noteSaved } from './who-writes.mjs';

function assertTier2Zone(zone) {
  if (zone !== 'research') {
    throw new Refusal('privacy', `SqliteMissionAdapter is strictly Tier 2 (research); refused zone "${String(zone)}".`);
  }
}

function nodeToMissionItem(node, storeName) {
  let payload;
  try {
    payload = JSON.parse(node.content_json || '{}');
  } catch {
    payload = {};
  }
  return {
    itemId: node.id,
    id: node.id,
    store: storeName,
    etag: `rev:${node.rev}`,
    rev: node.rev,
    payload: { ...agreeWithRow(named(payload, node), node), id: node.id },
  };
}

/** Drop-in SQLite3MC adapter replacing the legacy :8788 HTTP daemon for Tier 2 LIVE_MISSION_STORES. */
export class SqliteMissionAdapter {
  constructor({ studioDb, repo = null, vaultRoot, backupRoot = null } = {}) {
    if (!studioDb || studioDb.privacyTier !== 'tier2_research') {
      throw new Refusal('privacy', 'SqliteMissionAdapter requires an open Tier 2 research.sqlite handle.');
    }
    this.studioDb = studioDb;
    this.repo = repo || new CoreRepository(studioDb);
    this.vaultRoot = path.resolve(vaultRoot);
    this.backupRoot = path.resolve(backupRoot || path.join(this.vaultRoot, 'backups'));
  }

  async capabilities() {
    return {
      ok: true,
      writable: true,
      adapter: 'sqlite3mc',
      storage: 'research.sqlite',
      stores: [...LIVE_MISSION_STORES],
      backup: true,
    };
  }

  async list({ zone = 'research', store }) {
    assertTier2Zone(zone);
    if (!isSafeId(store)) throw new Refusal('schema', `Invalid store: ${String(store)}`);
    const rows = this.studioDb.db
      .prepare(
        `SELECT * FROM nodes
         WHERE deleted_at IS NULL
           AND (json_extract(properties_json, '$._mission_store') = ?
             OR json_extract(properties_json, '$._legacy_collection') = ?)
         ORDER BY id ASC`,
      )
      .all(store, store);
    return rows.map((n) => nodeToMissionItem(n, store));
  }

  async get({ zone = 'research', store, id }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    const row = this.repo.getNode(id);
    if (!row) return null;
    const props = JSON.parse(row.properties_json || '{}');
    if (props._mission_store !== store && props._legacy_collection !== store) return null;
    return nodeToMissionItem(row, store);
  }

  async create({ zone = 'research', store, payload, reason = '', actorKind = 'human', actorId = null }) {
    assertTier2Zone(zone);
    if (!isSafeId(store)) throw new Refusal('schema', `Invalid store: ${String(store)}`);
    const body = isPlainObject(payload) ? payload : {};
    const resolvedActor = actorKind || 'human';
    const id = body.id && isSafeId(String(body.id)) ? String(body.id) : `${store}-${crypto.randomUUID().slice(0, 12)}`;
    const node = this.repo.createNode(
      {
        id,
        role: 'element',
        kind: store,
        title: String(body.title || body.name || id),
        topic: String(body.topic || 'workspace-main'),
        content_json: { ...body, id },
        properties_json: { _mission_store: store, _legacy_collection: store },
      },
      { actorKind: resolvedActor, actorId: actorId || resolvedActor, source: reason || 'sqlite_mission' },
    );
    noteSaved(id, node.rev);
    return { item: nodeToMissionItem(node, store), itemId: node.id, etag: `rev:${node.rev}` };
  }

  async patch({ zone = 'research', store, id, patch, expectedEtag, reason = '', ...by }) {
    const { actorKind = 'human', actorId = null, isRevStated = false } = by;
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    const expectedRev = parseRevEtag(expectedEtag);
    const resolvedActor = actorKind || 'human';
    const existing = this.repo.getNode(id);
    if (!existing) throw new Refusal('not_found', `Mission record not found: ${store}/${id}`);
    const exProps = JSON.parse(existing.properties_json || '{}');
    if (exProps._mission_store !== store && exProps._legacy_collection !== store) {
      throw new Refusal('not_found', `Mission record not found: ${store}/${id}`);
    }
    const prevContent = named(JSON.parse(existing.content_json || '{}'), existing);
    const merged = { ...prevContent, ...(isPlainObject(patch) ? patch : {}), id };
    const updated = this.repo.updateNode(
      id,
      expectedRev,
      {
        title: String(merged.title || merged.name || existing.title || id),
        content_json: merged,
      },
      { actorKind: resolvedActor, actorId: actorId || resolvedActor, source: reason || 'sqlite_mission', isRevStated },
    );
    noteSaved(id, updated.rev);
    return { item: nodeToMissionItem(updated, store), itemId: updated.id, etag: `rev:${updated.rev}` };
  }

  async remove({ zone = 'research', store, id, expectedEtag, reason = '', actorKind = 'human', actorId = null }) {
    assertTier2Zone(zone);
    if (!isSafeId(store) || !isSafeId(id)) throw new Refusal('schema', `Invalid store/id: ${store}/${id}`);
    const expectedRev = parseRevEtag(expectedEtag);
    const resolvedActor = actorKind || 'human';
    const existing = this.repo.getNode(id);
    const exProps = existing ? JSON.parse(existing.properties_json || '{}') : null;
    if (!existing || (exProps._mission_store !== store && exProps._legacy_collection !== store)) {
      throw new Refusal('not_found', `Mission record not found: ${store}/${id}`);
    }
    this.repo.softDeleteNode(id, {
      expectedRev,
      actorKind: resolvedActor,
      actorId: actorId || resolvedActor,
      source: reason || 'sqlite_mission',
    });
    return { deleted: true, itemId: id };
  }

  async search({ zone = 'research', query, store = null, limit = 50 }) {
    assertTier2Zone(zone);
    const words = wordsToFind(this.studioDb.db, query);
    if (!words) return { query, count: 0, items: [] };
    const cap = Math.min(Math.max(1, Number(limit) || 50), 200);
    const sql = store
      ? `SELECT n.* FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid
         WHERE ${words.sql} AND n.deleted_at IS NULL
           AND (json_extract(n.properties_json, '$._mission_store') = ?
             OR json_extract(n.properties_json, '$._legacy_collection') = ?)
         LIMIT ?`
      : `SELECT n.* FROM nodes_fts f JOIN nodes n ON n.rowid = f.rowid
         WHERE ${words.sql} AND n.deleted_at IS NULL
         LIMIT ?`;
    const rows = store
      ? this.studioDb.db.prepare(sql).all(...words.params, store, store, cap)
      : this.studioDb.db.prepare(sql).all(...words.params, cap);
    const items = rows.map((n) => {
      const props = JSON.parse(n.properties_json || '{}');
      return nodeToMissionItem(n, store || props._mission_store || props._legacy_collection || n.kind);
    });
    return { query, count: items.length, items };
  }

  async backupStatus() {
    return listVaultBackups(this.backupRoot, { tier: 'tier2_research' });
  }

  async backupNow() {
    const stamp = `research-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const snapDir = path.join(this.backupRoot, stamp);
    const { manifest } = createVaultBackup({
      vaultRoot: this.vaultRoot,
      backupDir: snapDir,
      tier: 'tier2_research',
      studioDb: this.studioDb,
    });
    return { snapshot: stamp, manifest };
  }

  async derived(preloadedStores = null) {
    const stores = preloadedStores && typeof preloadedStores === 'object' ? preloadedStores : {};
    if (!preloadedStores) {
      for (const storeName of LIVE_MISSION_STORES) {
        stores[storeName] = await this.list({ zone: 'research', store: storeName });
      }
    }
    return { ok: true, engine: 'sqlite3mc', changeSeq: this.studioDb.changeSeq(), ...computeMissionDerived(stores) };
  }
}

/** Resolves a Tier 2 key provider when explicitly configured, forced, or when research.sqlite exists locally. */
export function resolveOptionalResearchKeyProvider({
  keyProvider = null,
  keyHex = null,
  vaultRoot = null,
  env = process.env,
} = {}) {
  if (keyProvider) return keyProvider;
  if (keyHex) return new EnvKeyProvider({ keyHex });
  if (env.THOUGHTKNOT_RESEARCH_KEY) return createResearchKeyProvider({ env });
  const forced = env.THOUGHTKNOT_STORAGE_ENGINE === 'sqlite';
  const localDb = vaultRoot ? hasLocalResearchSqlite(vaultRoot) : false;
  if ((forced || localDb) && env.THOUGHTKNOT_DISABLE_KEYCHAIN !== '1') return createResearchKeyProvider({ env });
  return null;
}

/** Coordinates Tier 2 research.sqlite (WAL + data_version polling) and Tier 1 private.sqlite (server-exclusive). */
export class StudioSqliteCoordinator {
  constructor({
    vaultRoot,
    ownerRole = 'server',
    keyProvider = null,
    keyHex = null,
    env = process.env,
    readOnly = false,
    disableMission = false,
  } = {}) {
    this.vaultRoot = path.resolve(vaultRoot);
    this.ownerRole = ownerRole;
    this.readOnly = Boolean(readOnly);
    this.disableMission = Boolean(disableMission);
    this._keyProvider = resolveOptionalResearchKeyProvider({ keyProvider, keyHex, vaultRoot: this.vaultRoot, env });
    this.researchDb = null;
    this.researchRepo = null;
    this.missionAdapter = null;
    this.privateDb = null;
    this.privateRepo = null;
    this._pollTimer = null;
    if (hasLocalResearchSqlite(this.vaultRoot) && !this._keyProvider) {
      throw new Refusal('auth', 'research.sqlite exists but no Tier 2 key provider is available.');
    }
    if (this._keyProvider) this.openResearch();
  }

  openResearch() {
    if (this.researchDb && this.researchDb.isOpen()) return this.researchDb;
    if (!this._keyProvider) return null;
    const dbPath = path.join(this.vaultRoot, 'research.sqlite');
    const keyProvider = this._keyProvider;
    this.researchDb = keyProvider.openDb?.() ?? openResearchDb({ dbPath, keyProvider, readonly: this.readOnly });
    this.researchRepo = new CoreRepository(this.researchDb);
    // The app's window in Antigravity has no server beside it. The other owners are commands, which end soon.
    if (this.ownerRole === 'server' || this.ownerRole === 'mcp') goOnEmptying(this.researchDb);
    this.missionAdapter = this.disableMission
      ? null
      : new SqliteMissionAdapter({ studioDb: this.researchDb, repo: this.researchRepo, vaultRoot: this.vaultRoot });
    return this.researchDb;
  }

  openPrivate(keyRing) {
    if (this.ownerRole !== 'server') {
      throw new Refusal('privacy', `private.sqlite is owned exclusively by server.mjs; refused "${this.ownerRole}".`);
    }
    if (this.privateDb && this.privateDb.isOpen()) return this.privateDb;
    this.privateDb = openPrivateDb({
      dbPath: path.join(this.vaultRoot, 'private.sqlite'),
      keyRing,
      ownerRole: this.ownerRole,
    });
    this.privateRepo = new CoreRepository(this.privateDb);
    goOnEmptying(this.privateDb);
    return this.privateDb;
  }

  lockPrivate() {
    if (!this.privateDb) return;
    try {
      this.privateDb.close();
    } finally {
      this.privateDb = null;
      this.privateRepo = null;
    }
  }

  /** Mirrors a VaultStore save/delete into research.sqlite or private.sqlite so change_seq & data_version stay live. */
  mirrorVaultChange(evt, store) {
    if (store?.isSqliteBacked || !evt || (evt.type !== 'save' && evt.type !== 'delete')) return;
    const isPrivate = evt.zone === 'private';
    const repo = isPrivate ? this.privateRepo : this.researchRepo;
    if (!repo) return;
    const nodeId = `vs-${evt.collection}-${evt.id}`.slice(0, 127);
    if (!isSafeId(nodeId)) return;
    try {
      if (evt.type === 'delete') {
        if (repo.getNode(nodeId)) repo.softDeleteNode(nodeId, { actorKind: 'system', source: 'vault_sync' });
        return;
      }
      const rec = store.get(evt.zone, evt.collection, evt.id);
      if (!rec) return;
      const existing = repo.getNode(nodeId);
      const title = String(rec.name || rec.title || rec.label || evt.id);
      const topic = String(rec.topic || (evt.collection === 'topics' ? evt.id : 'workspace-main'));
      if (!existing) {
        repo.createNode(
          {
            id: nodeId,
            role: 'element',
            kind: evt.collection,
            title,
            topic,
            content_json: rec,
            properties_json: { _legacy_collection: evt.collection, _legacy_id: evt.id },
          },
          { actorKind: 'system', source: 'vault_sync' },
        );
      } else {
        repo.updateNode(
          nodeId,
          existing.rev,
          { title, topic, content_json: rec },
          { actorKind: 'system', source: 'vault_sync' },
        );
      }
    } catch {
      // Best-effort sync; VaultStore remains authoritative for open-file records during cutover.
    }
  }

  /** Polls PRAGMA data_version on research.sqlite to detect cross-process commits (MCP/CLI) for SSE refresh. */
  startDataVersionPolling({ intervalMs = 500, onExternalChange } = {}) {
    this.stopDataVersionPolling();
    if (!this.researchDb || !intervalMs || intervalMs <= 0) return;
    this._pollTimer = setInterval(() => {
      if (!this.researchDb || !this.researchDb.isOpen()) return;
      try {
        const state = this.researchDb.checkExternalChanges();
        if (state.changed && typeof onExternalChange === 'function') {
          onExternalChange({
            type: 'external_change',
            zone: 'research',
            dataVersion: state.dataVersion,
            changeSeq: state.changeSeq,
          });
        }
      } catch {
        // Ignore transient busy errors on poll ticks.
      }
    }, intervalMs);
    this._pollTimer.unref?.();
  }

  stopDataVersionPolling() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  close() {
    this.stopDataVersionPolling();
    this.lockPrivate();
    if (this.researchDb) {
      try {
        this.researchDb.close();
      } finally {
        this.researchDb = null;
        this.researchRepo = null;
        this.missionAdapter = null;
      }
    }
  }
}

export function hasLocalResearchSqlite(vaultRoot) {
  return fs.existsSync(path.join(path.resolve(vaultRoot), 'research.sqlite'));
}
