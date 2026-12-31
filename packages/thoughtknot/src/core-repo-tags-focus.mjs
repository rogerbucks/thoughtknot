// System-wide Tags (#3116) and Focus Filter with 0-3 hop graph traversal (#3117).

import crypto from 'node:crypto';
import { assertUtcZ, canonicalJson, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

const SAFE_TAG_RE = /^[a-z0-9][a-z0-9._:/-]{0,63}$/;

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

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

/** Normalizes a tag string (strips leading #, lowercases, collapses spaces to "-") and validates format. */
export function normalizeTag(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
  if (!cleaned || !SAFE_TAG_RE.test(cleaned)) {
    throw new Refusal(
      'schema',
      `Invalid tag "${String(raw)}". Use 1-64 alphanumeric, ".", "_", ":", "/", or "-" chars.`,
    );
  }
  return cleaned;
}

/** Tags for an item that is new, in the open transaction. Its properties have them already. */
export function tagNew(db, nodeId, tags, now) {
  const add = db.prepare('INSERT OR IGNORE INTO node_tags (node_id, tag, created_at) VALUES (?, ?, ?)');
  for (const tag of tags) add.run(nodeId, tag, now);
}

/** Lists all distinct tags across non-deleted nodes with usage counts, filtered by optional query prefix/substring. */
export function listAllTags(studioDb, { q = '', limit = 100 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 100), 500);
  const needle = String(q || '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase();
  if (needle) {
    const escaped = needle.replace(/[\\%_]/g, '\\$&');
    return studioDb.db
      .prepare(
        `SELECT nt.tag, COUNT(*) AS count
         FROM node_tags nt
         JOIN nodes n ON n.id = nt.node_id
         WHERE n.deleted_at IS NULL AND nt.tag LIKE ? ESCAPE '\\'
         GROUP BY nt.tag
         ORDER BY count DESC, nt.tag ASC
         LIMIT ?`,
      )
      .all(`%${escaped}%`, cap);
  }
  return studioDb.db
    .prepare(
      `SELECT nt.tag, COUNT(*) AS count
       FROM node_tags nt
       JOIN nodes n ON n.id = nt.node_id
       WHERE n.deleted_at IS NULL
       GROUP BY nt.tag
       ORDER BY count DESC, nt.tag ASC
       LIMIT ?`,
    )
    .all(cap);
}

/** Returns sorted normalized tags for a single node. */
export function getNodeTags(studioDb, nodeId) {
  return studioDb.db
    .prepare('SELECT tag FROM node_tags WHERE node_id = ? ORDER BY tag ASC')
    .all(nodeId)
    .map((r) => r.tag);
}

function syncNodeTagsJson(db, existing, tags, ctx) {
  const props = safeJson(existing.properties_json);
  const nextProps = canonicalJson({ ...props, tags });
  const next = {
    ...existing,
    properties_json: nextProps,
    updated_at: ctx.now,
    updated_by_kind: ctx.actorKind,
    rev: existing.rev + 1,
  };
  const diffs = computeFieldDiffs(existing, next, ['properties_json']);
  if (diffs.length === 0) return existing;
  db.prepare(
    'UPDATE nodes SET properties_json = ?, updated_at = ?, updated_by_kind = ?, rev = rev + 1 WHERE id = ? AND deleted_at IS NULL',
  ).run(nextProps, ctx.now, ctx.actorKind, existing.id);
  logRevision(db, {
    txId: ctx.txId,
    entryKind: 'diff',
    recordRev: next.rev,
    tableName: 'nodes',
    recordId: existing.id,
    op: 'update',
    diff: diffs,
    recordedAt: ctx.now,
    source: ctx.source,
    actorKind: ctx.actorKind,
    actorId: ctx.actorId,
  });
  return db.prepare('SELECT * FROM nodes WHERE id = ?').get(existing.id);
}

/** The tags in a note's properties. One that can't be read as a tag, from an older app, is kept as it is. */
function tagsInProperties(node) {
  const tags = new Set();
  const unread = [];
  const stored = safeJson(node.properties_json).tags;
  for (const raw of Array.isArray(stored) ? stored : []) {
    try {
      tags.add(normalizeTag(raw));
    } catch {
      unread.push(raw);
    }
  }
  return { tags, unread };
}

/** Writes a note's tags to both places that hold them. Either can have some that the other lacks. */
function writeTags(db, existing, change, ctx) {
  const { tags: all, unread } = tagsInProperties(existing);
  for (const r of db.prepare('SELECT tag FROM node_tags WHERE node_id = ?').all(existing.id)) all.add(r.tag);
  change(all);
  const tags = [...all].sort();
  const add = db.prepare('INSERT OR IGNORE INTO node_tags (node_id, tag, created_at) VALUES (?, ?, ?)');
  for (const tag of tags) add.run(existing.id, tag, ctx.now);
  return { node: syncNodeTagsJson(db, existing, [...tags, ...unread], ctx), tags };
}

/** Attaches one or more normalized tags to any non-deleted node and syncs properties_json.tags. */
export function attachNodeTags(studioDb, nodeId, rawTags, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const list = Array.isArray(rawTags) ? rawTags : [rawTags];
  if (list.length === 0) throw new Refusal('schema', 'At least one tag is required.');
  const normalized = [...new Set(list.map((t) => normalizeTag(t)))];
  return studioDb.writeImmediate((db) => {
    const existing = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(nodeId);
    if (!existing) throw new Refusal('not_found', `Node not found: ${nodeId}`);
    return writeTags(db, existing, (tags) => normalized.forEach((tag) => tags.add(tag)), ctx);
  }).result;
}

/** Removes a normalized tag from a node and syncs properties_json.tags. */
export function removeNodeTag(studioDb, nodeId, rawTag, rawCtx = {}) {
  const ctx = normCtx(rawCtx);
  const tag = normalizeTag(rawTag);
  return studioDb.writeImmediate((db) => {
    const existing = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(nodeId);
    if (!existing) throw new Refusal('not_found', `Node not found: ${nodeId}`);
    const info = db.prepare('DELETE FROM node_tags WHERE node_id = ? AND tag = ?').run(nodeId, tag);
    if (info.changes === 0 && !Array.isArray(safeJson(existing.properties_json).tags)) {
      return { node: existing, tags: getNodeTags(studioDb, nodeId) };
    }
    return writeTags(db, existing, (tags) => tags.delete(tag), ctx);
  }).result;
}

/** Batched tag loader for a slice of nodes (avoids full node_tags table scan). */
export function collectNodeTagMap(studioDb, nodes) {
  const map = new Map();
  if (!nodes || nodes.length === 0) return map;
  const ids = [];
  for (const n of nodes) {
    ids.push(n.id);
    const props = safeJson(n.properties_json);
    const set = new Set();
    if (Array.isArray(props.tags)) {
      for (const t of props.tags) {
        try {
          set.add(normalizeTag(t));
        } catch {
          // Ignore malformed legacy tag entries.
        }
      }
    }
    map.set(n.id, set);
  }
  for (let i = 0; i < ids.length; i += 400) {
    const batch = ids.slice(i, i + 400);
    const ph = batch.map(() => '?').join(',');
    const rows = studioDb.db.prepare(`SELECT node_id, tag FROM node_tags WHERE node_id IN (${ph})`).all(...batch);
    for (const r of rows) {
      if (map.has(r.node_id)) map.get(r.node_id).add(r.tag);
    }
  }
  return map;
}

function expandFocusFrontier(studioDb, directIds, hopByNodeId, hopLimit) {
  let frontier = directIds;
  for (let d = 0; d < hopLimit && frontier.length > 0; d += 1) {
    const nextFrontier = [];
    for (let i = 0; i < frontier.length; i += 200) {
      const batch = frontier.slice(i, i + 200);
      const ph = batch.map(() => '?').join(',');
      const edgeRows = studioDb.db
        .prepare(
          `SELECT from_id, to_id FROM edges WHERE deleted_at IS NULL AND (from_id IN (${ph}) OR to_id IN (${ph}))`,
        )
        .all(...batch, ...batch);
      for (const e of edgeRows) {
        for (const nxt of [e.from_id, e.to_id]) {
          if (hopByNodeId[nxt] === undefined) {
            hopByNodeId[nxt] = d + 1;
            nextFrontier.push(nxt);
          }
        }
      }
      const placeRows = studioDb.db
        .prepare(
          `SELECT parent_id, child_id FROM placements WHERE deleted_at IS NULL AND (parent_id IN (${ph}) OR child_id IN (${ph}))`,
        )
        .all(...batch, ...batch);
      for (const p of placeRows) {
        for (const nxt of [p.parent_id, p.child_id]) {
          if (hopByNodeId[nxt] === undefined) {
            hopByNodeId[nxt] = d + 1;
            nextFrontier.push(nxt);
          }
        }
      }
    }
    frontier = nextFrontier;
  }
}

/**
 * Evaluates a Focus Filter (#3117) with exact-match criteria (topic, context_id, kind, tags)
 * and configurable 0-3 hop related-matter expansion via batched IN(...) frontier BFS.
 */
export function evaluateFocusFilterDb(
  studioDb,
  { topic = null, context_id = null, kind = null, tags = [], hops = 0, limit = 1000 } = {},
) {
  const hopLimit = Number(hops ?? 0);
  if (!Number.isInteger(hopLimit) || hopLimit < 0 || hopLimit > 3) {
    throw new Refusal('schema', 'Focus Filter hops must be an integer between 0 and 3.');
  }
  const normTags = (Array.isArray(tags) ? tags : []).filter(Boolean).map((t) => normalizeTag(t));
  const cap = Math.min(Math.max(1, Number(limit) || 1000), 2000);
  const rawNodes = studioDb.db
    .prepare(
      "SELECT * FROM nodes WHERE deleted_at IS NULL AND kind != 'altitude_band' ORDER BY updated_at DESC LIMIT ?",
    )
    .all(cap + 1);
  const truncated = rawNodes.length > cap;
  const allNodes = truncated ? rawNodes.slice(0, cap) : rawNodes;

  const criteria = {
    ...(topic ? { topic: String(topic) } : {}),
    ...(context_id ? { context_id: String(context_id) } : {}),
    ...(kind ? { kind: String(kind) } : {}),
    ...(normTags.length > 0 ? { tags: normTags } : {}),
  };
  if (Object.keys(criteria).length === 0) {
    const hopByNodeId = Object.fromEntries(allNodes.map((n) => [n.id, 0]));
    return {
      active: false,
      criteria,
      hops: 0,
      truncated,
      totalCount: allNodes.length,
      directCount: allNodes.length,
      visibleCount: allNodes.length,
      directIds: allNodes.map((n) => n.id),
      hopByNodeId,
      nodes: allNodes.map((n) => ({ ...n, _focus_hop: 0 })),
    };
  }

  const tagMap = collectNodeTagMap(studioDb, allNodes);
  const directIds = [];
  const hopByNodeId = {};
  for (const n of allNodes) {
    if (criteria.topic && n.topic !== criteria.topic) continue;
    if (criteria.context_id && n.context_id !== criteria.context_id) continue;
    if (criteria.kind && n.kind !== criteria.kind) continue;
    if (normTags.length > 0 && !normTags.every((t) => (tagMap.get(n.id) || new Set()).has(t))) continue;
    directIds.push(n.id);
    hopByNodeId[n.id] = 0;
  }

  if (hopLimit > 0 && directIds.length > 0) expandFocusFrontier(studioDb, directIds, hopByNodeId, hopLimit);

  const visibleNodes = allNodes
    .filter((n) => hopByNodeId[n.id] !== undefined)
    .map((n) => ({ ...n, _focus_hop: hopByNodeId[n.id] }));
  return {
    active: true,
    criteria,
    hops: hopLimit,
    truncated,
    totalCount: allNodes.length,
    directCount: directIds.length,
    visibleCount: visibleNodes.length,
    directIds,
    hopByNodeId,
    nodes: visibleNodes,
  };
}
