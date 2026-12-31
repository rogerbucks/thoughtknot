// Secondary entity helpers for CoreRepository: spans, ink_strokes, timelines, view_overrides,
// blobs/node_blobs, node_goals, and hybrid dataset row queries/materialization (#3115 Slice 2).

import crypto from 'node:crypto';
import { agreeWithRowOnWrite } from './checked-records.mjs';
import { assertNodeExists, assertNonEmptyString, assertValidPlacement } from './core-constraints.mjs';
import {
  DATASET_TABLE_RE,
  assertHex64,
  canonicalJson,
  computeConfirmDigest,
  sha256Canonical,
} from './core-repo-helpers.mjs';
import { joinOptions } from './core-repo-note-options.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal, validateSpan } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

function toJsonStr(val, fallback = '{}') {
  if (val === undefined) return fallback;
  if (val === null) return null;
  return typeof val === 'string' ? val : canonicalJson(val);
}

function logNew(db, ctx, tableName, recordId, row) {
  logRevision(db, {
    txId: ctx.txId,
    entryKind: 'snapshot',
    recordRev: 1,
    tableName,
    recordId,
    ...{ op: 'insert', diff: row, recordedAt: ctx.now },
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
  });
}

export function createEdgeRecord(studioDb, input, ctx) {
  assertNonEmptyString(input?.from_id, 'from_id');
  assertNonEmptyString(input?.to_id, 'to_id');
  assertNonEmptyString(input?.kind, 'kind');
  const id = input.id || `edge-${crypto.randomUUID()}`;
  const trustStatus = input.trust_status || 'not checked';
  if (trustStatus !== 'not checked') assertActorAllowed(ctx.actorKind, { privileged: true });
  const row = {
    id,
    from_id: input.from_id,
    from_sub_kind: input.from_sub_kind ?? null,
    from_sub_id: input.from_sub_id ?? null,
    to_id: input.to_id,
    to_sub_kind: input.to_sub_kind ?? null,
    to_sub_id: input.to_sub_id ?? null,
    kind: input.kind,
    direction_mode: input.direction_mode || 'directed',
    anchor_space: input.anchor_space ?? null,
    anchor_json: input.anchor_json !== undefined ? toJsonStr(input.anchor_json, null) : null,
    properties_json: toJsonStr(input.properties_json, '{}'),
    trust_status: trustStatus,
    verified_at: input.verified_at ?? (trustStatus === 'official' ? ctx.now : null),
    created_by_kind: ctx.actorKind,
    valid_from: input.valid_from ?? null,
    valid_to: input.valid_to ?? null,
    rev: 1,
    created_at: ctx.now,
  };
  if (ctx.actorKind === 'ai') agreeWithRowOnWrite(row, row);
  if (trustStatus === 'official') {
    const expected = computeConfirmDigest(row);
    if (!ctx.confirmDigest || assertHex64(ctx.confirmDigest, 'confirmDigest') !== expected) {
      throw new Refusal('aborted', 'Official edge requires a matching canonical 64-hex confirm_digest.');
    }
  }
  return studioDb.writeImmediate((db) => {
    assertNodeExists(db, row.from_id, 'from_id');
    assertNodeExists(db, row.to_id, 'to_id');
    db.prepare(
      `INSERT INTO edges (
        id, from_id, from_sub_kind, from_sub_id, to_id, to_sub_kind, to_sub_id, kind,
        direction_mode, anchor_space, anchor_json, properties_json, trust_status, verified_at,
        created_by_kind, valid_from, valid_to, rev, created_at
      ) VALUES (
        @id, @from_id, @from_sub_kind, @from_sub_id, @to_id, @to_sub_kind, @to_sub_id, @kind,
        @direction_mode, @anchor_space, @anchor_json, @properties_json, @trust_status, @verified_at,
        @created_by_kind, @valid_from, @valid_to, @rev, @created_at
      )`,
    ).run(row);
    logRevision(db, {
      txId: ctx.txId,
      entryKind: 'snapshot',
      recordRev: 1,
      tableName: 'edges',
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
    return db.prepare('SELECT * FROM edges WHERE id = ?').get(id);
  }).result;
}

export function createPlacementRecord(studioDb, input, ctx) {
  assertNonEmptyString(input?.parent_id, 'parent_id');
  assertNonEmptyString(input?.child_id, 'child_id');
  const id = input.id || `place-${crypto.randomUUID()}`;
  const row = {
    id,
    parent_id: input.parent_id,
    child_id: input.child_id,
    x: input.x ?? null,
    y: input.y ?? null,
    w: input.w ?? null,
    h: input.h ?? null,
    col: input.col ?? null,
    order_idx: input.order_idx ?? 0,
    col_span: input.col_span ?? 1,
    row_span: input.row_span ?? 1,
    tab_order: input.tab_order ?? null,
    frozen_snapshot_id: input.frozen_snapshot_id ?? null,
    properties_json: toJsonStr(input.properties_json, '{}'),
    created_by_kind: ctx.actorKind,
    rev: 1,
  };
  return studioDb.writeImmediate((db) => {
    assertValidPlacement(db, row.parent_id, row.child_id, { actorKind: ctx.actorKind, place: row });
    db.prepare(
      `INSERT INTO placements (
        id, parent_id, child_id, x, y, w, h, col, order_idx, col_span, row_span,
        tab_order, frozen_snapshot_id, properties_json, created_by_kind, rev
      ) VALUES (
        @id, @parent_id, @child_id, @x, @y, @w, @h, @col, @order_idx, @col_span, @row_span,
        @tab_order, @frozen_snapshot_id, @properties_json, @created_by_kind, @rev
      )`,
    ).run(row);
    logNew(db, ctx, 'placements', id, row);
    return db.prepare('SELECT * FROM placements WHERE id = ?').get(id);
  }).result;
}

export function createSnapshotRecord(
  studioDb,
  { id = `snap-${crypto.randomUUID()}`, rootNodeId, payload, blobIds = [] },
  ctx,
) {
  if (ctx.actorKind !== 'human' && ctx.actorKind !== 'system') {
    throw new Refusal('forbidden', 'Snapshots may only be created by human or system actors.');
  }
  assertNonEmptyString(rootNodeId, 'root_node_id');
  const payloadJson = canonicalJson(payload);
  const basisHash = sha256Canonical(payload);
  return studioDb.writeImmediate((db) => {
    assertNodeExists(db, rootNodeId, 'root_node_id');
    const lastRev = db.prepare('SELECT COALESCE(MAX(rev_id), 0) AS m FROM revisions').get().m;
    db.prepare(
      `INSERT INTO snapshots (id, root_node_id, as_at_rev_id, recorded_at, basis_hash, payload_json, created_by_kind, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, rootNodeId, lastRev, ctx.now, basisHash, payloadJson, ctx.actorKind, ctx.now);
    for (const blobId of blobIds) {
      db.prepare('UPDATE blobs SET pinned_at = COALESCE(pinned_at, ?) WHERE blob_id = ?').run(ctx.now, blobId);
    }
    logRevision(db, {
      txId: ctx.txId,
      entryKind: 'snapshot',
      recordRev: 1,
      tableName: 'snapshots',
      recordId: id,
      op: 'insert',
      diff: { root_node_id: rootNodeId, basis_hash: basisHash },
      pinnedReason: 'frozen',
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
    });
    return db.prepare('SELECT * FROM snapshots WHERE id = ?').get(id);
  }).result;
}

export function createSpanRecord(studioDb, input, ctx) {
  const spanId = input.span_id || `span-${crypto.randomUUID()}`;
  const locator = typeof input.locator_json === 'string' ? JSON.parse(input.locator_json) : input.locator_json || {};
  validateSpan({
    ...locator,
    span_id: spanId,
    source_file: input.source_file || 'inline',
    type: input.span_type,
    ...(input.excerpt_sha256 ? { excerpt_sha256: input.excerpt_sha256 } : {}),
  });
  const row = {
    span_id: spanId,
    node_id: input.node_id,
    blob_id: input.blob_id ?? null,
    source_file: input.source_file ?? null,
    span_type: input.span_type,
    locator_json: toJsonStr(input.locator_json, '{}'),
    excerpt_sha256: input.excerpt_sha256 ?? null,
    created_at: ctx.now,
  };
  return studioDb.writeImmediate((db) => {
    assertNodeExists(db, row.node_id, 'node_id');
    db.prepare(
      `INSERT INTO spans (span_id, node_id, blob_id, source_file, span_type, locator_json, excerpt_sha256, created_at)
       VALUES (@span_id, @node_id, @blob_id, @source_file, @span_type, @locator_json, @excerpt_sha256, @created_at)`,
    ).run(row);
    logNew(db, ctx, 'spans', spanId, row);
    return db.prepare('SELECT * FROM spans WHERE span_id = ?').get(spanId);
  }).result;
}

export function createInkStrokeBatch(studioDb, strokes, ctx) {
  const list = Array.isArray(strokes) ? strokes : [strokes];
  return studioDb.writeImmediate((db) => {
    const stmt = db.prepare(
      `INSERT INTO ink_strokes (
        stroke_id, ink_node_id, seq, coord_unit, page, ref_w, ref_h,
        min_x, min_y, max_x, max_y, path_json, color, width, rev, created_at
      ) VALUES (
        @stroke_id, @ink_node_id, @seq, @coord_unit, @page, @ref_w, @ref_h,
        @min_x, @min_y, @max_x, @max_y, @path_json, @color, @width, 1, @created_at
      )`,
    );
    const inserted = [];
    for (const s of list) {
      assertNodeExists(db, s.ink_node_id, 'ink_node_id');
      const row = {
        stroke_id: s.stroke_id || `stroke-${crypto.randomUUID()}`,
        ink_node_id: s.ink_node_id,
        seq: s.seq,
        coord_unit: s.coord_unit || 'norm',
        page: s.page ?? null,
        ref_w: s.ref_w ?? null,
        ref_h: s.ref_h ?? null,
        min_x: s.min_x,
        min_y: s.min_y,
        max_x: s.max_x,
        max_y: s.max_y,
        path_json: toJsonStr(s.path_json, '[]'),
        color: s.color || '#111111',
        width: s.width ?? 2.0,
        created_at: ctx.now,
      };
      stmt.run(row);
      inserted.push(row.stroke_id);
    }
    logRevision(db, {
      txId: ctx.txId,
      entryKind: 'diff',
      recordRev: 1,
      tableName: 'ink_strokes',
      recordId: list[0]?.ink_node_id || inserted[0],
      op: 'batch',
      diff: { stroke_ids: inserted },
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
    });
    return inserted;
  }).result;
}

export function createTimelineTrackRecord(studioDb, input) {
  const id = input.id || `track-${crypto.randomUUID()}`;
  return studioDb.writeImmediate((db) => {
    db.prepare(
      'INSERT INTO timeline_tracks (id, container_id, name, audio_node_id, duration_ms, rev) VALUES (?, ?, ?, ?, ?, 1)',
    ).run(id, input.container_id, input.name, input.audio_node_id ?? null, input.duration_ms ?? 0);
    return db.prepare('SELECT * FROM timeline_tracks WHERE id = ?').get(id);
  }).result;
}

export function createTimelineCueRecord(studioDb, input) {
  const id = input.id || `cue-${crypto.randomUUID()}`;
  return studioDb.writeImmediate((db) => {
    db.prepare(
      `INSERT INTO timeline_cues (
        id, track_id, step_idx, at_ms, duration_ms, easing,
        target_node_id, target_stroke_id, target_span_id, props_json, rev
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(
      id,
      input.track_id,
      input.step_idx ?? null,
      input.at_ms ?? 0,
      input.duration_ms ?? 300,
      input.easing || 'ease-in-out',
      input.target_node_id,
      input.target_stroke_id ?? null,
      input.target_span_id ?? null,
      toJsonStr(input.props_json, '{}'),
    );
    return db.prepare('SELECT * FROM timeline_cues WHERE id = ?').get(id);
  }).result;
}

/** `isWithInk` is for the row that the app itself keeps beside a line, which whoever may draw the line may write. */
export function createViewOverrideRecord(studioDb, input, ctx, { isWithInk = false } = {}) {
  const ownerId = input.owner_id || 'default';
  if (ownerId === 'default') assertActorAllowed(ctx.actorKind, { privileged: true });
  if (input.persistence === 'saved' && !isWithInk) assertActorAllowed(ctx.actorKind, { privileged: true });
  const id = input.id || `vo-${crypto.randomUUID()}`;
  return studioDb.writeImmediate((db) => {
    const joined = joinOptions(db, ctx, input, ownerId);
    if (joined) return joined;
    db.prepare(
      `INSERT INTO view_overrides (
        id, target_container_id, owner_id, name, layout_mode, chrome, nesting_style, deltas_json,
        persistence, bin_state, closed_at, expires_at, created_by_kind, rev, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).run(
      id,
      input.target_container_id,
      ownerId,
      input.name || '',
      input.layout_mode ?? null,
      input.chrome ?? null,
      input.nesting_style ?? null,
      toJsonStr(input.deltas_json, '{}'),
      input.persistence || 'ephemeral',
      input.bin_state || 'open',
      input.closed_at ?? null,
      input.expires_at ?? null,
      ctx.actorKind,
      ctx.now,
    );
    const row = db.prepare('SELECT * FROM view_overrides WHERE id = ?').get(id);
    const { deleted_at: _live, ...saved } = row;
    logNew(db, ctx, 'view_overrides', id, saved);
    return row;
  }).result;
}

export function registerBlobRecord(studioDb, { blobId, sha256, byteSize, mime, chunkVer = 1, pinnedAt = null }, ctx) {
  return studioDb.writeImmediate((db) => {
    db.prepare(
      `INSERT OR IGNORE INTO blobs (blob_id, sha256, byte_size, mime, chunk_ver, pinned_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(blobId, sha256, byteSize, mime, chunkVer, pinnedAt, ctx.now);
    return db.prepare('SELECT * FROM blobs WHERE blob_id = ?').get(blobId);
  }).result;
}

export function attachBlobToNodeRecord(studioDb, nodeId, blobId) {
  return studioDb.writeImmediate((db) => {
    db.prepare('INSERT OR IGNORE INTO node_blobs (node_id, blob_id) VALUES (?, ?)').run(nodeId, blobId);
    return { node_id: nodeId, blob_id: blobId };
  }).result;
}

export function setNodeGoalsRecord(studioDb, nodeId, goalIds) {
  return studioDb.writeImmediate((db) => {
    db.prepare('DELETE FROM node_goals WHERE node_id = ?').run(nodeId);
    const stmt = db.prepare('INSERT OR IGNORE INTO node_goals (node_id, goal_id) VALUES (?, ?)');
    for (const gid of goalIds) stmt.run(nodeId, String(gid));
    return db
      .prepare('SELECT goal_id FROM node_goals WHERE node_id = ? ORDER BY goal_id ASC')
      .all(nodeId)
      .map((r) => r.goal_id);
  }).result;
}

export function queryDatasetRowsRecord(studioDb, { datasetId, limit = 100, offset = 0 }) {
  const reg = studioDb.db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(datasetId);
  if (!reg) throw new Refusal('not_found', `Dataset not found: ${datasetId}`);
  if (!DATASET_TABLE_RE.test(reg.table_name)) throw new Refusal('schema', `Unsafe dataset table: ${reg.table_name}`);
  const cap = Math.min(Math.max(1, Number(limit) || 100), 1000);
  const off = Math.max(0, Number(offset) || 0);
  const cols = JSON.parse(reg.columns_json);
  const colNames = ['row_id', ...cols.map((c) => c.col)];
  const rows = studioDb.db
    .prepare(`SELECT ${colNames.join(', ')} FROM ${reg.table_name} ORDER BY row_id ASC LIMIT ? OFFSET ?`)
    .all(cap, off);
  return { dataset_id: datasetId, table_name: reg.table_name, columns: cols, rows };
}
