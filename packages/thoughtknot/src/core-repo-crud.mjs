// Stage 2 Core CRUD and CAS revision update helpers for placements, edges, view_overrides, and ink (#3115 Slice 4).
import { optionsToSave } from './leave-out-options.mjs';
import crypto from 'node:crypto';
import { agreeWithRowOnWrite, applyOfficialDemotion } from './checked-records.mjs';
import { assertMayWriteView, assertWithinReach, checkLinkKind } from './core-constraints.mjs';
import {
  assertHex64,
  assertUtcZ,
  computeConfirmDigest,
  computeFieldDiffs,
  nowUtcZ,
  toJsonStr,
} from './core-repo-helpers.mjs';
import { partAfter } from './core-repo-parts.mjs';
import { logRevision } from './core-revisions.mjs';
import { assertMayFreeze } from './core-repo-frozen.mjs';
import { keepMarkOut } from './marked-private.mjs';
import { Refusal } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const PLACEMENT_EDITABLE = new Set([
  'x',
  'y',
  'w',
  'h',
  'col',
  'order_idx',
  'col_span',
  'row_span',
  'tab_order',
  'frozen_snapshot_id',
  'properties_json',
]);
const EDGE_EDITABLE = new Set([
  'from_sub_kind',
  'from_sub_id',
  'to_sub_kind',
  'to_sub_id',
  'kind',
  'direction_mode',
  'anchor_space',
  'anchor_json',
  'properties_json',
  'trust_status',
  'verified_at',
  'valid_from',
  'valid_to',
]);
const VIEW_OVERRIDE_EDITABLE = new Set([
  'name',
  'layout_mode',
  'chrome',
  'nesting_style',
  'deltas_json',
  'persistence',
  'bin_state',
  'closed_at',
  'expires_at',
]);
const INK_STROKE_EDITABLE = new Set([
  'seq',
  'coord_unit',
  'page',
  'ref_w',
  'ref_h',
  'min_x',
  'min_y',
  'max_x',
  'max_y',
  'path_json',
  'color',
  'width',
]);
const JSON_FIELDS = new Set(['properties_json', 'anchor_json', 'deltas_json', 'path_json']);

function normCtx(raw = {}) {
  const actorKind = raw.actorKind || 'human';
  assertActorAllowed(actorKind);
  return {
    actorKind,
    actorId: raw.actorId || actorKind,
    source: raw.source || 'http',
    now: raw.now ? assertUtcZ(raw.now, 'now') : nowUtcZ(),
    txId: raw.txId || crypto.randomUUID(),
    confirmDigest: raw.confirmDigest ?? null,
    isRevStated: raw.isRevStated === true,
  };
}

export function logChange(db, ctx, tableName, recordId, { op, before, after, fields }) {
  logRevision(db, {
    txId: ctx.txId,
    recordRev: after.rev,
    tableName,
    recordId,
    op,
    diff: computeFieldDiffs(before, after, fields),
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
    fromRev: op === 'update' && ctx.isRevStated ? before.rev : null,
  });
}

function pickPatch(patch, allowSet, tableName) {
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!allowSet.has(k)) throw new Refusal('schema', `Field "${k}" is not editable on ${tableName}.`);
    out[k] = JSON_FIELDS.has(k) ? toJsonStr(v, k === 'anchor_json' ? null : k === 'path_json' ? '[]' : '{}') : v;
  }
  return out;
}

export function listPlacements(studioDb, { parentId = null, childId = null, limit = 500, after = null } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 500), 2000);
  const clauses = ['deleted_at IS NULL'];
  const params = [];
  if (parentId) {
    clauses.push('parent_id = ?');
    params.push(parentId);
  }
  if (childId) {
    clauses.push('child_id = ?');
    params.push(childId);
  }
  const part = partAfter(after, 'ORDER BY order_idx ASC, id ASC');
  return studioDb.db
    .prepare(`SELECT * FROM placements WHERE ${clauses.join(' AND ')}${part.where} ${part.order} LIMIT ?`)
    .all(...params, ...part.params, cap);
}

const sizeIn = ({ properties_json: raw }) => {
  try {
    return JSON.stringify(JSON.parse(raw)?.look);
  } catch {
    return undefined;
  }
};

export function updatePlacement(studioDb, id, expectedRev, patch, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db.prepare('SELECT * FROM placements WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) throw new Refusal('not_found', `Placement not found: ${id}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on placements/${id}.`);
  const updates = pickPatch(patch, PLACEMENT_EDITABLE, 'placements');
  keepMarkOut(studioDb, updates, existing);
  // The size of an item is for the user to choose.
  if ('properties_json' in updates && sizeIn(updates) !== sizeIn(existing)) {
    assertActorAllowed(ctx.actorKind, { privileged: true });
  }
  if ('frozen_snapshot_id' in updates) assertMayFreeze(ctx, existing, updates.frozen_snapshot_id);
  const cols = Object.keys(updates);
  if (cols.length === 0) return existing;
  const next = { ...existing, ...updates, rev: existing.rev + 1 };
  assertWithinReach(ctx.actorKind, next, existing);
  return studioDb.writeImmediate((db) => {
    const info = db
      .prepare(
        `UPDATE placements SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
      )
      .run(...cols.map((c) => next[c]), id, expectedRev);
    if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on placements/${id}.`);
    logChange(db, ctx, 'placements', id, { op: 'update', before: existing, after: next, fields: cols });
    return db.prepare('SELECT * FROM placements WHERE id = ?').get(id);
  }).result;
}

export function softDeletePlacement(studioDb, id, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db.prepare('SELECT * FROM placements WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) throw new Refusal('not_found', `Placement not found: ${id}`);
  return studioDb.writeImmediate((db) => {
    db.prepare('UPDATE placements SET deleted_at = ?, rev = rev + 1 WHERE id = ?').run(ctx.now, id);
    const after = { ...existing, deleted_at: ctx.now, rev: existing.rev + 1 };
    logChange(db, ctx, 'placements', id, { op: 'delete', before: existing, after, fields: ['deleted_at'] });
    return { id, deleted_at: ctx.now };
  }).result;
}

export function listEdges(studioDb, { fromId = null, toId = null, kind = null, limit = 500, after = null } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 500), 2000);
  const clauses = ['deleted_at IS NULL'];
  const params = [];
  if (fromId) {
    clauses.push('from_id = ?');
    params.push(fromId);
  }
  if (toId) {
    clauses.push('to_id = ?');
    params.push(toId);
  }
  if (kind) {
    clauses.push('kind = ?');
    params.push(kind);
  }
  const part = partAfter(after, 'ORDER BY created_at ASC, id ASC');
  return studioDb.db
    .prepare(`SELECT * FROM edges WHERE ${clauses.join(' AND ')}${part.where} ${part.order} LIMIT ?`)
    .all(...params, ...part.params, cap);
}

export function updateEdge(studioDb, id, expectedRev, patch, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db.prepare('SELECT * FROM edges WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) throw new Refusal('not_found', `Edge not found: ${id}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on edges/${id}.`);
  const updates = checkLinkKind(pickPatch(patch, EDGE_EDITABLE, 'edges'), rawCtx, existing);
  keepMarkOut(studioDb, updates, existing);
  if ('trust_status' in updates && updates.trust_status !== existing.trust_status) {
    assertActorAllowed(ctx.actorKind, { privileged: true });
    if (updates.trust_status === 'official') {
      const expected = computeConfirmDigest(existing);
      if (!ctx.confirmDigest || assertHex64(ctx.confirmDigest, 'confirmDigest') !== expected) {
        throw new Refusal('aborted', 'Official edge requires a matching canonical 64-hex confirm_digest.');
      }
      updates.verified_at = updates.verified_at || ctx.now;
    }
  }
  applyOfficialDemotion(existing, updates);
  if (ctx.actorKind === 'ai') agreeWithRowOnWrite(updates, { ...existing, ...updates }, existing);
  const cols = Object.keys(updates);
  if (cols.length === 0) return existing;
  const next = { ...existing, ...updates, rev: existing.rev + 1 };
  const isOfficial = updates.trust_status === 'official';
  return studioDb.writeImmediate((db) => {
    const info = db
      .prepare(
        `UPDATE edges SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
      )
      .run(...cols.map((c) => next[c]), id, expectedRev);
    if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on edges/${id}.`);
    logRevision(db, {
      txId: ctx.txId,
      recordRev: next.rev,
      tableName: 'edges',
      recordId: id,
      op: 'update',
      diff: computeFieldDiffs(existing, next, cols),
      pinnedReason: isOfficial ? 'official' : null,
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
      fromRev: ctx.isRevStated ? expectedRev : null,
      trustStatus: next.trust_status,
      confirmDigest: isOfficial ? ctx.confirmDigest : null,
      verifiedAt: isOfficial ? next.verified_at : null,
    });
    return db.prepare('SELECT * FROM edges WHERE id = ?').get(id);
  }).result;
}

export function softDeleteEdge(studioDb, id, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db.prepare('SELECT * FROM edges WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) throw new Refusal('not_found', `Edge not found: ${id}`);
  return studioDb.writeImmediate((db) => {
    db.prepare('UPDATE edges SET deleted_at = ?, rev = rev + 1 WHERE id = ?').run(ctx.now, id);
    const after = { ...existing, deleted_at: ctx.now, rev: existing.rev + 1 };
    logChange(db, ctx, 'edges', id, { op: 'delete', before: existing, after, fields: ['deleted_at'] });
    return { id, deleted_at: ctx.now };
  }).result;
}

export function listViewOverrides(
  studioDb,
  { targetContainerId = null, ownerId = null, named = null, limit = 200, offset = 0 } = {},
) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  // Rows owned by `app:...` hold a newer app's layout settings. They are not saved views, so only a call naming one sees it.
  const clauses = ['deleted_at IS NULL', ownerId ? 'owner_id = ?' : "owner_id NOT LIKE 'app:%'"];
  const params = ownerId ? [ownerId] : [];
  if (targetContainerId) {
    clauses.push('target_container_id = ?');
    params.push(targetContainerId);
  }
  if (named && clauses.push('instr(name, ?) = 1')) params.push(named);
  return studioDb.db
    .prepare(
      `SELECT * FROM view_overrides WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?`,
    )
    .all(...params, cap, Math.max(0, Math.trunc(Number(offset)) || 0));
}

export function updateViewOverride(studioDb, id, expectedRev, patch, rawCtx = {}, how = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db.prepare('SELECT * FROM view_overrides WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) throw new Refusal('not_found', `View override not found: ${id}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on view_overrides/${id}.`);
  const updates = pickPatch(patch, VIEW_OVERRIDE_EDITABLE, 'view_overrides');
  assertMayWriteView(ctx.actorKind, existing.owner_id, { ...how, isSaved: updates.persistence === 'saved' });
  if ('deltas_json' in updates) updates.deltas_json = optionsToSave(studioDb.db, existing.deltas_json, updates.deltas_json); // prettier-ignore
  keepMarkOut(studioDb, { properties_json: updates.deltas_json }, { properties_json: existing.deltas_json });
  const cols = [...Object.keys(updates), 'updated_at'];
  const next = { ...existing, ...updates, updated_at: ctx.now, rev: existing.rev + 1 };
  return studioDb.writeImmediate((db) => {
    const info = db
      .prepare(
        `UPDATE view_overrides SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
      )
      .run(...cols.map((c) => next[c]), id, expectedRev);
    if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on view_overrides/${id}.`);
    logChange(db, ctx, 'view_overrides', id, {
      op: 'update',
      before: existing,
      after: next,
      fields: Object.keys(updates),
    });
    return db.prepare('SELECT * FROM view_overrides WHERE id = ?').get(id);
  }).result;
}

export function softDeleteViewOverride(studioDb, id, rawCtx = {}, how = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db.prepare('SELECT * FROM view_overrides WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) throw new Refusal('not_found', `View override not found: ${id}`);
  assertMayWriteView(ctx.actorKind, existing.owner_id, { ...how, isSaved: existing.persistence === 'saved' });
  return studioDb.writeImmediate((db) => {
    db.prepare('UPDATE view_overrides SET deleted_at = ?, updated_at = ?, rev = rev + 1 WHERE id = ?').run(
      ctx.now,
      ctx.now,
      id,
    );
    const after = { ...existing, deleted_at: ctx.now, rev: existing.rev + 1 };
    logChange(db, ctx, 'view_overrides', id, { op: 'delete', before: existing, after, fields: ['deleted_at'] });
    return { id, deleted_at: ctx.now };
  }).result;
}

export function listInkStrokes(studioDb, { inkNodeId = null, page = null, limit = 1000, offset = 0 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 1000), 5000);
  const clauses = ['deleted_at IS NULL'];
  const params = [];
  if (inkNodeId) {
    clauses.push('ink_node_id = ?');
    params.push(inkNodeId);
  }
  if (page !== null && page !== undefined) {
    clauses.push('page = ?');
    params.push(Number(page));
  }
  return studioDb.db
    .prepare(
      `SELECT * FROM ink_strokes WHERE ${clauses.join(' AND ')} ORDER BY seq ASC, stroke_id ASC LIMIT ? OFFSET ?`,
    )
    .all(...params, cap, Math.max(0, Math.trunc(Number(offset)) || 0));
}

export function updateInkStroke(studioDb, strokeId, expectedRev, patch, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db
    .prepare('SELECT * FROM ink_strokes WHERE stroke_id = ? AND deleted_at IS NULL')
    .get(strokeId);
  if (!existing) throw new Refusal('not_found', `Ink stroke not found: ${strokeId}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on ink_strokes/${strokeId}.`);
  const updates = pickPatch(patch, INK_STROKE_EDITABLE, 'ink_strokes');
  const cols = Object.keys(updates);
  if (cols.length === 0) return existing;
  const next = { ...existing, ...updates, rev: existing.rev + 1 };
  return studioDb.writeImmediate((db) => {
    const info = db
      .prepare(
        `UPDATE ink_strokes SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE stroke_id = ? AND rev = ? AND deleted_at IS NULL`,
      )
      .run(...cols.map((c) => next[c]), strokeId, expectedRev);
    if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on ink_strokes/${strokeId}.`);
    logChange(db, ctx, 'ink_strokes', strokeId, { op: 'update', before: existing, after: next, fields: cols });
    return db.prepare('SELECT * FROM ink_strokes WHERE stroke_id = ?').get(strokeId);
  }).result;
}

export function softDeleteInkStroke(studioDb, strokeId, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const existing = studioDb.db
    .prepare('SELECT * FROM ink_strokes WHERE stroke_id = ? AND deleted_at IS NULL')
    .get(strokeId);
  if (!existing) throw new Refusal('not_found', `Ink stroke not found: ${strokeId}`);
  return studioDb.writeImmediate((db) => {
    db.prepare('UPDATE ink_strokes SET deleted_at = ?, rev = rev + 1 WHERE stroke_id = ?').run(ctx.now, strokeId);
    const after = { ...existing, deleted_at: ctx.now, rev: existing.rev + 1 };
    logChange(db, ctx, 'ink_strokes', strokeId, { op: 'delete', before: existing, after, fields: ['deleted_at'] });
    return { stroke_id: strokeId, deleted_at: ctx.now };
  }).result;
}
