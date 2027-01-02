// Ephemeral Surface 3-tier reference protection (#3115 Slice 2).
// Runs fixed-point BFS strictly against same-tier actor_kind = 'human' Saved records:
//   Strong -> auto-promote to saved
//   Medium -> pause expiry (bin_state = 'paused_linked')
//   Weak/None -> auto-prune after 30-day TTL

import crypto from 'node:crypto';
import { hideNode } from './core-repo-bin.mjs';
import { assertUtcZ, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { sweepExpiredWorkingNodes } from './working-trust.mjs';

const DEFAULT_TTL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function addDaysUtcZ(iso, days) {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString();
}

function parseJsonSafe(raw) {
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw || {};
  } catch {
    return {};
  }
}

/** Quietly closes an ephemeral surface (Container, Lens, or View Override), starting its 30-day expiry timer. */
export function closeEphemeralSurface(
  studioDb,
  {
    table = 'nodes',
    id,
    now = nowUtcZ(),
    ttlDays = DEFAULT_TTL_DAYS,
    actorKind = 'human',
    actorId = 'human',
    source = 'host',
  } = {},
) {
  assertUtcZ(now, 'now');
  if (table !== 'nodes' && table !== 'view_overrides') {
    throw new Refusal('schema', `Only nodes or view_overrides can be ephemeral surfaces, got "${table}".`);
  }
  const expiresAt = addDaysUtcZ(now, ttlDays);
  const txId = crypto.randomUUID();

  return studioDb.writeImmediate((db) => {
    const existing = db.prepare(`SELECT * FROM ${table} WHERE id = ? AND deleted_at IS NULL`).get(id);
    if (!existing) throw new Refusal('not_found', `Surface not found: ${table}/${id}`);
    if (existing.persistence !== 'ephemeral') {
      throw new Refusal('precondition', `Surface ${table}/${id} is already saved, not ephemeral.`);
    }
    db.prepare(
      `UPDATE ${table} SET bin_state = 'binned', closed_at = ?, expires_at = ?, updated_at = ?, rev = rev + 1 WHERE id = ?`,
    ).run(now, expiresAt, now, id);
    logRevision(db, {
      txId,
      entryKind: 'diff',
      recordRev: existing.rev + 1,
      tableName: table,
      recordId: id,
      op: 'update',
      diff: [
        { op: 'replace', path: '/bin_state', before: existing.bin_state, after: 'binned' },
        { op: 'replace', path: '/closed_at', before: existing.closed_at, after: now },
        { op: 'replace', path: '/expires_at', before: existing.expires_at, after: expiresAt },
      ],
      recordedAt: now,
      source,
      actorKind,
      actorId,
    });
    return db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  }).result;
}

function hasStrongNodeReference(db, node, savedHumanIds, officialOrDecisionIds, savedGroupingIds) {
  const props = parseJsonSafe(node.properties_json);
  // 5. Explicitly renamed or pinned by a human.
  if (node.updated_by_kind === 'human' && (props.pinned === true || props.renamed_by_human === true)) {
    return 'human_pin_or_rename';
  }
  // 1. Placed in a Saved human Container/Note (Research Groupings are Medium-reference protection, not Strong).
  const parentPlacements = db
    .prepare('SELECT parent_id FROM placements WHERE child_id = ? AND deleted_at IS NULL AND created_by_kind = ?')
    .all(node.id, 'human');
  if (parentPlacements.some((p) => savedHumanIds.has(p.parent_id) && !savedGroupingIds.has(p.parent_id))) {
    return 'placed_in_saved_container';
  }
  // 2. Surface-level annotates edge (anchor_space = 'container') from a Saved human node.
  const surfaceAnn = db
    .prepare(
      `SELECT from_id FROM edges
       WHERE to_id = ? AND kind = 'annotates' AND anchor_space = 'container'
         AND created_by_kind = 'human' AND deleted_at IS NULL`,
    )
    .all(node.id);
  if (surfaceAnn.some((e) => savedHumanIds.has(e.from_id))) {
    return 'surface_annotation';
  }
  // 3. Cited by a Saved Decision, Outcome, or Official record.
  const citations = db
    .prepare(
      `SELECT from_id FROM edges
       WHERE to_id = ? AND kind IN ('cites', 'derived_from')
         AND created_by_kind = 'human' AND deleted_at IS NULL`,
    )
    .all(node.id);
  if (citations.some((e) => officialOrDecisionIds.has(e.from_id))) {
    return 'cited_by_official_or_decision';
  }
  // 4. Attached timeline_tracks or Saved human view_overrides.
  const track = db
    .prepare('SELECT id FROM timeline_tracks WHERE container_id = ? AND deleted_at IS NULL LIMIT 1')
    .get(node.id);
  if (track) return 'attached_timeline_track';

  const savedVo = db
    .prepare(
      `SELECT id FROM view_overrides
       WHERE (target_container_id = @id OR (owner_id = 'app:pointer' AND json_extract(deltas_json, '$.to') = @id)
           OR (owner_id IN ('app:view', 'app:draft') AND (json_extract(deltas_json, '$.from') = @id
             OR (json_extract(deltas_json, '$.from') GLOB '[*]live:*@*' AND substr(json_extract(deltas_json, '$.from'), instr(json_extract(deltas_json, '$.from'), '@') + 1) = @id))))
         AND persistence = 'saved' AND created_by_kind = 'human' AND deleted_at IS NULL LIMIT 1`,
    )
    .get({ id: node.id });
  if (savedVo) return 'attached_saved_view_override';

  return null;
}

function hasMediumNodeReference(db, node, savedHumanIds, savedGroupingIds) {
  // 1. Linked through a Saved human edge (excluding element-pinned annotates).
  const edges = db
    .prepare(
      `SELECT from_id, to_id, kind, anchor_space FROM edges
       WHERE (from_id = ? OR to_id = ?) AND created_by_kind = 'human' AND deleted_at IS NULL`,
    )
    .all(node.id, node.id);
  for (const e of edges) {
    if (e.kind === 'annotates' && e.anchor_space === 'element') continue;
    const other = e.from_id === node.id ? e.to_id : e.from_id;
    if (savedHumanIds.has(other)) return 'linked_by_saved_edge';
  }
  // 2. Included in a Saved human Research Grouping.
  const places = db
    .prepare('SELECT parent_id FROM placements WHERE child_id = ? AND deleted_at IS NULL AND created_by_kind = ?')
    .all(node.id, 'human');
  if (places.some((p) => savedGroupingIds.has(p.parent_id))) {
    return 'in_saved_grouping';
  }
  return null;
}

const SAVED = { persistence: 'saved', bin_state: 'open', closed_at: null, expires_at: null };

/** Writes what the sweep does to one view, and logs what each field was before. */
function sweepRow(db, table, row, patch, { txId, now, source, actorId }) {
  const cols = Object.keys(patch);
  const next = { ...row, ...patch, rev: row.rev + 1 };
  const set = cols.map((col) => `${col} = ?`).join(', ');
  db.prepare(`UPDATE ${table} SET ${set}, updated_at = ?, rev = rev + 1 WHERE id = ?`).run(
    ...Object.values(patch),
    now,
    row.id,
  );
  logRevision(db, {
    txId,
    entryKind: 'diff',
    recordRev: next.rev,
    tableName: table,
    recordId: row.id,
    op: patch.deleted_at ? 'delete' : 'update',
    diff: computeFieldDiffs(row, next, cols),
    recordedAt: now,
    source,
    actorKind: 'system',
    actorId,
  });
}

function promoteStrongSurfaces(db, { privacyTier, savedHumanIds, officialOrDecisionIds, savedGroupingIds, by }) {
  const promotedNodes = [];
  const promotedOverrides = [];
  let changed = true;
  while (changed) {
    changed = false;
    const ephemeralNodes = db
      .prepare(
        `SELECT * FROM nodes
         WHERE privacy_tier = ? AND role IN ('container', 'lens')
           AND persistence = 'ephemeral' AND deleted_at IS NULL
         ORDER BY id ASC`,
      )
      .all(privacyTier);
    for (const node of ephemeralNodes) {
      const reason = hasStrongNodeReference(db, node, savedHumanIds, officialOrDecisionIds, savedGroupingIds);
      if (!reason) continue;
      sweepRow(db, 'nodes', node, SAVED, by);
      savedHumanIds.add(node.id);
      if (node.trust_status === 'official' || node.kind === 'decision' || node.kind === 'outcome') {
        officialOrDecisionIds.add(node.id);
      }
      promotedNodes.push({ id: node.id, reason });
      changed = true;
    }
    const ephemeralVos = db
      .prepare("SELECT * FROM view_overrides WHERE persistence = 'ephemeral' AND deleted_at IS NULL ORDER BY id ASC")
      .all();
    for (const vo of ephemeralVos) {
      const deltas = parseJsonSafe(vo.deltas_json);
      if (vo.created_by_kind === 'human' && (deltas.pinned === true || deltas.renamed_by_human === true)) {
        sweepRow(db, 'view_overrides', vo, SAVED, by);
        promotedOverrides.push({ id: vo.id, reason: 'human_pin_or_rename' });
        changed = true;
      }
    }
  }
  return { promotedNodes, promotedOverrides };
}

function pauseOrPruneRemaining(db, { privacyTier, savedHumanIds, savedGroupingIds, nowMs, by }) {
  const { now, source, actorId } = by;
  const pausedNodes = [];
  const prunedNodes = [];
  const prunedOverrides = [];
  const remainingNodes = db
    .prepare(
      `SELECT * FROM nodes
       WHERE privacy_tier = ? AND role IN ('container', 'lens')
         AND persistence = 'ephemeral' AND deleted_at IS NULL
       ORDER BY id ASC`,
    )
    .all(privacyTier);

  for (const node of remainingNodes) {
    const mediumReason = hasMediumNodeReference(db, node, savedHumanIds, savedGroupingIds);
    if (mediumReason) {
      if (node.bin_state !== 'paused_linked' || node.expires_at !== null) {
        sweepRow(db, 'nodes', node, { bin_state: 'paused_linked', expires_at: null }, by);
        pausedNodes.push({ id: node.id, reason: mediumReason });
      }
      continue;
    }
    if (node.bin_state === 'binned' && node.expires_at && Date.parse(node.expires_at) <= nowMs) {
      hideNode(db, node, { now, source, actorKind: 'system', actorId });
      prunedNodes.push(node.id);
    }
  }

  const remainingVos = db
    .prepare("SELECT * FROM view_overrides WHERE persistence = 'ephemeral' AND deleted_at IS NULL ORDER BY id ASC")
    .all();
  for (const vo of remainingVos) {
    if (vo.bin_state === 'binned' && vo.expires_at && Date.parse(vo.expires_at) <= nowMs) {
      sweepRow(db, 'view_overrides', vo, { deleted_at: now }, by);
      prunedOverrides.push(vo.id);
    }
  }
  return { pausedNodes, prunedNodes, prunedOverrides };
}

/**
 * Evaluates all ephemeral surfaces in one privacy-tier DB:
 * 1. Fixed-point BFS promotes Strong surfaces to saved (transitive across chains).
 * 2. Medium surfaces pause expiry (bin_state = 'paused_linked', expires_at = NULL).
 * 3. Weak/None binned surfaces past expires_at are soft-deleted.
 */
export function sweepEphemeralSurfaces(
  studioDb,
  { now = nowUtcZ(), actorId = 'system', source = 'ephemeral-sweep' } = {},
) {
  assertUtcZ(now, 'now');
  const nowMs = Date.parse(now);
  const by = { txId: crypto.randomUUID(), now, source, actorId };

  return studioDb.writeImmediate((db) => {
    const savedRows = db
      .prepare(
        `SELECT id, kind, trust_status FROM nodes
         WHERE privacy_tier = ? AND persistence = 'saved'
           AND created_by_kind = 'human' AND deleted_at IS NULL`,
      )
      .all(studioDb.privacyTier);

    const savedHumanIds = new Set(savedRows.map((r) => r.id));
    const officialOrDecisionIds = new Set(
      savedRows
        .filter((r) => r.trust_status === 'official' || r.kind === 'decision' || r.kind === 'outcome')
        .map((r) => r.id),
    );
    const savedGroupingIds = new Set(savedRows.filter((r) => r.kind === 'grouping').map((r) => r.id));

    const strong = promoteStrongSurfaces(db, {
      privacyTier: studioDb.privacyTier,
      savedHumanIds,
      officialOrDecisionIds,
      savedGroupingIds,
      by,
    });
    const rest = pauseOrPruneRemaining(db, {
      privacyTier: studioDb.privacyTier,
      savedHumanIds,
      savedGroupingIds,
      nowMs,
      by,
    });
    const workingArchived = sweepExpiredWorkingNodes(db, { now, actorId });
    return { ...strong, ...rest, workingArchived };
  }).result;
}
