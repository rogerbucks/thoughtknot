// Direct Core-table writers for legacy `relations` -> `edges` and `placements` -> `placements` (#3213).

import { checkLinkKind, isOwnKind } from './link-kinds.mjs';
import crypto from 'node:crypto';
import { assertValidPlacement, assertWithinReach } from './core-constraints.mjs';
import { canonicalJson, computeFieldDiffs, nowUtcZ } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { isMarkedPrivate } from './marked-private.mjs';
import { Refusal, TRUST_LABELS, isPlainObject } from './schema.mjs';

function safeJson(raw, fb = {}) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fb;
  }
}

/** What the user does by hand. Only these bring back something the user deleted, when it is saved again (#3359). */
const BY_USER = new Set([
  'page',
  'host',
  'mcp_app',
  'restore',
  'sync',
  'intake',
  'http_reference_capture',
  'http_reference_cite',
  'http_watcher_config',
  'list_save',
  'working_autorule_config',
]);

/** Jobs that run by themselves, and may meet something the user deleted. They leave it in the bin and carry on. */
const BY_ITSELF = new Set([
  'starter_topic',
  'system',
  'fastmail_intake',
  'watcher_artefact',
  'watcher_capture',
  'watcher_run',
]);

export const runsByItself = (source) => BY_ITSELF.has(source);

/** Whether a save may bring back a deleted record. Anything else is refused, without saying that it was deleted. */
export function mayRevive(source, by = null) {
  if (BY_USER.has(source) && by !== 'ai') return true;
  if (runsByItself(source)) return false;
  throw new Refusal('already_exists', 'That id can not be used. Use another one.');
}

/** What a new place keeps when its item moves up. The app's own id and page number belong to the old place alone. A place that says
 * it is private, on either side of the item that is gone, makes the new one private too. */
export function propertiesToMove(propertiesJson, holderJson = null) {
  const { _legacy_id: _id, _legacy_collection: _collection, page: _page, at: _at, ...kept } = safeJson(propertiesJson);
  return canonicalJson(isMarkedPrivate(holderJson) ? { ...kept, privacy_tier: 'tier1_private' } : kept);
}

/** Finds a link or place by its own id or the one the app uses. One that is showing is always chosen over a deleted one. */
const byEitherId = (table) =>
  `SELECT * FROM ${table} WHERE id = ? OR json_extract(properties_json,'$._legacy_id') = ?
   ORDER BY deleted_at IS NOT NULL LIMIT 1`;

export function resolveVaultNodeId(db, ref) {
  if (!ref || typeof ref !== 'string') return null;
  const direct = db.prepare('SELECT id FROM nodes WHERE id = ? AND deleted_at IS NULL').get(ref);
  if (direct) return direct.id;
  const slash = ref.indexOf('/');
  if (slash > 0) {
    const col = ref.slice(0, slash);
    const legId = ref.slice(slash + 1);
    const byLeg = db
      .prepare(
        `SELECT id FROM nodes
         WHERE (json_extract(properties_json,'$._legacy_collection')=? OR json_extract(properties_json,'$._mission_store')=?)
           AND json_extract(properties_json,'$._legacy_id')=? AND deleted_at IS NULL LIMIT 1`,
      )
      .get(col, col, legId);
    if (byLeg) return byLeg.id;
    const byId = db.prepare('SELECT id FROM nodes WHERE id = ? AND deleted_at IS NULL').get(legId);
    if (byId) return byId.id;
  }
  const anyLeg = db
    .prepare("SELECT id FROM nodes WHERE json_extract(properties_json,'$._legacy_id')=? AND deleted_at IS NULL LIMIT 1")
    .get(ref);
  return anyLeg ? anyLeg.id : null;
}

/** Who a save is logged as. `by` is 'ai' for every save an assistant asked for, whatever its source is called. */
export function actorForWrite({ trustStatus = null, stored = null, source, confirmedByHost = false, by = null }) {
  const canPromote = confirmedByHost || source === 'restore' || source === 'sync' || source === 'host';
  if (trustStatus === 'official' && canPromote) return 'human';
  // An assistant can start a job, but only a rule of the user's makes what it finds "working". A label
  // that was there already says nothing about who is saving now.
  const isByRule = trustStatus === 'working' && stored?.trust_status !== 'working' && source !== 'ai';
  return source === 'ai' || (by === 'ai' && !isByRule) ? 'ai' : 'human';
}

const EDGE_WRITTEN = `from_id to_id kind anchor_space properties_json trust_status verified_at deleted_at`.split(' ');
const PLACEMENT_WRITTEN =
  `parent_id child_id x y w h col order_idx col_span row_span tab_order properties_json deleted_at`.split(' ');

function resolveTrust(checked) {
  const raw = checked.trust_status ?? (TRUST_LABELS.includes(checked.status) ? checked.status : 'not checked');
  const trustStatus = TRUST_LABELS.includes(raw) ? raw : 'not checked';
  const verifiedAt = trustStatus === 'official' ? checked.verifiedAt || nowUtcZ() : null;
  return { trustStatus, verifiedAt, isOfficial: trustStatus === 'official' };
}

/** Routes legacy `relations` writes directly to the Core `edges` table with revision logging. */
export function writeVaultEdge({ studioDb, id, checked, source, confirmedByHost, by }) {
  const rawFrom = String(checked.from || checked.from_id || '');
  const rawTo = String(checked.to || checked.to_id || '');
  // A label can say anything, but only the data tables make links of their own kinds. A backup brings back what it holds.
  const isOwn = ['restore', 'sync'].includes(source);
  const label = !isOwn && isOwnKind(checked.label) ? null : checked.label;
  const kind = String(checked.kind || label || 'relates_to');
  if (!isOwn) checkLinkKind({ kind });
  const anchorSpace = kind === 'annotates' ? String(checked.anchor_space || 'element') : (checked.anchor_space ?? null);
  const { trustStatus, verifiedAt, isOfficial } = resolveTrust(checked);
  const now = nowUtcZ();
  return studioDb.writeImmediate((db) => {
    const fromId = resolveVaultNodeId(db, rawFrom);
    const toId = resolveVaultNodeId(db, rawTo);
    if (!fromId || !toId) {
      throw new Refusal('not_found', `Relation endpoints not found in nodes: ${rawFrom} -> ${rawTo}`);
    }
    const existing = db.prepare(byEitherId('edges')).get(id, id);
    const actorKind = actorForWrite({ trustStatus, stored: existing, source, confirmedByHost, by });
    if (existing && !isOwn) checkLinkKind(existing);
    if (existing?.deleted_at && !mayRevive(source, by)) return null;
    const prevProps = existing ? safeJson(existing.properties_json) : {};
    const propsObj = {
      ...(isPlainObject(checked.properties) ? checked.properties : prevProps),
      _legacy_collection: 'relations',
      _legacy_id: id,
      ...(checked.topic !== undefined ? { topic: checked.topic } : {}),
      ...(checked.label !== undefined ? { label: checked.label } : {}),
      ...(checked.why !== undefined ? { why: checked.why } : {}),
      ...(checked.routing_mode !== undefined ? { routing_mode: checked.routing_mode } : {}),
      ...(checked.span_id !== undefined ? { span_id: checked.span_id } : {}),
      ...(checked.quote !== undefined ? { quote: checked.quote } : {}),
      ...(rawFrom !== fromId ? { from_ref: rawFrom } : {}),
      ...(rawTo !== toId ? { to_ref: rawTo } : {}),
    };
    const propsJson = canonicalJson(propsObj);
    if (existing) {
      db.prepare(
        `UPDATE edges SET from_id=?, to_id=?, kind=?, anchor_space=?, properties_json=?,
         trust_status=?, verified_at=?, deleted_at=NULL, rev=rev+1 WHERE id=?`,
      ).run(fromId, toId, kind, anchorSpace, propsJson, trustStatus, verifiedAt, existing.id);
      const updated = db.prepare('SELECT * FROM edges WHERE id = ?').get(existing.id);
      logRevision(db, {
        txId: crypto.randomUUID(),
        entryKind: 'diff',
        recordRev: updated.rev,
        tableName: 'edges',
        recordId: existing.id,
        op: 'update',
        diff: computeFieldDiffs(existing, updated, EDGE_WRITTEN),
        pinnedReason: isOfficial ? 'official' : null,
        recordedAt: now,
        source,
        actorKind,
        actorId: actorKind,
        trustStatus,
        verifiedAt,
      });
      return updated;
    }
    db.prepare(
      `INSERT INTO edges (id, from_id, to_id, kind, direction_mode, anchor_space, properties_json,
       trust_status, verified_at, created_by_kind, rev, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).run(
      id,
      fromId,
      toId,
      kind,
      checked.direction_mode || 'directed',
      anchorSpace,
      propsJson,
      trustStatus,
      verifiedAt,
      actorKind,
      now,
    );
    const created = db.prepare('SELECT * FROM edges WHERE id = ?').get(id);
    logRevision(db, {
      txId: crypto.randomUUID(),
      entryKind: 'snapshot',
      recordRev: 1,
      tableName: 'edges',
      recordId: id,
      op: 'insert',
      diff: created,
      pinnedReason: isOfficial ? 'official' : null,
      recordedAt: now,
      source,
      actorKind,
      actorId: actorKind,
      trustStatus,
      verifiedAt,
    });
    return created;
  }).result;
}

function upsertPlacementRow(
  db,
  { existing, id, parentId, childId, checked, orderIdx, propsJson, actorKind, now, source },
) {
  const w = checked.w > 0 ? checked.w : null;
  const h = checked.h > 0 ? checked.h : null;
  const colSpan = Math.max(1, Number(checked.col_span) || 1);
  const rowSpan = Math.max(1, Number(checked.row_span) || 1);
  if (existing) {
    db.prepare(
      `UPDATE placements SET parent_id=?, child_id=?, x=?, y=?, w=?, h=?, col=?, order_idx=?,
       col_span=?, row_span=?, tab_order=?, properties_json=?, deleted_at=NULL, rev=rev+1 WHERE id=?`,
    ).run(
      parentId,
      childId,
      checked.x ?? null,
      checked.y ?? null,
      w,
      h,
      checked.col ?? null,
      orderIdx,
      colSpan,
      rowSpan,
      checked.tab_order ?? null,
      propsJson,
      existing.id,
    );
    const updated = db.prepare('SELECT * FROM placements WHERE id = ?').get(existing.id);
    assertWithinReach(actorKind, updated, existing);
    logRevision(db, {
      txId: crypto.randomUUID(),
      entryKind: 'diff',
      recordRev: updated.rev,
      tableName: 'placements',
      recordId: existing.id,
      op: 'update',
      diff: computeFieldDiffs(existing, updated, PLACEMENT_WRITTEN),
      recordedAt: now,
      source,
      actorKind,
      actorId: actorKind,
    });
    return updated;
  }
  db.prepare(
    `INSERT INTO placements (id, parent_id, child_id, x, y, w, h, col, order_idx, col_span,
     row_span, tab_order, properties_json, created_by_kind, rev)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
  ).run(
    id,
    parentId,
    childId,
    checked.x ?? null,
    checked.y ?? null,
    w,
    h,
    checked.col ?? null,
    orderIdx,
    colSpan,
    rowSpan,
    checked.tab_order ?? null,
    propsJson,
    actorKind,
  );
  const created = db.prepare('SELECT * FROM placements WHERE id = ?').get(id);
  assertWithinReach(actorKind, created);
  logRevision(db, {
    txId: crypto.randomUUID(),
    entryKind: 'snapshot',
    recordRev: 1,
    tableName: 'placements',
    recordId: id,
    op: 'insert',
    diff: created,
    recordedAt: now,
    source,
    actorKind,
    actorId: actorKind,
  });
  return created;
}

/** Routes legacy `placements` writes directly to the Core `placements` table with revision logging. */
export function writeVaultPlacement({ studioDb, id, checked, source, by }) {
  const rawParent = String(checked.parent_id || checked.page || '');
  const el = isPlainObject(checked.el) ? checked.el : null;
  const rawChild = String(checked.child_id || (el?.c && el?.id ? `${el.c}/${el.id}` : el?.id || ''));
  const orderIdx = Number.isFinite(Number(checked.order_idx ?? checked.at))
    ? Number(checked.order_idx ?? checked.at)
    : 0;
  const actorKind = source === 'system' ? 'system' : actorForWrite({ source, by });
  const now = nowUtcZ();
  if (rawParent && rawChild && rawParent === rawChild) {
    throw new Refusal('schema', `Self-placement is not allowed (parent_id and child_id are both "${rawParent}").`);
  }
  return studioDb.writeImmediate((db) => {
    const parentId = resolveVaultNodeId(db, rawParent);
    const childId = resolveVaultNodeId(db, rawChild);
    if (!parentId || !childId) {
      throw new Refusal('not_found', `Placement nodes not found: ${rawParent} -> ${rawChild}`);
    }
    assertValidPlacement(db, parentId, childId);
    const existing = db.prepare(byEitherId('placements')).get(id, id);
    if (existing?.deleted_at && !mayRevive(source, by)) return null;
    const prevProps = existing ? safeJson(existing.properties_json) : {};
    const propsObj = {
      ...(isPlainObject(checked.properties) ? checked.properties : prevProps),
      _legacy_collection: 'placements',
      _legacy_id: id,
      ...(checked.page !== undefined ? { page: checked.page } : {}),
      ...(checked.at !== undefined ? { at: checked.at } : {}),
      ...(el ? { el } : {}),
      ...(checked.topic !== undefined ? { topic: checked.topic } : {}),
    };
    return upsertPlacementRow(db, {
      existing,
      id,
      parentId,
      childId,
      checked,
      orderIdx,
      propsJson: canonicalJson(propsObj),
      actorKind,
      now,
      source,
    });
  }).result;
}
