// Pure row/query/node mapping helpers for SqliteVaultStore (#3188).

import crypto from 'node:crypto';
import { canonicalJson, computeConfirmDigest, computeFieldDiffs } from './core-repo-helpers.mjs';
import { logRevision } from './core-revisions.mjs';
import { LIFECYCLE_STATUSES, Refusal, TRUST_LABELS, isPlainObject, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
export { sanitizeFtsQuery as sanitizeFts } from './vault-fts.mjs';
export { resolveVaultNodeId, writeVaultEdge, writeVaultPlacement } from './sqlite-vault-links.mjs';

export const COL_EXPR =
  "COALESCE(json_extract(properties_json,'$._legacy_collection'),json_extract(properties_json,'$._mission_store'),kind)";

export function safeJson(raw, fb = {}) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fb;
  }
}

export function rowToRecord(row) {
  const parsed = safeJson(row.content_json, {});
  const props = safeJson(row.properties_json, {});
  return { ...parsed, id: String(props._legacy_id || parsed.id || row.id) };
}

export function rowCollection(row) {
  const props = safeJson(row.properties_json, {});
  return String(props._legacy_collection || props._mission_store || row.kind || '');
}

export function nodeIdFor(collection, id, db) {
  const hit = db.prepare('SELECT id, properties_json FROM nodes WHERE id = ?').get(id);
  if (!hit || rowCollection(hit) === collection) return id;
  const alt = `vs-${collection}-${id}`.slice(0, 127);
  return isSafeId(alt)
    ? alt
    : `vs-${crypto.createHash('sha256').update(`${collection}:${id}`).digest('hex').slice(0, 16)}`;
}

export function mapLegacyEdge(e) {
  const props = safeJson(e.properties_json, {});
  return {
    id: String(props._legacy_id || e.id),
    from: props.from_ref || e.from_id,
    to: props.to_ref || e.to_id,
    kind: e.kind,
    label: props.label || e.kind || '',
    why: props.why || '',
    routing_mode: props.routing_mode || 'auto_orthogonal',
    ...(props.topic !== undefined ? { topic: props.topic } : {}),
    ...(props.span_id !== undefined ? { span_id: props.span_id } : {}),
    ...(props.quote !== undefined ? { quote: props.quote } : {}),
    trust_status: e.trust_status || 'not checked',
    status: e.trust_status || 'not checked',
    ...(e.verified_at ? { verifiedAt: e.verified_at } : {}),
    rev: e.rev || 1,
    properties: props,
  };
}

export function mapLegacyPlacement(p) {
  const props = safeJson(p.properties_json, {});
  return {
    id: String(props._legacy_id || p.id),
    parent_id: p.parent_id,
    child_id: p.child_id,
    x: p.x,
    y: p.y,
    w: p.w,
    h: p.h,
    col: p.col,
    order_idx: p.order_idx,
    col_span: p.col_span,
    row_span: p.row_span,
    tab_order: p.tab_order,
    ...(props.page !== undefined ? { page: props.page } : {}),
    ...(props.at !== undefined ? { at: props.at } : {}),
    ...(props.el !== undefined ? { el: props.el } : {}),
    ...(props.topic !== undefined ? { topic: props.topic } : {}),
    rev: p.rev || 1,
    properties: props,
  };
}

/** Writes or updates a workspace record inside `nodes`, keeping official confirm digests valid. */
export function writeVaultNode({ studioDb, repo, existing, collection, id, checked, source, confirmedByHost }) {
  const title = String(checked.name || checked.title || checked.label || id);
  const topic = String(checked.topic || (collection === 'topics' ? id : 'workspace-main'));
  const lifecycle = LIFECYCLE_STATUSES.includes(checked.classification?.status)
    ? checked.classification.status
    : 'active';
  const rawTrust = checked.trust_status ?? (TRUST_LABELS.includes(checked.status) ? checked.status : 'not checked');
  const trustStatus = TRUST_LABELS.includes(rawTrust) ? rawTrust : 'not checked';
  const verifiedAt = trustStatus === 'official' ? checked.verifiedAt || new Date().toISOString() : null;
  const isOfficial = trustStatus === 'official';
  const canPromote = confirmedByHost || source === 'restore' || source === 'sync' || source === 'host';
  const actorKind = isOfficial && canPromote ? 'human' : source === 'ai' ? 'ai' : 'human';
  const prevProps = existing ? safeJson(existing.properties_json) : {};
  const propsObj = {
    ...(isPlainObject(checked.properties) ? checked.properties : prevProps),
    _legacy_collection: collection,
    _legacy_id: id,
  };
  const hasExplicitExpiry = Object.prototype.hasOwnProperty.call(checked, 'expires_at');
  const nextExpiresAt = hasExplicitExpiry ? (checked.expires_at ?? null) : (existing?.expires_at ?? null);

  if (!existing) {
    const nodeInput = {
      id: nodeIdFor(collection, id, studioDb.db),
      role: 'element',
      kind: collection,
      title,
      topic,
      lifecycle_status: lifecycle,
      trust_status: trustStatus,
      verified_at: verifiedAt,
      expires_at: nextExpiresAt,
      content_json: checked,
      properties_json: propsObj,
    };
    const digest = isOfficial
      ? computeConfirmDigest({
          ...nodeInput,
          content_json: canonicalJson(checked),
          properties_json: canonicalJson(propsObj),
          rev: 1,
        })
      : null;
    return repo.createNode(nodeInput, { actorKind, source, confirmDigest: digest });
  }

  if (existing.deleted_at) {
    assertActorAllowed(actorKind);
    const now = new Date().toISOString();
    const contentStr = canonicalJson(checked);
    const propsStr = canonicalJson(propsObj);
    const digest = isOfficial && existing.trust_status !== 'official' ? computeConfirmDigest(existing) : null;
    const next = {
      ...existing,
      title,
      topic,
      lifecycle_status: lifecycle,
      trust_status: trustStatus,
      verified_at: verifiedAt,
      content_json: contentStr,
      properties_json: propsStr,
      deleted_at: null,
      updated_by_kind: actorKind,
      updated_at: now,
      rev: existing.rev + 1,
    };
    const diffs = computeFieldDiffs(existing, next, [
      'title',
      'topic',
      'lifecycle_status',
      'trust_status',
      'verified_at',
      'content_json',
      'properties_json',
      'deleted_at',
      'updated_by_kind',
    ]);
    studioDb.writeImmediate((db) => {
      const info = db
        .prepare(
          'UPDATE nodes SET title=?,topic=?,lifecycle_status=?,trust_status=?,verified_at=?,content_json=?,properties_json=?,deleted_at=NULL,updated_by_kind=?,updated_at=?,rev=rev+1 WHERE id=? AND rev=? AND deleted_at IS NOT NULL',
        )
        .run(
          title,
          topic,
          lifecycle,
          trustStatus,
          verifiedAt,
          contentStr,
          propsStr,
          actorKind,
          now,
          existing.id,
          existing.rev,
        );
      if (info.changes === 0) {
        throw new Refusal('conflict', `Revision mismatch while restoring nodes/${existing.id}.`);
      }
      logRevision(db, {
        txId: crypto.randomUUID(),
        entryKind: 'diff',
        recordRev: next.rev,
        tableName: 'nodes',
        recordId: existing.id,
        op: 'update',
        diff: diffs,
        pinnedReason: isOfficial ? 'official' : null,
        recordedAt: now,
        source,
        actorKind,
        actorId: actorKind,
        trustStatus,
        confirmDigest: digest,
        verifiedAt,
      });
    });
    return repo.getNode(existing.id);
  }

  const digest = isOfficial && existing.trust_status !== 'official' ? computeConfirmDigest(existing) : null;
  const patch = {
    title,
    topic,
    lifecycle_status: lifecycle,
    trust_status: trustStatus,
    verified_at: verifiedAt,
    content_json: checked,
    properties_json: propsObj,
  };
  if (existing.persistence !== 'ephemeral' && hasExplicitExpiry) {
    patch.expires_at = nextExpiresAt;
  }
  return repo.updateNode(existing.id, existing.rev, patch, { actorKind, source, confirmDigest: digest });
}
