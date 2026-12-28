// Browser ES module: Safe DOM renderer for ThoughtKnot Mission Studio Publisher Pages.
// - Zero innerHTML: uses createElement + textContent exclusively.
// - Renders Tufte Doc (margin notes), Magazine Brief (float/wrap), Dashboard Grid, and Print/PDF.
// - Builds an automatic live Publisher Page from the active workspace when no custom placements exist.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

const NOTE_BADGE = { note: 'ℹ', action: '⚡', proposal: '✎' };

export const PRESET_DEFS = Object.freeze({
  'tufte-doc': { preset_id: 'tufte-doc', name: 'Tufte Doc (Margin Notes)', margin_rail: true },
  'magazine-brief': { preset_id: 'magazine-brief', name: '2-Col Magazine Brief', margin_rail: false },
  'dashboard-grid': { preset_id: 'dashboard-grid', name: 'Executive Dashboard Grid', margin_rail: false },
  'freeform-canvas': { preset_id: 'freeform-canvas', name: 'Freeform Ink Canvas', margin_rail: false },
});

/**
 * Builds a live multi-view Publisher Page view-model from the active workspace's records.
 * Content is never mutated; changing presetId only changes layout/flow metadata.
 */
export function buildLivePublisherModel({
  topic = 'workspace-main',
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
      title: `Canvas Ink (${inkStrokes.length} strokes)`,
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
      title: `Mission Goals (${goals.length})`,
      columns: ['Title', 'Trust', 'Status'],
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
      title: `Open Risks & Research Questions (${risks.length + questions.length})`,
      columns: ['Type', 'Summary', 'Trust / Priority'],
      rows: [
        ...risks.map((r) => ['Risk', r.title || r.id, r.trust_status || r.severity || 'open']),
        ...questions.map((q) => ['Question', q.question || q.id, q.priority || 'medium']),
      ],
      span: 'full',
      wrap: 'break',
      marginNotes: [],
    });
  }

  return { topic, preset, blocks };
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
  header.appendChild(el('h2', 'tk-pub-title', `${model.topic} — ${model.preset.name}`));
  pageEl.appendChild(header);

  const flow = el('div', 'tk-pub-flow');
  if (model.blocks.length === 0) {
    flow.appendChild(
      el('p', 'muted', 'No items in this workspace yet. Add notes, ink sketches, or draft a mission from research.'),
    );
  }

  for (const blk of model.blocks) {
    const card = el('section', 'tk-pub-block tk-pub-card');
    card.dataset.span = blk.span || 'full';
    card.dataset.wrap = blk.wrap || 'break';

    const head = el('div', 'tk-pub-block-head');
    head.appendChild(el('h3', 'tk-pub-block-title', blk.title));
    if (blk.trust) {
      const badge = el('span', blk.trust === 'official' ? 'trust official' : 'trust', blk.trust);
      head.appendChild(badge);
    }
    card.appendChild(head);

    if (blk.kind === 'ink') {
      card.appendChild(renderInkPreviewSvg(blk.strokes));
    } else if (blk.kind === 'table') {
      const table = el('table', 'tk-pub-table');
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      for (const col of blk.columns) tr.appendChild(el('th', '', col));
      thead.appendChild(tr);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const row of blk.rows) {
        const rEl = document.createElement('tr');
        for (const cell of row) rEl.appendChild(el('td', '', cell));
        tbody.appendChild(rEl);
      }
      table.appendChild(tbody);
      card.appendChild(table);
    } else {
      if (blk.body) card.appendChild(el('p', 'tk-pub-prose', blk.body));
      if (blk.privateStub) {
        card.appendChild(el('div', 'tk-pub-private-stub', '🔒 Private dependency — open in Local PWA'));
      }
      if (onSelectRecord && blk.record) {
        card.addEventListener('click', () => onSelectRecord(blk.store, blk.record));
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
