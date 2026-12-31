// Stage 3 Research Groupings / Working Sets (#3119) with batched IN(...) queries (#3213).
// Non-destructive grouping membership via kind='grouping' containers + placements (integrates with paused_linked).

import { toldOf } from './letting-go.mjs';
import { Refusal, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

export function normalizeStringList(raw) {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : String(raw).split(',');
  return [...new Set(arr.map((s) => String(s || '').trim()).filter(Boolean))];
}

function fetchNodesByIds(studioDb, ids) {
  const map = new Map();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 400) {
    const batch = unique.slice(i, i + 400);
    const ph = batch.map(() => '?').join(',');
    const rows = studioDb.db.prepare(`SELECT * FROM nodes WHERE id IN (${ph}) AND deleted_at IS NULL`).all(...batch);
    for (const row of rows) map.set(row.id, row);
  }
  return map;
}

export function getActiveGrouping(studioDb, groupingId) {
  const grp = studioDb.db
    .prepare("SELECT * FROM nodes WHERE id = ? AND kind = 'grouping' AND deleted_at IS NULL")
    .get(groupingId);
  if (!grp) throw new Refusal('not_found', `Research grouping not found: ${groupingId}`);
  return grp;
}

function listMemberIds(studioDb, groupingId) {
  const sql =
    'SELECT id, child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC';
  const rows = studioDb.db.prepare(sql).all(groupingId);
  return toldOf(studioDb.db, rows, ['child_id']).map((r) => r.child_id);
}

/** Lists all active Research Groupings with batched placement member lookups (zero N+1). */
export function listResearchGroupings(studioDb, { persistence = null, limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 500);
  const sql = `SELECT * FROM nodes WHERE kind = 'grouping' ${persistence ? 'AND persistence = ?' : ''} AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?`;
  const rows = studioDb.db.prepare(sql).all(...(persistence ? [persistence, cap] : [cap]));
  const memberMap = new Map(rows.map((g) => [g.id, []]));
  const groupIds = rows.map((g) => g.id);
  for (let i = 0; i < groupIds.length; i += 400) {
    const batch = groupIds.slice(i, i + 400);
    const ph = batch.map(() => '?').join(',');
    const pRows = studioDb.db
      .prepare(
        `SELECT parent_id, child_id FROM placements WHERE parent_id IN (${ph}) AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC`,
      )
      .all(...batch);
    for (const p of pRows) {
      if (memberMap.has(p.parent_id)) memberMap.get(p.parent_id).push(p.child_id);
    }
  }
  return rows.map((g) => {
    const ids = memberMap.get(g.id) || [];
    return { ...g, member_ids: ids, member_count: ids.length };
  });
}

/** Creates an ad-hoc (ephemeral) or saved Research Grouping and non-destructively bundles initial member_ids. */
export function createResearchGrouping(studioDb, repo, input = {}, rawCtx = {}) {
  const title = String(input.title || input.name || '').trim();
  if (!title) throw new Refusal('schema', 'Research grouping title is required.');
  const persistence = input.persistence === 'saved' ? 'saved' : 'ephemeral';
  const memberIds = normalizeStringList(input.member_ids);
  for (const mid of memberIds) {
    if (!isSafeId(mid)) throw new Refusal('schema', `Invalid member node id: ${mid}`);
  }
  const existingMap = fetchNodesByIds(studioDb, memberIds);
  for (const mid of memberIds) {
    if (!existingMap.has(mid)) throw new Refusal('not_found', `Grouping member node not found: ${mid}`);
  }

  const grouping = repo.createNode(
    {
      id: input.id,
      role: 'container',
      kind: 'grouping',
      title,
      topic: input.topic || 'default',
      context_id: input.context_id ?? null,
      persistence,
      bin_state: 'open',
      default_layout: input.default_layout || 'grid',
      content_json: { description: String(input.description || '') },
      properties_json: {
        grouping_mode: persistence === 'saved' ? 'saved_set' : 'ad_hoc',
        ...(Array.isArray(input.tags) ? { tags: input.tags } : {}),
      },
    },
    rawCtx,
  );

  const placements = memberIds.map((child_id, i) =>
    repo.createPlacement({ parent_id: grouping.id, child_id, order_idx: i }, rawCtx),
  );
  return { grouping: { ...grouping, member_ids: memberIds, member_count: memberIds.length }, placements };
}

/** Adds one or more member nodes to a Research Grouping non-destructively (never moves existing placements). */
export function addGroupingMembers(studioDb, repo, groupingId, rawMemberIds, rawCtx = {}) {
  getActiveGrouping(studioDb, groupingId);
  const memberIds = normalizeStringList(rawMemberIds);
  if (memberIds.length === 0) throw new Refusal('schema', 'At least one member_id is required.');
  for (const mid of memberIds) {
    if (mid === groupingId) throw new Refusal('schema', 'A grouping cannot include itself.');
  }
  const existingMap = fetchNodesByIds(studioDb, memberIds);
  for (const mid of memberIds) {
    if (!existingMap.has(mid)) throw new Refusal('not_found', `Member node not found: ${mid}`);
  }

  const everyRow = studioDb.db
    .prepare('SELECT id, child_id, order_idx FROM placements WHERE parent_id = ? AND deleted_at IS NULL')
    .all(groupingId);
  const existingRows = toldOf(studioDb.db, everyRow, ['child_id']);
  const existingSet = new Set(existingRows.map((r) => r.child_id));
  let nextOrder = existingRows.reduce((m, r) => Math.max(m, Number(r.order_idx ?? -1)), -1) + 1;

  const added = [];
  for (const mid of memberIds) {
    if (existingSet.has(mid)) continue;
    added.push(repo.createPlacement({ parent_id: groupingId, child_id: mid, order_idx: nextOrder++ }, rawCtx));
    existingSet.add(mid);
  }
  return { grouping_id: groupingId, added, member_ids: [...existingSet], member_count: existingSet.size };
}

/** Removes a member placement from a Research Grouping without deleting or moving the underlying node. */
export function removeGroupingMember(studioDb, softDeletePlacementFn, groupingId, memberId, rawCtx = {}) {
  const rows = studioDb.db
    .prepare('SELECT id FROM placements WHERE parent_id = ? AND child_id = ? AND deleted_at IS NULL')
    .all(groupingId, memberId);
  const [row] = toldOf(studioDb.db, rows, []);
  if (!row) throw new Refusal('not_found', `Member ${memberId} is not in grouping ${groupingId}.`);
  softDeletePlacementFn(studioDb, row.id, rawCtx);
  const memberIds = listMemberIds(studioDb, groupingId);
  return {
    grouping_id: groupingId,
    removed_member_id: memberId,
    member_ids: memberIds,
    member_count: memberIds.length,
  };
}

/** Promotes an ad-hoc grouping to a saved named grouping (activates Medium-ref paused_linked protection). */
export function saveResearchGrouping(studioDb, repo, groupingId, opts = {}, rawCtx = {}) {
  assertActorAllowed(rawCtx.actorKind || 'human', { privileged: true });
  const grp = getActiveGrouping(studioDb, groupingId);
  const { title = null, expectedRev = null } = opts;
  const rev = expectedRev !== null && expectedRev !== undefined ? Number(expectedRev) : grp.rev;
  const props = { ...safeJson(grp.properties_json), grouping_mode: 'saved_set' };
  const patch = { persistence: 'saved', bin_state: 'open', closed_at: null, expires_at: null, properties_json: props };
  if (title) patch.title = String(title).trim();
  return repo.updateNode(groupingId, rev, patch, rawCtx);
}

/** Opens a Research Grouping with batched member, scoped edge, and annotation lookups (zero N+1 / full scans). */
export function getResearchGroupingDetail(studioDb, groupingId) {
  const grp = getActiveGrouping(studioDb, groupingId);
  const placements = studioDb.db
    .prepare('SELECT * FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx ASC, id ASC')
    .all(groupingId);
  const memberIds = placements.map((p) => p.child_id);
  const memberSet = new Set(memberIds);
  const memberMap = fetchNodesByIds(studioDb, memberIds);
  const members = memberIds.map((id) => memberMap.get(id)).filter(Boolean);

  const scopeIds = [groupingId, ...memberIds];
  const edgeMap = new Map();
  for (let i = 0; i < scopeIds.length; i += 200) {
    const batch = scopeIds.slice(i, i + 200);
    const ph = batch.map(() => '?').join(',');
    const rows = studioDb.db
      .prepare(`SELECT * FROM edges WHERE deleted_at IS NULL AND (from_id IN (${ph}) OR to_id IN (${ph}))`)
      .all(...batch, ...batch);
    for (const e of rows) edgeMap.set(e.id, e);
  }
  const scopedEdges = [...edgeMap.values()].filter(
    (e) =>
      (memberSet.has(e.from_id) && memberSet.has(e.to_id)) ||
      (e.kind === 'annotates' && (e.to_id === groupingId || memberSet.has(e.to_id))),
  );
  const annIds = [
    ...new Set(scopedEdges.filter((e) => e.kind === 'annotates' && e.to_id === groupingId).map((e) => e.from_id)),
  ];
  const annMap = fetchNodesByIds(studioDb, annIds);
  const grouping = { ...grp, member_ids: memberIds, member_count: memberIds.length };
  return {
    grouping,
    placements,
    members,
    edges: scopedEdges,
    annotations: annIds.map((id) => annMap.get(id)).filter(Boolean),
  };
}

/** Creates an annotation note/comment scoped to a Research Grouping (or a specific member inside it). */
export function annotateResearchGrouping(studioDb, repo, groupingId, input = {}, rawCtx = {}) {
  const grp = getActiveGrouping(studioDb, groupingId);
  const text = String(input.text || input.note || '').trim();
  if (!text) throw new Refusal('schema', 'Annotation text is required.');
  const targetId = String(input.target_node_id || '').trim() || groupingId;
  if (
    targetId !== groupingId &&
    !studioDb.db.prepare('SELECT id FROM nodes WHERE id = ? AND deleted_at IS NULL').get(targetId)
  ) {
    throw new Refusal('not_found', `Target node not found: ${targetId}`);
  }
  const anchorSpace = targetId === groupingId ? 'container' : 'element';
  const note = repo.createNode(
    {
      role: 'element',
      kind: input.kind === 'comment' ? 'comment' : 'note',
      title: String(input.title || text.slice(0, 64)),
      topic: grp.topic || 'default',
      context_id: grp.context_id ?? null,
      content_json: { text, note: text },
      properties_json: { scoped_grouping_id: groupingId },
    },
    rawCtx,
  );
  const edge = repo.createEdge(
    {
      from_id: note.id,
      to_id: targetId,
      kind: 'annotates',
      anchor_space: anchorSpace,
      properties_json: { grouping_id: groupingId },
    },
    rawCtx,
  );
  return { annotation: note, edge };
}
