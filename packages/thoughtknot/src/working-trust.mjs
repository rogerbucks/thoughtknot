// Quiet fade-to-archive expiry sweep for 'working' trust tier nodes (#3242).
// Never deletes records: transitions expired working nodes to lifecycle_status = 'archived'
// while keeping deleted_at NULL and logging a revision entry.

import crypto from 'node:crypto';
import { assertUtcZ, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';

export const DEFAULT_WORKING_TTL_DAYS = 30;
export const MAX_WORKING_TTL_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Computes a UTC-Z ISO expiry timestamp ttlDays after fromIso. */
export function computeWorkingExpiryIso(fromIso = nowUtcZ(), ttlDays = DEFAULT_WORKING_TTL_DAYS) {
  const baseMs = Date.parse(fromIso || '');
  const startMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  const days = Math.min(Math.max(1, Math.round(Number(ttlDays) || DEFAULT_WORKING_TTL_DAYS)), MAX_WORKING_TTL_DAYS);
  return new Date(startMs + days * DAY_MS).toISOString();
}

/**
 * Transitions expired 'working' nodes (expires_at <= now) to lifecycle_status = 'archived'.
 * Never sets deleted_at. Logs a revision per archived node with source = 'working-trust-sweep'.
 */
export function sweepExpiredWorkingNodes(
  db,
  { now = nowUtcZ(), actorId = 'system', source = 'working-trust-sweep' } = {},
) {
  assertUtcZ(now, 'now');
  const nowMs = Date.parse(now);
  const txId = crypto.randomUUID();
  const candidates = db
    .prepare(
      `SELECT id, rev, lifecycle_status, trust_status, expires_at
       FROM nodes
       WHERE trust_status = 'working'
         AND expires_at IS NOT NULL
         AND lifecycle_status != 'archived'
         AND deleted_at IS NULL
       ORDER BY id ASC`,
    )
    .all();

  const updateStmt = db.prepare(
    `UPDATE nodes
     SET lifecycle_status = 'archived', updated_at = ?, rev = rev + 1
     WHERE id = ? AND deleted_at IS NULL`,
  );

  const archivedIds = [];
  for (const row of candidates) {
    const expMs = Date.parse(row.expires_at);
    if (!Number.isFinite(expMs) || expMs > nowMs) continue;
    updateStmt.run(now, row.id);
    logRevision(db, {
      txId,
      entryKind: 'diff',
      recordRev: row.rev + 1,
      tableName: 'nodes',
      recordId: row.id,
      op: 'update',
      diff: [{ op: 'replace', path: '/lifecycle_status', before: row.lifecycle_status, after: 'archived' }],
      recordedAt: now,
      source,
      actorKind: 'system',
      actorId,
      trustStatus: row.trust_status,
    });
    archivedIds.push(row.id);
  }

  return { archivedCount: archivedIds.length, archivedIds };
}
