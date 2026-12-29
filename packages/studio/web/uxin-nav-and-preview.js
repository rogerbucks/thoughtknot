// UXIN A (Spatial Minimap + Breadcrumb Trail) & UXIN B (Spacebar / Hover Quick-Look Preview) (#3115 Slice 5).
// Zero-dependency ES module. Auto-hides breadcrumbs/minimap at root; never crosses Tier 1 -> Tier 2 boundary.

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

/** UXIN A: Renders Breadcrumb Trail (`A › B › C`) and auto-hides when at root. */
export function renderBreadcrumbTrail({ doc = globalThis.document, targetEl, trail = [], onNavigate }) {
  if (!targetEl) return null;
  targetEl.textContent = '';
  if (!trail || trail.length <= 1) {
    targetEl.hidden = true;
    return null;
  }
  targetEl.hidden = false;
  const nav = mk(doc, 'nav', 'tk-breadcrumbs');
  nav.setAttribute('aria-label', 'Container breadcrumb trail');
  trail.forEach((crumb, idx) => {
    const isLast = idx === trail.length - 1;
    const btn = mk(doc, 'button', `tk-crumb${isLast ? ' active' : ''}`, crumb.title);
    btn.type = 'button';
    if (isLast) btn.setAttribute('aria-current', 'location');
    btn.onclick = () => onNavigate?.(crumb.id);
    nav.appendChild(btn);
    if (!isLast) nav.appendChild(mk(doc, 'span', 'tk-crumb-sep', '›'));
  });
  targetEl.appendChild(nav);
  return nav;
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
  svg.setAttribute('aria-label', 'Spatial minimap');

  for (const r of model.rects) {
    const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(r.x));
    rect.setAttribute('y', String(r.y));
    rect.setAttribute('width', String(r.w));
    rect.setAttribute('height', String(r.h));
    rect.setAttribute('class', r.isContainer ? 'tk-mm-frame' : 'tk-mm-node');
    svg.appendChild(rect);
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
    let ref = {};
    try {
      ref = typeof node.content_json === 'string' ? JSON.parse(node.content_json) : node.content_json || {};
    } catch {
      ref = {};
    }
    return {
      targetType: 'external_ref',
      title: node.title || ref.target_node_id || node.id,
      badge: `One-Way Ref · ${ref.target_tier || 'tier2_research'}`,
      lines: [
        `Target Node: ${ref.target_node_id || 'unknown'}`,
        `Snapshot Hash: ${ref.snapshot_hash ? `${String(ref.snapshot_hash).slice(0, 16)}…` : 'none'}`,
        'Local Tier 1 stub only — zero live Tier 2 lookup.',
      ],
      childCount: 0,
    };
  }
  const kids = placementsByParent.get(node.id) || [];
  const childTitles = kids.slice(0, 6).map((p) => nodesById.get(p.child_id)?.title || p.child_id);
  const badgeMap = {
    collapsed_container: 'Collapsed Container',
    map_chip: '🗺️ Map Preview',
    parent_link: '↩ Parent Mirror',
  };
  return {
    targetType,
    title: node.title || node.id,
    badge: badgeMap[targetType] || `${node.role} · ${node.kind}`,
    lines:
      childTitles.length > 0
        ? childTitles
        : [`${node.kind} · ${node.default_layout || 'flow'} · ${node.trust_status || 'not checked'}`],
    childCount: kids.length,
  };
}

/**
 * UXIN B: Spacebar / Hover Quick-Look Preview controller.
 * Opens a non-destructive read-only preview popover on hover intent or Spacebar on focused triggers.
 */
export function createQuickLookController({ doc = globalThis.document, hostEl, resolvePreview, hoverDelayMs = 280 }) {
  const popover = mk(doc, 'aside', 'tk-quicklook-popover');
  popover.hidden = true;
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Quick-Look preview');
  if (hostEl) hostEl.appendChild(popover);

  let timer = null;
  let currentKey = null;

  function show(targetType, nodeId) {
    const summary = resolvePreview?.(targetType, nodeId);
    if (!summary) return hide();
    currentKey = `${targetType}:${nodeId}`;
    popover.textContent = '';
    const head = mk(doc, 'div', 'tk-ql-head');
    head.appendChild(mk(doc, 'strong', '', summary.title));
    head.appendChild(mk(doc, 'span', 'badge', summary.badge));
    popover.appendChild(head);
    const ul = mk(doc, 'ul', 'tk-ql-list');
    for (const line of summary.lines) ul.appendChild(mk(doc, 'li', '', line));
    if (summary.childCount > summary.lines.length) {
      ul.appendChild(mk(doc, 'li', 'muted', `+ ${summary.childCount - summary.lines.length} more item(s)`));
    }
    popover.appendChild(ul);
    popover.hidden = false;
    return summary;
  }

  function hide() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    currentKey = null;
    popover.hidden = true;
  }

  function toggle(targetType, nodeId) {
    if (!popover.hidden && currentKey === `${targetType}:${nodeId}`) return hide();
    return show(targetType, nodeId);
  }

  function bindHost(rootEl) {
    if (!rootEl) return;
    rootEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !popover.hidden) {
        ev.preventDefault();
        hide();
        return;
      }
      if (
        ev.key !== ' ' ||
        ev.target?.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target?.tagName)
      ) {
        return;
      }
      const trigger = ev.target?.closest?.('[data-quicklook-type][data-quicklook-id]');
      if (!trigger) return;
      ev.preventDefault();
      toggle(trigger.dataset.quicklookType, trigger.dataset.quicklookId);
    });
    rootEl.addEventListener('mouseover', (ev) => {
      const trigger = ev.target?.closest?.('[data-quicklook-type][data-quicklook-id]');
      if (!trigger) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => show(trigger.dataset.quicklookType, trigger.dataset.quicklookId), hoverDelayMs);
    });
    rootEl.addEventListener('mouseout', (ev) => {
      if (ev.target?.closest?.('[data-quicklook-type][data-quicklook-id]')) hide();
    });
  }

  return { popover, show, hide, toggle, bindHost, isOpen: () => !popover.hidden };
}
