// The effects on a timeline: one row of timeline_cues for each change of look (#3115 Slice 5, #3122, #3345). Rows that
// make one effect, such as "Appear", carry the same `fx` in their props. Only the user can change them.

import crypto from 'node:crypto';
import { assertUtcZ, canonicalJson, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { isInkEffect } from '../web/ink-effect.js';

export const ALLOWED_CUE_PROPS = new Set([
  'visible',
  'opacity',
  'color',
  'fill',
  'highlight',
  'scale',
  'stroke_progress',
  'camera_viewport',
  'dx',
  'dy',
  'spot',
  'fx',
  'ink',
  // The group whose own timeline a change of look runs on. An effect on ink has it in `ink`.
  'clock',
]);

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
const VALID_EASINGS = new Set(['linear', 'ease-in', 'ease-out', 'ease-in-out', 'step', 'bounce']);
/** The most rows that one change can touch. */
const MOST_CHANGES = 1000;

export function normCtx(raw = {}) {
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

/** What each number may be. `dx` and `dy` are pixels, and `spot` is how much the other items are dimmed. */
const NUMBERS = Object.freeze({
  opacity: [0, 1, 'a number between 0 and 1'],
  stroke_progress: [0, 1, 'a number between 0 and 1'],
  spot: [0, 1, 'a number between 0 and 1'],
  dx: [-10_000, 10_000, 'a number of pixels'],
  dy: [-10_000, 10_000, 'a number of pixels'],
  scale: [Number.MIN_VALUE, Number.MAX_VALUE, 'a positive number'],
});

function checkFx(fx) {
  const isOk =
    isPlainObject(fx) &&
    Object.keys(fx).every((key) => ['v', 'id', 'name'].includes(key)) &&
    fx.v === 1 &&
    typeof fx.id === 'string' &&
    isSafeId(fx.id) &&
    typeof fx.name === 'string' &&
    /^[a-z]{1,20}$/.test(fx.name);
  if (!isOk) throw new Refusal('schema', 'timeline_cues.props_json.fx must be { v: 1, id, name }.');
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
  for (const [key, [least, most, words]] of Object.entries(NUMBERS)) {
    if (key in obj && !(Number.isFinite(obj[key]) && obj[key] >= least && obj[key] <= most)) {
      throw new Refusal('schema', `timeline_cues.props_json.${key} must be ${words}.`);
    }
  }
  if ('visible' in obj && typeof obj.visible !== 'boolean') {
    throw new Refusal('schema', 'timeline_cues.props_json.visible must be a boolean.');
  }
  if ('fx' in obj) checkFx(obj.fx);
  if ('clock' in obj && !(typeof obj.clock === 'string' && obj.clock.length > 0 && obj.clock.length <= 100)) {
    throw new Refusal('schema', 'timeline_cues.props_json.clock must be the id of a group.');
  }
  if ('ink' in obj && !isInkEffect(obj.ink)) {
    throw new Refusal('schema', 'timeline_cues.props_json.ink is not an effect that this version knows.');
  }
  return canonicalJson(obj);
}

export function wrapSqliteError(err) {
  const msg = String(err?.message || err);
  if (msg.includes('timeline_cues:') || msg.includes('CHECK constraint') || msg.includes('FOREIGN KEY constraint')) {
    return new Refusal('schema', msg);
  }
  return err;
}

/** An effect has no delete mark of its own, so it waits while anything it needs is deleted (#3359). */
const SHOWS = [
  'EXISTS (SELECT 1 FROM nodes n WHERE n.id = target_node_id AND n.deleted_at IS NULL)',
  'NOT EXISTS (SELECT 1 FROM ink_strokes s WHERE s.stroke_id = target_stroke_id AND s.deleted_at IS NOT NULL)',
  'NOT EXISTS (SELECT 1 FROM spans s WHERE s.span_id = target_span_id AND s.deleted_at IS NOT NULL)',
];
const HAS_TRACK = 'EXISTS (SELECT 1 FROM timeline_tracks t WHERE t.id = track_id AND t.deleted_at IS NULL)';

export function listTimelineCues(studioDb, { trackId = null, targetNodeId = null, limit = 1000, offset = 0 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 1000), 5000);
  const clauses = [...SHOWS, HAS_TRACK];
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
      `SELECT * FROM timeline_cues WHERE ${clauses.join(' AND ')} ORDER BY at_ms ASC, step_idx ASC, id ASC LIMIT ? OFFSET ?`,
    )
    .all(...params, cap, Math.max(0, Math.trunc(Number(offset)) || 0));
}

/** How many effects of each timeline wait for something that is deleted, by the id of the timeline. */
export function countWaiting(studioDb) {
  const rows = studioDb.db
    .prepare(
      `SELECT track_id, COUNT(DISTINCT COALESCE(json_extract(props_json, '$.fx.id'), id)) AS n
       FROM timeline_cues WHERE NOT (${SHOWS.join(' AND ')}) AND ${HAS_TRACK} GROUP BY track_id`,
    )
    .all();
  return new Map(rows.map((row) => [row.track_id, row.n]));
}

const readCue = (db, id) => db.prepare('SELECT * FROM timeline_cues WHERE id = ?').get(id);

function logCue(db, ctx, id, more) {
  logRevision(db, {
    txId: ctx.txId,
    entryKind: 'diff',
    tableName: 'timeline_cues',
    recordId: id,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
    ...more,
  });
}

function insertCue(db, input, ctx) {
  const id = input.id || `cue-${crypto.randomUUID()}`;
  if (!isSafeId(id)) throw new Refusal('schema', `Invalid timeline cue id: ${String(id)}`);
  if (input.target_stroke_id && input.target_span_id) {
    throw new Refusal('schema', 'A timeline cue cannot target both target_stroke_id and target_span_id.');
  }
  const easing = input.easing || 'ease-in-out';
  if (!VALID_EASINGS.has(easing)) throw new Refusal('schema', `Unsupported easing: ${String(easing)}`);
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
    props_json: normalizeCuePropsJson(input.props_json),
    rev: 1,
  };
  db.prepare(
    `INSERT INTO timeline_cues (
      id, track_id, step_idx, at_ms, duration_ms, easing,
      target_node_id, target_stroke_id, target_span_id, props_json, rev
    ) VALUES (
      @id, @track_id, @step_idx, @at_ms, @duration_ms, @easing,
      @target_node_id, @target_stroke_id, @target_span_id, @props_json, 1
    )`,
  ).run(row);
  logCue(db, ctx, id, { entryKind: 'snapshot', recordRev: 1, op: 'insert', diff: row });
  return readCue(db, id);
}

/** The effect as it was when the user saw it, or a refusal. */
function needCue(db, id, expectedRev) {
  const existing = readCue(db, id);
  if (!existing) throw new Refusal('not_found', `Timeline cue not found: ${id}`);
  if (existing.rev !== expectedRev) throw new Refusal('conflict', `Revision mismatch on timeline_cues/${id}.`);
  return existing;
}

function patchCue(db, id, expectedRev, patch, ctx) {
  const existing = needCue(db, id, expectedRev);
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
  db.prepare(`UPDATE timeline_cues SET ${cols.map((c) => `${c} = ?`).join(', ')}, rev = rev + 1 WHERE id = ?`).run(
    ...cols.map((c) => next[c]),
    id,
  );
  logCue(db, ctx, id, { recordRev: next.rev, op: 'update', diff: computeFieldDiffs(existing, next, cols) });
  return readCue(db, id);
}

function removeCue(db, existing, ctx) {
  db.prepare('DELETE FROM timeline_cues WHERE id = ?').run(existing.id);
  const diff = [{ op: 'remove', path: '/', before: existing, after: null }];
  logCue(db, ctx, existing.id, { recordRev: existing.rev + 1, op: 'delete', diff });
  return { id: existing.id, deleted: true };
}

/** Runs one change as the user, all of it or none of it. */
function asUser(studioDb, rawCtx, fn) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  try {
    return studioDb.writeImmediate((db) => fn(db, ctx)).result;
  } catch (err) {
    throw wrapSqliteError(err);
  }
}

export const createTimelineCue = (studioDb, input, rawCtx = {}) =>
  asUser(studioDb, rawCtx, (db, ctx) => insertCue(db, input, ctx));

export const updateTimelineCue = (studioDb, id, expectedRev, patch, rawCtx = {}) =>
  asUser(studioDb, rawCtx, (db, ctx) => patchCue(db, id, expectedRev, patch, ctx));

export const deleteTimelineCue = (studioDb, id, rawCtx = {}) =>
  asUser(studioDb, rawCtx, (db, ctx) => {
    const existing = readCue(db, id);
    if (!existing) throw new Refusal('not_found', `Timeline cue not found: ${id}`);
    return removeCue(db, existing, ctx);
  });

/**
 * Makes one change to the effects on a timeline, all of it or none of it: an effect is often more than one row. Rows
 * that are changed or taken off name the version that the user saw.
 */
export function changeTimelineCues(studioDb, input, rawCtx = {}) {
  const list = (key) => {
    const rows = input[key] ?? [];
    if (!Array.isArray(rows) || !rows.every(isPlainObject)) {
      throw new Refusal('schema', `"${key}" must be a list of effects.`);
    }
    return rows;
  };
  const [create, update, remove] = ['create', 'update', 'delete'].map(list);
  const count = create.length + update.length + remove.length;
  if (count === 0 || count > MOST_CHANGES) {
    throw new Refusal('schema', `A change must have between 1 and ${MOST_CHANGES} effects.`);
  }
  return asUser(studioDb, rawCtx, (db, ctx) => {
    for (const one of remove) removeCue(db, needCue(db, one.id, one.expected_rev), ctx);
    const changed = update.map((one) => patchCue(db, one.id, one.expected_rev, one.patch, ctx));
    return { cues: [...changed, ...create.map((one) => insertCue(db, one, ctx))] };
  });
}
