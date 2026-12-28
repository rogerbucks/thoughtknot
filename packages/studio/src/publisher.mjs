// Host-free Publisher Page Composition Engine (Content != Placement != Layout).
// - Resolves single-element placements and spec/36 string-query livelists without mutating canonical content.
// - Supports Spawn-and-Link crystallisation (derived_from relations + region_box/text_block_range spans).
// - Enforces opaque Tier 1 stubs (private_ref_id never leaks private text).

import { PresetRegistry, resolveBlockLayout } from './presets.mjs';
import { Refusal, isSafeId, validateSpan } from './schema.mjs';

/**
 * Parses spec/36 livelist query strings such as:
 *   "store:risks severity:high trust:official"
 * into deterministic key/value filters plus free-text tokens.
 */
export function parseLiveListQuery(rawQuery) {
  const filters = {};
  const terms = [];
  const tokens = String(rawQuery || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  for (const tok of tokens) {
    const idx = tok.indexOf(':');
    if (idx > 0 && idx < tok.length - 1) {
      const key = tok.slice(0, idx).toLowerCase();
      const val = tok.slice(idx + 1).toLowerCase();
      filters[key] = val;
    } else {
      terms.push(tok.toLowerCase());
    }
  }
  return { filters, terms };
}

export function evaluateLiveList(queryStr, recordsByStore = {}) {
  const { filters, terms } = parseLiveListQuery(queryStr);
  const storeNames = filters.store ? [filters.store] : Object.keys(recordsByStore);
  const matches = [];

  for (const store of storeNames) {
    const list = Array.isArray(recordsByStore[store]) ? recordsByStore[store] : [];
    for (const rec of list) {
      if (!rec || rec.deleted) continue;
      let ok = true;
      for (const [k, want] of Object.entries(filters)) {
        if (k === 'store') continue;
        const val =
          k === 'trust'
            ? (rec.trust_status ?? rec.status)
            : k === 'lifecycle'
              ? (rec.lifecycle_status ?? rec.status)
              : (rec[k] ?? rec.properties?.[k]);
        if (String(val ?? '').toLowerCase() !== want) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (terms.length > 0) {
        const hay = JSON.stringify(rec).toLowerCase();
        if (!terms.every((t) => hay.includes(t))) continue;
      }
      matches.push({ store, record: rec });
    }
  }
  return matches;
}

function inferRendererKind(store, record, placement) {
  if (placement?.el?.c === 'livelists') return record?.view === 'table' ? 'table' : 'card';
  if (store === 'boardels') {
    if (record?.kind === 'ink') return 'ink';
    if (record?.kind === 'image') return 'image';
    return 'prose';
  }
  if (record?.unstructured?.asset_ref || record?.kind === 'image') return 'image';
  if (record?.unstructured?.ink_pts || record?.kind === 'ink') return 'ink';
  if (record?.unstructured?.body_md && (!record?.properties || Object.keys(record.properties).length === 0)) {
    return 'prose';
  }
  return 'card';
}

/**
 * Composes a Publisher Page view-model from canonical content, placements, livelists, layouts, and preset.
 * Pure function: never mutates inputs.
 */
export function composePage({
  page,
  placements = [],
  livelists = [],
  layouts = [],
  recordsByStore = {},
  annotations = [],
  registry = new PresetRegistry(),
  presetIdOverride = null,
}) {
  if (!page || !page.id) throw new Refusal('schema', 'composePage requires a page with id.');
  const preset = registry.get(presetIdOverride || page.preset_id || 'tufte-doc');

  const livelistById = new Map(livelists.map((l) => [l.id, l]));
  const layoutByEl = new Map();
  for (const lay of layouts) {
    if (lay && lay.page === page.id && lay.el?.id) {
      layoutByEl.set(`${lay.el.c}:${lay.el.id}`, lay);
    }
  }

  const pagePlacements = placements
    .filter((p) => p && p.page === page.id && !p.in)
    .slice()
    .sort((a, b) => (a.at || 0) - (b.at || 0));

  const blocks = [];
  for (const plc of pagePlacements) {
    const store = plc.el?.c;
    const elId = plc.el?.id;
    if (!store || !elId) continue;

    const layoutOverride = layoutByEl.get(`${store}:${elId}`) || null;

    if (store === 'livelists') {
      const ll = livelistById.get(elId);
      if (!ll) continue;
      const rows = evaluateLiveList(ll.query, recordsByStore);
      const rendererKind = ll.view === 'table' ? 'table' : ll.view === 'roadmap' ? 'roadmap' : 'card';
      blocks.push({
        placementId: plc.id,
        section: plc.section || null,
        kind: 'livelist',
        sourceRef: { store: 'livelists', id: ll.id },
        title: ll.title || ll.query,
        query: ll.query,
        rows,
        layout: resolveBlockLayout(preset, rendererKind, layoutOverride),
        marginNotes: [],
        privateStub: null,
      });
      continue;
    }

    const storeList = Array.isArray(recordsByStore[store]) ? recordsByStore[store] : [];
    const rec = storeList.find((r) => r && (r.id === elId || r.itemId === elId));
    if (!rec) continue;

    const rendererKind = inferRendererKind(store, rec, plc);
    const marginNotes = annotations.filter((a) => a && a.store === store && a.itemId === elId);
    const privateStub = rec.private_ref_id
      ? { private_ref_id: rec.private_ref_id, label: 'Private dependency — open in Local PWA' }
      : null;

    blocks.push({
      placementId: plc.id,
      section: plc.section || null,
      kind: 'element',
      sourceRef: { store, id: elId },
      record: rec,
      layout: resolveBlockLayout(preset, rendererKind, layoutOverride),
      marginNotes,
      privateStub,
    });
  }

  return {
    pageId: page.id,
    title: page.title || page.id,
    preset,
    grid: { ...preset.grid },
    print: { ...preset.print },
    blocks,
  };
}

/**
 * Spawn-and-Link crystallisation helper (Decision 8B):
 * Keeps the raw unstructured source untouched and builds a new typed record + derived_from relation
 * linked through a validated provenance span.
 */
export function buildSpawnedRecord({
  sourceStore,
  sourceId,
  targetStore,
  targetId,
  title,
  topic = 'workspace-main',
  properties = {},
  span = null,
}) {
  if (!isSafeId(sourceId) || !isSafeId(targetId)) {
    throw new Refusal('schema', 'sourceId and targetId must be safe IDs.');
  }
  const normalizedSpan = span
    ? { ...span, source_file: span.source_file || `record:${sourceStore}/${sourceId}` }
    : {
        span_id: `sp-${sourceId}-${targetId}`,
        type: 'card_block',
        source_file: `record:${sourceStore}/${sourceId}`,
        block_id: sourceId,
      };
  validateSpan(normalizedSpan, 0);

  const record = {
    id: targetId,
    store: targetStore,
    topic,
    title: String(title || '').trim() || targetId,
    trust_status: 'not checked',
    lifecycle_status: 'active',
    properties: { ...properties },
    spans: [normalizedSpan],
  };

  const relation = {
    id: `rel-derived-${targetId}-${sourceId}`,
    topic,
    from: `${targetStore}/${targetId}`,
    to: `${sourceStore}/${sourceId}`,
    kind: 'derived_from',
    label: 'derived from',
    trust_status: 'not checked',
  };

  return { record, relation };
}
