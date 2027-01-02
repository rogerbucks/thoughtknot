// UXIN A (Spatial Minimap + Breadcrumb Trail) & UXIN B (Spacebar / Hover Quick-Look Preview) (#3115 Slice 5).
// Zero-dependency ES module. Auto-hides breadcrumbs/minimap at root; never crosses Tier 1 -> Tier 2 boundary.
import { wordsFor } from './words.js';

const say = wordsFor('uxinNavAndPreview', {
  spatialMinimap: 'Small map of the canvas',
  oneWayRef: 'One-Way Ref · {tier}',
  targetNode: 'Target Node: {id}',
  snapshotHash: 'Snapshot Hash: {hash}',
  localTierStub: 'Local Tier 1 stub only — zero live Tier 2 lookup.',
  closedNote: 'This is closed. Inside it:',
  canvas: 'This is a canvas. On it:',
  around: 'This is the note around this one. Inside it:',
  emptyNote: 'Nothing is in it yet',
  lookInside: 'What is inside {title}',
  close: 'Close',
  moreItems: { one: '+ {count} more item', other: '+ {count} more items' },
  unknown: 'unknown',
  none: 'none',
});

function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/**
 * UXIN A: Computes the Breadcrumb Trail (A › B › C) from rootNodeId to activeContainerId via placements.
 * Returns [] (auto-hidden) when at root or when no nested path exists.
 */
export function computeBreadcrumbTrail(rootNodeId, activeContainerId, placements = [], nodesById = new Map()) {
  if (!rootNodeId || !activeContainerId || rootNodeId === activeContainerId) return [];
  const parentOf = new Map();
  for (const p of placements) {
    if (p.deleted_at) continue;
    if (!parentOf.has(p.child_id)) parentOf.set(p.child_id, p.parent_id);
  }
  const chain = [];
  const seen = new Set();
  let cur = activeContainerId;
  while (cur && !seen.has(cur) && chain.length < 32) {
    seen.add(cur);
    const node = nodesById.get(cur);
    chain.push({ id: cur, title: node?.title || cur });
    if (cur === rootNodeId) break;
    cur = parentOf.get(cur) || null;
  }
  chain.reverse();
  return chain.length > 1 && chain[0].id === rootNodeId ? chain : [];
}

/** UXIN A: Computes normalized Spatial Minimap rects and viewport box for a spatial Map container. */
export function computeMinimapModel({
  placements = [],
  nodesById = new Map(),
  viewport = { x: 0, y: 0, w: 900, h: 600 },
  width = 180,
  height = 110,
}) {
  const boxes = placements.map((p, idx) => ({
    id: p.child_id,
    title: nodesById.get(p.child_id)?.title || p.child_id,
    isContainer: nodesById.get(p.child_id)?.role === 'container',
    x: typeof p.x === 'number' ? p.x : 40 + (idx % 4) * 260,
    y: typeof p.y === 'number' ? p.y : 40 + Math.floor(idx / 4) * 160,
    w: typeof p.w === 'number' && p.w > 0 ? p.w : 220,
    h: typeof p.h === 'number' && p.h > 0 ? p.h : 110,
  }));
  const allX = [viewport.x, viewport.x + viewport.w, ...boxes.flatMap((b) => [b.x, b.x + b.w])];
  const allY = [viewport.y, viewport.y + viewport.h, ...boxes.flatMap((b) => [b.y, b.y + b.h])];
  const minX = Math.min(...allX, 0);
  const maxX = Math.max(...allX, 400);
  const minY = Math.min(...allY, 0);
  const maxY = Math.max(...allY, 300);
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const scale = Math.min((width - 12) / spanX, (height - 12) / spanY);
  const mapX = (x) => Math.round(6 + (x - minX) * scale);
  const mapY = (y) => Math.round(6 + (y - minY) * scale);
  return {
    width,
    height,
    bounds: { minX, minY, maxX, maxY, scale },
    rects: boxes.map((b) => ({
      id: b.id,
      title: b.title,
      isContainer: b.isContainer,
      x: mapX(b.x),
      y: mapY(b.y),
      w: Math.max(4, Math.round(b.w * scale)),
      h: Math.max(3, Math.round(b.h * scale)),
    })),
    viewportRect: {
      x: mapX(viewport.x),
      y: mapY(viewport.y),
      w: Math.max(8, Math.round(viewport.w * scale)),
      h: Math.max(6, Math.round(viewport.h * scale)),
    },
  };
}

/** UXIN A: Renders Spatial Minimap SVG (auto-hides at root when not zoomed/nested). */
export function renderSpatialMinimap({ doc = globalThis.document, targetEl, model, visible = false, onPanTo }) {
  if (!targetEl) return null;
  targetEl.textContent = '';
  if (!visible || !model) {
    targetEl.hidden = true;
    return null;
  }
  targetEl.hidden = false;
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'tk-minimap-svg');
  svg.setAttribute('width', String(model.width));
  svg.setAttribute('height', String(model.height));
  svg.setAttribute('viewBox', `0 0 ${model.width} ${model.height}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', say('spatialMinimap'));

  // One shape for all of a kind, because there can be a thousand, and this is drawn after every move (#3962).
  for (const [look, isIt] of [
    ['tk-mm-node', (r) => !r.isContainer],
    ['tk-mm-frame', (r) => r.isContainer],
  ]) {
    const its = model.rects.filter(isIt);
    if (its.length === 0) continue;
    const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', its.map(({ x, y, w, h }) => `M${x} ${y}h${w}v${h}h${-w}z`).join(''));
    path.setAttribute('class', look);
    svg.appendChild(path);
  }
  const vp = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
  vp.setAttribute('x', String(model.viewportRect.x));
  vp.setAttribute('y', String(model.viewportRect.y));
  vp.setAttribute('width', String(model.viewportRect.w));
  vp.setAttribute('height', String(model.viewportRect.h));
  vp.setAttribute('class', 'tk-mm-viewport');
  svg.appendChild(vp);

  svg.onclick = (ev) => {
    const rect = svg.getBoundingClientRect?.() || { left: 0, top: 0 };
    const localX = (ev.clientX || 0) - rect.left - 6;
    const localY = (ev.clientY || 0) - rect.top - 6;
    const worldX = Math.round(model.bounds.minX + localX / model.bounds.scale);
    const worldY = Math.round(model.bounds.minY + localY / model.bounds.scale);
    onPanTo?.({ x: worldX, y: worldY });
  };
  targetEl.appendChild(svg);
  return svg;
}

/**
 * UXIN B: Builds a read-only Quick-Look preview payload for a collapsed container, Map chip,
 * Parent Link (↩), or Tier 1 -> Tier 2 external_ref stub (strictly zero cross-tier DB lookup).
 */
export function buildQuickLookSummary({ targetType, node, nodesById = new Map(), placementsByParent = new Map() }) {
  if (!node) return null;
  if (targetType === 'external_ref' || node.kind === 'external_ref') {
    let ref;
    try {
      ref = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json || {};
    } catch {
      ref = {};
    }
    return {
      targetType: 'external_ref',
      title: node.title || ref.target_node_id || node.id,
      badge: say('oneWayRef', { tier: ref.target_tier || 'tier2_research' }),
      lines: [
        say('targetNode', { id: ref.target_node_id || say('unknown') }),
        say('snapshotHash', { hash: ref.snapshot_hash ? `${String(ref.snapshot_hash).slice(0, 16)}…` : say('none') }),
        say('localTierStub'),
      ],
      childCount: 0,
    };
  }
  const kids = placementsByParent.get(node.id) || [];
  const childTitles = kids.slice(0, 6).map((p) => nodesById.get(p.child_id)?.title || p.child_id);
  const whyMap = { collapsed_container: say('closedNote'), map_chip: say('canvas'), parent_link: say('around') };
  return {
    targetType,
    title: node.title || node.id,
    why: whyMap[targetType] ?? null,
    lines: childTitles.length > 0 ? childTitles : [say('emptyNote')],
    childCount: kids.length,
  };
}

const TRIGGER = '[data-quicklook-type][data-quicklook-id]';
/** The gap to what it is about, and the room at the bottom that is kept for the round buttons, in pixels. */
const GAP = 6;
const FOOT = 84;
/** The time to get from what it is about to the preview itself. */
const CROSSING_MS = 160;

/** Puts the preview under what it is about, or above it where there is no room, and never over that. */
function placeBy(popover, trigger) {
  const at = trigger?.getBoundingClientRect?.();
  const view = popover.ownerDocument?.defaultView;
  if (!at || !view || !popover.getBoundingClientRect) return;
  Object.assign(popover.style, { insetInlineStart: 'auto', left: '0px', top: '0px' });
  // What is around it can have a start of its own, so it is measured where it lands.
  const own = popover.getBoundingClientRect();
  const isBelow = at.bottom + GAP + own.height <= view.innerHeight - FOOT;
  const top = isBelow ? at.bottom + GAP : Math.max(GAP, at.top - GAP - own.height);
  const isRtl = view.getComputedStyle(trigger).direction === 'rtl';
  const left = Math.max(GAP, Math.min(isRtl ? at.right - own.width : at.left, view.innerWidth - own.width - GAP));
  Object.assign(popover.style, { left: `${left - own.left}px`, top: `${top - own.top}px` });
}

/**
 * UXIN B: a look at what is inside something closed, when the pointer rests on it or with Space. It stands by what it is
 * about, and goes when the pointer leaves, with any press or key that does something else, and when the page is drawn.
 */
export function createQuickLookController({ doc = globalThis.document, hostEl, resolvePreview, hoverDelayMs = 280 }) {
  const popover = mk(doc, 'aside', 'tk-quicklook-popover');
  popover.hidden = true;
  popover.setAttribute('role', 'dialog');
  if (hostEl) hostEl.appendChild(popover);

  let timer = null;
  let currentKey = null;
  let from = null;
  /** Where the last press was. What is drawn under a pointer that did not move since is not pointed at. */
  let pressed = null;

  const later = (fn, ms) => {
    clearTimeout(timer);
    timer = setTimeout(fn, ms);
  };

  function show(targetType, nodeId, trigger = null) {
    const summary = resolvePreview?.(targetType, nodeId);
    if (!summary) return hide();
    clearTimeout(timer);
    from = trigger;
    currentKey = `${targetType}:${nodeId}`;
    popover.textContent = '';
    const head = mk(doc, 'div', 'tk-ql-head');
    head.appendChild(mk(doc, 'strong', '', summary.title));
    if (summary.badge) head.appendChild(mk(doc, 'span', 'badge', summary.badge));
    const close = mk(doc, 'button', 'tk-ql-close', '✕');
    close.type = 'button';
    close.setAttribute('aria-label', say('close'));
    close.title = say('close');
    close.onclick = () => {
      hide();
      trigger?.focus?.({ preventScroll: true });
    };
    head.appendChild(close);
    popover.appendChild(head);
    if (summary.why) popover.appendChild(mk(doc, 'p', 'tk-ql-why', summary.why));
    const ul = mk(doc, 'ul', 'tk-ql-list');
    for (const line of summary.lines) ul.appendChild(mk(doc, 'li', '', line));
    if (summary.childCount > summary.lines.length) {
      ul.appendChild(mk(doc, 'li', 'muted', say('moreItems', { count: summary.childCount - summary.lines.length })));
    }
    popover.appendChild(ul);
    popover.setAttribute('aria-label', say('lookInside', { title: summary.title }));
    popover.hidden = false;
    placeBy(popover, trigger);
    return summary;
  }

  function hide() {
    clearTimeout(timer);
    timer = null;
    currentKey = null;
    from = null;
    popover.hidden = true;
  }

  function toggle(targetType, nodeId, trigger = null) {
    if (!popover.hidden && currentKey === `${targetType}:${nodeId}`) return hide();
    return show(targetType, nodeId, trigger);
  }

  const isInside = (el) => Boolean(el && (popover.contains?.(el) || from?.contains?.(el)));

  const isWherePressed = (ev) => Boolean(pressed && Math.hypot(ev.clientX - pressed[0], ev.clientY - pressed[1]) < 4);

  function bindHost(rootEl) {
    if (!rootEl) return;
    const onDoc = (name, fn) => doc.addEventListener?.(name, fn, true);
    onDoc('pointerdown', (ev) => {
      pressed = [ev.clientX, ev.clientY];
      if (!popover.contains?.(ev.target)) hide();
    });
    onDoc('pointermove', (ev) => {
      if (pressed && !isWherePressed(ev)) pressed = null;
    });
    onDoc('scroll', (ev) => popover.contains?.(ev.target) || hide());
    onDoc('focusin', (ev) => !popover.hidden && !isInside(ev.target) && hide());
    onDoc('keydown', (ev) => {
      if (ev.key !== 'Escape' || popover.hidden) return;
      ev.preventDefault();
      ev.stopPropagation();
      hide();
    });
    rootEl.addEventListener('keydown', (ev) => {
      if (
        ev.key !== ' ' ||
        ev.target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target?.tagName)
      ) {
        return;
      }
      const trigger = ev.target?.closest?.(TRIGGER);
      if (!trigger) return;
      ev.preventDefault();
      toggle(trigger.dataset.quicklookType, trigger.dataset.quicklookId, trigger);
    });
    rootEl.addEventListener('mouseover', (ev) => {
      const trigger = ev.target?.closest?.(TRIGGER);
      if (!trigger || ev.buttons > 0) return;
      if (isWherePressed(ev)) return;
      const { quicklookType: type, quicklookId: id } = trigger.dataset;
      later(() => trigger.isConnected !== false && show(type, id, trigger), hoverDelayMs);
    });
    rootEl.addEventListener('mouseout', (ev) => {
      const trigger = ev.target?.closest?.(TRIGGER);
      if (trigger && !trigger.contains(ev.relatedTarget)) later(hide, popover.hidden ? 0 : CROSSING_MS);
    });
    popover.addEventListener?.('mouseenter', () => clearTimeout(timer));
    popover.addEventListener?.('mouseleave', () => later(hide, CROSSING_MS));
  }

  return { popover, show, hide, toggle, bindHost, isOpen: () => !popover.hidden };
}
