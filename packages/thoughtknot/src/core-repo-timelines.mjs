// Stage 2 Core CRUD & CAS revision helpers for timeline_tracks and timeline_cues (#3115 Slice 5, #3122).
// Enforces human-only actor_kind gates, allowed visual override props, and target ownership validation.

import crypto from 'node:crypto';
import { assertUtcZ, canonicalJson, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export const ALLOWED_CUE_PROPS = new Set([
  'visible',
  'opacity',
  'color',
  'fill',
  'highlight',
  'scale',
  'stroke_progress',
  'camera_viewport',
]);

const TRACK_EDITABLE = new Set(['name', 'audio_node_id', 'duration_ms']);
const CUE_EDITABLE = new Set([
  'step_idx',
  'at_ms',
  'duration_ms',
  'easing',
  'target_node_id',
  'target_stroke_id',
  'target_span_id',
  'props_json',
]);
const VALID_EASINGS = new Set(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'step']);

function normCtx(raw = {}) {
  const actorKind = raw.actorKind || 'human';
  assertActorAllowed(actorKind);
  return {
    actorKind,
    actorId: raw.actorId || actorKind,
    source: raw.source || 'http',
    now: raw.now ? assertUtcZ(raw.now, 'now') : nowUtcZ(),
    txId: raw.txId || crypto.randomUUID(),
  };
}

/** Validates cue visual override props_json and returns canonical JSON string. */
export function normalizeCuePropsJson(raw) {
  let obj = raw;
  if (raw === undefined || raw === null) return '{}';
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      throw new Refusal('schema', 'timeline_cues.props_json must be valid JSON.');
    }
  }
  if (!isPlainObject(obj)) throw new Refusal('schema', 'timeline_cues.props_json must be a JSON object.');
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_CUE_PROPS.has(key)) {
      throw new Refusal('schema', `Unsupported timeline cue visual property: "${key}".`);
    }
  }
  if ('opacity' in obj && (typeof obj.opacity !== 'number' || obj.opacity < 0 || obj.opacity > 1)) {
    throw new Refusal('schema', 'timeline_cues.props_json.opacity must be a number between 0 and 1.');
  }
  if ('scale' in obj && (typeof obj.scale !== 'number' || obj.scale <= 0)) {
    throw new Refusal('schema', 'timeline_cues.props_json.scale must be a positive number.');
  }
  if (
    'stroke_progress' in obj &&
    (typeof obj.stroke_progress !== 'number' || obj.stroke_progress < 0 || obj.stroke_progress > 1)
  ) {
    throw new Refusal('schema', 'timeline_cues.props_json.stroke_progress must be a number between 0 and 1.');
  }
  if ('visible' in obj && typeof obj.visible !== 'boolean') {
    throw new Refusal('schema', 'timeline_cues.props_json.visible must be a boolean.');
  }
  return canonicalJson(obj);
}

function wrapSqliteError(err) {
  const msg = String(err?.message || err);
  if (msg.includes('timeline_cues:') || msg.includes('CHECK constraint') || msg.includes('FOREIGN KEY constraint')) {
    return new Refusal('schema', msg);
  }
  return err;
}

export function listTimelineTracks(studioDb, { containerId = null, limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  if (containerId) {
    return studioDb.db
      .prepare('SELECT * FROM timeline_tracks WHERE container_id = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT ?')
      .all(containerId, cap);
  }
  return studioDb.db.prepare('SELECT * FROM timeline_tracks WHERE deleted_at IS NULL ORDER BY id ASC LIMIT ?').all(cap);
}

export function getTimelineTrack(studioDb, id) {
  return studioDb.db.prepare('SELECT * FROM timeline_tracks WHERE id = ? AND deleted_at IS NULL').get(id) || null;
}

export function createTimelineTrack(studioDb, input, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const id = input.id || `track-${crypto.randomUUID()}`;
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid timeline track id: ${String(id)}`);
  if (!input.container_id || !isSafeId(input.container_id)) {
    throw new Refusal('schema', 'timeline_tracks.container_id is required.');
  }
  const name = String(input.name || '').trim();
  if (!name) throw new Refusal('schema', 'timeline_tracks.name must be a non-empty string.');
  const durationMs = input.duration_ms === undefined ? 0 : Number(input.duration_ms);
  if (!Number.isInteger(durationMs) || durationMs < 0) {
    throw new Refusal('schema', 'timeline_tracks.duration_ms must be a non-negative integer.');
  }
  const row = {
    id,
    container_id: input.container_id,
    name,
    audio_node_id: input.audio_node_id ?? null,
    duration_ms: durationMs,
    rev: 1,
  };
  try {
    return studioDb.writeImmediate((db) => {
      db.prepare(
        `INSERT INTO timeline_tracks (id, container_id, name, audio_node_id, duration_ms, rev)
         VALUES (@id, @container_id, @name, @audio_node_id, @duration_ms, 1)`,
      ).run(row);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'snapshot',
        recordRev: 1,
        tableName: 'timeline_tracks',
        recordId: id,
        op: 'insert',
        diff: row,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
      });
      return db.prepare('SELECT * FROM timeline_tracks WHERE id = ?').get(id);
    }).result;
  } catch (err) {
    throw wrapSqliteError(err);
  }
}

export function updateTimelineTrack(studioDb, id, expectedRev, patch, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const existing = getTimelineTrack(studioDb, id);
  if (!existing) throw new Refusal('not_found', `Timeline track not found: ${id}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on timeline_tracks/${id}.`);
  const updates = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!TRACK_EDITABLE.has(k)) throw new Refusal('schema', `Field "${k}" is not editable on timeline_tracks.`);
    if (k === 'duration_ms' && (!Number.isInteger(Number(v)) || Number(v) < 0)) {
      throw new Refusal('schema', 'timeline_tracks.duration_ms must be a non-negative integer.');
    }
    updates[k] = k === 'duration_ms' ? Number(v) : v;
  }
  const cols = Object.keys(updates);
  if (cols.length === 0) return existing;
  const next = { ...existing, ...updates, rev: existing.rev + 1 };
  const diffs = computeFieldDiffs(existing, next, cols);
  try {
    return studioDb.writeImmediate((db) => {
      const info = db
        .prepare(
          `UPDATE timeline_tracks SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1
           WHERE id = ? AND rev = ? AND deleted_at IS NULL`,
        )
        .run(...cols.map((c) => next[c]), id, expectedRev);
      if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on timeline_tracks/${id}.`);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'diff',
        recordRev: next.rev,
        tableName: 'timeline_tracks',
        recordId: id,
        op: 'update',
        diff: diffs,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
      });
      return db.prepare('SELECT * FROM timeline_tracks WHERE id = ?').get(id);
    }).result;
  } catch (err) {
    throw wrapSqliteError(err);
  }
}

export function softDeleteTimelineTrack(studioDb, id, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const existing = getTimelineTrack(studioDb, id);
  if (!existing) throw new Refusal('not_found', `Timeline track not found: ${id}`);
  return studioDb.writeImmediate((db) => {
    db.prepare('UPDATE timeline_tracks SET deleted_at = ?, rev = rev + 1 WHERE id = ?').run(ctx.now, id);
    logRevision(db, {
      txId: ctx.txId,
      entryKind: 'diff',
      recordRev: existing.rev + 1,
      tableName: 'timeline_tracks',
      recordId: id,
      op: 'delete',
      diff: [{ op: 'replace', path: '/deleted_at', before: null, after: ctx.now }],
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
    });
    return { id, deleted_at: ctx.now };
  }).result;
}

export function listTimelineCues(studioDb, { trackId = null, targetNodeId = null, limit = 1000 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 1000), 5000);
  // An effect has no delete mark of its own, so it is left out while anything it needs is deleted (#3359).
  const clauses = [
    'EXISTS (SELECT 1 FROM nodes n WHERE n.id = target_node_id AND n.deleted_at IS NULL)',
    'EXISTS (SELECT 1 FROM timeline_tracks t WHERE t.id = track_id AND t.deleted_at IS NULL)',
    'NOT EXISTS (SELECT 1 FROM ink_strokes s WHERE s.stroke_id = target_stroke_id AND s.deleted_at IS NOT NULL)',
    'NOT EXISTS (SELECT 1 FROM spans s WHERE s.span_id = target_span_id AND s.deleted_at IS NOT NULL)',
  ];
  const params = [];
  if (trackId) {
    clauses.push('track_id = ?');
    params.push(trackId);
  }
  if (targetNodeId) {
    clauses.push('target_node_id = ?');
    params.push(targetNodeId);
  }
  return studioDb.db
    .prepare(
      `SELECT * FROM timeline_cues WHERE ${clauses.join(' AND ')} ORDER BY at_ms ASC, step_idx ASC, id ASC LIMIT ?`,
    )
    .all(...params, cap);
}

export function createTimelineCue(studioDb, input, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const id = input.id || `cue-${crypto.randomUUID()}`;
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid timeline cue id: ${String(id)}`);
  if (input.target_stroke_id && input.target_span_id) {
    throw new Refusal('schema', 'A timeline cue cannot target both target_stroke_id and target_span_id.');
  }
  const easing = input.easing || 'ease-in-out';
  if (!VALID_EASINGS.has(easing)) throw new Refusal('schema', `Unsupported easing: ${String(easing)}`);
  const propsJson = normalizeCuePropsJson(input.props_json);
  const row = {
    id,
    track_id: input.track_id,
    step_idx: input.step_idx ?? null,
    at_ms: Number(input.at_ms ?? 0),
    duration_ms: Number(input.duration_ms ?? 300),
    easing,
    target_node_id: input.target_node_id,
    target_stroke_id: input.target_stroke_id ?? null,
    target_span_id: input.target_span_id ?? null,
    props_json: propsJson,
    rev: 1,
  };
  try {
    return studioDb.writeImmediate((db) => {
      db.prepare(
        `INSERT INTO timeline_cues (
          id, track_id, step_idx, at_ms, duration_ms, easing,
          target_node_id, target_stroke_id, target_span_id, props_json, rev
        ) VALUES (
          @id, @track_id, @step_idx, @at_ms, @duration_ms, @easing,
          @target_node_id, @target_stroke_id, @target_span_id, @props_json, 1
        )`,
      ).run(row);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'snapshot',
        recordRev: 1,
        tableName: 'timeline_cues',
        recordId: id,
        op: 'insert',
        diff: row,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
      });
      return db.prepare('SELECT * FROM timeline_cues WHERE id = ?').get(id);
    }).result;
  } catch (err) {
    throw wrapSqliteError(err);
  }
}

export function updateTimelineCue(studioDb, id, expectedRev, patch, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const existing = studioDb.db.prepare('SELECT * FROM timeline_cues WHERE id = ?').get(id);
  if (!existing) throw new Refusal('not_found', `Timeline cue not found: ${id}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on timeline_cues/${id}.`);
  const updates = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!CUE_EDITABLE.has(k)) throw new Refusal('schema', `Field "${k}" is not editable on timeline_cues.`);
    if (k === 'easing' && !VALID_EASINGS.has(v)) throw new Refusal('schema', `Unsupported easing: ${String(v)}`);
    updates[k] = k === 'props_json' ? normalizeCuePropsJson(v) : v;
  }
  const next = { ...existing, ...updates, rev: existing.rev + 1 };
  if (next.target_stroke_id && next.target_span_id) {
    throw new Refusal('schema', 'A timeline cue cannot target both target_stroke_id and target_span_id.');
  }
  const cols = Object.keys(updates);
  if (cols.length === 0) return existing;
  const diffs = computeFieldDiffs(existing, next, cols);
  try {
    return studioDb.writeImmediate((db) => {
      const info = db
        .prepare(
          `UPDATE timeline_cues SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ? AND rev = ?`,
        )
        .run(...cols.map((c) => next[c]), id, expectedRev);
      if (info.changes === 0) throw new Refusal('conflict', `Revision mismatch on timeline_cues/${id}.`);
      logRevision(db, {
        txId: ctx.txId,
        entryKind: 'diff',
        recordRev: next.rev,
        tableName: 'timeline_cues',
        recordId: id,
        op: 'update',
        diff: diffs,
        recordedAt: ctx.now,
        source: ctx.source,
        actorKind: ctx.actorKind,
        actorId: ctx.actorId,
      });
      return db.prepare('SELECT * FROM timeline_cues WHERE id = ?').get(id);
    }).result;
  } catch (err) {
    throw wrapSqliteError(err);
  }
}

export function deleteTimelineCue(studioDb, id, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const existing = studioDb.db.prepare('SELECT * FROM timeline_cues WHERE id = ?').get(id);
  if (!existing) throw new Refusal('not_found', `Timeline cue not found: ${id}`);
  return studioDb.writeImmediate((db) => {
    db.prepare('DELETE FROM timeline_cues WHERE id = ?').run(id);
    logRevision(db, {
      txId: ctx.txId,
      entryKind: 'diff',
      recordRev: existing.rev + 1,
      tableName: 'timeline_cues',
      recordId: id,
      op: 'delete',
      diff: [{ op: 'remove', path: '/', before: existing, after: null }],
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
    });
    return { id, deleted: true };
  }).result;
}
