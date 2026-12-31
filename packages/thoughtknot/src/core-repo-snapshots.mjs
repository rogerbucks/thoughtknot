// Stage 2 Core snapshot freeze and human-gated revision revert helpers (#3115 Slice 4).

import crypto from 'node:crypto';
import { createSnapshotRecord } from './core-repo-entities.mjs';
import { assertMayFreeze } from './core-repo-frozen.mjs';
import { assertUtcZ, nowUtcZ } from './core-repo-helpers.mjs';
import { replayRevisions } from './core-revisions.mjs';
import { Refusal, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { withoutEnded } from './field-privacy.mjs';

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
  };
}

// A copy of a deleted note is hidden with it (#3359).
const ROOT_IS_LIVE = 'EXISTS (SELECT 1 FROM nodes n WHERE n.id = root_node_id AND n.deleted_at IS NULL)';

export function listSnapshots(studioDb, { rootNodeId = null, limit = 100 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 100), 500);
  return studioDb.db
    .prepare(
      `SELECT * FROM snapshots WHERE ${ROOT_IS_LIVE} AND (? IS NULL OR root_node_id = ?) ORDER BY recorded_at DESC LIMIT ?`,
    )
    .all(rootNodeId || null, rootNodeId || null, cap);
}

export function getSnapshot(studioDb, id) {
  return studioDb.db.prepare(`SELECT * FROM snapshots WHERE id = ? AND ${ROOT_IS_LIVE}`).get(id) || null;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A frozen copy keeps what is in the bin, or was emptied from it, which an assistant may not see (#3359). It gets the
 * copy without those items, their places and their links. A copy that isn't made of items is only its list of facts.
 */
export function withoutBinned(studioDb, snapshot) {
  if (!snapshot) return snapshot;
  const copy = JSON.parse(snapshot.payload_json);
  if (!isObject(copy) || !Array.isArray(copy.nodes)) return { ...snapshot, payload_json: '{}' };
  const find = studioDb.db.prepare('SELECT 1 FROM nodes WHERE id = ? AND deleted_at IS NULL');
  const known = new Map();
  const isLive = (id) => {
    if (!known.has(id)) known.set(id, typeof id === 'string' && Boolean(find.get(id)));
    return known.get(id);
  };
  const keep = (rows, ...keys) => (Array.isArray(rows) ? rows.filter((r) => keys.every((k) => isLive(r?.[k]))) : []);
  const shown = {
    root_node_id: snapshot.root_node_id,
    nodes: keep(copy.nodes, 'id'),
    placements: keep(copy.placements, 'parent_id', 'child_id'),
    edges: keep(copy.edges, 'from_id', 'to_id'),
  };
  return { ...snapshot, payload_json: JSON.stringify(shown) };
}

/** Captures an immutable Freeze as-at snapshot of a container subtree and optionally pins a placement. */
export function freezeContainerSnapshot(
  studioDb,
  { rootNodeId, placementId = null, expectedPlacementRev = null, updatePlacementFn = null },
  rawCtx = {},
) {
  const ctx = normCtx(rawCtx);
  if (!isSafeId(rootNodeId)) throw new Refusal('schema', `Invalid rootNodeId: ${String(rootNodeId)}`);
  // Before the copy is made, so that nothing is left behind.
  if (placementId) assertMayFreeze(ctx, { frozen_snapshot_id: null }, 'a new one');
  const root = studioDb.db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(rootNodeId);
  if (!root) throw new Refusal('not_found', `Root node not found: ${rootNodeId}`);

  const visited = new Set([rootNodeId]);
  const queue = [rootNodeId];
  const placements = [];
  while (queue.length > 0 && visited.size < 500) {
    const cur = queue.shift();
    const children = studioDb.db
      .prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC')
      .all(cur);
    for (const p of children) {
      placements.push(p);
      if (!visited.has(p.child_id)) {
        visited.add(p.child_id);
        queue.push(p.child_id);
      }
    }
  }
  const ids = [...visited].sort();
  const placeholders = ids.map(() => '?').join(', ');
  const nodes = studioDb.db
    .prepare(`SELECT * FROM nodes WHERE id IN (${placeholders}) AND deleted_at IS NULL ORDER BY id ASC`)
    .all(...ids);
  const edges = studioDb.db
    .prepare(
      `SELECT * FROM edges WHERE from_id IN (${placeholders}) AND to_id IN (${placeholders}) AND deleted_at IS NULL ORDER BY id ASC`,
    )
    .all(...ids, ...ids);
  const blobIds = studioDb.db
    .prepare(`SELECT DISTINCT blob_id FROM node_blobs WHERE node_id IN (${placeholders}) ORDER BY blob_id ASC`)
    .all(...ids)
    .map((r) => r.blob_id);

  const snapshot = createSnapshotRecord(
    studioDb,
    { rootNodeId, payload: { root_node_id: rootNodeId, nodes, placements, edges }, blobIds },
    ctx,
  );
  let placement = null;
  if (placementId) {
    const rev = Number(expectedPlacementRev);
    if (!Number.isInteger(rev) || rev < 1) {
      throw new Refusal('precondition', 'expected_placement_rev is required when pinning frozen_snapshot_id.');
    }
    placement = updatePlacementFn(studioDb, placementId, rev, { frozen_snapshot_id: snapshot.id }, ctx);
  }
  return { snapshot, placement };
}

/** Reverts a node to an earlier revision as a new forward-logged edit (strictly human-gated). */
export function revertNodeToRevision(repo, { recordId, targetRevId }, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  assertActorAllowed(ctx.actorKind, { privileged: true });
  const current = repo.getNode(recordId);
  if (!current) throw new Refusal('not_found', `Node not found: ${recordId}`);
  const revs = repo.listRevisions({ tableName: 'nodes', recordId, limit: 2000 });
  const targetIdx = revs.findIndex((r) => r.rev_id === Number(targetRevId));
  if (targetIdx < 0) throw new Refusal('not_found', `Revision ${targetRevId} not found for nodes/${recordId}.`);
  // What a field held that was deleted since stays with that field.
  const afterTarget = revs
    .slice(targetIdx + 1)
    .filter((r) => r.entry_kind === 'diff' && r.op === 'update')
    .map((r) => ({ ...r, diff_json: withoutEnded(repo.studioDb.db, r, r.diff_json) }));
  const reverted = replayRevisions(current, afterTarget, { reverse: true });
  const patch = {};
  for (const k of [
    'title',
    'topic',
    'context_id',
    'lifecycle_status',
    'default_layout',
    'default_chrome',
    'nesting_style',
    'inspector_binding',
    'inspector_hint',
    'representations',
    'content_json',
    'properties_json',
  ]) {
    if (reverted[k] !== undefined && reverted[k] !== current[k]) patch[k] = reverted[k];
  }
  if (Object.keys(patch).length === 0) return { reverted: false, node: current };
  const updated = repo.updateNode(recordId, current.rev, patch, { ...ctx, source: 'revision_revert' });
  return { reverted: true, targetRevId: Number(targetRevId), node: updated };
}
