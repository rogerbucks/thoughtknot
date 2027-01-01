// Zero-dependency compact top-right container navigation bar (zoom / % / fit / full screen / key).
import {
  defaultNavHints,
  buildKeyPopover,
  clampZoom,
  computeContainerFitScale,
  hasAnchorPositioning,
  hasNativePopover,
  measureContentSize,
  measureDrawnSize,
  scrollAfterZoom,
  mk,
  positionPopoverFallback,
  stepZoom,
  wireRovingTabindex,
} from './container-nav-bar-core.js';
import { bindViewPan } from './view-pan.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('containerNavBar', {
  container: 'Container',
  navigation: '{label} navigation',
  zoom: 'Zoom',
  zoomOut: 'Zoom out',
  zoomIn: 'Zoom in',
  zoomIs: 'Zoom {zoom}, reset to {whole}',
  reset: 'Reset zoom to {whole}',
  fit: 'Fit',
  fitContent: 'Fit content to container',
  fitTo: 'Fit to container',
  full: 'Full screen',
  leaveFull: 'Exit full screen',
  fullOf: '{label} full screen',
  keyHelp: 'Key and navigation help',
  keyHelpShort: 'Key & navigation help',
});

/** A size such as 100%, written the way of the user. */
const percent = (value) => region().percentOf100(String(value));

let _navSeq = 0;

function makeBtn(doc, cls, text) {
  const b = mk(doc, 'button', cls, text);
  b.type = 'button';
  return b;
}

export function createContainerNavBar({
  doc = globalThis.document,
  label,
  legend = [],
  hints,
  /** Gives the label, the legend and the hints again, in the language of that moment. For a bar that stays. */
  words = () => ({ label, legend, hints }),
  orientation = 'horizontal',
  placement = 'floating',
  quiet = false,
  initialZoom = 1,
  isFullscreen = false,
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
  bar.setAttribute('focusgroup', vertical ? 'toolbar wrap block' : 'toolbar wrap');
  if (vertical) bar.setAttribute('aria-orientation', 'vertical');
  for (const evName of ['click', 'dblclick', 'pointerdown']) bar.addEventListener?.(evName, stopEv);

  const zoomGroup = mk(doc, 'div', 'tk-cnav-group');
  zoomGroup.setAttribute('role', 'group');
  const bOut = makeBtn(doc, 'tk-cnav-btn tk-cnav-out', '−');
  const bPct = makeBtn(doc, 'tk-cnav-btn tk-cnav-pct', '');
  const bIn = makeBtn(doc, 'tk-cnav-btn tk-cnav-in', '+');
  zoomGroup.append(bOut, bPct, bIn);

  const sep = mk(doc, 'span', 'tk-cnav-sep');
  sep.setAttribute('role', 'separator');
  sep.setAttribute('aria-orientation', vertical ? 'horizontal' : 'vertical');

  const bFit = makeBtn(doc, 'tk-cnav-btn tk-cnav-fit', '');
  const bFs = makeBtn(doc, 'tk-cnav-btn tk-cnav-fs', fsActive ? '⤡' : '⤢');
  bFs.setAttribute('aria-pressed', fsActive ? 'true' : 'false');
  const bInfo = makeBtn(doc, 'tk-cnav-btn tk-cnav-info', 'i');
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
  const keyPopover = () => {
    const now = { ...words() };
    now.label ??= say('container');
    now.hints ??= defaultNavHints();
    return buildKeyPopover(doc, { popId, metaText, ...now, onClose: () => setKeyOpen(false) });
  };
  const pop = keyPopover();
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

  let pct = 100;
  const setZoom = (ratioOrPct, isPercent = false) => {
    pct = Math.max(1, Math.round(isPercent ? Number(ratioOrPct) || 100 : (Number(ratioOrPct) || 1) * 100));
    bPct.textContent = percent(pct);
    bPct.setAttribute('aria-label', say('zoomIs', { zoom: percent(pct), whole: percent(100) }));
    bar.classList?.toggle('is-zoomed', pct !== 100);
  };
  const setFullscreen = (next) => {
    fsActive = Boolean(next);
    bFs.textContent = fsActive ? '⤡' : '⤢';
    bFs.setAttribute('aria-pressed', fsActive ? 'true' : 'false');
    bFs.title = say(fsActive ? 'leaveFull' : 'full');
    bar.classList?.toggle('is-fs', fsActive);
  };
  const setDisabled = ({ zoomIn, zoomOut, fit } = {}) => {
    if (zoomIn !== undefined) bIn.setAttribute('aria-disabled', zoomIn ? 'true' : 'false');
    if (zoomOut !== undefined) bOut.setAttribute('aria-disabled', zoomOut ? 'true' : 'false');
    if (fit !== undefined) bFit.setAttribute('aria-disabled', fit ? 'true' : 'false');
  };

  let named = null;
  /** Names every part again when the language or the region has changed. Returns whether it did. */
  const rename = () => {
    if (named === region()) return false;
    const isFirst = named === null;
    named = region();
    bar.setAttribute('aria-label', say('navigation', { label: words().label ?? say('container') }));
    zoomGroup.setAttribute('aria-label', say('zoom'));
    const reset = say('reset', { whole: percent(100) });
    const names = [
      [bOut, say('zoomOut'), say('zoomOut')],
      [bIn, say('zoomIn'), say('zoomIn')],
      [bPct, reset, reset],
      [bFit, say('fitContent'), say('fitTo')],
      [bFs, say('full'), say('full')],
      [bInfo, say('keyHelp'), say('keyHelpShort')],
    ];
    for (const [button, name, title] of names) {
      button.setAttribute('aria-label', name);
      button.title = title;
    }
    bFit.textContent = say('fit');
    setZoom(pct, true);
    setFullscreen(fsActive);
    if (isFirst) return true;
    const fresh = keyPopover();
    pop.setAttribute('aria-label', fresh.getAttribute('aria-label'));
    pop.textContent = '';
    pop.append(...fresh.children);
    return true;
  };

  setZoom(initialZoom);
  rename();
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
    rename,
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
      dialogEl.setAttribute(
        'aria-label',
        say('fullOf', { label: options.words?.().label || options.label || say('container') }),
      );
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
        const ct = options.layers ? measureDrawnSize(options.layers()) : measureContentSize(contentEl);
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
    // What is under the pointer stays under it.
    const box = viewportEl.getBoundingClientRect?.() || { left: 0, top: 0 };
    const point = [(ev.clientX || 0) - box.left, (ev.clientY || 0) - box.top];
    const scroll = [viewportEl.scrollLeft || 0, viewportEl.scrollTop || 0];
    const from = zoom;
    applyScale(stepZoom(zoom, ev.deltaY < 0 ? 'in' : 'out', 1.1, options.minZoom, options.maxZoom));
    const [left, top] = scrollAfterZoom({ scroll, point, from, to: zoom });
    Object.assign(viewportEl, { scrollLeft: left, scrollTop: top });
  };
  viewportEl.addEventListener?.('wheel', onWheel, { passive: false });
  const stopPan = options.pan ? bindViewPan(viewportEl, { doc }) : null;
  (options.mountEl || containerEl).appendChild(nav.el);
  (doc.body || containerEl).appendChild(nav.popoverEl);

  const origDestroy = nav.destroy;
  nav.destroy = () => {
    viewportEl.removeEventListener?.('wheel', onWheel);
    stopPan?.();
    if (fsOpen) {
      if (dialogEl?.open) dialogEl.close();
      else closeDialogFs();
    }
    if (containerEl.dataset) delete containerEl.dataset.cnavAttached;
    origDestroy();
  };
  return nav;
}

export { defaultNavHints, clampZoom, stepZoom, computeContainerFitScale };

if (typeof window !== 'undefined') {
  window.__TK_CONTAINER_NAV__ = {
    defaultNavHints,
    clampZoom,
    stepZoom,
    computeContainerFitScale,
    createContainerNavBar,
    attachContainerNav,
  };
}
