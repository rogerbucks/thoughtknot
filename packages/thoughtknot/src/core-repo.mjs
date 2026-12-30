// Typed Core Repository over StudioSqliteDb (#3115 Slice 2).
// Enforces soft-deletes, app-controlled soft-cascade, fail-closed actor_kind write gates,
// declarative query validation, hybrid datasets, and unified revision logging.

import crypto from 'node:crypto';
import { agreeWithRowOnWrite, applyOfficialDemotion } from './checked-records.mjs';
import { assertLensNoData, validateNodeFields } from './core-constraints.mjs';
import {
  attachBlobToNodeRecord,
  createEdgeRecord,
  createInkStrokeBatch,
  createPlacementRecord,
  createSnapshotRecord,
  createSpanRecord,
  createTimelineCueRecord,
  createTimelineTrackRecord,
  createViewOverrideRecord,
  queryDatasetRowsRecord,
  registerBlobRecord,
  setNodeGoalsRecord,
} from './core-repo-entities.mjs';
import {
  assertHex64,
  assertUtcZ,
  canonicalJson,
  computeConfirmDigest,
  computeFieldDiffs,
  createDatasetTable,
  insertDatasetRows,
  nowUtcZ,
  sha256Canonical,
  validateDeclarativeQuery,
} from './core-repo-helpers.mjs';
import { NODE_EDITABLE_FIELDS, NODE_SUBSTANTIVE_FIELDS, validateContentMediaBlocks } from './core-security.mjs';
import { validateMediaBlocks } from './core-repo-multimedia-ink.mjs';
import { compactRevisions, listRevisions, logRevision, purgeRecord } from './core-revisions.mjs';
import { Refusal, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const NODE_EDITABLE = NODE_EDITABLE_FIELDS;

function toJsonStr(val, fallback = '{}') {
  if (val === undefined) return fallback;
  if (val === null) return null;
  return typeof val === 'string' ? val : canonicalJson(val);
}

export class CoreRepository {
  constructor(studioDb) {
    this.studioDb = studioDb;
    this.privacyTier = studioDb.privacyTier;
  }

  _ctx(ctx = {}) {
    const actorKind = ctx.actorKind || 'human';
    assertActorAllowed(actorKind);
    return {
      actorKind,
      actorId: ctx.actorId || actorKind,
      source: ctx.source || 'host',
      now: ctx.now ? assertUtcZ(ctx.now, 'now') : nowUtcZ(),
      txId: ctx.txId || crypto.randomUUID(),
      confirmDigest: ctx.confirmDigest ?? null,
      coalesceWindowMs: ctx.coalesceWindowMs || 0,
      allowSystemPromotion: Boolean(ctx.allowSystemPromotion),
    };
  }

  createNode(input, rawCtx = {}) {
    const ctx = this._ctx(rawCtx);
    const id = input.id || `node-${crypto.randomUUID()}`;
    if (!isSafeId(id)) throw new Refusal('schema', `Invalid node id: ${String(id)}`);
    const trustStatus = input.trust_status || 'not checked';
    if (trustStatus !== 'not checked') assertActorAllowed(ctx.actorKind, { privileged: true });
    if (input.source_query !== undefined && input.source_query !== null) {
      assertActorAllowed(ctx.actorKind, { privileged: true });
      validateDeclarativeQuery(input.source_query, input.query_grammar, { privacyTier: this.privacyTier });
    }
    const contentJson = toJsonStr(input.content_json, '{}');
    assertLensNoData(input.role, contentJson);
    validateContentMediaBlocks(contentJson, this.privacyTier, validateMediaBlocks);

    const row = {
      id,
      role: input.role,
      kind: input.kind,
      title: input.title ?? '',
      topic: input.topic,
      context_id: input.context_id ?? null,
      privacy_tier: this.privacyTier,
      lifecycle_status: input.lifecycle_status || 'active',
      trust_status: trustStatus,
      verified_at: input.verified_at ?? (trustStatus === 'official' ? ctx.now : null),
      default_layout: input.default_layout ?? null,
      default_chrome: input.default_chrome ?? null,
      nesting_style: input.nesting_style ?? null,
      source_query: input.source_query ?? null,
      query_grammar: input.query_grammar ?? null,
      inspector_binding: input.inspector_binding ?? null,
      inspector_hint: input.inspector_hint !== undefined ? toJsonStr(input.inspector_hint, null) : null,
      representations: toJsonStr(input.representations, '{}'),
      content_json: contentJson,
      properties_json: toJsonStr(input.properties_json, '{}'),
      persistence: input.persistence || 'saved',
      bin_state: input.bin_state || 'open',
      closed_at: input.closed_at ?? null,
      expires_at: input.expires_at ?? null,
      created_by_kind: ctx.actorKind,
      updated_by_kind: ctx.actorKind,
      valid_from: input.valid_from ?? null,
      valid_to: input.valid_to ?? null,
      rev: 1,
      created_at: ctx.now,
      updated_at: ctx.now,
    };

    if (ctx.actorKind === 'ai') agreeWithRowOnWrite(row, row);
    validateNodeFields(row, { actorKind: ctx.actorKind });
    if (trustStatus === 'official') {
      const expected = computeConfirmDigest(row);
      if (!ctx.confirmDigest || assertHex64(ctx.confirmDigest, 'confirmDigest') !== expected) {
        throw new Refusal('aborted', 'Official promotion requires a matching canonical 64-hex confirm_digest.');
      }
    }

    return this.studioDb.writeImmediate((db) => {
      db.prepare(
        `INSERT INTO nodes (
          id, role, kind, title, topic, context_id, privacy_tier, lifecycle_status, trust_status, verified_at,
          default_layout, default_chrome, nesting_style, source_query, query_grammar, inspector_binding,
          inspector_hint, representations, content_json, properties_json, persistence, bin_state,
          closed_at, expires_at, created_by_kind, updated_by_kind, valid_from, valid_to, rev, created_at, updated_at
        ) VALUES (
          @id, @role, @kind, @title, @topic, @context_id, @privacy_tier, @lifecycle_status, @trust_status, @verified_at,
          @default_layout, @default_chrome, @nesting_style, @source_query, @query_grammar, @inspector_binding,
          @inspector_hint, @representations, @content_json, @properties_json, @persistence, @bin_state,
          @closed_at, @expires_at, @created_by_kind, @updated_by_kind, @valid_from, @valid_to, @rev, @created_at, @updated_at
        )`,
      ).run(row);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'snapshot',
        recordRev: 1,
        tableName: 'nodes',
        recordId: id,
        op: 'insert',
        diff: row,
        pinnedReason: trustStatus === 'official' ? 'official' : null,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
        trustStatus,
        confirmDigest: trustStatus === 'official' ? ctx.confirmDigest : null,
        verifiedAt: row.verified_at,
      });
      return db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
    }).result;
  }

  getNode(id, { includeDeleted = false } = {}) {
    const sql = includeDeleted
      ? 'SELECT * FROM nodes WHERE id = ?'
      : 'SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL';
    return this.studioDb.db.prepare(sql).get(id) || null;
  }

  queryNodes(query, grammar, opts = {}) {
    const compiled = validateDeclarativeQuery(query, grammar, { ...opts, privacyTier: this.privacyTier });
    return this.studioDb.db
      .prepare(`SELECT * FROM nodes WHERE ${compiled.whereSql} ${compiled.orderSql} LIMIT ?`)
      .all(...compiled.params, compiled.limit);
  }

  updateNode(id, expectedRev, patch, rawCtx = {}) {
    const ctx = this._ctx(rawCtx);
    const existing = this.getNode(id);
    if (!existing) throw new Refusal('not_found', `Node not found: ${id}`);
    if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on nodes/${id}.`);

    const updates = {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (!NODE_EDITABLE.has(k)) throw new Refusal('schema', `Field "${k}" is not editable on nodes.`);
      updates[k] = ['content_json', 'properties_json', 'representations', 'inspector_hint'].includes(k)
        ? toJsonStr(v, k === 'inspector_hint' ? null : '{}')
        : v;
    }

    if ('trust_status' in updates && updates.trust_status !== existing.trust_status) {
      assertActorAllowed(ctx.actorKind, { privileged: true });
      if (updates.trust_status === 'official') {
        const expectedDigest = computeConfirmDigest(existing);
        if (!ctx.confirmDigest || assertHex64(ctx.confirmDigest, 'confirmDigest') !== expectedDigest) {
          throw new Refusal('aborted', 'Official promotion requires a matching canonical 64-hex confirm_digest.');
        }
        updates.verified_at = updates.verified_at || ctx.now;
      }
    }
    if ('persistence' in updates && existing.persistence === 'ephemeral' && updates.persistence === 'saved') {
      if (!ctx.allowSystemPromotion) assertActorAllowed(ctx.actorKind, { privileged: true });
    }
    if ('source_query' in updates || 'query_grammar' in updates) {
      assertActorAllowed(ctx.actorKind, { privileged: true });
      const nextQ = 'source_query' in updates ? updates.source_query : existing.source_query;
      const nextG = 'query_grammar' in updates ? updates.query_grammar : existing.query_grammar;
      if (nextQ !== null) validateDeclarativeQuery(nextQ, nextG, { privacyTier: this.privacyTier });
    }
    if ('content_json' in updates) {
      assertLensNoData(existing.role, updates.content_json);
      validateContentMediaBlocks(updates.content_json, this.privacyTier, validateMediaBlocks);
    }
    applyOfficialDemotion(existing, updates, NODE_SUBSTANTIVE_FIELDS, ctx.source !== 'mcp_core');
    if (ctx.actorKind === 'ai') agreeWithRowOnWrite(updates, { ...existing, ...updates }, existing);

    const next = {
      ...existing,
      ...updates,
      updated_by_kind: ctx.actorKind,
      updated_at: ctx.now,
      rev: existing.rev + 1,
    };
    validateNodeFields(next, { actorKind: ctx.actorKind, before: existing });
    const diffs = computeFieldDiffs(existing, next, Object.keys(updates));
    const setCols = [...Object.keys(updates), 'updated_by_kind', 'updated_at'];
    const isOfficial = updates.trust_status === 'official' && existing.trust_status !== 'official';

    return this.studioDb.writeImmediate((db) => {
      const info = db
        .prepare(
          `UPDATE nodes SET ${setCols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
        )
        .run(...setCols.map((c) => next[c]), id, expectedRev);
      if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on nodes/${id}.`);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'diff',
        recordRev: next.rev,
        tableName: 'nodes',
        recordId: id,
        op: 'update',
        diff: diffs,
        pinnedReason: isOfficial ? 'official' : null,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
        trustStatus: next.trust_status,
        confirmDigest: isOfficial ? ctx.confirmDigest : null,
        verifiedAt: isOfficial ? next.verified_at : null,
        coalesceWindowMs: isOfficial ? 0 : ctx.coalesceWindowMs,
      });
      return db.prepare('SELECT * FROM nodes WHERE id = ?').get(id);
    }).result;
  }

  /** Soft-deletes a node and performs app-controlled soft-cascade across dependent records. */
  softDeleteNode(id, rawCtx = {}) {
    const ctx = this._ctx(rawCtx);
    const expectedRev = rawCtx.expectedRev ?? null;
    if (expectedRev !== null && (!Number.isInteger(expectedRev) || expectedRev < 1)) {
      throw new Refusal('precondition', 'expectedRev must be a positive integer.');
    }
    return this.studioDb.writeImmediate((db) => {
      const existing = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(id);
      if (!existing) throw new Refusal('not_found', `Node not found: ${id}`);
      if (expectedRev !== null && existing.rev !== expectedRev) {
        throw new Refusal('conflict', `Revision mismatch on nodes/${id} (expected rev ${expectedRev}).`);
      }
      const sql =
        'UPDATE nodes SET deleted_at = ?, updated_at = ?, updated_by_kind = ?, rev = rev + 1 WHERE id = ? AND deleted_at IS NULL' +
        (expectedRev !== null ? ' AND rev = ?' : '');
      const args =
        expectedRev !== null
          ? [ctx.now, ctx.now, ctx.actorKind, id, expectedRev]
          : [ctx.now, ctx.now, ctx.actorKind, id];
      if (db.prepare(sql).run(...args).changes === 0) {
        throw new Refusal('conflict', `Revision mismatch on nodes/${id}.`);
      }
      const cascaded = {
        edges: db
          .prepare(
            'UPDATE edges SET deleted_at = ?, rev = rev + 1 WHERE (from_id = ? OR to_id = ?) AND deleted_at IS NULL',
          )
          .run(ctx.now, id, id).changes,
        placements: db
          .prepare(
            'UPDATE placements SET deleted_at = ?, rev = rev + 1 WHERE (parent_id = ? OR child_id = ?) AND deleted_at IS NULL',
          )
          .run(ctx.now, id, id).changes,
        spans: db.prepare('UPDATE spans SET deleted_at = ? WHERE node_id = ? AND deleted_at IS NULL').run(ctx.now, id)
          .changes,
        ink_strokes: db
          .prepare('UPDATE ink_strokes SET deleted_at = ?, rev = rev + 1 WHERE ink_node_id = ? AND deleted_at IS NULL')
          .run(ctx.now, id).changes,
        timeline_tracks: db
          .prepare(
            'UPDATE timeline_tracks SET deleted_at = ?, rev = rev + 1 WHERE container_id = ? AND deleted_at IS NULL',
          )
          .run(ctx.now, id).changes,
        view_overrides: db
          .prepare(
            'UPDATE view_overrides SET deleted_at = ?, updated_at = ?, rev = rev + 1 WHERE target_container_id = ? AND deleted_at IS NULL',
          )
          .run(ctx.now, ctx.now, id).changes,
      };
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'diff',
        recordRev: existing.rev + 1,
        tableName: 'nodes',
        recordId: id,
        op: 'delete',
        diff: [{ op: 'replace', path: '/deleted_at', before: null, after: ctx.now }],
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
      });
      return { id, deleted_at: ctx.now, cascaded };
    }).result;
  }

  createEdge(input, rawCtx = {}) {
    return createEdgeRecord(this.studioDb, input, this._ctx(rawCtx));
  }

  createPlacement(input, rawCtx = {}) {
    return createPlacementRecord(this.studioDb, input, this._ctx(rawCtx));
  }

  createSnapshot(input, rawCtx = {}) {
    return createSnapshotRecord(this.studioDb, input, this._ctx(rawCtx));
  }

  createSpan(input, rawCtx = {}) {
    return createSpanRecord(this.studioDb, input, this._ctx(rawCtx));
  }
  createInkStrokes(strokes, rawCtx = {}) {
    return createInkStrokeBatch(this.studioDb, strokes, this._ctx(rawCtx));
  }
  createTimelineTrack(input, rawCtx = {}) {
    this._ctx(rawCtx);
    return createTimelineTrackRecord(this.studioDb, input);
  }
  createTimelineCue(input, rawCtx = {}) {
    this._ctx(rawCtx);
    return createTimelineCueRecord(this.studioDb, input);
  }
  createViewOverride(input, rawCtx = {}) {
    return createViewOverrideRecord(this.studioDb, input, this._ctx(rawCtx));
  }
  registerBlob(blob, rawCtx = {}) {
    return registerBlobRecord(this.studioDb, blob, this._ctx(rawCtx));
  }
  attachBlobToNode(nodeId, blobId, rawCtx = {}) {
    this._ctx(rawCtx);
    return attachBlobToNodeRecord(this.studioDb, nodeId, blobId);
  }
  setNodeGoals(nodeId, goalIds, rawCtx = {}) {
    this._ctx(rawCtx);
    return setNodeGoalsRecord(this.studioDb, nodeId, goalIds);
  }
  createDataset(opts, rawCtx = {}) {
    return createDatasetTable(this.studioDb, { ...opts, ...this._ctx(rawCtx), logRev: logRevision });
  }
  insertDatasetRows(opts, rawCtx = {}) {
    return insertDatasetRows(this.studioDb, { ...opts, ...this._ctx(rawCtx), logRev: logRevision });
  }
  queryDatasetRows(opts) {
    return queryDatasetRowsRecord(this.studioDb, opts);
  }
  listRevisions(opts) {
    return listRevisions(this.studioDb, opts);
  }
  compactRevisions(opts) {
    return compactRevisions(this.studioDb, opts);
  }
  purgeRecord(opts) {
    return purgeRecord(this.studioDb, opts);
  }
}

export { canonicalJson, computeConfirmDigest, sha256Canonical, validateDeclarativeQuery };
