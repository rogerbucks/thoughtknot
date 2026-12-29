// Zero-dependency compact top-right container navigation bar (zoom / % / fit / full screen / key).
import {
  DEFAULT_NAV_HINTS,
  buildKeyPopover,
  clampZoom,
  computeContainerFitScale,
  hasAnchorPositioning,
  hasNativePopover,
  measureContentSize,
  mk,
  positionPopoverFallback,
  stepZoom,
  wireRovingTabindex,
} from './container-nav-bar-core.js';

let _navSeq = 0;

function makeBtn(doc, cls, text, label, title) {
  const b = mk(doc, 'button', cls, text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  if (title) b.title = title;
  return b;
}

export function createContainerNavBar({
  doc = globalThis.document,
  label = 'Container',
  orientation = 'horizontal',
  placement = 'floating',
  quiet = false,
  initialZoom = 1,
  isFullscreen = false,
  legend = [],
  hints = DEFAULT_NAV_HINTS,
  metaText = '',
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFit,
  onToggleFullscreen,
  onKeyToggle,
} = {}) {
  const vertical = orientation === 'vertical';
  const popId = `tk-cnav-key-${++_navSeq}`;
  const nativePop = hasNativePopover();
  let keyOpen = false;
  let fsActive = Boolean(isFullscreen);
  const stopEv = (e) => e.stopPropagation();

  const bar = mk(doc, 'div', `tk-cnav-bar is-${placement}${vertical ? ' is-vertical' : ''}${quiet ? ' is-quiet' : ''}`);
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', `${label} navigation`);
  bar.setAttribute('focusgroup', vertical ? 'toolbar wrap block' : 'toolbar wrap');
  if (vertical) bar.setAttribute('aria-orientation', 'vertical');
  for (const evName of ['click', 'dblclick', 'pointerdown']) bar.addEventListener?.(evName, stopEv);

  const zoomGroup = mk(doc, 'div', 'tk-cnav-group');
  zoomGroup.setAttribute('role', 'group');
  zoomGroup.setAttribute('aria-label', 'Zoom');
  const bOut = makeBtn(doc, 'tk-cnav-btn tk-cnav-out', '−', 'Zoom out', 'Zoom out');
  const bPct = makeBtn(doc, 'tk-cnav-btn tk-cnav-pct', '100%', 'Zoom 100%, reset to 100%', 'Reset zoom to 100%');
  const bIn = makeBtn(doc, 'tk-cnav-btn tk-cnav-in', '+', 'Zoom in', 'Zoom in');
  zoomGroup.append(bOut, bPct, bIn);

  const sep = mk(doc, 'span', 'tk-cnav-sep');
  sep.setAttribute('role', 'separator');
  sep.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical');

  const bFit = makeBtn(doc, 'tk-cnav-btn tk-cnav-fit', 'Fit', 'Fit content to container', 'Fit to container');
  const bFs = makeBtn(
    doc,
    'tk-cnav-btn tk-cnav-fs',
    fsActive ? '⤡' : '⤢',
    'Full screen',
    fsActive ? 'Exit full screen' : 'Full screen',
  );
  bFs.setAttribute('aria-pressed', fsActive ? 'true' : 'false');
  const bInfo = makeBtn(doc, 'tk-cnav-btn tk-cnav-info', 'i', 'Key and navigation help', 'Key & navigation help');
  bInfo.setAttribute('aria-expanded', 'false');
  bInfo.setAttribute('popovertarget', popId);

  bar.append(zoomGroup, sep, bFit, bFs, bInfo);
  const buttons = [bOut, bPct, bIn, bFit, bFs, bInfo];

  const setKeyOpen = (next) => {
    keyOpen = Boolean(next);
    bInfo.setAttribute('aria-expanded', keyOpen ? 'true' : 'false');
    bar.classList?.toggle('is-key-open', keyOpen);
    if (nativePop && typeof pop.showPopover === 'function' && typeof pop.hidePopover === 'function') {
      const isOpen = pop.matches?.(':popover-open') ?? false;
      if (keyOpen && !isOpen) pop.showPopover();
      else if (!keyOpen && isOpen) pop.hidePopover();
    } else {
      pop.dataset.fallbackOpen = keyOpen ? 'true' : 'false';
      if (keyOpen) positionPopoverFallback(pop, bInfo);
    }
    onKeyToggle?.(keyOpen);
  };
  const pop = buildKeyPopover(doc, { popId, label, metaText, legend, hints, onClose: () => setKeyOpen(false) });
  if (!nativePop) pop.dataset.fallbackOpen = 'false';

  const onPopToggle = (ev) => {
    const isOpen = ev.newState === 'open';
    keyOpen = isOpen;
    bInfo.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    bar.classList?.toggle('is-key-open', isOpen);
    if (isOpen && !hasAnchorPositioning()) positionPopoverFallback(pop, bInfo);
    onKeyToggle?.(isOpen);
  };
  const onDocKey = (ev) => {
    if (!nativePop && keyOpen && ev.key === 'Escape') setKeyOpen(false);
  };
  const onDocClick = (ev) => {
    if (!nativePop && keyOpen && ev.target !== bInfo && !pop.contains?.(ev.target)) setKeyOpen(false);
  };
  if (nativePop) pop.addEventListener?.('toggle', onPopToggle);
  else {
    doc.addEventListener?.('keydown', onDocKey);
    doc.addEventListener?.('click', onDocClick);
  }

  const guardClick = (btn, fn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      if (btn.getAttribute('aria-disabled') !== 'true') fn?.(e);
    };
  };
  guardClick(bOut, () => onZoomOut?.());
  guardClick(bPct, () => onResetZoom?.());
  guardClick(bIn, () => onZoomIn?.());
  guardClick(bFit, () => onFit?.());
  guardClick(bFs, () => onToggleFullscreen?.());
  guardClick(bInfo, () => {
    if (!nativePop) setKeyOpen(!keyOpen);
  });

  const setZoom = (ratioOrPct, isPercent = false) => {
    const pct = Math.max(1, Math.round(isPercent ? Number(ratioOrPct) || 100 : (Number(ratioOrPct) || 1) * 100));
    bPct.textContent = `${pct}%`;
    bPct.setAttribute('aria-label', `Zoom ${pct}%, reset to 100%`);
    bar.classList?.toggle('is-zoomed', pct !== 100);
  };
  const setFullscreen = (next) => {
    fsActive = Boolean(next);
    bFs.textContent = fsActive ? '⤡' : '⤢';
    bFs.setAttribute('aria-pressed', fsActive ? 'true' : 'false');
    bFs.title = fsActive ? 'Exit full screen' : 'Full screen';
    bar.classList?.toggle('is-fs', fsActive);
  };
  const setDisabled = ({ zoomIn, zoomOut, fit } = {}) => {
    if (zoomIn !== undefined) bIn.setAttribute('aria-disabled', zoomIn ? 'true' : 'false');
    if (zoomOut !== undefined) bOut.setAttribute('aria-disabled', zoomOut ? 'true' : 'false');
    if (fit !== undefined) bFit.setAttribute('aria-disabled', fit ? 'true' : 'false');
  };

  setZoom(initialZoom);
  setFullscreen(fsActive);
  const cleanupRoving = wireRovingTabindex(bar, buttons);

  const destroy = () => {
    cleanupRoving();
    for (const evName of ['click', 'dblclick', 'pointerdown']) bar.removeEventListener?.(evName, stopEv);
    if (nativePop) pop.removeEventListener?.('toggle', onPopToggle);
    else {
      doc.removeEventListener?.('keydown', onDocKey);
      doc.removeEventListener?.('click', onDocClick);
    }
    bar.remove?.();
    pop.remove?.();
  };

  return {
    el: bar,
    popoverEl: pop,
    buttons: { zoomOut: bOut, zoomPct: bPct, zoomIn: bIn, fit: bFit, fullscreen: bFs, info: bInfo },
    setZoom,
    setFullscreen,
    setKeyOpen,
    setDisabled,
    destroy,
  };
}

export function attachContainerNav(containerEl, options = {}) {
  if (!containerEl) return null;
  const doc = options.doc || containerEl.ownerDocument || globalThis.document;
  if (containerEl.dataset?.cnavAttached === '1') containerEl.querySelector?.('.tk-cnav-bar')?.remove?.();
  const placement = options.placement || 'floating';
  if (placement === 'floating') containerEl.classList?.add('tk-cnav-host');
  if (containerEl.dataset) containerEl.dataset.cnavAttached = '1';

  const viewportEl = options.viewportEl || containerEl;
  const contentEl = options.contentEl || containerEl.querySelector?.('svg') || containerEl.firstElementChild || null;
  const fullscreenEl = options.fullscreenEl || containerEl;
  let zoom = clampZoom(options.initialZoom ?? 1);
  let fsOpen = Boolean(options.isFullscreen);
  let dialogEl = null;
  let placeholder = null;

  const applyScale = (nextZ) => {
    zoom = clampZoom(nextZ, options.minZoom ?? 0.25, options.maxZoom ?? 3);
    if (options.onZoomChange) {
      options.onZoomChange(zoom);
    } else if (contentEl?.style) {
      contentEl.style.transform = zoom === 1 ? '' : `scale(${zoom})`;
      contentEl.style.transformOrigin = zoom === 1 ? '' : '0 0';
    }
    nav.setZoom(zoom);
  };
  const closeDialogFs = () => {
    if (placeholder?.parentNode) {
      placeholder.parentNode.insertBefore(fullscreenEl, placeholder);
      placeholder.remove?.();
    }
    placeholder = null;
    fullscreenEl.classList?.remove('is-cnav-fullscreen', 'is-cnav-fullscreen-fallback');
    fsOpen = false;
    nav.setFullscreen(false);
  };
  const toggleFs = () => {
    if (options.onToggleFullscreen) return void options.onToggleFullscreen(!fsOpen);
    if (fsOpen) return void (dialogEl?.open ? dialogEl.close() : closeDialogFs());
    const testDlg = doc.createElement('dialog');
    if (typeof testDlg.showModal === 'function' && fullscreenEl.parentNode) {
      dialogEl = testDlg;
      dialogEl.className = 'tk-cnav-fs-dialog';
      dialogEl.setAttribute('closedby', 'any');
      dialogEl.setAttribute('aria-label', `${options.label || 'Container'} full screen`);
      const body = mk(doc, 'div', 'tk-cnav-fs-body');
      dialogEl.appendChild(body);
      placeholder = mk(doc, 'div', 'tk-cnav-fs-placeholder');
      placeholder.hidden = true;
      fullscreenEl.parentNode.insertBefore(placeholder, fullscreenEl);
      fullscreenEl.classList?.add('is-cnav-fullscreen');
      body.appendChild(fullscreenEl);
      (doc.body || containerEl).appendChild(dialogEl);
      dialogEl.addEventListener?.('close', () => {
        closeDialogFs();
        dialogEl?.remove?.();
        dialogEl = null;
      });
      fsOpen = true;
      nav.setFullscreen(true);
      dialogEl.showModal();
    } else {
      fsOpen = true;
      fullscreenEl.classList?.add('is-cnav-fullscreen-fallback');
      nav.setFullscreen(true);
    }
  };

  const nav = createContainerNavBar({
    ...options,
    doc,
    placement,
    isFullscreen: fsOpen,
    onZoomIn:
      options.onZoomIn || (() => applyScale(stepZoom(zoom, 'in', options.zoomStep, options.minZoom, options.maxZoom))),
    onZoomOut:
      options.onZoomOut ||
      (() => applyScale(stepZoom(zoom, 'out', options.zoomStep, options.minZoom, options.maxZoom))),
    onResetZoom: options.onResetZoom || (() => applyScale(1)),
    onFit:
      options.onFit ||
      (() => {
        const vp = viewportEl.getBoundingClientRect?.() || { width: 0, height: 0 };
        const ct = measureContentSize(contentEl);
        const fitZ = computeContainerFitScale({
          viewportWidth: vp.width,
          viewportHeight: vp.height,
          contentWidth: ct.width,
          contentHeight: ct.height,
        });
        if (typeof viewportEl.scrollLeft === 'number') viewportEl.scrollLeft = 0;
        if (typeof viewportEl.scrollTop === 'number') viewportEl.scrollTop = 0;
        applyScale(fitZ);
      }),
    onToggleFullscreen: toggleFs,
  });

  const onWheel = (ev) => {
    if (options.onZoomIn || !(ev.ctrlKey || ev.metaKey)) return;
    ev.preventDefault();
    ev.stopPropagation();
    applyScale(stepZoom(zoom, ev.deltaY < 0 ? 'in' : 'out', 1.1, options.minZoom, options.maxZoom));
  };
  viewportEl.addEventListener?.('wheel', onWheel, { passive: false });
  (options.mountEl || containerEl).appendChild(nav.el);
  (doc.body || containerEl).appendChild(nav.popoverEl);

  const origDestroy = nav.destroy;
  nav.destroy = () => {
    viewportEl.removeEventListener?.('wheel', onWheel);
    if (fsOpen) {
      if (dialogEl?.open) dialogEl.close();
      else closeDialogFs();
    }
    if (containerEl.dataset) delete containerEl.dataset.cnavAttached;
    origDestroy();
  };
  return nav;
}

export function attachStage2ContainerNav({ doc, frame, head, body, node, layoutMode, chrome, depth, readOnly }) {
  const legend = [
    { kind: 'badge', symbol: layoutMode, color: '#38bdf8', label: 'Layout mode' },
    { kind: 'badge', symbol: chrome, color: '#94a3b8', label: 'Container chrome' },
  ];
  if (readOnly) legend.push({ kind: 'dot', color: '#f59e0b', label: 'Read-only mirror' });
  return attachContainerNav(frame, {
    doc,
    mountEl: head,
    viewportEl: frame,
    contentEl: body,
    fullscreenEl: frame,
    placement: 'inline',
    quiet: depth > 0,
    label: node.title || node.id || 'Container',
    metaText: readOnly ? 'Mirror' : layoutMode,
    legend,
    hints: [
      'Double-click container to step in',
      '⌘/Ctrl + scroll to zoom',
      'Click % to reset 100%',
      'Fit frames content in view',
      '/ for slash commands · Esc closes full screen',
    ],
  });
}

export { DEFAULT_NAV_HINTS, clampZoom, stepZoom, computeContainerFitScale };

if (typeof window !== 'undefined') {
  window.__TK_CONTAINER_NAV__ = {
    DEFAULT_NAV_HINTS,
    clampZoom,
    stepZoom,
    computeContainerFitScale,
    createContainerNavBar,
    attachContainerNav,
    attachStage2ContainerNav,
  };
}
