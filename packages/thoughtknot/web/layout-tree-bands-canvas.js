// SVG edge geometry, pan/zoom bindings, and box measurement for the banded Strategy Map (#4037).
const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAG_THRESHOLD = 4;

export function createSvgDefs(doc) {
  const defs = doc.createElementNS(SVG_NS, 'defs');
  for (const [id, cls] of [
    ['tk-band-arrow', 'tk-band-arrow'],
    ['tk-band-arrow-lit', 'tk-band-arrow is-lit'],
  ]) {
    const marker = doc.createElementNS(SVG_NS, 'marker');
    for (const [k, v] of Object.entries({
      id,
      class: cls,
      viewBox: '0 0 10 10',
      refX: '8',
      refY: '5',
      markerWidth: '6',
      markerHeight: '6',
      orient: 'auto-start-reverse',
    })) {
      marker.setAttribute(k, v);
    }
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M 1 2 L 9 5 L 1 8 z');
    marker.appendChild(path);
    defs.appendChild(marker);
  }
  return defs;
}

function measureCardBoxes(stage, cardsById, scale) {
  const sRect = stage.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 0, height: 0 };
  const boxes = new Map();
  let idx = 0;
  for (const [id, els] of cardsById) {
    const el = els.find((one) => !one.closest?.('[hidden]')) ?? els[0];
    const r = el?.getBoundingClientRect?.();
    if (sRect.width > 0 && sRect.height > 0 && r && r.width > 0 && r.height > 0) {
      boxes.set(id, {
        x: (r.left - sRect.left) / scale,
        y: (r.top - sRect.top) / scale,
        w: r.width / scale,
        h: r.height / scale,
      });
    } else {
      const band = el?.classList?.contains('is-root')
        ? 0
        : el?.closest?.('.is-primary')
          ? 1
          : el?.closest?.('.is-mid')
            ? 2
            : 3;
      boxes.set(id, { x: 40 + (idx % 4) * 180, y: 24 + band * 120, w: 140, h: 64 });
    }
    idx += 1;
  }
  return {
    boxes,
    width: sRect.width > 0 ? sRect.width / scale : 800,
    height: sRect.height > 0 ? sRect.height / scale : 520,
  };
}

function pathBetween(a, b) {
  if (Math.abs(a.y - b.y) < Math.max(a.h, b.h) * 0.6) {
    const goRight = a.x <= b.x;
    const [x1, x2] = [goRight ? a.x + a.w : a.x, goRight ? b.x : b.x + b.w];
    const [y1, y2] = [a.y + a.h / 2, b.y + b.h / 2];
    const dx = Math.max(24, Math.abs(x2 - x1) * 0.45);
    return `M ${x1} ${y1} C ${x1 + (goRight ? dx : -dx)} ${y1}, ${x2 + (goRight ? -dx : dx)} ${y2}, ${x2} ${y2}`;
  }
  const down = a.y <= b.y;
  const [x1, x2] = [a.x + a.w / 2, b.x + b.w / 2];
  const [y1, y2] = [down ? a.y + a.h : a.y, down ? b.y : b.y + b.h];
  const cy = (y1 + y2) / 2;
  return `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`;
}

function bindSpacePanKey(doc, viewport) {
  let spaceHeld = false;
  let seenConnected = Boolean(viewport.isConnected);
  const clearSpace = () => {
    spaceHeld = false;
  };
  const cleanup = () => {
    doc.removeEventListener?.('keydown', onKey);
    doc.removeEventListener?.('keyup', onKey);
    doc.removeEventListener?.('visibilitychange', clearSpace);
    doc.defaultView?.removeEventListener?.('blur', clearSpace);
  };
  const onKey = (ev) => {
    if (viewport.isConnected) seenConnected = true;
    else if (seenConnected) return cleanup();
    if (ev.code !== 'Space' && ev.key !== ' ') return;
    if (
      ev.target?.isContentEditable ||
      ev.target?.closest?.('input, textarea, button, [role="button"], [contenteditable]')
    )
      return;
    spaceHeld = ev.type === 'keydown';
    if (spaceHeld) ev.preventDefault?.();
  };
  doc.addEventListener?.('keydown', onKey);
  doc.addEventListener?.('keyup', onKey);
  doc.addEventListener?.('visibilitychange', clearSpace);
  doc.defaultView?.addEventListener?.('blur', clearSpace);
  return () => spaceHeld;
}

export function bindPanZoom(doc, viewport, { getState, setState, onFit, onZoomStep }) {
  let drag = null;
  let dragMoved = false;
  let suppressClick = false;
  let suppressContextMenu = false;
  const isSpaceHeld = bindSpacePanKey(doc, viewport);
  viewport.addEventListener('pointerdown', (ev) => {
    const onCard = Boolean(ev.target?.closest?.('.tk-band-card'));
    if ((onCard && !isSpaceHeld() && ev.button === 0) || ev.target?.closest?.('.tk-band-tray')) return;
    ev.stopPropagation?.();
    const { panX, panY } = getState();
    drag = { x: ev.clientX ?? 0, y: ev.clientY ?? 0, panX, panY, button: ev.button, pointerId: ev.pointerId };
    dragMoved = false;
    if (ev.pointerId != null) viewport.setPointerCapture?.(ev.pointerId);
    viewport.classList.add('is-panning');
  });
  viewport.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    const [dx, dy] = [(ev.clientX ?? 0) - drag.x, (ev.clientY ?? 0) - drag.y];
    if (Math.hypot(dx, dy) >= DRAG_THRESHOLD) dragMoved = true;
    if (dragMoved) setState({ panX: drag.panX + dx, panY: drag.panY + dy });
  });
  const endDrag = (ev) => {
    if (!drag) return;
    const { button, pointerId } = drag;
    drag = null;
    viewport.classList.remove('is-panning');
    const pid = ev?.pointerId ?? pointerId;
    if (pid != null && viewport.hasPointerCapture?.(pid) !== false) viewport.releasePointerCapture?.(pid);
    if (!dragMoved) return;
    ev?.stopPropagation?.();
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    if (button === 2) {
      suppressContextMenu = true;
      setTimeout(() => (suppressContextMenu = false), 0);
    }
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('contextmenu', (ev) => {
    if (!suppressContextMenu) return;
    suppressContextMenu = false;
    ev.preventDefault?.();
    ev.stopPropagation?.();
  });
  viewport.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const r = viewport.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    onZoomStep((ev.deltaY ?? 0) < 0 ? 'in' : 'out', [(ev.clientX ?? 0) - r.left, (ev.clientY ?? 0) - r.top]);
  });
  viewport.addEventListener('dblclick', (ev) => {
    if (!ev.target?.closest?.('.tk-band-card') && !ev.target?.closest?.('.tk-band-tray'))
      (ev.stopPropagation?.(), onFit());
  });
  return () => suppressClick;
}

export function createEdgeDrawer(doc, svg, stage, cardsById, edges, getScale) {
  const edgeEls = (edges ?? []).map((edge) => {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('class', `tk-band-edge is-${edge.kind || 'links_to'}`);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('marker-end', 'url(#tk-band-arrow)');
    path.dataset.edgeFrom = edge.from;
    path.dataset.edgeTo = edge.to;
    path.dataset.edgeKind = edge.kind || 'links_to';
    svg.appendChild(path);
    return { el: path, ...edge };
  });
  let scheduled = false;
  const drawEdges = () => {
    const { boxes, width, height } = measureCardBoxes(stage, cardsById, getScale());
    svg.setAttribute('viewBox', `0 0 ${Math.max(1, Math.round(width))} ${Math.max(1, Math.round(height))}`);
    for (const item of edgeEls) {
      const a = boxes.get(item.from);
      const b = boxes.get(item.to);
      if (a && b) item.el.setAttribute('d', pathBetween(a, b));
    }
  };
  const scheduleEdges = () => {
    if (scheduled || typeof globalThis.requestAnimationFrame !== 'function') return drawEdges();
    scheduled = true;
    globalThis.requestAnimationFrame(() => ((scheduled = false), drawEdges()));
  };
  return { edgeEls, drawEdges, scheduleEdges };
}
