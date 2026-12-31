// Stage 4 Backend: Multi-media unified blocks (#3120) & Object-attached Ink Anywhere (#3121).
// Enforces Tier 1 / Tier 2 privacy boundaries on embedded media blocks and anchors Ink strokes cleanly.

import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { containsPrivatePathSegment, isSafeMediaUrl } from './core-security.mjs';
import { withPens } from '../web/ink-pens.js';
import { isPen } from '../web/ink-style.js';
import { keepFirsts } from './core-repo-ink-first.mjs';
import { saveMarks } from './core-repo-marks.mjs';
import { leaveSketch } from './core-repo-sketch.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const UNIFIED_MEDIA_KINDS = new Set(['note', 'text', 'comment', 'data', 'media']);
const VALID_BLOCK_TYPES = new Set(['rich_text', 'text', 'image', 'file', 'audio', 'video', 'data', 'map_chip']);
/** A canvas goes a million to each side, and what it is in comes on top of that. */
const MOST = 2_100_000;
const PRIVATE_PATH_FIELDS = ['src', 'url', 'path', 'href'];

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

function isTier1PrivacyTag(val) {
  const s = String(val || '').toLowerCase();
  return s === 'tier1_private' || s === 'private' || s === 'tier1';
}

function hasPrivateMediaRef(raw) {
  return PRIVATE_PATH_FIELDS.some((field) => containsPrivatePathSegment(raw[field]));
}

function hasUnsafeMediaUrl(raw) {
  return PRIVATE_PATH_FIELDS.some((field) => !isSafeMediaUrl(raw[field]));
}

/** Validates multi-media blocks and enforces Tier 1 / Tier 2 privacy boundaries and safe URL schemes. */
export function validateMediaBlocks(blocks, { privacyTier }) {
  if (!Array.isArray(blocks)) throw new Refusal('schema', 'blocks must be an array.');
  const normalized = [];
  for (const raw of blocks) {
    if (!isPlainObject(raw)) throw new Refusal('schema', 'Each media block must be an object.');
    const type = String(raw.type || '').trim();
    if (!VALID_BLOCK_TYPES.has(type)) {
      throw new Refusal('schema', `Unsupported media block type: ${type || '(empty)'}`);
    }
    const blockTier = raw.privacy_tier || null;
    if (privacyTier === 'tier2_research' && (isTier1PrivacyTag(blockTier) || hasPrivateMediaRef(raw))) {
      throw new Refusal('forbidden', 'Tier 1 private media cannot be embedded inside a Tier 2 research node.');
    }
    if (hasUnsafeMediaUrl(raw)) {
      throw new Refusal(
        'schema',
        'Media block URL must use https://, data:image|audio|video/*, or a safe relative path.',
      );
    }
    normalized.push({
      ...raw,
      type,
      privacy_tier: blockTier || privacyTier,
    });
  }
  return normalized;
}

/**
 * Updates or appends multi-media blocks and structured data fields on a Note, Comment, Data, or Media node.
 * Replacing the blocks needs the version they were read from. Adding to them doesn't, as nothing is lost.
 */
export function updateNodeMultimediaBlocks(
  studioDb,
  repo,
  nodeId,
  { expectedRev, blocks = null, appendBlocks = null, fields = null } = {},
  rawCtx = {},
) {
  const existing = studioDb.db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(nodeId);
  if (!existing) throw new Refusal('not_found', `Node not found: ${nodeId}`);
  if (!UNIFIED_MEDIA_KINDS.has(existing.kind)) {
    throw new Refusal('schema', `Node kind "${existing.kind}" does not support unified multi-media blocks.`);
  }

  if (blocks !== null && !Number.isInteger(Number(expectedRev ?? NaN))) {
    throw new Refusal('precondition', 'expected_rev (positive integer) is required to replace the blocks of a note.');
  }

  const content = safeJson(existing.content_json);
  const currentBlocks = Array.isArray(content.blocks) ? content.blocks : [];
  let nextBlocks = currentBlocks;

  if (blocks !== null) {
    nextBlocks = validateMediaBlocks(blocks, { privacyTier: studioDb.privacyTier });
  } else if (appendBlocks !== null) {
    const added = validateMediaBlocks(appendBlocks, { privacyTier: studioDb.privacyTier });
    nextBlocks = [...currentBlocks, ...added];
  }

  const nextFields = isPlainObject(fields)
    ? { ...(isPlainObject(content.fields) ? content.fields : {}), ...fields }
    : content.fields;
  const nextContent = {
    ...content,
    blocks: nextBlocks,
    ...(nextFields !== undefined ? { fields: nextFields } : {}),
  };

  const rev = expectedRev !== undefined && expectedRev !== null ? Number(expectedRev) : existing.rev;
  return repo.updateNode(nodeId, rev, { content_json: nextContent }, rawCtx);
}

/** A pen can make a line neat as it is drawn. How it was really drawn is kept beside it, as after Tidy. */
function keepDrawn(repo, db, drawing, ids, strokes, ctx) {
  const read = db.prepare('SELECT * FROM ink_strokes WHERE stroke_id = ?');
  const was = new Map();
  strokes.forEach(({ first_path: path, path_json: now }, i) => {
    if (path === undefined) return;
    const isPath = Array.isArray(path) && path.length === now?.length && path.every((p) => isPoint(p));
    if (!isPath) throw new Refusal('schema', 'first_path must have as many points as path_json.');
    was.set(ids[i], { ...read.get(ids[i]), path_json: path });
  });
  keepFirsts(repo, db, drawing, { was, tidied: [...was.keys()], gone: [] }, ctx);
}
const isPoint = (p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite);

function normalizeInkStrokes(inkNodeId, rawStrokes, last = 0) {
  return rawStrokes.map((s, idx) => {
    const pts = Array.isArray(s.path_json) ? s.path_json : Array.isArray(s.points) ? s.points : [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      const x = Array.isArray(pt) ? Number(pt[0]) : Number(pt?.x);
      const y = Array.isArray(pt) ? Number(pt[1]) : Number(pt?.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (!Number.isFinite(minX)) minX = minY = maxX = maxY = 0;
    return {
      ink_node_id: inkNodeId,
      seq: last === 0 && Number.isInteger(s.seq) ? s.seq : last + idx + 1,
      coord_unit: s.coord_unit || 'norm',
      page: s.page ?? null,
      ref_w: s.ref_w ?? null,
      ref_h: s.ref_h ?? null,
      min_x: s.min_x ?? minX,
      min_y: s.min_y ?? minY,
      max_x: s.max_x ?? maxX,
      max_y: s.max_y ?? maxY,
      path_json: pts,
      color: s.color || '#facc15',
      width: Math.max(0.5, Number(s.width) || 2.5),
    };
  });
}

/** What a drawing on a whole note can be on at most. */
const MOST_ANCHORS = 50;
const isAnchors = (on) =>
  Array.isArray(on) &&
  on.length > 0 &&
  on.length <= MOST_ANCHORS &&
  on.every(
    (one) =>
      isPlainObject(one) &&
      typeof one.id === 'string' &&
      one.id !== '' &&
      one.id.length <= 200 &&
      (one.place === undefined || (typeof one.place === 'string' && one.place !== '' && one.place.length <= 200)) &&
      [one.x, one.y].every((n) => Number.isFinite(n) && Math.abs(n) <= MOST),
  );

const isStart = (at) =>
  Array.isArray(at) && at.length === 2 && at.every((n) => Number.isInteger(n) && Math.abs(n) <= MOST);
const anchorOf = ({ id, place, x, y }) => ({ id, ...(place ? { place } : {}), x, y });

/** Keeps which items a drawing on a whole note is on from now on. None makes it stay where it was drawn. */
export function keepAnchors(repo, drawing, anchors, ctx) {
  if (!Array.isArray(anchors) || (anchors.length > 0 && !isAnchors(anchors))) {
    throw new Refusal('schema', 'anchors must say which items the drawing is on, and where those were.');
  }
  const node = repo.getNode(drawing);
  const own = safeJson(node?.properties_json);
  if (own.kept?.as !== 'page') return;
  const { on: was, ...kept } = own.kept;
  const on = anchors.map(anchorOf);
  if (isDeepStrictEqual(was ?? [], on)) return;
  repo.updateNode(
    drawing,
    node.rev,
    { properties_json: { ...own, kept: { ...kept, ...(on.length ? { on } : {}) } } },
    ctx,
  );
}

/** A line that is added can go over more items, and then the drawing is on those as well. */
function addAnchors(repo, inkNode, more, ctx) {
  const had = safeJson(inkNode.properties_json).kept?.on ?? [];
  const isHere = (one) => had.some(({ id, place }) => (one.place && place ? one.place === place : one.id === id));
  keepAnchors(repo, inkNode.id, [...had, ...more.filter((one) => !isHere(one))].slice(0, MOST_ANCHORS), ctx);
}

/**
 * How what a picture is on keeps its shape: `as` an item or a page, as wide as `w`, and for a page the `layout` it had.
 * `thin` is a page with its items under each other, as a grid has on a phone. `on` has the items that the picture goes
 * over, and where they were in the note. `start` is where a canvas started in it, and `col` how wide its column was.
 */
export function readKept(kept) {
  if (kept === undefined || kept === null) return null;
  const isRight =
    isPlainObject(kept) &&
    ['card', 'page'].includes(kept.as) &&
    Number.isFinite(kept.w) &&
    kept.w > 0 &&
    kept.w <= MOST &&
    (kept.layout === undefined || /^[a-z_]{1,40}$/.test(kept.layout)) &&
    (kept.tab === undefined || (typeof kept.tab === 'string' && kept.tab !== '' && kept.tab.length <= 200)) &&
    (kept.on === undefined || isAnchors(kept.on)) &&
    (kept.start === undefined || isStart(kept.start)) &&
    (kept.col === undefined || (Number.isInteger(kept.col) && kept.col > 0 && kept.col <= 1e4)) &&
    ['thin', 'sized'].every((key) => kept[key] === undefined || typeof kept[key] === 'boolean');
  if (!isRight) throw new Refusal('schema', 'kept must say what the drawing is on, and how wide that is.');
  const { as, w, layout, tab, thin, sized, start, col } = kept;
  const on = kept.on?.map(anchorOf);
  const said = Object.entries({ layout, tab, thin, sized, on, start, col }).filter(([, value]) => value);
  return { as, w, ...Object.fromEntries(said) };
}

/** Keeps the pens that some lines of a drawing have from now on, by the id of the line. Null is the plain pen. */
export function keepPens(repo, db, drawing, pens, ctx) {
  if (Object.keys(pens).length === 0) return;
  if (!Object.values(pens).every((pen) => pen === null || isPen(pen))) {
    throw new Refusal('schema', 'pen must say how the line looks, with choices that the app has.');
  }
  const node = repo.getNode(drawing);
  // Also the ones that were rubbed out, because Undo can bring those back.
  const ids = db
    .prepare('SELECT stroke_id AS id FROM ink_strokes WHERE ink_node_id = ?')
    .all(drawing)
    .map(({ id }) => id);
  const was = safeJson(node.properties_json);
  const now = withPens(was, ids, pens);
  if (!isDeepStrictEqual(was, now)) repo.updateNode(drawing, node.rev, { properties_json: now }, ctx);
}

/** A picture is drawn in the measure of what it is on, so a line can only be added to it there. */
function assertSameTarget(db, inkNode, targetId) {
  if (!safeJson(inkNode.properties_json).kept) return;
  const isOn = db.prepare(
    "SELECT 1 FROM edges WHERE from_id = ? AND to_id = ? AND kind = 'annotates' AND deleted_at IS NULL",
  );
  if (!isOn.get(inkNode.id, targetId)) throw new Refusal('conflict', 'This drawing is on something else now.');
}

/**
 * Atomically creates (or reuses) an Ink annotation node anchored to any target Container, Note, Page, or Media
 * via an `annotates` edge (`anchor_space: 'element' | 'container'`) and inserts its `ink_strokes`.
 */
export function createObjectAttachedInk(studioDb, repo, input = {}, rawCtx = {}) {
  const targetId = String(input.target_id || '').trim();
  if (!targetId) throw new Refusal('schema', 'target_id is required for object-attached Ink.');
  const rawStrokes = Array.isArray(input.strokes) ? input.strokes : [];
  if (rawStrokes.length === 0) throw new Refusal('schema', 'At least one ink stroke is required.');
  const kept = readKept(input.kept);
  const txCtx = { ...rawCtx, txId: rawCtx.txId || crypto.randomUUID() };

  return studioDb.writeImmediate((db) => {
    const target = db.prepare('SELECT * FROM nodes WHERE id = ? AND deleted_at IS NULL').get(targetId);
    if (!target) throw new Refusal('not_found', `Ink target node not found: ${targetId}`);

    const anchorSpace = input.anchor_space || (target.role === 'container' ? 'container' : 'element');
    if (anchorSpace !== 'element' && anchorSpace !== 'container') {
      throw new Refusal('schema', `Invalid anchor_space "${anchorSpace}". Use "element" or "container".`);
    }

    // Bind repo writes to the active writeImmediate connection so node, edge, and strokes commit atomically.
    const txDb = {
      db,
      privacyTier: studioDb.privacyTier,
      writeImmediate: (fn) => ({ result: fn(db), changeSeq: studioDb.changeSeq() }),
    };
    const txRepo = Object.create(repo, { studioDb: { value: txDb } });

    let inkNode;
    let edge = null;
    if (input.ink_node_id) {
      inkNode = db
        .prepare("SELECT * FROM nodes WHERE id = ? AND kind = 'ink' AND deleted_at IS NULL")
        .get(input.ink_node_id);
      if (!inkNode) throw new Refusal('not_found', `Ink node not found: ${input.ink_node_id}`);
      assertSameTarget(db, inkNode, target.id);
      if (kept?.on) addAnchors(txRepo, inkNode, kept.on, txCtx);
    } else {
      inkNode = txRepo.createNode(
        {
          role: 'element',
          kind: 'ink',
          title: String(input.title || `Ink on ${target.title || target.id}`),
          topic: target.topic || 'default',
          context_id: target.context_id ?? null,
          content_json: { target_id: target.id, anchor_space: anchorSpace },
          properties_json: { ink_tool: 'global_review', ...(kept ? { kept } : {}) },
        },
        txCtx,
      );
      edge = txRepo.createEdge(
        {
          from_id: inkNode.id,
          to_id: target.id,
          kind: 'annotates',
          anchor_space: anchorSpace,
          anchor_json: input.anchor_json ?? null,
        },
        txCtx,
      );
    }

    // Lines that are added to a drawing come after the ones it has, also after those that Undo can bring back.
    const { last } = db.prepare('SELECT MAX(seq) AS last FROM ink_strokes WHERE ink_node_id = ?').get(inkNode.id);
    const strokeIds = txRepo.createInkStrokes(normalizeInkStrokes(inkNode.id, rawStrokes, last ?? 0), txCtx);
    // Those without one say so, because the drawing they are added to can have a pen of its own.
    const pens = Object.fromEntries(strokeIds.map((id, i) => [id, rawStrokes[i].pen ?? null]));
    keepPens(txRepo, db, inkNode.id, pens, txCtx);
    keepDrawn(txRepo, db, inkNode.id, strokeIds, rawStrokes, txCtx);
    if (input.sketch) leaveSketch(txRepo, target, input.sketch, txCtx);
    // The words it is drawn on, when it is a ring, a line under them or a line through them.
    const on = input.on ? putOnWords(txRepo, target, inkNode.id, input.on, txCtx) : {};
    return { ink_node: inkNode, edge, stroke_ids: strokeIds, ...on };
  }).result;
}

export function putOnWords(repo, target, drawing, on, ctx) {
  if (!isPlainObject(on)) throw new Refusal('schema', 'on must be an object.');
  const { drawings } = saveMarks(
    repo,
    { node_id: target.id, expected_rev: target.rev, add: [{ ...on, drawing }] },
    ctx,
  );
  return { on: drawings.find((one) => one.id === on.id) };
}

/** Lists all non-deleted Ink annotations and strokes anchored to a specific target node. */
export function listInkForTarget(studioDb, targetId, { anchorSpace = null } = {}) {
  const edges = studioDb.db
    .prepare(
      `SELECT * FROM edges
       WHERE to_id = ? AND kind = 'annotates' AND deleted_at IS NULL
       ORDER BY created_at ASC`,
    )
    .all(targetId)
    .filter((e) => !anchorSpace || e.anchor_space === anchorSpace);

  const inkNodeIds = [...new Set(edges.map((e) => e.from_id))];
  const inkNodes = inkNodeIds
    .map((id) =>
      studioDb.db.prepare("SELECT * FROM nodes WHERE id = ? AND kind = 'ink' AND deleted_at IS NULL").get(id),
    )
    .filter(Boolean);
  const validInkSet = new Set(inkNodes.map((n) => n.id));
  const validEdges = edges.filter((e) => validInkSet.has(e.from_id));

  const strokes = [];
  for (const id of validInkSet) {
    const rows = studioDb.db
      .prepare('SELECT * FROM ink_strokes WHERE ink_node_id = ? AND deleted_at IS NULL ORDER BY seq ASC, stroke_id ASC')
      .all(id);
    strokes.push(...rows);
  }
  return { target_id: targetId, ink_nodes: inkNodes, edges: validEdges, strokes };
}
