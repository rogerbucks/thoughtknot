// Banded Strategy Map & Hierarchy renderer (#4037). Hover/focus traces edges; click selects; Enter/dblclick opens.
import { clampZoom, computeContainerFitScale, stepZoom, wireRovingTabindex } from './container-nav-bar-core.js';
import { bindPanZoom, createEdgeDrawer, createSvgDefs } from './layout-tree-bands-canvas.js';
import { barButton, icon, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
let traySeq = 0;

const say = wordsFor('treeBands', {
  toolbar: 'Strategy map controls',
  zoomOut: 'Zoom out',
  zoomReset: 'Reset zoom to 100%',
  zoomIn: 'Zoom in',
  fit: 'Fit',
  solidLegend: 'Solid border: time-bound mission',
  dashedLegend: 'Dashed border: ongoing vision',
  hint: 'Hover or focus a card to trace its lines · Click to select · Double-click or Enter to open',
  primaryOutcomes: 'Primary outcomes',
  topics: 'Topics',
  subOutcomes: 'Sub-outcomes',
  pillarsAndGoals: 'Pillars and goals',
  notLinkedYet: 'Not linked yet ({count})',
  scoreLabel: 'Score {score}%',
  openCount: { one: '{count} open', other: '{count} open' },
  itemCount: { one: '{count} item', other: '{count} items' },
  untitled: 'Untitled',
  ongoing: 'Ongoing',
});

function createTracer(wrap, cardsById, edgeEls) {
  let hoveredId = null;
  let focusedId = null;
  const reset = () => {
    delete wrap.dataset.traceNode;
    wrap.classList.remove('is-tracing');
    for (const { el } of edgeEls) {
      el.classList.remove('is-traced', 'is-traced-in', 'is-traced-out', 'is-dimmed');
      el.setAttribute('stroke-width', '1.5');
      el.setAttribute('marker-end', 'url(#tk-band-arrow)');
    }
    for (const els of cardsById.values())
      for (const el of els) el.classList.remove('is-trace-self', 'is-trace-neighbor', 'is-trace-dim');
  };
  const activate = (id) => {
    wrap.dataset.traceNode = id;
    wrap.classList.add('is-tracing');
    const neighbors = new Set();
    for (const { el, from, to } of edgeEls) {
      const hit = from === id || to === id;
      el.classList.toggle('is-traced', hit);
      el.classList.toggle('is-traced-out', hit && from === id);
      el.classList.toggle('is-traced-in', hit && to === id);
      el.classList.toggle('is-dimmed', !hit);
      el.setAttribute('stroke-width', hit ? '3' : '1.5');
      el.setAttribute('marker-end', hit ? 'url(#tk-band-arrow-lit)' : 'url(#tk-band-arrow)');
      if (hit) neighbors.add(from === id ? to : from);
    }
    for (const [nodeId, els] of cardsById) {
      for (const el of els) {
        el.classList.toggle('is-trace-self', nodeId === id);
        el.classList.toggle('is-trace-neighbor', nodeId !== id && neighbors.has(nodeId));
        el.classList.toggle('is-trace-dim', nodeId !== id && !neighbors.has(nodeId));
      }
    }
  };
  const bind = (card, id) => {
    card.addEventListener('pointerenter', () => ((hoveredId = id), activate(id)));
    card.addEventListener('pointerleave', () => {
      if (hoveredId === id) hoveredId = null;
      if (focusedId) activate(focusedId);
      else reset();
    });
    card.addEventListener('focusin', () => ((focusedId = id), activate(id)));
    card.addEventListener('focusout', () => {
      if (focusedId === id) focusedId = null;
      if (hoveredId) activate(hoveredId);
      else reset();
    });
  };
  return { bind, activate, reset };
}

function bindCardEvents(card, item, { callbacks, wasDragged }) {
  card.dataset.nodeId = item.id;
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.onclick = (ev) => {
    if (wasDragged()) return;
    ev?.stopPropagation?.();
    callbacks.onPick?.(item.id);
  };
  card.addEventListener('dblclick', (ev) => (ev?.stopPropagation?.(), callbacks.onOpen?.(item.id)));
  card.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.key === 'Enter') callbacks.onOpen?.(item.id);
    else callbacks.onPick?.(item.id);
  });
}

function renderCard(doc, item, { callbacks, tracer, cardsById, wasDragged }) {
  const interactive = !item.isRoot && !item.isGroup;
  const cls = [
    'tk-band-card',
    item.isRoot && 'is-root',
    item.isTopic && 'is-topic',
    item.isPillar && 'is-pillar',
    item.isGroup && 'is-group',
    item.isOngoing ? 'is-ongoing' : 'is-mission',
    item.tone && `is-tone-${item.tone}`,
  ]
    .filter(Boolean)
    .join(' ');
  const card = mk(doc, 'div', cls);
  card.dataset.bandNode = item.id;
  if (interactive) bindCardEvents(card, item, { callbacks, wasDragged });
  else card.tabIndex = 0;
  if (item.code || typeof item.score === 'number' || typeof item.openCount === 'number' || item.isRoot) {
    const head = mk(doc, 'div', 'tk-band-card-head');
    if (item.code) head.append(mk(doc, 'span', 'tk-band-code', item.code));
    if (item.isRoot && typeof item.count === 'number')
      head.append(mk(doc, 'span', 'tk-band-pill', say('itemCount', { count: item.count })));
    if (typeof item.openCount === 'number')
      head.append(mk(doc, 'span', 'tk-band-pill is-topic-count', say('openCount', { count: item.openCount })));
    if (typeof item.score === 'number') {
      const badge = mk(doc, 'span', 'tk-band-score', `${item.score}%`);
      badge.setAttribute('aria-label', say('scoreLabel', { score: item.score }));
      head.append(badge);
    }
    card.append(head);
  }
  card.append(mk(doc, 'div', 'tk-band-title', item.title || say('untitled')));
  if (item.summary) card.append(mk(doc, 'div', 'tk-band-summary', item.summary));
  if (item.status || item.targetDate || item.isOngoing) {
    const foot = mk(doc, 'div', 'tk-band-card-foot');
    if (item.status) {
      const st = mk(doc, 'span', `tk-band-status is-tone-${item.tone || 'muted'}`);
      const dot = mk(doc, 'span', 'tk-band-dot', '●');
      dot.setAttribute('aria-hidden', 'true');
      st.append(dot, mk(doc, 'span', 'tk-band-status-text', item.status));
      foot.append(st);
    }
    if (item.isOngoing) foot.append(mk(doc, 'span', 'tk-band-cue', say('ongoing')));
    if (item.targetDate) foot.append(mk(doc, 'span', 'tk-band-date', item.targetDate));
    card.append(foot);
  }
  if (!cardsById.has(item.id)) cardsById.set(item.id, []);
  cardsById.get(item.id).push(card);
  tracer.bind(card, item.id);
  return card;
}

function buildToolbar(doc, { onZoomStep, onReset, onFit }) {
  const bar = mk(doc, 'div', 'tk-band-bar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', say('toolbar'));
  const outBtn = barButton(doc, {
    key: 'band-zoom-out',
    label: say('zoomOut'),
    iconName: 'dash',
    run: () => onZoomStep('out'),
  });
  const pctBtn = barButton(doc, {
    key: 'band-zoom-pct',
    label: `${say('zoomReset')} (100%)`,
    text: '100%',
    cls: 'tk-band-zoom-pct',
    run: onReset,
  });
  const inBtn = barButton(doc, {
    key: 'band-zoom-in',
    label: say('zoomIn'),
    iconName: 'add',
    run: () => onZoomStep('in'),
  });
  const fitBtn = barButton(doc, { key: 'band-fit', label: say('fit'), text: say('fit'), iconName: 'size', run: onFit });
  bar.append(outBtn, pctBtn, inBtn, fitBtn);
  wireRovingTabindex(bar, [outBtn, pctBtn, inBtn, fitBtn]);
  const meta = mk(doc, 'div', 'tk-band-meta');
  const legend = mk(doc, 'div', 'tk-band-legend');
  for (const [cls, text] of [
    ['is-mission', say('solidLegend')],
    ['is-ongoing', say('dashedLegend')],
  ]) {
    const item = mk(doc, 'span', 'tk-band-legend-item');
    item.append(mk(doc, 'span', `tk-band-swatch ${cls}`), mk(doc, 'span', '', text));
    legend.append(item);
  }
  meta.append(legend, mk(doc, 'p', 'tk-band-hint', say('hint')));
  return { bar, meta, pctBtn };
}

function appendZone(doc, parent, cls, heading, items, cardOpts) {
  const zone = mk(doc, 'div', cls);
  zone.append(mk(doc, 'h2', 'tk-band-heading', heading));
  const list = mk(doc, 'div', 'tk-band-cards');
  for (const item of items) list.append(renderCard(doc, item, cardOpts));
  zone.append(list);
  parent.append(zone);
}

function buildBandLayers(doc, model, cardOpts) {
  const layers = mk(doc, 'div', 'tk-band-layers');
  const rootBand = mk(doc, 'section', 'tk-band-row is-root');
  rootBand.append(renderCard(doc, model.root, cardOpts));
  layers.append(rootBand);
  if (model.primary.length > 0) {
    const band = mk(doc, 'section', 'tk-band-row is-primary');
    band.append(mk(doc, 'h2', 'tk-band-heading', say('primaryOutcomes')));
    const row = mk(doc, 'div', 'tk-band-cards');
    for (const item of model.primary) row.append(renderCard(doc, item, cardOpts));
    band.append(row);
    layers.append(band);
  }
  if (model.topics.length > 0 || model.sub.length > 0) {
    const band = mk(doc, 'section', 'tk-band-row is-mid');
    const grid = mk(doc, 'div', 'tk-band-mid-grid');
    if (model.topics.length > 0) appendZone(doc, grid, 'tk-band-zone is-topics', say('topics'), model.topics, cardOpts);
    if (model.sub.length > 0) appendZone(doc, grid, 'tk-band-zone is-sub', say('subOutcomes'), model.sub, cardOpts);
    band.append(grid);
    layers.append(band);
  }
  if (model.columns.length > 0) {
    const band = mk(doc, 'section', 'tk-band-row is-pillars');
    band.append(mk(doc, 'h2', 'tk-band-heading', say('pillarsAndGoals')));
    const cols = mk(doc, 'div', 'tk-band-cols');
    const colVal = String(Math.min(3, Math.max(1, model.columns.length)));
    if (cols.style?.setProperty) cols.style.setProperty('--tk-band-cols', colVal);
    else if (cols.style) cols.style['--tk-band-cols'] = colVal;
    for (const col of model.columns) {
      const colEl = mk(doc, 'div', 'tk-band-col');
      colEl.append(renderCard(doc, col, cardOpts));
      const items = mk(doc, 'div', 'tk-band-col-items');
      for (const item of col.items ?? []) items.append(renderCard(doc, item, cardOpts));
      colEl.append(items);
      cols.append(colEl);
    }
    band.append(cols);
    layers.append(band);
  }
  return layers;
}

function buildUnlinkedTray(doc, unlinked, cardOpts, onToggle) {
  const tray = mk(doc, 'div', 'tk-band-tray');
  const trayBody = mk(doc, 'div', 'tk-band-tray-body');
  trayBody.id = `tk-band-tray-${++traySeq}`;
  trayBody.hidden = true;
  for (const item of unlinked) trayBody.append(renderCard(doc, item, cardOpts));
  let isOpen = false;
  const label = say('notLinkedYet', { count: unlinked.length });
  const toggle = barButton(doc, {
    key: 'band-unlinked-toggle',
    label,
    text: label,
    iconName: 'closed',
    run: () => {
      isOpen = !isOpen;
      toggle.setAttribute('aria-expanded', String(isOpen));
      toggle.firstChild?.replaceWith?.(icon(doc, isOpen ? 'opened' : 'closed'));
      trayBody.hidden = !isOpen;
      tray.classList.toggle('is-open', isOpen);
      onToggle();
    },
  });
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', trayBody.id);
  tray.append(toggle, trayBody);
  return tray;
}

function observeViewportResize(viewport, layers, scheduleEdges) {
  if (typeof globalThis.ResizeObserver !== 'function') return;
  let seen = Boolean(viewport.isConnected);
  const ro = new globalThis.ResizeObserver(() => {
    if (viewport.isConnected) seen = true;
    else if (seen) return ro.disconnect();
    scheduleEdges();
  });
  ro.observe(layers);
  ro.observe(viewport);
}

/** Renders a banded Strategy Map or banded Hierarchy with pan/zoom/fit and hover-to-trace edges. */
export function renderBandedTree(doc, model, { callbacks = {} } = {}) {
  const wrap = mk(doc, 'div', 'tk-tree is-bands tk-band-wrap');
  const viewport = mk(doc, 'div', 'tk-band-viewport');
  const stage = mk(doc, 'div', 'tk-band-stage');
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tk-band-edges');
  svg.setAttribute('aria-hidden', 'true');
  svg.appendChild(createSvgDefs(doc));
  const cardsById = new Map();
  let state = { scale: 1, panX: 0, panY: 0 };
  const { edgeEls, drawEdges, scheduleEdges } = createEdgeDrawer(
    doc,
    svg,
    stage,
    cardsById,
    model.edges,
    () => state.scale,
  );
  const tracer = createTracer(wrap, cardsById, edgeEls);
  let pctBtn = null;
  const setState = (patch) => {
    state = { ...state, ...patch };
    stage.style.transform = `translate(${Math.round(state.panX)}px, ${Math.round(state.panY)}px) scale(${state.scale})`;
    const label = `${Math.round(state.scale * 100)}%`;
    const span = pctBtn?.querySelector?.('.tk-nb-text');
    if (span) span.textContent = label;
    pctBtn?.setAttribute?.('aria-label', `${say('zoomReset')} (${label})`);
  };
  const onZoomStep = (dir, anchor = null) => {
    const clamped = clampZoom(stepZoom(state.scale, dir));
    const ratio = clamped / state.scale;
    setState(
      anchor
        ? {
            scale: clamped,
            panX: anchor[0] - (anchor[0] - state.panX) * ratio,
            panY: anchor[1] - (anchor[1] - state.panY) * ratio,
          }
        : { scale: clamped },
    );
  };
  let layers = null;
  const onFit = () => {
    const [vr, lr] = [
      viewport.getBoundingClientRect?.() ?? { width: 0, height: 0 },
      layers?.getBoundingClientRect?.() ?? { width: 0, height: 0 },
    ];
    const cw = lr.width > 0 ? lr.width / state.scale : layers?.scrollWidth || 800;
    const ch = lr.height > 0 ? lr.height / state.scale : layers?.scrollHeight || 500;
    setState({
      scale: computeContainerFitScale({
        viewportWidth: vr.width || viewport.clientWidth || 800,
        viewportHeight: vr.height || viewport.clientHeight || 500,
        contentWidth: cw,
        contentHeight: ch,
      }),
      panX: 0,
      panY: 0,
    });
    scheduleEdges();
  };
  const wasDragged = bindPanZoom(doc, viewport, { getState: () => state, setState, onFit, onZoomStep });
  const toolbar = buildToolbar(doc, {
    onZoomStep: (d) => onZoomStep(d),
    onReset: () => setState({ scale: 1, panX: 0, panY: 0 }),
    onFit,
  });
  pctBtn = toolbar.pctBtn;
  const cardOpts = { callbacks, tracer, cardsById, wasDragged };
  layers = buildBandLayers(doc, model, cardOpts);
  stage.append(svg, layers);
  viewport.append(stage);
  wrap.append(toolbar.bar, toolbar.meta, viewport);
  if ((model.unlinked?.length ?? 0) > 0) wrap.append(buildUnlinkedTray(doc, model.unlinked, cardOpts, scheduleEdges));
  drawEdges();
  observeViewportResize(viewport, layers, scheduleEdges);
  return wrap;
}
