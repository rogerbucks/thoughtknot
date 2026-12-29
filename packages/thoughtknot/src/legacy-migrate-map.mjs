// Deterministic legacy JSON & :8788 LIVE_MISSION_STORES -> Canonical Interchange Bundle mapper (#3115 Slice 3).
// Converts research/ and sealed private/ vaults plus mission stores into canonical FK-safe tables.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { computeTier1BlobId, sha256Hex } from './blob-store.mjs';
import { canonicalJson, sha256Canonical } from './core-repo-helpers.mjs';
import { unsealBuffer } from './crypto-vault.mjs';
import { CANONICAL_TABLES } from './exit-hatch.mjs';
import {
  ALL_COLLECTIONS,
  LIFECYCLE_STATUSES,
  Refusal,
  TRUST_LABELS,
  isPlainObject,
  isSafeId,
  isSafeRelPath,
  isValidIsoDateTime,
} from './schema.mjs';

const CONTAINER_COLS = new Set(['topics', 'pages', 'containers', 'missions', 'sections']);
const LENS_COLS = new Set(['livelists']);
const VALID_SPANS = new Set(['text_block_range', 'region_box', 'card_block', 'media_time']);
const HEX64_RE = /^[a-f0-9]{64}$/;
const MIME_MAP = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  md: 'text/markdown',
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  eml: 'message/rfc822',
};

const sha256Text = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const normalizeIso = (val, fallback) =>
  typeof val === 'string' && isValidIsoDateTime(val) ? new Date(val).toISOString() : fallback;
const mimeForPath = (rel) =>
  MIME_MAP[
    path
      .extname(String(rel || ''))
      .slice(1)
      .toLowerCase()
  ] || 'application/octet-stream';

function deterministicNodeId(collection, rawId, usedIds) {
  const clean = isSafeId(rawId) ? rawId : `rec-${sha256Text(`${collection}:${String(rawId)}`).slice(0, 16)}`;
  const candidate = !usedIds.has(clean)
    ? clean
    : !usedIds.has(`${collection}-${clean}`.slice(0, 120))
      ? `${collection}-${clean}`.slice(0, 120)
      : `leg-${sha256Text(`${collection}:${clean}`).slice(0, 20)}`;
  usedIds.add(candidate);
  return candidate;
}

function normalizeTrust(rec, fallbackTs) {
  const raw = rec.trust_status ?? (TRUST_LABELS.includes(rec.status) ? rec.status : 'not checked');
  const trustStatus = TRUST_LABELS.includes(raw) ? raw : 'not checked';
  const verifiedAt = trustStatus === 'official' ? normalizeIso(rec.verifiedAt || rec.verified_at, fallbackTs) : null;
  return { trustStatus, verifiedAt };
}

function readLegacyCollection(zoneDir, collection, { isPrivate, masterKey }) {
  const dir = path.join(zoneDir, collection);
  if (!fs.existsSync(dir)) return [];
  const ext = isPrivate ? '.sealed.json' : '.json';
  const out = [];
  for (const file of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(ext))
    .sort()) {
    const id = file.slice(0, -ext.length);
    if (!isSafeId(id)) continue;
    const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    const rec = isPrivate ? JSON.parse(unsealBuffer(raw, masterKey, collection, id).toString('utf8')) : raw;
    if (isPlainObject(rec)) out.push({ id: rec.id || id, collection, record: rec });
  }
  return out;
}

function readZoneBlobBytes(zoneDir, relPath, { isPrivate, masterKey }) {
  if (!isSafeRelPath(relPath)) return null;
  const full = path.join(zoneDir, relPath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  const raw = fs.readFileSync(full);
  if (!isPrivate) return raw;
  try {
    const parsed = JSON.parse(raw.toString('utf8'));
    if (parsed?.alg === 'aes-256-gcm' && parsed.ct) {
      return unsealBuffer(parsed, masterKey, parsed.aadCollection || 'assets', parsed.aadId || path.basename(relPath));
    }
  } catch {
    // Already raw binary asset.
  }
  return raw;
}

function extractNodeRecord({ collection, id, record, nodeId, privacyTier, fallbackTs }) {
  const role = CONTAINER_COLS.has(collection) ? 'container' : LENS_COLS.has(collection) ? 'lens' : 'element';
  const createdAt = normalizeIso(record.control?.created_at || record.createdAt || record.ts, fallbackTs);
  const updatedAt = normalizeIso(record.control?.updated_at || record.updatedAt || createdAt, createdAt);
  const { trustStatus, verifiedAt } = normalizeTrust(record, updatedAt);
  const props = {
    ...(isPlainObject(record.properties) ? record.properties : {}),
    _legacy_collection: collection,
    _legacy_id: id,
    ...(record.etag ? { _legacy_etag: record.etag } : {}),
  };
  return {
    id: nodeId,
    role,
    kind: typeof record.kind === 'string' && record.kind ? record.kind : collection,
    title: String(record.name || record.title || record.label || id),
    topic: String(record.topic || record.area || (collection === 'topics' ? id : 'workspace-main')),
    context_id: record.context_id ?? null,
    privacy_tier: privacyTier,
    lifecycle_status: LIFECYCLE_STATUSES.includes(record.classification?.status)
      ? record.classification.status
      : 'active',
    trust_status: trustStatus,
    verified_at: verifiedAt,
    default_layout: record.default_layout ?? null,
    representations: canonicalJson(isPlainObject(record.representations) ? record.representations : {}),
    content_json: canonicalJson(role === 'lens' ? {} : record),
    properties_json: canonicalJson(props),
    created_by_kind: 'importer',
    updated_by_kind: 'importer',
    rev: Number.isInteger(record.rev) && record.rev >= 1 ? record.rev : 1,
    created_at: createdAt,
    updated_at: updatedAt,
  };
}

function collectSpansAndGoals({ nodeId, record, fallbackTs, spansOut, nodeGoalsOut, seenSpanIds }) {
  const goalIds = Array.isArray(record.classification?.goal_ids) ? record.classification.goal_ids : [];
  for (const gid of new Set(goalIds.map(String).filter(Boolean))) nodeGoalsOut.push({ node_id: nodeId, goal_id: gid });
  if (!Array.isArray(record.spans)) return;
  record.spans.forEach((sp, idx) => {
    if (!isPlainObject(sp) || !VALID_SPANS.has(sp.type)) return;
    let spanId =
      typeof sp.span_id === 'string' && sp.span_id ? sp.span_id : `span-${sha256Text(`${nodeId}:${idx}`).slice(0, 16)}`;
    if (seenSpanIds.has(spanId)) spanId = `${spanId}-${sha256Text(`${nodeId}:${idx}:${spanId}`).slice(0, 8)}`;
    seenSpanIds.add(spanId);
    const { span_id: _sid, type, source_file, excerpt_sha256, ...locator } = sp;
    spansOut.push({
      span_id: spanId,
      node_id: nodeId,
      blob_id: null,
      source_file: typeof source_file === 'string' ? source_file : null,
      span_type: type,
      locator_json: canonicalJson(locator),
      excerpt_sha256: HEX64_RE.test(String(excerpt_sha256 || '')) ? excerpt_sha256 : null,
      created_at: fallbackTs,
      deleted_at: null,
    });
  });
}

function collectBlobsForRecord(nodeId, record, ctx) {
  const candidates = isPlainObject(record.representations)
    ? Object.values(record.representations).filter((v) => typeof v === 'string' && v)
    : [];
  if (typeof record.path === 'string' && record.path) candidates.push(record.path);
  for (const rel of candidates) {
    const bytes = readZoneBlobBytes(ctx.absZone, rel, ctx);
    if (!bytes) continue;
    const sha256 = sha256Hex(bytes);
    const blobId = ctx.isPrivate ? computeTier1BlobId(ctx.blobIdKey, sha256) : sha256;
    if (!ctx.blobsMap.has(blobId)) {
      ctx.blobsMap.set(blobId, {
        blob_id: blobId,
        sha256,
        byte_size: bytes.length,
        mime: record.mime || mimeForPath(rel),
        chunk_ver: 1,
        created_at: ctx.fallbackTs,
      });
      ctx.blobBytesMap.set(sha256, bytes);
    }
    ctx.nodeBlobsSet.add(`${nodeId}\0${blobId}`);
  }
}

function mapEdgesAndPlacements(rawRelations, rawPlacements, idByLegacy, nodeIds, fallbackTs) {
  const edges = [];
  const placements = [];
  const resolveId = (raw) =>
    typeof raw === 'string' && raw ? (nodeIds.has(raw) ? raw : idByLegacy.get(raw) || null) : null;
  for (const { id, record } of rawRelations) {
    const fromId = resolveId(record.from || record.from_id);
    const toId = resolveId(record.to || record.to_id);
    if (!fromId || !toId) continue;
    const createdAt = normalizeIso(record.control?.created_at || record.createdAt, fallbackTs);
    const { trustStatus, verifiedAt } = normalizeTrust(record, createdAt);
    edges.push({
      id: `edge-${sha256Text(`${id}:${fromId}:${toId}`).slice(0, 20)}`,
      from_id: fromId,
      to_id: toId,
      kind: String(record.kind || record.label || 'links_to'),
      properties_json: canonicalJson({
        ...(isPlainObject(record.properties) ? record.properties : {}),
        label: record.label || '',
        why: record.why || '',
        routing_mode: record.routing_mode || 'auto_orthogonal',
        _legacy_id: id,
      }),
      trust_status: trustStatus,
      verified_at: verifiedAt,
      created_by_kind: 'importer',
      rev: Number.isInteger(record.rev) && record.rev >= 1 ? record.rev : 1,
      created_at: createdAt,
    });
  }
  for (const { id, record } of rawPlacements) {
    const parentId = resolveId(record.parent_id || record.page_id || record.container_id);
    const childId = resolveId(record.child_id || record.item_id || record.record_id);
    if (!parentId || !childId) continue;
    placements.push({
      id: `place-${sha256Text(`${id}:${parentId}:${childId}`).slice(0, 20)}`,
      parent_id: parentId,
      child_id: childId,
      x: typeof record.x === 'number' ? record.x : null,
      y: typeof record.y === 'number' ? record.y : null,
      w: typeof record.w === 'number' && record.w > 0 ? record.w : null,
      h: typeof record.h === 'number' && record.h > 0 ? record.h : null,
      col: Number.isInteger(record.col) ? record.col : null,
      order_idx: typeof record.order_idx === 'number' ? record.order_idx : Number(record.order || 0),
      col_span: Number.isInteger(record.col_span) && record.col_span >= 1 ? record.col_span : 1,
      row_span: Number.isInteger(record.row_span) && record.row_span >= 1 ? record.row_span : 1,
      tab_order: Number.isInteger(record.tab_order) ? record.tab_order : null,
      properties_json: canonicalJson({
        ...(isPlainObject(record.properties) ? record.properties : {}),
        _legacy_id: id,
      }),
      created_by_kind: 'importer',
      rev: Number.isInteger(record.rev) && record.rev >= 1 ? record.rev : 1,
    });
  }
  return { edges, placements };
}

function writeCanonicalBundleFiles({ absOut, isPrivate, privacyTier, stableVaultId, tables, blobBytesMap }) {
  const dirMode = isPrivate ? 0o700 : 0o755;
  const fileMode = isPrivate ? 0o600 : 0o644;
  for (const sub of ['tables', 'datasets', 'blobs'])
    fs.mkdirSync(path.join(absOut, sub), { recursive: true, mode: dirMode });
  const tableHashes = {};
  const rowCounts = {};
  for (const { name } of CANONICAL_TABLES) {
    const rows = tables.get(name) || [];
    const buf = Buffer.from(rows.map((r) => `${canonicalJson(r)}\n`).join(''), 'utf8');
    fs.writeFileSync(path.join(absOut, 'tables', `${name}.jsonl`), buf, { mode: fileMode });
    tableHashes[name] = sha256Hex(buf);
    rowCounts[name] = rows.length;
  }
  const blobHashes = {};
  for (const sha of [...blobBytesMap.keys()].sort()) {
    fs.writeFileSync(path.join(absOut, 'blobs', `${sha}.bin`), blobBytesMap.get(sha), { mode: fileMode });
    blobHashes[sha] = sha;
  }
  const manifestBody = {
    format_version: 1,
    privacy_tier: privacyTier,
    vault_id: stableVaultId,
    schema_version: 1,
    table_hashes: tableHashes,
    dataset_hashes: {},
    blob_hashes: blobHashes,
    row_counts: rowCounts,
  };
  const manifest = { ...manifestBody, bundle_sha256: sha256Canonical(manifestBody) };
  fs.writeFileSync(path.join(absOut, 'manifest.json'), `${canonicalJson(manifest)}\n`, { mode: fileMode });
  return { manifest, rowCounts };
}

/** Builds a deterministic Canonical Interchange Bundle directory from a legacy JSON zone + :8788 stores. */
export function buildCanonicalBundleFromLegacy({
  zoneDir,
  bundleDir,
  privacyTier,
  vaultId,
  masterKey = null,
  blobIdKey = null,
  missionStores = null,
  fallbackTs = '2026-01-01T00:00:00.000Z',
}) {
  const isPrivate = privacyTier === 'tier1_private';
  if (isPrivate && (!Buffer.isBuffer(masterKey) || !Buffer.isBuffer(blobIdKey))) {
    throw new Refusal('auth', 'Tier 1 legacy migration requires unlocked masterKey and blobIdKey.');
  }
  const absZone = path.resolve(zoneDir);
  const usedIds = new Set();
  const idByLegacy = new Map();
  const nodes = [];
  const rawRelations = [];
  const rawPlacements = [];
  const spans = [];
  const seenSpanIds = new Set();
  const nodeGoals = [];
  const blobsMap = new Map();
  const blobBytesMap = new Map();
  const nodeBlobsSet = new Set();

  const blobCtx = { absZone, isPrivate, masterKey, blobIdKey, fallbackTs, blobsMap, blobBytesMap, nodeBlobsSet };
  const processRecord = (collection, id, record) => {
    if (collection === 'relations') return rawRelations.push({ id, record });
    if (collection === 'placements') return rawPlacements.push({ id, record });
    const nodeId = deterministicNodeId(collection, id, usedIds);
    idByLegacy.set(id, nodeId);
    nodes.push(extractNodeRecord({ collection, id, record, nodeId, privacyTier, fallbackTs }));
    collectSpansAndGoals({ nodeId, record, fallbackTs, spansOut: spans, nodeGoalsOut: nodeGoals, seenSpanIds });
    collectBlobsForRecord(nodeId, record, blobCtx);
  };

  if (fs.existsSync(absZone)) {
    for (const col of ALL_COLLECTIONS) {
      for (const e of readLegacyCollection(absZone, col, { isPrivate, masterKey })) processRecord(col, e.id, e.record);
    }
  }
  if (!isPrivate && isPlainObject(missionStores)) {
    for (const storeName of Object.keys(missionStores).sort()) {
      for (const r of Array.isArray(missionStores[storeName]) ? missionStores[storeName] : []) {
        const inner = isPlainObject(r.payload) ? r.payload : r;
        const rawId = r.itemId || r.item_id || r.id || inner.id;
        if (!rawId) continue;
        const base = { ...inner, id: String(rawId), store: storeName, ...(r.etag ? { etag: r.etag } : {}) };
        processRecord(storeName, String(rawId), base);
      }
    }
  }

  const { edges, placements } = mapEdgesAndPlacements(rawRelations, rawPlacements, idByLegacy, usedIds, fallbackTs);

  const stableVaultId = vaultId || `vault-${sha256Text(`${privacyTier}:${absZone}`).slice(0, 16)}`;
  const tables = new Map([
    [
      'vault_meta',
      [
        { key: 'blob_format_ver', value: '1' },
        { key: 'privacy_tier', value: privacyTier },
        { key: 'schema_version', value: '1' },
        { key: 'vault_id', value: stableVaultId },
      ],
    ],
    ['blobs', [...blobsMap.values()].sort((a, b) => a.blob_id.localeCompare(b.blob_id))],
    ['nodes', nodes.sort((a, b) => a.id.localeCompare(b.id))],
    ['placements', placements.sort((a, b) => a.id.localeCompare(b.id))],
    ['edges', edges.sort((a, b) => a.id.localeCompare(b.id))],
    ['node_blobs', [...nodeBlobsSet].sort().map((k) => ({ node_id: k.split('\0')[0], blob_id: k.split('\0')[1] }))],
    [
      'node_goals',
      nodeGoals.sort((a, b) =>
        a.node_id === b.node_id ? a.goal_id.localeCompare(b.goal_id) : a.node_id.localeCompare(b.node_id),
      ),
    ],
    ['spans', spans.sort((a, b) => a.span_id.localeCompare(b.span_id))],
  ]);
  const { manifest, rowCounts } = writeCanonicalBundleFiles({
    absOut: path.resolve(bundleDir),
    isPrivate,
    privacyTier,
    stableVaultId,
    tables,
    blobBytesMap,
  });
  const sampleTokens = nodes
    .map((n) => ({
      nodeId: n.id,
      token: String(n.title || '')
        .split(/[^A-Za-z0-9]+/)
        .find((w) => w.length >= 4),
    }))
    .filter((x) => x.token)
    .slice(0, 10);
  return { manifest, rowCounts, sampleTokens };
}
