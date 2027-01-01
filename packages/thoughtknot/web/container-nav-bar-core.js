// Pure zoom/fit math, capability checks, roving-tabindex fallback, and Key (i) popover builder.
import { wordsFor } from './words.js';

const say = wordsFor('containerNavBarCore', {
  dragScrollPan: 'Drag or scroll to pan',
  ctrlScrollZoom: '⌘/Ctrl + scroll to zoom',
  clickReset: 'Click % to reset 100%',
  fitFramesContent: 'Fit frames content in view',
  fullScreenEsc: '⤢ Full screen · Esc to exit',
  keyNavigationHelp: '{label} key and navigation help',
  labelKey: '{label} Key',
  closeKey: 'Close key',
  key: 'Key',
  navigate: 'Navigate',
});

export const defaultNavHints = () => [
  say('dragScrollPan'),
  say('ctrlScrollZoom'),
  say('clickReset'),
  say('fitFramesContent'),
  say('fullScreenEsc'),
];

export function clampZoom(k, min = 0.25, max = 3) {
  const n = Number(k);
  if (!Number.isFinite(n) || n <= 0) return 1;
  const clamped = Math.max(min, Math.min(max, n));
  return Math.round(clamped * 1000) / 1000;
}

export function stepZoom(current, direction, factor = 1.15, min = 0.25, max = 3) {
  const base = Number.isFinite(Number(current)) && Number(current) > 0 ? Number(current) : 1;
  const step = Number.isFinite(Number(factor)) && Number(factor) > 1 ? Number(factor) : 1.15;
  return clampZoom(direction === 'out' ? base / step : base * step, min, max);
}

export function computeContainerFitScale({
  viewportWidth,
  viewportHeight,
  contentWidth,
  contentHeight,
  pad = 12,
  min = 0.25,
  max = 1,
}) {
  const vw = Number(viewportWidth) || 0;
  const vh = Number(viewportHeight) || 0;
  const cw = Number(contentWidth) || 0;
  const ch = Number(contentHeight) || 0;
  if (vw <= 0 || vh <= 0 || cw <= 0 || ch <= 0) return 1;
  const availW = Math.max(40, vw - pad * 2);
  const availH = Math.max(40, vh - pad * 2);
  return clampZoom(Math.min(availW / cw, availH / ch), min, max);
}

export function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

export function hasNativePopover() {
  return typeof globalThis.HTMLElement !== 'undefined' && Object.hasOwn(globalThis.HTMLElement.prototype, 'popover');
}

export function hasNativeFocusGroup() {
  return typeof globalThis.HTMLElement !== 'undefined' && 'focusGroup' in globalThis.HTMLElement.prototype;
}

export function hasAnchorPositioning() {
  return (
    typeof globalThis.CSS !== 'undefined' &&
    typeof globalThis.CSS.supports === 'function' &&
    globalThis.CSS.supports('position-area', 'block-end')
  );
}

export function positionPopoverFallback(pop, trigger) {
  if (!pop || !trigger || !trigger.getBoundingClientRect || !pop.getBoundingClientRect) return;
  const t = trigger.getBoundingClientRect();
  const p = pop.getBoundingClientRect();
  const vw = typeof globalThis.innerWidth === 'number' ? globalThis.innerWidth : 1024;
  const vh = typeof globalThis.innerHeight === 'number' ? globalThis.innerHeight : 768;
  const pw = p.width || 260;
  const ph = p.height || 180;
  const below = t.bottom + 6 + ph <= vh - 8;
  const top = below ? t.bottom + 6 : Math.max(8, t.top - ph - 6);
  const left = Math.max(8, Math.min(t.right - pw, vw - pw - 8));
  pop.style.top = `${Math.round(top)}px`;
  pop.style.left = `${Math.round(left)}px`;
}

export function wireRovingTabindex(bar, items) {
  if (hasNativeFocusGroup() || !items.length) return () => {};
  items.forEach((b, i) => {
    b.tabIndex = i === 0 ? 0 : -1;
  });
  const onFocusIn = (ev) => {
    const idx = items.indexOf(ev.target);
    if (idx >= 0) items.forEach((b, i) => (b.tabIndex = i === idx ? 0 : -1));
  };
  const onKeyDown = (ev) => {
    const idx = items.indexOf(ev.target);
    if (idx < 0) return;
    const vertical = bar.getAttribute('aria-orientation') === 'vertical';
    const rtl =
      !vertical && typeof globalThis.getComputedStyle === 'function'
        ? globalThis.getComputedStyle(bar).direction === 'rtl'
        : false;
    const keyMap = vertical ? { ArrowDown: 1, ArrowUp: -1 } : { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
    let next = -1;
    if (ev.key in keyMap) next = (idx + keyMap[ev.key] + items.length) % items.length;
    else if (ev.key === 'Home') next = 0;
    else if (ev.key === 'End') next = items.length - 1;
    if (next >= 0) {
      ev.preventDefault();
      items.forEach((b, i) => (b.tabIndex = i === next ? 0 : -1));
      items[next].focus?.();
    }
  };
  bar.addEventListener?.('focusin', onFocusIn);
  bar.addEventListener?.('keydown', onKeyDown);
  return () => {
    bar.removeEventListener?.('focusin', onFocusIn);
    bar.removeEventListener?.('keydown', onKeyDown);
  };
}

export function buildKeyPopover(doc, { popId, label, metaText, legend, hints, onClose }) {
  const pop = mk(doc, 'div', 'tk-cnav-popover');
  pop.id = popId;
  pop.setAttribute('popover', 'auto');
  pop.setAttribute('role', 'region');
  pop.setAttribute('aria-label', say('keyNavigationHelp', { label }));
  const head = mk(doc, 'div', 'tk-cnav-pop-head');
  head.appendChild(mk(doc, 'span', 'tk-cnav-pop-title', say('labelKey', { label })));
  if (metaText) head.appendChild(mk(doc, 'span', 'tk-cnav-pop-meta', metaText));
  const closeBtn = mk(doc, 'button', 'tk-cnav-pop-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', say('closeKey'));
  closeBtn.onclick = (e) => {
    e.stopPropagation();
    onClose();
  };
  head.appendChild(closeBtn);
  pop.appendChild(head);

  if (Array.isArray(legend) && legend.length > 0) {
    const sec = mk(doc, 'div', 'tk-cnav-pop-section');
    sec.appendChild(mk(doc, 'div', 'tk-cnav-pop-label', say('key')));
    const ul = mk(doc, 'ul', 'tk-cnav-legend-list');
    for (const item of legend) {
      const li = mk(doc, 'li', 'tk-cnav-legend-item');
      const kind = item.kind || 'dot';
      const sw = mk(doc, 'span', `tk-cnav-swatch is-${kind}`, item.symbol || '');
      if (item.color) {
        if (kind === 'badge') {
          sw.style.color = item.color;
          sw.style.border = `1px solid ${item.color}`;
        } else {
          sw.style.background = item.color;
        }
      }
      li.appendChild(sw);
      li.appendChild(mk(doc, 'span', '', item.label || ''));
      if (item.detail) li.appendChild(mk(doc, 'span', 'tk-cnav-legend-detail', `· ${item.detail}`));
      ul.appendChild(li);
    }
    sec.appendChild(ul);
    pop.appendChild(sec);
  }

  const hintList = Array.isArray(hints) && hints.length > 0 ? hints : defaultNavHints();
  const hSec = mk(doc, 'div', 'tk-cnav-pop-section');
  hSec.appendChild(mk(doc, 'div', 'tk-cnav-pop-label', say('navigate')));
  const hUl = mk(doc, 'ul', 'tk-cnav-hints-list');
  for (const h of hintList) hUl.appendChild(mk(doc, 'li', '', h));
  hSec.appendChild(hUl);
  pop.appendChild(hSec);
  return pop;
}

export function measureContentSize(contentEl) {
  if (!contentEl) return { width: 0, height: 0 };
  const vb = contentEl.viewBox?.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) return { width: vb.width, height: vb.height };
  return {
    width: contentEl.scrollWidth || contentEl.getBoundingClientRect?.().width || 0,
    height: contentEl.scrollHeight || contentEl.getBoundingClientRect?.().height || 0,
  };
}

/** Room after the furthest thing that is drawn. */
const AFTER = 40;

/**
 * How far what is drawn on a canvas goes. The layers of a canvas are larger than that, so their own size says nothing.
 * Each layer is an element of boxes, or an SVG of lines.
 */
export function measureDrawnSize(layers) {
  let width = 0;
  let height = 0;
  for (const layer of layers) {
    for (const one of layer?.children ?? []) {
      const box = one.getBBox?.();
      const [right, bottom] = box
        ? [box.x + box.width, box.y + box.height]
        : [(one.offsetLeft || 0) + (one.offsetWidth || 0), (one.offsetTop || 0) + (one.offsetHeight || 0)];
      width = Math.max(width, right);
      height = Math.max(height, bottom);
    }
  }
  return width && height ? { width: width + AFTER, height: height + AFTER } : { width: 0, height: 0 };
}

/** Where to scroll to after a zoom from `from` to `to`, so that what is at `point` of the view stays there. */
export const scrollAfterZoom = ({ scroll, point, from, to }) =>
  scroll.map((n, i) => ((n + point[i]) * to) / from - point[i]);
