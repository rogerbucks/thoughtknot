// Browser ES module: Safe DOM renderer for ThoughtKnot Publisher Pages.
// - Zero innerHTML: uses createElement + textContent exclusively.
// - Renders Tufte Doc (margin notes), Magazine Brief (float/wrap), Dashboard Grid, and Print/PDF.
// - Builds an automatic live Publisher Page from the active workspace when no custom placements exist.

import { isBodyControlClick, renderMarkdownBody } from './markdown-body.js';
import { wordsFor } from './words.js';

const say = wordsFor('publisherPage', {
  empty: 'Nothing is laid out on this page yet. Everything you have written is in Notes.',
  emptyCurated: 'No resolved blocks on this curated page yet.',
  store: 'Store',
  item: 'Item',
  trustOrStatus: 'Trust / Status',
  private: 'Private dependency — open in Local PWA',
  inkPoints: { one: 'Canvas Ink ({count} pt)', other: 'Canvas Ink ({count} pts)' },
  inkStrokes: { one: 'Canvas Ink ({count} stroke)', other: 'Canvas Ink ({count} strokes)' },
  goals: 'Mission Goals ({number})',
  title: 'Title',
  trust: 'Trust',
  status: 'Status',
  risks: 'Open Risks & Research Questions ({number})',
  type: 'Type',
  summary: 'Summary',
  trustOrPriority: 'Trust / Priority',
  risk: 'Risk',
  question: 'Question',
});
const sayPreset = wordsFor('publisherPresets', {
  'tufte-doc': 'Tufte Doc (Margin Notes)',
  'magazine-brief': '2-Col Magazine Brief',
  'dashboard-grid': 'Executive Dashboard Grid',
  'freeform-canvas': 'Freeform Ink Canvas',
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const NOTE_BADGE = { note: 'ℹ', action: '⚡', proposal: '✎' };

export const PRESET_DEFS = Object.freeze({
  'tufte-doc': { preset_id: 'tufte-doc', margin_rail: true },
  'magazine-brief': { preset_id: 'magazine-brief', margin_rail: false },
  'dashboard-grid': { preset_id: 'dashboard-grid', margin_rail: false },
  'freeform-canvas': { preset_id: 'freeform-canvas', margin_rail: false },
});

function evaluateLiveListQuery(queryStr, recordsByStore = {}) {
  const filters = {};
  const terms = [];
  for (const tok of String(queryStr || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)) {
    const idx = tok.indexOf(':');
    if (idx > 0 && idx < tok.length - 1) {
      filters[tok.slice(0, idx).toLowerCase()] = tok.slice(idx + 1).toLowerCase();
    } else {
      terms.push(tok.toLowerCase());
    }
  }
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

function resolveCuratedSpanWrap(presetId, kind, layoutOverride = null) {
  let span = 'full';
  let wrap = 'break';
  if (presetId === 'magazine-brief') {
    if (kind === 'image') [span, wrap] = ['float-right', 'around'];
    else if (kind === 'ink') [span, wrap] = ['float-left', 'around'];
    else if (kind === 'table' || kind === 'livelist') [span, wrap] = ['full', 'break'];
    else [span, wrap] = ['half', 'around'];
  } else if (presetId === 'dashboard-grid') {
    if (kind === 'ink') [span, wrap] = ['half', 'break'];
    else if (kind === 'table' || kind === 'livelist') [span, wrap] = ['full', 'break'];
    else [span, wrap] = ['third', 'break'];
  } else if (presetId === 'freeform-canvas') {
    span = kind === 'ink' ? 'full' : 'third';
    wrap = 'break';
  }
  if (layoutOverride?.span) span = layoutOverride.span;
  if (layoutOverride?.wrap) wrap = layoutOverride.wrap;
  return { span, wrap };
}

function groupConsecutiveSections(blocks) {
  const groups = [];
  let current = null;
  for (const blk of blocks) {
    const label = blk.section || null;
    if (!current || current.title !== label) {
      current = { title: label, blocks: [] };
      groups.push(current);
    }
    current.blocks.push(blk);
  }
  return groups;
}

function inferCuratedKind(store, rec) {
  if (store === 'boardels' && rec?.kind === 'ink' && Array.isArray(rec.pts) && rec.pts.length > 0) return 'ink';
  if (rec?.unstructured?.asset_ref || rec?.kind === 'image') return 'image';
  return 'element';
}

/**
 * Builds a curated Publisher Page view-model from a page record and its ordered placements.
 * Falls back cleanly to buildLivePublisherModel when no curated page exists.
 * Pure & DOM-safe: never mutates inputs.
 */
export function buildCuratedPublisherModel({
  page = null,
  placements = [],
  livelists = [],
  layouts = [],
  recordsByStore = {},
  annotations = [],
  presetId = null,
} = {}) {
  if (!page || !page.id) {
    return buildLivePublisherModel({
      topic: page?.topic || 'workspace-main',
      presetId: presetId || 'tufte-doc',
      items: Array.isArray(recordsByStore.items) ? recordsByStore.items : [],
      goals: Array.isArray(recordsByStore.goals) ? recordsByStore.goals : [],
      risks: Array.isArray(recordsByStore.risks) ? recordsByStore.risks : [],
      questions: Array.isArray(recordsByStore.questions) ? recordsByStore.questions : [],
      boardels: Array.isArray(recordsByStore.boardels) ? recordsByStore.boardels : [],
      annotations,
    });
  }

  const preset = PRESET_DEFS[presetId || page.preset_id || 'tufte-doc'] || PRESET_DEFS['tufte-doc'];
  const livelistById = new Map((Array.isArray(livelists) ? livelists : []).map((l) => [l.id, l]));
  const layoutByEl = new Map();
  for (const lay of Array.isArray(layouts) ? layouts : []) {
    if (lay && lay.page === page.id && lay.el?.id) {
      layoutByEl.set(`${lay.el.c}:${lay.el.id}`, lay);
    }
  }

  const pagePlacements = (Array.isArray(placements) ? placements : [])
    .filter((p) => p && p.page === page.id && !p.in)
    .slice()
    .sort((a, b) => (a.at || 0) - (b.at || 0));

  const blocks = [];
  for (const plc of pagePlacements) {
    const store = plc.el?.c;
    const elId = plc.el?.id;
    if (!store || !elId) continue;
    const section = plc.section ? String(plc.section).trim() || null : null;
    const layoutOverride = layoutByEl.get(`${store}:${elId}`) || null;

    if (store === 'livelists') {
      const ll = livelistById.get(elId);
      if (!ll) continue;
      const matches = evaluateLiveListQuery(ll.query, recordsByStore);
      const { span, wrap } = resolveCuratedSpanWrap(preset.preset_id, 'livelist', layoutOverride);
      blocks.push({
        id: plc.id || `blk-ll-${elId}`,
        placementId: plc.id || null,
        at: plc.at ?? null,
        section,
        kind: 'table',
        store: 'livelists',
        record: ll,
        title: ll.title || ll.query || elId,
        columns: [say('store'), say('item'), say('trustOrStatus')],
        rows: matches.map(({ store: st, record: r }) => [
          st,
          r.title || r.name || r.question || r.term || r.id,
          r.trust_status || r.status || r.severity || 'not checked',
        ]),
        rowRefs: matches,
        span,
        wrap,
        marginNotes: [],
        privateStub: null,
      });
      continue;
    }

    const storeList = Array.isArray(recordsByStore[store]) ? recordsByStore[store] : [];
    const rec = storeList.find((r) => r && (r.id === elId || r.itemId === elId));
    if (!rec) continue;

    const inferred = inferCuratedKind(store, rec);
    const { span, wrap } = resolveCuratedSpanWrap(preset.preset_id, inferred, layoutOverride);
    const marginNotes = (Array.isArray(annotations) ? annotations : []).filter(
      (a) => a && (!a.store || a.store === store) && (a.itemId === elId || a.itemId === rec.id),
    );
    const privateStub = rec.private_ref_id ? { private_ref_id: rec.private_ref_id, label: say('private') } : null;

    if (inferred === 'ink') {
      blocks.push({
        id: plc.id || `blk-ink-${elId}`,
        placementId: plc.id || null,
        at: plc.at ?? null,
        section,
        kind: 'ink',
        store,
        record: rec,
        title: rec.name || rec.title || say('inkPoints', { count: rec.pts.length }),
        strokes: [rec],
        span,
        wrap,
        marginNotes,
        privateStub,
      });
      continue;
    }

    blocks.push({
      id: plc.id || `blk-${store}-${elId}`,
      placementId: plc.id || null,
      at: plc.at ?? null,
      section,
      kind: 'element',
      store,
      record: rec,
      title: rec.name || rec.title || rec.question || rec.term || rec.id,
      body:
        rec.note ||
        rec.body ||
        rec.summary ||
        rec.why ||
        rec.answer ||
        rec.definition ||
        rec.unstructured?.body_md ||
        '',
      trust: rec.trust_status || rec.status || 'not checked',
      span,
      wrap,
      marginNotes,
      privateStub,
    });
  }

  return {
    topic: page.topic || 'workspace-main',
    pageId: page.id,
    title: page.title || page.id,
    summary: page.summary || '',
    isCurated: true,
    preset,
    blocks,
    sections: groupConsecutiveSections(blocks),
  };
}

/**
 * Builds a live multi-view Publisher Page view-model from the active workspace's records.
 * Content is never mutated; changing presetId only changes layout/flow metadata.
 */
export function buildLivePublisherModel({
  topic = 'workspace-main',
  title = '',
  presetId = 'tufte-doc',
  items = [],
  goals = [],
  risks = [],
  questions = [],
  boardels = [],
  annotations = [],
} = {}) {
  const preset = PRESET_DEFS[presetId] || PRESET_DEFS['tufte-doc'];
  const isMag = preset.preset_id === 'magazine-brief';
  const isDash = preset.preset_id === 'dashboard-grid';

  const blocks = [];

  // 1. Floated / inline Ink Sketch preview block (if any ink strokes exist)
  const inkStrokes = boardels.filter((b) => b && b.kind === 'ink' && Array.isArray(b.pts) && b.pts.length > 0);
  if (inkStrokes.length > 0) {
    blocks.push({
      id: 'blk-ink',
      kind: 'ink',
      title: say('inkStrokes', { count: inkStrokes.length }),
      strokes: inkStrokes,
      span: isMag ? 'float-right' : isDash ? 'half' : 'full',
      wrap: isMag ? 'around' : 'break',
      marginNotes: [],
    });
  }

  // 2. Research & Workspace Notes (prose / cards that flow around floated ink in Magazine Brief)
  for (const item of items) {
    const notes = annotations.filter((a) => a && a.itemId === item.id);
    blocks.push({
      id: `blk-item-${item.id}`,
      kind: 'element',
      store: 'items',
      record: item,
      title: item.name || item.title || item.id,
      body: item.note || item.body || item.unstructured?.body_md || '',
      trust: item.trust_status || item.status || 'not checked',
      span: isMag ? 'half' : isDash ? 'third' : 'full',
      wrap: isMag ? 'around' : 'break',
      marginNotes: notes,
      privateStub: item.private_ref_id || null,
    });
  }

  // 3. Live Mission Goals table (if any goals exist)
  if (goals.length > 0) {
    blocks.push({
      id: 'blk-goals',
      kind: 'table',
      title: say('goals', { number: goals.length }),
      columns: [say('title'), say('trust'), say('status')],
      rows: goals.map((g) => [
        g.title || g.name || g.id,
        g.trust_status || 'not checked',
        g.lifecycle_status || g.status || 'active',
      ]),
      span: 'full',
      wrap: 'break',
      marginNotes: [],
    });
  }

  // 4. Live Risks & Open Research Questions table
  if (risks.length > 0 || questions.length > 0) {
    blocks.push({
      id: 'blk-risks-q',
      kind: 'table',
      title: say('risks', { number: risks.length + questions.length }),
      columns: [say('type'), say('summary'), say('trustOrPriority')],
      rows: [
        ...risks.map((r) => [say('risk'), r.title || r.id, r.trust_status || r.severity || 'open']),
        ...questions.map((q) => [say('question'), q.question || q.id, q.priority || 'medium']),
      ],
      span: 'full',
      wrap: 'break',
      marginNotes: [],
    });
  }

  return { topic, title: title || topic, preset, isCurated: false, blocks };
}

function renderInkPreviewSvg(strokes) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of strokes) {
    for (const [x, y] of s.pts) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const pad = 12;
  const w = Math.max(120, Math.ceil(maxX - minX + pad * 2));
  const h = Math.max(80, Math.ceil(maxY - minY + pad * 2));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.classList.add('tk-pub-ink-svg');
  for (const s of strokes) {
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    const pts = s.pts.map(([x, y]) => `${Math.round(x - minX + pad)},${Math.round(y - minY + pad)}`).join(' ');
    poly.setAttribute('points', pts);
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', s.color || '#38bdf8');
    poly.setAttribute('stroke-width', String(s.strokeWidth || 2.5));
    poly.setAttribute('stroke-linecap', 'round');
    svg.appendChild(poly);
  }
  return svg;
}

export function renderPublisherPage(container, model, { onSelectRecord = null } = {}) {
  container.textContent = '';
  const pageEl = el('article', 'tk-pub-page');
  pageEl.dataset.preset = model.preset.preset_id;

  const header = el('div', 'tk-pub-header');
  const headingText = model.isCurated
    ? `${model.title || model.pageId} — ${sayPreset(model.preset.preset_id)}`
    : `${model.title || model.topic} — ${sayPreset(model.preset.preset_id)}`;
  header.appendChild(el('h2', 'tk-pub-title', headingText));
  if (model.isCurated && model.summary) {
    header.appendChild(renderMarkdownBody(document, model.summary, 'tk-pub-summary'));
  }
  pageEl.appendChild(header);

  const flow = el('div', 'tk-pub-flow');
  if (model.blocks.length === 0) {
    flow.appendChild(el('p', 'muted', say(model.isCurated ? 'emptyCurated' : 'empty')));
  }

  let lastSection = null;
  for (const blk of model.blocks) {
    const blkSection = blk.section || null;
    if (blkSection && blkSection !== lastSection) {
      flow.appendChild(el('h3', 'tk-pub-section-head', blkSection));
    }
    lastSection = blkSection;

    const card = el('section', 'tk-pub-block tk-pub-card');
    card.dataset.span = blk.span || 'full';
    card.dataset.wrap = blk.wrap || 'break';
    if (blkSection) card.dataset.section = blkSection;

    const head = el('div', 'tk-pub-block-head');
    head.appendChild(el('h3', 'tk-pub-block-title', blk.title));
    if (blk.trust) {
      const badge = el('span', blk.trust === 'official' ? 'trust official' : 'trust', blk.trust);
      head.appendChild(badge);
    }
    card.appendChild(head);

    if (blk.kind === 'ink') {
      card.appendChild(renderInkPreviewSvg(blk.strokes));
      if (onSelectRecord && blk.record) {
        card.addEventListener('click', () => onSelectRecord(blk.store || 'boardels', blk.record));
      }
    } else if (blk.kind === 'table') {
      const table = el('table', 'tk-pub-table');
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      for (const col of blk.columns) tr.appendChild(el('th', '', col));
      thead.appendChild(tr);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      blk.rows.forEach((row, rIdx) => {
        const rEl = document.createElement('tr');
        for (const cell of row) rEl.appendChild(el('td', '', cell));
        const ref = Array.isArray(blk.rowRefs) ? blk.rowRefs[rIdx] : null;
        if (onSelectRecord && ref && ref.record) {
          rEl.classList.add('tk-pub-row-clickable');
          rEl.addEventListener('click', () => onSelectRecord(ref.store, ref.record));
        }
        tbody.appendChild(rEl);
      });
      table.appendChild(tbody);
      card.appendChild(table);
    } else {
      if (blk.body) card.appendChild(renderMarkdownBody(document, blk.body, 'tk-pub-prose'));
      if (blk.privateStub) {
        card.appendChild(el('div', 'tk-pub-private-stub', `🔒 ${say('private')}`));
      }
      if (onSelectRecord && blk.record) {
        card.addEventListener('click', (ev) => {
          if (!isBodyControlClick(ev)) onSelectRecord(blk.store, blk.record);
        });
      }
    }

    if (Array.isArray(blk.marginNotes) && blk.marginNotes.length > 0) {
      const rail = el('aside', 'tk-pub-margin-notes');
      for (const n of blk.marginNotes) {
        const prefix = NOTE_BADGE[n.kind] || 'ℹ';
        rail.appendChild(el('div', `tk-pub-note tk-pub-note-${n.kind || 'note'}`, `${prefix} ${n.body || ''}`));
      }
      card.appendChild(rail);
    }

    flow.appendChild(card);
  }

  pageEl.appendChild(flow);
  container.appendChild(pageEl);
}
