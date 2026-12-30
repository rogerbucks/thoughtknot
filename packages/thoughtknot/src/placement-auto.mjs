// Automatic topic-container placement upsert and idempotent backfill helpers (#3262).
// Preserves Content != Placement != Layout and never mutates canonical item content.

import crypto from 'node:crypto';
import { Refusal, isSafeId } from './schema.mjs';
import { resolveVaultNodeId } from './sqlite-vault-links.mjs';

const DEFAULT_TOPIC = 'workspace-main';
const CONTAINER_COLLECTIONS = ['topics', 'pages', 'containers', 'sections', 'missions'];

/** Whether a place with this id was taken away. Its id is not used again, so nothing the user removed returns. */
export function wasPlaceRemoved(store, zone, id) {
  const db = getSqliteDb(store, zone);
  if (!db) return false;
  const row = db.prepare(
    "SELECT 1 FROM placements WHERE (id = ? OR json_extract(properties_json,'$._legacy_id') = ?) AND deleted_at IS NOT NULL",
  );
  return Boolean(row.get(id, id));
}

/** Whether an item was in a note and has been taken out, or moved into a group there. */
function wasTakenOut(db, parentId, childId) {
  const row = db?.prepare('SELECT 1 FROM placements WHERE parent_id = ? AND child_id = ? AND deleted_at IS NOT NULL');
  return Boolean(row?.get(parentId, childId));
}

function getSqliteDb(store, zone) {
  if (!store?.isSqliteBacked || !store?.coordinator) return null;
  const handle = zone === 'private' ? store.coordinator.privateDb : store.coordinator.researchDb;
  return handle?.isOpen?.() ? handle.db : null;
}

/** Deterministic, safe placement id for auto-placed (parent, child) pairs. */
export function autoPlacementId(parentKey, childKey) {
  const raw = `auto-plc-${parentKey}-${childKey}`;
  if (isSafeId(raw)) return raw;
  const digest = crypto.createHash('sha256').update(`${parentKey}:${childKey}`).digest('hex').slice(0, 24);
  return `auto-plc-${digest}`;
}

/** Makes the topic an item names, if there is none. One that the user deleted stays deleted (#3359). */
function ensureTopicContainer(store, zone, topicId, ensureStarterTopicFn = null) {
  if (typeof ensureStarterTopicFn === 'function') return ensureStarterTopicFn(topicId);
  const existing = store.get(zone, 'topics', topicId);
  if (existing) return existing;
  const rec = {
    id: topicId,
    name: topicId === DEFAULT_TOPIC ? 'General' : topicId,
    role: 'container',
    default_layout: 'spatial',
    rev: 1,
  };
  store.save({ zone, collection: 'topics', id: topicId, record: rec, source: 'starter_topic' });
  return rec;
}

/** Pre-validates an explicit placement parent_id before saving an item so invalid writes fail cleanly. */
export function assertValidTargetParent(store, { zone = 'research', parentId, childId }) {
  if (!parentId) return;
  const rawParent = String(parentId);
  const rawChild = String(childId || '');
  if (rawParent === rawChild || rawParent === `items/${rawChild}`) {
    throw new Refusal('schema', `Self-placement is not allowed (parent_id and child_id are both "${rawParent}").`);
  }
  const db = getSqliteDb(store, zone);
  if (db) {
    const resolvedParent = resolveVaultNodeId(db, rawParent);
    if (!resolvedParent) throw new Refusal('not_found', `Referenced node not found (parent_id): ${rawParent}`);
    const row = db.prepare('SELECT id, role FROM nodes WHERE id = ? AND deleted_at IS NULL').get(resolvedParent);
    if (!row) throw new Refusal('not_found', `Referenced node not found (parent_id): ${rawParent}`);
    if (row.role !== 'container') {
      throw new Refusal(
        'schema',
        `Placement parent_id must be a container (role="container"), got role="${row.role}" for ${resolvedParent}. Use promoteNodeToContainer() for note/items elements.`,
      );
    }
    return;
  }
  const isKnownContainer = CONTAINER_COLLECTIONS.some((col) => Boolean(store.get(zone, col, rawParent)));
  if (!isKnownContainer) {
    const itemHit = store.get(zone, 'items', rawParent);
    if (itemHit) {
      throw new Refusal(
        'schema',
        `Placement parent_id must be a container (role="container"), got item "${rawParent}".`,
      );
    }
  }
}

function parentCandidates(rawParent, topicId, resolvedParentId) {
  const out = new Set();
  if (resolvedParentId) out.add(resolvedParentId);
  if (rawParent) out.add(rawParent);
  if (topicId && !rawParent) {
    out.add(topicId);
    out.add(`topics/${topicId}`);
  }
  return out;
}

function placementMatchesParent(plc, candidates) {
  if (!plc) return false;
  return candidates.has(plc.parent_id) || candidates.has(plc.page);
}

function placementMatchesChild(plc, itemId, resolvedChildId) {
  if (!plc) return false;
  if (resolvedChildId && plc.child_id === resolvedChildId) return true;
  return plc.child_id === itemId || plc.child_id === `items/${itemId}` || plc.el?.id === itemId;
}

function nextOrderIdx(placements, candidates) {
  let maxOrder = -1;
  for (const p of placements) {
    if (!placementMatchesParent(p, candidates)) continue;
    const ord = Number(p.order_idx ?? p.at ?? -1);
    if (Number.isFinite(ord) && ord > maxOrder) maxOrder = ord;
  }
  return maxOrder + 1;
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Automatically creates or updates a real placement inside the target container (explicit parentId or topic container).
 * Preserves existing layout fields when updating and never mutates the child item's content.
 */
export function upsertAutoItemPlacement(
  store,
  {
    zone = 'research',
    itemId,
    topic = null,
    parentId = null,
    x = null,
    y = null,
    orderIdx = null,
    source = 'ai',
    ensureStarterTopic = null,
  } = {},
) {
  if (!store || !itemId) return null;
  const cleanTopic = topic ? String(topic) : null;
  const cleanParent = parentId ? String(parentId) : null;
  if (!cleanParent && !cleanTopic) return null;

  const db = getSqliteDb(store, zone);
  if (!cleanParent && cleanTopic) ensureTopicContainer(store, zone, cleanTopic, ensureStarterTopic);

  const parentKey = cleanParent || cleanTopic;
  const rawParent = cleanParent || (db ? `topics/${cleanTopic}` : cleanTopic);
  const rawChild = db ? `items/${itemId}` : String(itemId);
  const resolvedParentId = db ? resolveVaultNodeId(db, rawParent) : null;
  const resolvedChildId = db ? resolveVaultNodeId(db, rawChild) : null;
  // The topic was deleted, so there is no note to put the item in.
  if (db && !cleanParent && !resolvedParentId) return null;
  if (db && resolvedParentId) {
    const parentRow = db.prepare('SELECT role FROM nodes WHERE id = ? AND deleted_at IS NULL').get(resolvedParentId);
    if (!parentRow || parentRow.role !== 'container') return null;
  }

  const allPlacements = store.list(zone, 'placements');
  const pSet = parentCandidates(cleanParent, cleanParent ? null : cleanTopic, resolvedParentId);
  const existing = allPlacements.find(
    (p) => placementMatchesParent(p, pSet) && placementMatchesChild(p, String(itemId), resolvedChildId),
  );

  const hasX = isFiniteNum(x);
  const hasY = isFiniteNum(y);
  const hasOrder = isFiniteNum(orderIdx);
  if (existing) {
    const nextX = hasX ? x : existing.x;
    const nextY = hasY ? y : existing.y;
    const nextOrder = hasOrder ? orderIdx : existing.order_idx;
    if (nextX === existing.x && nextY === existing.y && nextOrder === existing.order_idx) return existing;
    const updated = {
      ...existing,
      parent_id: existing.parent_id || rawParent,
      child_id: existing.child_id || rawChild,
      ...(nextX !== undefined ? { x: nextX } : {}),
      ...(nextY !== undefined ? { y: nextY } : {}),
      ...(nextOrder !== undefined ? { order_idx: nextOrder } : {}),
      rev: (typeof existing.rev === 'number' ? existing.rev : 1) + 1,
    };
    return store.save({ zone, collection: 'placements', id: existing.id, record: updated, source }).record;
  }

  const usualId = autoPlacementId(parentKey, String(itemId));
  const removed = wasPlaceRemoved(store, zone, usualId);
  // Saving an item again does not put it back in its topic once it was taken out. Naming a note to put it in does.
  if (!cleanParent && (removed || wasTakenOut(db, resolvedParentId, resolvedChildId))) return null;
  const plcId = removed ? autoPlacementId(parentKey, crypto.randomUUID()) : usualId;
  const record = {
    id: plcId,
    parent_id: rawParent,
    child_id: rawChild,
    topic: cleanTopic || DEFAULT_TOPIC,
    order_idx: hasOrder ? orderIdx : nextOrderIdx(allPlacements, pSet),
    ...(hasX ? { x } : {}),
    ...(hasY ? { y } : {}),
    rev: 1,
  };
  return store.save({ zone, collection: 'placements', id: plcId, record, source }).record;
}

function collectPlacedItemKeys(db, placements) {
  const groupingIds = new Set();
  if (db) {
    for (const row of db.prepare("SELECT id FROM nodes WHERE kind = 'grouping' AND deleted_at IS NULL").all()) {
      groupingIds.add(row.id);
    }
  }
  const placed = new Set();
  for (const p of placements) {
    if (p.parent_id && groupingIds.has(p.parent_id)) continue;
    if (p.child_id) {
      placed.add(p.child_id);
      if (p.child_id.startsWith('items/')) placed.add(p.child_id.slice(6));
    }
    if (p.el?.id) placed.add(String(p.el.id));
  }
  return placed;
}

/**
 * Idempotently materializes real topic-container placements for unplaced items
 * without overwriting explicit placements or modifying canonical item content.
 */
export function backfillTopicPlacements(store, { zone = 'research', source = 'system', dryRun = false } = {}) {
  const db = getSqliteDb(store, zone);
  const items = store
    .list(zone, 'items')
    .slice()
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const placements = store.list(zone, 'placements');
  const placedKeys = collectPlacedItemKeys(db, placements);
  const nextOrderByTopic = new Map();
  const topicsEnsured = [];
  const createdPlacements = [];
  const skipped = [];

  for (const item of items) {
    const itemId = String(item.id);
    const resolvedChild = db ? resolveVaultNodeId(db, `items/${itemId}`) : null;
    if (placedKeys.has(itemId) || (resolvedChild && placedKeys.has(resolvedChild))) continue;

    const topicId = String(item.topic || DEFAULT_TOPIC);
    if (!dryRun && !store.get(zone, 'topics', topicId)) {
      ensureTopicContainer(store, zone, topicId, source);
      topicsEnsured.push(topicId);
    }
    const rawParent = db ? `topics/${topicId}` : topicId;
    const resolvedParent = db ? resolveVaultNodeId(db, rawParent) : null;
    if (db && resolvedParent) {
      const parentRow = db.prepare('SELECT role FROM nodes WHERE id = ? AND deleted_at IS NULL').get(resolvedParent);
      if (parentRow && parentRow.role !== 'container') {
        skipped.push({ itemId, topic: topicId, reason: `topic_role_${parentRow.role}` });
        continue;
      }
    }

    if (!nextOrderByTopic.has(topicId)) {
      const pSet = parentCandidates(null, topicId, resolvedParent);
      nextOrderByTopic.set(topicId, nextOrderIdx(placements, pSet));
    }
    const orderIdx = nextOrderByTopic.get(topicId);
    nextOrderByTopic.set(topicId, orderIdx + 1);

    const plcId = autoPlacementId(topicId, itemId);
    const record = {
      id: plcId,
      parent_id: rawParent,
      child_id: db ? `items/${itemId}` : itemId,
      topic: topicId,
      order_idx: orderIdx,
      ...(isFiniteNum(item.x) ? { x: item.x } : {}),
      ...(isFiniteNum(item.y) ? { y: item.y } : {}),
      rev: 1,
    };
    if (wasPlaceRemoved(store, zone, plcId)) {
      skipped.push({ itemId, topic: topicId, reason: 'taken_out' });
      continue;
    }
    if (!dryRun) store.save({ zone, collection: 'placements', id: plcId, record, source });
    createdPlacements.push(record);
    placedKeys.add(itemId);
    if (resolvedChild) placedKeys.add(resolvedChild);
  }

  return { created: createdPlacements.length, skipped, topicsEnsured, placements: createdPlacements };
}
