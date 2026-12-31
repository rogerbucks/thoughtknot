// Pure row/query/node mapping helpers for SqliteVaultStore (#3188).

import crypto from 'node:crypto';
import {
  canonicalJson,
  computeConfirmDigest,
  computeFieldDiffs,
  validateDeclarativeQuery,
} from './core-repo-helpers.mjs';
import { agreeWithRow } from './checked-records.mjs';
import { validateNodeFields } from './core-constraints.mjs';
import { atVersion, needNewest, saveFrom, startOf } from './core-repo-several.mjs';
import { logRevision } from './core-revisions.mjs';
import { LIFECYCLE_STATUSES, Refusal, TRUST_LABELS, isPlainObject, isSafeId } from './schema.mjs';
import { assertActorAllowed } from './sqlite-engine.mjs';
import { keptProperties, listProperties, nameFromRow, newProperties } from './sqlite-vault-properties.mjs';
import { defaultLayoutForCollection, roleForCollection } from './type-registry.mjs';
export { sanitizeFtsQuery as sanitizeFts } from './vault-fts.mjs';
import { actorForWrite } from './sqlite-vault-links.mjs';
export { resolveVaultNodeId, writeVaultEdge, writeVaultPlacement } from './sqlite-vault-links.mjs';

export const COL_EXPR =
  "COALESCE(json_extract(properties_json,'$._legacy_collection'),json_extract(properties_json,'$._mission_store'),kind)";
const NODE_META_KEYS = ['default_layout', 'default_chrome', 'nesting_style', 'source_query', 'query_grammar'];
const LENS_STRIP_KEYS = new Set(['role', 'properties', '_lens_meta', ...NODE_META_KEYS]);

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
  const lensMeta = isPlainObject(props._lens_meta) ? props._lens_meta : {};
  const out = { ...lensMeta, ...parsed, id: String(props._legacy_id || parsed.id || row.id) };
  if (row.role) out.role = row.role;
  if (row.role === 'lens') out.properties = listProperties(props);
  for (const key of NODE_META_KEYS) {
    if (row[key] !== null && row[key] !== undefined) out[key] = row[key];
  }
  return atVersion(agreeWithRow(nameFromRow(out, row), row), row.rev);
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
    ...Object.fromEntries(['topic', 'span_id', 'quote'].filter((k) => k in props).map((k) => [k, props[k]])),
    trust_status: e.trust_status || 'not checked',
    status: e.trust_status || 'not checked',
    ...(e.verified_at ? { verifiedAt: e.verified_at } : {}),
    rev: e.rev || 1,
    ...(e.created_by_kind === 'importer' && e.rev === 1 && props.loaded ? { is_loaded: true } : {}),
    // `by_others` is there only when the caller asked who changed the link since.
    ...(e.kind === 'annotates' && e.created_by_kind === 'human' && e.by_others === 0 ? { is_own_drawing: true } : {}),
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

function resolveVaultRole(collection, checked, existing, db) {
  const baseRole = roleForCollection(collection);
  if (baseRole === 'lens') return 'lens';
  // A page that was opened before a note became a titled group, or was given items, still says what it was.
  if (checked.role === 'container' || existing?.kind === 'section') return 'container';
  const holds = 'SELECT 1 FROM placements WHERE parent_id = ? AND deleted_at IS NULL LIMIT 1';
  const isHolder = baseRole === 'element' && existing?.role === 'container';
  if (isHolder && db.prepare(holds).get(existing.id)) return 'container';
  if (checked.role === 'element') return 'element';
  if (existing?.role === 'container') return 'container';
  return baseRole;
}

function buildLensMeta(checked) {
  const meta = {};
  for (const [k, v] of Object.entries(checked)) {
    if (!LENS_STRIP_KEYS.has(k) && v !== undefined) meta[k] = v;
  }
  return meta;
}

function pickNodeMeta(checked, existing, collection, role) {
  const has = (k) => Object.prototype.hasOwnProperty.call(checked, k) && checked[k] !== undefined;
  return {
    default_layout:
      has('default_layout') && (checked.default_layout || checked.role !== 'element')
        ? (checked.default_layout ?? null)
        : (existing?.default_layout ?? (role === 'container' ? defaultLayoutForCollection(collection) : null)),
    default_chrome: has('default_chrome') ? (checked.default_chrome ?? null) : (existing?.default_chrome ?? null),
    nesting_style: has('nesting_style') ? (checked.nesting_style ?? null) : (existing?.nesting_style ?? null),
    source_query: has('source_query') ? (checked.source_query ?? null) : (existing?.source_query ?? null),
    query_grammar: has('query_grammar') ? (checked.query_grammar ?? null) : (existing?.query_grammar ?? null),
  };
}

function assertDirectWriteAllowed({ studioDb, existing, baseRole, role, trustStatus, meta, actorKind }) {
  assertActorAllowed(actorKind);
  if (existing.role === 'container' && role !== 'container') {
    const hasChild = studioDb.db
      .prepare('SELECT 1 FROM placements WHERE parent_id = ? AND deleted_at IS NULL LIMIT 1')
      .get(existing.id);
    if (hasChild) {
      throw new Refusal('conflict', `Cannot downgrade container nodes/${existing.id} with active child placements.`);
    }
    if (baseRole === 'container') {
      throw new Refusal('schema', `Cannot downgrade canonical container collection "${baseRole}" to "${role}".`);
    }
  }
  if (trustStatus !== 'not checked' && trustStatus !== existing.trust_status) {
    assertActorAllowed(actorKind, { privileged: true });
  }
  const queryChanged = meta.source_query !== existing.source_query || meta.query_grammar !== existing.query_grammar;
  if (queryChanged && meta.source_query !== null) {
    assertActorAllowed(actorKind, { privileged: true });
    validateDeclarativeQuery(meta.source_query, meta.query_grammar, { privacyTier: studioDb.privacyTier });
  }
}

function applyDirectNodeWrite(args) {
  const { studioDb, repo, existing, role, title, topic, lifecycle, trustStatus, verifiedAt, meta } = args;
  const { contentStr, propsStr, hasExplicitExpiry, nextExpiresAt, actorKind, source, isOfficial, isRestore } = args;
  assertDirectWriteAllowed(args);
  const now = new Date().toISOString();
  const digest = isOfficial && existing.trust_status !== 'official' ? computeConfirmDigest(existing) : null;
  const expiresAt = existing.persistence !== 'ephemeral' && hasExplicitExpiry ? nextExpiresAt : existing.expires_at;
  const next = {
    ...existing,
    role,
    title,
    topic,
    lifecycle_status: lifecycle,
    trust_status: trustStatus,
    verified_at: verifiedAt,
    ...meta,
    expires_at: expiresAt,
    content_json: contentStr,
    properties_json: propsStr,
    deleted_at: null,
    updated_by_kind: actorKind,
    updated_at: now,
    rev: existing.rev + 1,
  };
  validateNodeFields(next);
  const diffKeys = [
    'role',
    'title',
    'topic',
    'lifecycle_status',
    'trust_status',
    'verified_at',
    ...NODE_META_KEYS,
    'expires_at',
    'content_json',
    'properties_json',
    'deleted_at',
    'updated_by_kind',
  ];
  const diffs = computeFieldDiffs(existing, next, diffKeys);
  const delGuard = isRestore ? 'deleted_at IS NOT NULL' : 'deleted_at IS NULL';
  studioDb.writeImmediate((db) => {
    const info = db
      .prepare(
        `UPDATE nodes SET role=?,title=?,topic=?,lifecycle_status=?,trust_status=?,verified_at=?,
         default_layout=?,default_chrome=?,nesting_style=?,source_query=?,query_grammar=?,expires_at=?,
         content_json=?,properties_json=?,deleted_at=NULL,updated_by_kind=?,updated_at=?,rev=rev+1
         WHERE id=? AND rev=? AND ${delGuard}`,
      )
      .run(
        role,
        title,
        topic,
        lifecycle,
        trustStatus,
        verifiedAt,
        meta.default_layout,
        meta.default_chrome,
        meta.nesting_style,
        meta.source_query,
        meta.query_grammar,
        expiresAt,
        contentStr,
        propsStr,
        actorKind,
        now,
        existing.id,
        existing.rev,
      );
    if (info.changes === 0) {
      throw new Refusal('conflict', `Revision mismatch while updating nodes/${existing.id}.`);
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

function buildNodePatch({
  existing,
  title,
  topic,
  lifecycle,
  trustStatus,
  verifiedAt,
  meta,
  contentForDb,
  propsObj,
  hasExplicitExpiry,
  nextExpiresAt,
}) {
  const patch = {
    ...{ title, topic, lifecycle_status: lifecycle, trust_status: trustStatus, verified_at: verifiedAt },
    default_layout: meta.default_layout,
    default_chrome: meta.default_chrome,
    nesting_style: meta.nesting_style,
    content_json: contentForDb,
    properties_json: propsObj,
  };
  if (meta.source_query !== existing.source_query || meta.query_grammar !== existing.query_grammar) {
    patch.source_query = meta.source_query;
    patch.query_grammar = meta.query_grammar;
  }
  if (existing.persistence !== 'ephemeral' && hasExplicitExpiry) {
    patch.expires_at = nextExpiresAt;
  }
  return patch;
}

/** Writes or updates a workspace record inside `nodes`, keeping roles, layout metadata, and official digests valid. */
export function writeVaultNode({ studioDb, repo, existing, collection, id, checked, source, confirmedByHost, by }) {
  const baseRole = roleForCollection(collection);
  const role = resolveVaultRole(collection, checked, existing, studioDb.db);
  const meta = pickNodeMeta(checked, existing, collection, role);
  const title = String(checked.name || checked.title || checked.label || id);
  const topic = String(checked.topic || (collection === 'topics' ? id : 'workspace-main'));
  const lifecycle = LIFECYCLE_STATUSES.includes(checked.classification?.status)
    ? checked.classification.status
    : 'active';
  const rawTrust = checked.trust_status ?? (TRUST_LABELS.includes(checked.status) ? checked.status : 'not checked');
  const trustStatus = TRUST_LABELS.includes(rawTrust) ? rawTrust : 'not checked';
  const verifiedAt = trustStatus === 'official' ? checked.verifiedAt || new Date().toISOString() : null;
  const isOfficial = trustStatus === 'official';
  const actorKind = actorForWrite({ trustStatus, stored: existing, source, confirmedByHost, by });
  const propsObj = {
    ...(existing ? keptProperties(existing, checked, role) : newProperties(checked, role, source)),
    _legacy_collection: collection,
    _legacy_id: id,
  };
  const contentForDb = role === 'lens' ? {} : checked;
  if (role === 'lens') propsObj._lens_meta = buildLensMeta(checked);
  const hasExplicitExpiry = Object.prototype.hasOwnProperty.call(checked, 'expires_at');
  const nextExpiresAt = (hasExplicitExpiry ? checked : existing)?.expires_at ?? null;

  if (!existing) {
    if (baseRole === 'container' && role !== 'container') {
      throw new Refusal('schema', `Cannot create canonical container collection "${collection}" with role "${role}".`);
    }
    const nodeInput = {
      id: nodeIdFor(collection, id, studioDb.db),
      role,
      kind: collection,
      title,
      topic,
      lifecycle_status: lifecycle,
      trust_status: trustStatus,
      verified_at: verifiedAt,
      ...meta,
      expires_at: nextExpiresAt,
      content_json: contentForDb,
      properties_json: propsObj,
    };
    const digest = isOfficial
      ? computeConfirmDigest({
          ...nodeInput,
          content_json: canonicalJson(contentForDb),
          properties_json: canonicalJson(propsObj),
          rev: 1,
        })
      : null;
    return repo.createNode(nodeInput, { actorKind, source, confirmDigest: digest });
  }

  if (existing.deleted_at || existing.role !== role) {
    if (!existing.deleted_at) needNewest(existing, id, existing.id);
    return applyDirectNodeWrite({
      studioDb,
      repo,
      existing,
      baseRole,
      role,
      title,
      topic,
      lifecycle,
      trustStatus,
      verifiedAt,
      meta,
      contentStr: canonicalJson(contentForDb),
      propsStr: canonicalJson(propsObj),
      hasExplicitExpiry,
      nextExpiresAt,
      actorKind,
      source,
      isOfficial,
      isRestore: Boolean(existing.deleted_at),
    });
  }

  const digest = isOfficial && existing.trust_status !== 'official' ? computeConfirmDigest(existing) : null;
  const patch = buildNodePatch({
    existing,
    title,
    topic,
    lifecycle,
    trustStatus,
    verifiedAt,
    meta,
    contentForDb,
    propsObj,
    hasExplicitExpiry,
    nextExpiresAt,
  });
  return saveFrom(repo, existing, startOf(id, existing.id), patch, { actorKind, source, confirmDigest: digest });
}
