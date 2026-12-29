// Stage 2 Core helpers for Altitude Bands, Derived Media (derived_from), and One-Way Tier 1->Tier 2 external_ref (#3115 Slice 5).

import { assertHex64, canonicalJson } from './core-repo-helpers.mjs';
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';

export const DEFAULT_ALTITUDE_BANDS = Object.freeze([
  { level: 1, label: 'Strategy', scale: 'default' },
  { level: 2, label: 'Area', scale: 'default' },
  { level: 3, label: 'Detail', scale: 'default' },
  { level: 4, label: 'Raw', scale: 'default' },
]);

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

/** Lists altitude_band nodes in the current zone (excluded from generic * queries by validateDeclarativeQuery). */
export function listAltitudeBands(studioDb, { topic = null, limit = 100 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 100), 500);
  const rows = topic
    ? studioDb.db
        .prepare("SELECT * FROM nodes WHERE kind = 'altitude_band' AND topic = ? AND deleted_at IS NULL LIMIT ?")
        .all(topic, cap)
    : studioDb.db.prepare("SELECT * FROM nodes WHERE kind = 'altitude_band' AND deleted_at IS NULL LIMIT ?").all(cap);
  return rows.sort((a, b) => {
    const la = Number(safeJson(a.properties_json).level ?? 999);
    const lb = Number(safeJson(b.properties_json).level ?? 999);
    return la - lb || String(a.id).localeCompare(String(b.id));
  });
}

/** Creates an altitude_band element node (1=Strategy, 2=Area, 3=Detail, 4=Raw, or custom per-domain scales). */
export function createAltitudeBand(repo, input, rawCtx = {}) {
  const level = Number(input.level);
  if (!Number.isInteger(level) || level < 1 || level > 99) {
    throw new Refusal('schema', 'altitude_band level must be an integer between 1 and 99.');
  }
  const title = String(input.title || input.label || `Level ${level}`).trim();
  if (!title) throw new Refusal('schema', 'altitude_band title/label is required.');
  const props = {
    ...(isPlainObject(input.properties_json) ? input.properties_json : safeJson(input.properties_json)),
    level,
    scale: String(input.scale || 'default'),
  };
  return repo.createNode(
    {
      id: input.id,
      role: 'element',
      kind: 'altitude_band',
      title,
      topic: input.topic || 'default',
      properties_json: props,
      content_json: input.content_json || {},
    },
    rawCtx,
  );
}

/** Links a node to an altitude_band node via a directed at_altitude edge. */
export function linkNodeAltitude(studioDb, repo, { nodeId, bandId }, rawCtx = {}) {
  if (!isSafeId(nodeId) || !isSafeId(bandId)) {
    throw new Refusal('schema', 'node_id and band_id must be valid safe IDs.');
  }
  const targetBand = studioDb.db
    .prepare("SELECT * FROM nodes WHERE id = ? AND kind = 'altitude_band' AND deleted_at IS NULL")
    .get(bandId);
  if (!targetBand) throw new Refusal('not_found', `Altitude band node not found: ${bandId}`);
  const node = repo.getNode(nodeId);
  if (!node) throw new Refusal('not_found', `Node not found: ${nodeId}`);
  const edge = repo.createEdge(
    {
      from_id: nodeId,
      to_id: bandId,
      kind: 'at_altitude',
      direction_mode: 'directed',
    },
    rawCtx,
  );
  return { edge, band: targetBand };
}

/** Resolves a node's altitude from an explicit at_altitude edge, falling back to root-computed placement depth. */
export function resolveNodeAltitude(studioDb, { nodeId, rootNodeId = null }) {
  const explicit = studioDb.db
    .prepare(
      `SELECT n.* FROM edges e
       JOIN nodes n ON n.id = e.to_id
       WHERE e.from_id = ? AND e.kind = 'at_altitude' AND e.deleted_at IS NULL
         AND n.kind = 'altitude_band' AND n.deleted_at IS NULL
       ORDER BY e.created_at DESC LIMIT 1`,
    )
    .get(nodeId);
  if (explicit) {
    const props = safeJson(explicit.properties_json);
    return {
      source: 'explicit_band',
      band_id: explicit.id,
      level: Number(props.level ?? 1),
      label: explicit.title,
      scale: props.scale || 'default',
    };
  }
  let depth = 0;
  if (rootNodeId && rootNodeId !== nodeId) {
    const visited = new Set([rootNodeId]);
    const queue = [{ id: rootNodeId, d: 0 }];
    let found = -1;
    while (queue.length > 0 && visited.size < 2000) {
      const { id, d } = queue.shift();
      const children = studioDb.db
        .prepare('SELECT child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL')
        .all(id);
      for (const row of children) {
        if (row.child_id === nodeId) {
          found = d + 1;
          break;
        }
        if (!visited.has(row.child_id)) {
          visited.add(row.child_id);
          queue.push({ id: row.child_id, d: d + 1 });
        }
      }
      if (found >= 0) break;
    }
    depth = found >= 0 ? found : 0;
  }
  const fallbackLevel = Math.min(4, depth + 1);
  const band = DEFAULT_ALTITUDE_BANDS[fallbackLevel - 1] || DEFAULT_ALTITUDE_BANDS[3];
  return {
    source: 'depth_fallback',
    band_id: null,
    depth,
    level: band.level,
    label: band.label,
    scale: band.scale,
  };
}

/** Lists derived_from OCR/transcript/extraction nodes linked to a source media node. */
export function listDerivedMedia(studioDb, { sourceNodeId, limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  const rows = studioDb.db
    .prepare(
      `SELECT e.id AS edge_id, e.properties_json AS edge_properties_json, e.created_at AS linked_at, n.*
       FROM edges e
       JOIN nodes n ON n.id = e.from_id
       WHERE e.to_id = ? AND e.kind = 'derived_from' AND e.deleted_at IS NULL AND n.deleted_at IS NULL
       ORDER BY e.created_at ASC LIMIT ?`,
    )
    .all(sourceNodeId, cap);
  return rows.map((r) => {
    const edgeProps = safeJson(r.edge_properties_json);
    const { edge_id, edge_properties_json: _ep, linked_at, ...node } = r;
    return {
      edge_id,
      linked_at,
      extractor: edgeProps.extractor || 'local',
      timestamp_ms: edgeProps.timestamp_ms ?? null,
      end_ms: edgeProps.end_ms ?? null,
      bbox: edgeProps.bbox ?? null,
      span: edgeProps.span ?? null,
      node,
    };
  });
}

/** Creates a derived_from OCR/transcript/extraction node stamped trust_status='not checked'. */
export function createDerivedMediaNode(studioDb, repo, input, rawCtx = {}) {
  const source = repo.getNode(input.source_node_id);
  if (!source) throw new Refusal('not_found', `Source media node not found: ${input.source_node_id}`);
  const derivedNode = repo.createNode(
    {
      id: input.id,
      role: 'element',
      kind: input.kind || 'text',
      title: input.title || `Derived (${input.extractor || 'ocr'})`,
      topic: input.topic || source.topic,
      trust_status: 'not checked',
      content_json: input.content_json || { text: input.text || '' },
      properties_json: {
        ...(isPlainObject(input.properties_json) ? input.properties_json : safeJson(input.properties_json)),
        extractor: input.extractor || 'local_ocr',
        derived_kind: input.derived_kind || 'ocr',
      },
    },
    rawCtx,
  );
  const edgeProps = {
    extractor: input.extractor || 'local_ocr',
    ...(input.timestamp_ms !== undefined ? { timestamp_ms: Number(input.timestamp_ms) } : {}),
    ...(input.end_ms !== undefined ? { end_ms: Number(input.end_ms) } : {}),
    ...(input.bbox !== undefined ? { bbox: input.bbox } : {}),
    ...(input.span !== undefined ? { span: input.span } : {}),
  };
  const edge = repo.createEdge(
    {
      from_id: derivedNode.id,
      to_id: source.id,
      kind: 'derived_from',
      direction_mode: 'directed',
      properties_json: edgeProps,
    },
    rawCtx,
  );
  return { node: derivedNode, edge };
}

/** Validates one-way Tier 1 -> Tier 2 external_ref payload { target_tier, target_node_id, snapshot_hash }. */
export function validateExternalRefPayload(input) {
  if (!isPlainObject(input)) throw new Refusal('schema', 'external_ref payload must be an object.');
  const targetTier = input.target_tier || 'tier2_research';
  if (targetTier !== 'tier2_research') {
    throw new Refusal('privacy', 'external_ref stubs are strictly one-way Tier 1 -> tier2_research.');
  }
  if (!isSafeId(input.target_node_id)) {
    throw new Refusal('schema', `Invalid external_ref target_node_id: ${String(input.target_node_id)}`);
  }
  const snapshotHash = assertHex64(input.snapshot_hash, 'snapshot_hash');
  return {
    target_tier: targetTier,
    target_node_id: input.target_node_id,
    snapshot_hash: snapshotHash,
  };
}

/** Creates a local external_ref stub node strictly inside Tier 1 private.sqlite with zero Tier 2 coupling. */
export function createExternalRefStub(studioDb, repo, input, rawCtx = {}) {
  if (studioDb.privacyTier !== 'tier1_private') {
    throw new Refusal(
      'forbidden',
      'One-way external_ref stubs may only be created in Tier 1 private vault (zero Tier 2 -> Tier 1 links).',
    );
  }
  const ref = validateExternalRefPayload(input);
  return repo.createNode(
    {
      id: input.id,
      role: 'element',
      kind: 'external_ref',
      title: input.title || `Ref: ${ref.target_node_id}`,
      topic: input.topic || 'default',
      content_json: canonicalJson(ref),
      properties_json: {
        ...(isPlainObject(input.properties_json) ? input.properties_json : safeJson(input.properties_json)),
        one_way: true,
        target_tier: ref.target_tier,
      },
    },
    rawCtx,
  );
}

/** Lists local external_ref stub nodes without touching any other tier's database. */
export function listExternalRefs(studioDb, { topic = null, limit = 200 } = {}) {
  const cap = Math.min(Math.max(1, Number(limit) || 200), 1000);
  if (topic) {
    return studioDb.db
      .prepare(
        "SELECT * FROM nodes WHERE kind = 'external_ref' AND topic = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ?",
      )
      .all(topic, cap);
  }
  return studioDb.db
    .prepare("SELECT * FROM nodes WHERE kind = 'external_ref' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ?")
    .all(cap);
}
