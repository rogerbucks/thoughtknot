// Altitude Bands UI/resolver, Inline Derived Media Drawer, and One-Way Tier 1->Tier 2 external_ref Card (#3115 Slice 5).
// Zero-dependency ES module.

import { wordsFor } from './words.js';

const say = wordsFor('altitudeAndMedia', {
  strategy: 'Strategy',
  area: 'Area',
  detail: 'Detail',
  raw: 'Raw',
  level: 'Level {level}',
  badge: 'L{level} · {name}',
  chosen: 'Explicit altitude band ({scale})',
  fromDepth: 'Computed from root depth ({depth})',
  derived: 'Derived OCR / Transcript ({count})',
  noDerived: 'No derived OCR, transcript, or extraction nodes yet.',
  notChecked: 'not checked',
  isChecked: 'checked',
  seconds: '{count}s',
  tiers: 'Tier 1 → {tier}',
  stub: 'Stub target: {target} · hash: {hash}',
  unset: 'unset',
});

/** The levels from the top down, by the key of the name of each. */
const LEVELS = ['strategy', 'area', 'detail', 'raw'];

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function safeJson(raw, fallback = {}) {
  if (raw && typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return fallback;
  }
}

const bandLinks = new WeakMap();
/** What is linked to an altitude band. Worked out once for each list of links, because every item asks. */
function bandLinksOf(edges) {
  if (!bandLinks.has(edges)) {
    const links = edges.filter((e) => !e.deleted_at && e.kind === 'at_altitude');
    bandLinks.set(
      edges,
      Map.groupBy(links, (e) => e.from_id),
    );
  }
  return bandLinks.get(edges);
}

const depths = new WeakMap();
/** How deep each item is under the root. Worked out once for each list of placements. */
function depthsUnder(rootNodeId, placements) {
  const known = depths.get(placements);
  if (known?.rootNodeId === rootNodeId) return known.byId;
  const byParent = Map.groupBy(
    placements.filter((p) => !p.deleted_at),
    (p) => p.parent_id,
  );
  // A list that is added to while it is walked, so the nearest place of an item comes first.
  const byId = new Map([[rootNodeId, 0]]);
  for (const [id, depth] of byId) {
    for (const { child_id: child } of byParent.get(id) || []) if (!byId.has(child)) byId.set(child, depth + 1);
  }
  depths.set(placements, { rootNodeId, byId });
  return byId;
}

/** Resolves a node's altitude from an explicit at_altitude edge or falls back to root-computed depth. */
export function resolveAltitudeForNode({
  nodeId,
  rootNodeId = null,
  nodesById = new Map(),
  edges = [],
  placements = [],
}) {
  const explicitEdge = bandLinksOf(edges)
    .get(nodeId)
    ?.find((e) => nodesById.get(e.to_id)?.kind === 'altitude_band');
  if (explicitEdge) {
    const band = nodesById.get(explicitEdge.to_id);
    const props = safeJson(band.properties_json);
    return {
      source: 'explicit_band',
      band_id: band.id,
      level: Number(props.level ?? 1),
      label: band.title || say('level', { level: props.level ?? 1 }),
      scale: props.scale || 'default',
    };
  }
  const depth = rootNodeId ? (depthsUnder(rootNodeId, placements).get(nodeId) ?? 0) : 0;
  const at = Math.min(LEVELS.length - 1, depth);
  return {
    source: 'depth_fallback',
    band_id: null,
    depth,
    level: at + 1,
    label: say(LEVELS[at]),
    scale: 'default',
  };
}

/** Renders a compact Altitude Band badge pill (`L1 · Strategy`). */
export function renderAltitudeBadge(doc, altitude) {
  if (!altitude) return null;
  const pill = mk(
    doc,
    'span',
    `tk-altitude-pill ${altitude.source === 'explicit_band' ? 'is-explicit' : 'is-fallback'}`,
    say('badge', { level: altitude.level, name: altitude.label }),
  );
  pill.title =
    altitude.source === 'explicit_band'
      ? say('chosen', { scale: altitude.scale })
      : say('fromDepth', { depth: altitude.depth ?? 0 });
  return pill;
}

/** Finds all derived_from OCR/transcript/extraction nodes linked to a source media node. */
export function findDerivedNodesForMedia(mediaNodeId, nodesById = new Map(), edges = []) {
  const out = [];
  for (const e of edges) {
    if (e.deleted_at || e.kind !== 'derived_from' || e.to_id !== mediaNodeId) continue;
    const derived = nodesById.get(e.from_id);
    if (!derived || derived.deleted_at) continue;
    const props = safeJson(e.properties_json);
    out.push({
      edge: e,
      node: derived,
      extractor: props.extractor || safeJson(derived.properties_json).extractor || 'local',
      timestamp_ms: props.timestamp_ms ?? null,
      end_ms: props.end_ms ?? null,
      bbox: props.bbox ?? null,
    });
  }
  return out.sort((a, b) => (Number(a.timestamp_ms) || 0) - (Number(b.timestamp_ms) || 0));
}

const checkedWord = (status) =>
  !status || status === 'not checked' ? say('notChecked') : status === 'official' ? say('isChecked') : status;

/** Renders an inline Derived Media Drawer under a media node displaying derived_from nodes. */
export function renderDerivedMediaDrawer({ doc = globalThis.document, mediaNode, derivedItems = [], callbacks = {} }) {
  const details = mk(doc, 'details', 'tk-derived-drawer');
  const summary = mk(doc, 'summary', 'tk-derived-summary', say('derived', { count: derivedItems.length }));
  details.appendChild(summary);
  if (derivedItems.length === 0) {
    details.appendChild(mk(doc, 'p', 'muted', say('noDerived')));
    return details;
  }
  const list = mk(doc, 'ul', 'tk-derived-list');
  for (const item of derivedItems) {
    const li = mk(doc, 'li', 'tk-derived-item');
    const head = mk(doc, 'div', 'tk-derived-item-head');
    head.appendChild(mk(doc, 'strong', '', item.node.title || item.node.id));
    head.appendChild(mk(doc, 'span', 'badge', checkedWord(item.node.trust_status)));
    head.appendChild(mk(doc, 'span', 'muted', item.extractor));
    if (item.timestamp_ms !== null && item.timestamp_ms !== undefined) {
      const tsBtn = mk(doc, 'button', 'btn-tiny', say('seconds', { count: Math.floor(item.timestamp_ms / 1000) }));
      tsBtn.type = 'button';
      tsBtn.onclick = (ev) => {
        ev.stopPropagation();
        callbacks.onSeekTimestamp?.(item.timestamp_ms, mediaNode?.id);
      };
      head.appendChild(tsBtn);
    }
    li.appendChild(head);
    const content = safeJson(item.node.content_json);
    const excerpt = content.text || content.note || content.summary || '';
    if (excerpt) li.appendChild(mk(doc, 'p', 'tk-derived-excerpt', excerpt));
    li.onclick = (ev) => {
      ev.stopPropagation();
      callbacks.onSelect?.(item.node.id);
    };
    list.appendChild(li);
  }
  details.appendChild(list);
  return details;
}

/** Parses one-way Tier 1 -> Tier 2 external_ref stub payload safely with zero Tier 2 lookups. */
export function parseExternalRef(node) {
  const content = safeJson(node?.content_json);
  return {
    target_tier: content.target_tier || 'tier2_research',
    target_node_id: content.target_node_id || '',
    snapshot_hash: content.snapshot_hash || '',
  };
}

/** Renders a one-way Tier 1 -> Tier 2 external_ref stub card (strictly local, zero Tier 2 coupling). */
export function renderExternalRefCard({ doc = globalThis.document, node, callbacks = {} }) {
  const ref = parseExternalRef(node);
  const card = mk(doc, 'article', 'tk-element tk-external-ref');
  card.dataset.nodeId = node.id;
  card.dataset.quicklookType = 'external_ref';
  card.dataset.quicklookId = node.id;
  card.tabIndex = 0;

  const head = mk(doc, 'div', 'tk-ext-ref-head');
  head.appendChild(mk(doc, 'span', 'tk-ext-ref-title', `↗ ${node.title || ref.target_node_id || node.id}`));
  head.appendChild(mk(doc, 'span', 'badge', say('tiers', { tier: ref.target_tier })));
  card.appendChild(head);
  card.appendChild(
    mk(
      doc,
      'p',
      'muted',
      say('stub', { target: ref.target_node_id || say('unset'), hash: ref.snapshot_hash?.slice(0, 12) || '—' }),
    ),
  );
  card.onclick = (ev) => {
    ev.stopPropagation();
    callbacks.onSelect?.(node.id);
  };
  return card;
}
