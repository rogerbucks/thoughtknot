// Stage 2 Core CRUD & CAS revision helpers for timeline_tracks (#3115 Slice 5, #3122). The effects on a timeline are in
// core-repo-timeline-cues.mjs. Enforces human-only actor_kind gates and target ownership validation.

import crypto from 'node:crypto';
import { computeFieldDiffs } from './core-repo-helpers.mjs';
import { normCtx, wrapSqliteError } from './core-repo-timeline-cues.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

export {
  ALLOWED_CUE_PROPS,
  changeTimelineCues,
  createTimelineCue,
  deleteTimelineCue,
  listTimelineCues,
  normalizeCuePropsJson,
  updateTimelineCue,
} from './core-repo-timeline-cues.mjs';

const TRACK_EDITABLE = new Set(['name', 'audio_node_id', 'duration_ms']);

export function listTimelineTracks(studioDb, { containerId = null, limit = 200, offset = 0 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  if (containerId) {
    return studioDb.db
      .prepare('SELECT * FROM timeline_tracks WHERE container_id = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT ?')
      .all(containerId, cap);
  }
  return studioDb.db
    .prepare('SELECT * FROM timeline_tracks WHERE deleted_at IS NULL ORDER BY id ASC LIMIT ? OFFSET ?')
    .all(cap, Math.max(0, Math.trunc(Number(offset)) || 0));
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
