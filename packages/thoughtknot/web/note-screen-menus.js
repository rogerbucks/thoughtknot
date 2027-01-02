// Buttons, icons and pop-up panels for the note screen (#3352). On a phone the same panels open as sheets from the bottom.
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenMenus', {
  openInApp: 'Open this note in ThoughtKnot',
  close: 'Close {label}',
});

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = Object.freeze({
  back: 'M15 5l-7 7 7 7',
  opened: 'M6 9l6 6 6-6',
  closed: 'M9 6l6 6-6 6',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  layout: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  note: 'M6 4h9l3 3v13H6zM9 11h6M9 15h6',
  table: 'M4 5h16v14H4zM4 10h16M10 5v14',
  chart: 'M5 20V10M12 20V4M19 20v-7',
  board: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z',
  calendar: 'M4 6h16v14H4zM4 10.5h16M8 3.5v4M16 3.5v4',
  schedule: 'M4 6h9M8 12h11M6 18h7',
  hierarchy: 'M9 4h6v5H9zM3 15h6v5H3zM15 15h6v5h-6zM12 9v3M6 15v-3h12v3',
  map: 'M4 5h7v5H4zM14 9h6v5h-6zM6 15h7v5H6z',
  help: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM9.8 10a2.2 2.2 0 1 1 3.2 2c-.7.4-1 .8-1 1.5M12 16.5h.01',
  options: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5',
  more: 'M5 11v2h2v-2zM11 11v2h2v-2zM17 11v2h2v-2z',
  add: 'M12 5v14M5 12h14',
  save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M5 7V5h12v2M11 5v14M8 19h6',
  rub: 'M9 19h11M5 14l9-9 6 6-8 8H9l-4-5zM9 10l6 6',
  pointer: 'M6 4l12 8-5 1.5L10.5 19z',
  pen: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  tools: 'M14 6a4 4 0 0 0 5 5l-9 9-4-4 9-9zM14 6l3-2',
  details: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 11v5M12 8h.01',
  open: 'M9 5H5v14h14v-4M13 5h6v6M19 5l-8 8',
  check: 'M5 12l5 5 9-10',
  dash: 'M6 12h12',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  highlight: 'M4 20h16M7 16l-1-4 9-9 5 5-9 9zM7 16l4 1M12 6l5 5',
  size: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4',
  bold: 'M7 5v14M7 5h6a3.3 3.3 0 0 1 0 6.6H7M7 11.6h7a3.7 3.7 0 0 1 0 7.4H7',
  italic: 'M10 5h7M7 19h7M14 5l-4 14',
  heading: 'M6 5v14M18 5v14M6 12h12',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  comment: 'M5 5h14v10h-8l-4 4v-4H5zM8.5 10h7',
  todo: 'M4 5h6v6H4zM4.5 17l2 2 3.5-4M14 8h6M14 17h6',
  steps: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 14.5c0-2 3-2 3 0 0 1-3 2.5-3 3.5h3',
  group: 'M4 5h16M8 10.5h12M8 15h12M8 19.5h12',
  play: 'M7 5l12 7-12 7z',
  sound:
    'M9 17V6l10-2v11M9 17a2.5 2.5 0 1 1-2.5-2.5A2.5 2.5 0 0 1 9 17zM19 15a2.5 2.5 0 1 1-2.5-2.5A2.5 2.5 0 0 1 19 15z',
  present: 'M4 5h16v11H4zM12 16v4M8 20h8M10 8l5 2.5-5 2.5z',
  restart: 'M5 12a7 7 0 1 0 2.5-5.4L5 9M5 4v5h5',
  pause: 'M8 5v14M16 5v14',
  style:
    'M12 4a8 8 0 1 0 0 16c1.6 0 2-1 1.6-2.2-.5-1.5.4-2.8 2-2.8H18a2.6 2.6 0 0 0 2-2.6C20 7.6 16.4 4 12 4zM8 11h.01M10.5 7.8h.01M14.5 8h.01',
  painter: 'M5 4h12v5H5zM17 6h3v6h-8v3M10.5 15h3v5h-3z',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5h4',
  tidy: 'M4 20L15 9M13 7l4 4M18 3v4M16 5h4M19 13v3M17.5 14.5h3M8 4v3M6.5 5.5h3',
  move: 'M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5',
  joined: 'M9 12h6M9 12a3 3 0 1 0-6 0a3 3 0 0 0 6 0M21 12a3 3 0 1 0-6 0a3 3 0 0 0 6 0',
  split: 'M4 6h5v12H4zM15 6h5v12h-5zM12 3v3M12 10.5v3M12 18v3',
  join: 'M4 4h10v10H4zM10 10h10v10H10z',
  merge: 'M14 9.3A6 6 0 1 0 9.3 14M9.3 14A6 6 0 1 0 14 9.3',
  align: 'M4 4v16M8 6h12v4H8zM8 14h7v4H8z',
  several: 'M5 4l10 7-4.5 1.2L8 17zM18 14v6M15 17h6',
  fold: 'M4 5h16v14H4zM10 5v14M17 9.5L14.5 12l2.5 2.5',
  unfold: 'M4 5h16v14H4zM10 5v14M14.5 9.5L17 12l-2.5 2.5',
  oneTopic: 'M4 7h12M8 12h12',
  allTopics: 'M4 5h12M4 10h12M4 15h12',
  everything: 'M4 4h12M8 8.5h12M8 13h12M4 17.5h12',
  saved: 'M7 4h10v16l-5-4-5 4z',
  kept: 'M4 5h16v4H4zM6 9v10h12V9M10 13h4',
  pin: 'M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v5',
  bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13M10.5 11v5M13.5 11v5',
});

export function mk(doc, tag, cls, text) {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

/** These point along the line that is read, so they turn around where reading starts from the right. */
const TURNS = new Set(['back', 'closed', 'list', 'fold', 'unfold', 'oneTopic', 'allTopics', 'everything']);

export function icon(doc, name) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', TURNS.has(name) ? 'tk-i tk-i-along' : 'tk-i');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = doc.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.appendChild(p);
  return svg;
}

/** One button style for every bar. `key` lets focus return to the same button after the bar is drawn again. */
export function barButton(doc, { key, label, text = null, iconName = null, cls = '', run, pressed, menu = false }) {
  const b = mk(doc, 'button', `tk-nb${cls ? ` ${cls}` : ''}`);
  b.type = 'button';
  b.dataset.k = key;
  b.setAttribute('aria-label', label);
  b.title = label;
  if (iconName) b.appendChild(icon(doc, iconName));
  if (text) b.appendChild(mk(doc, 'span', 'tk-nb-text', text));
  if (pressed !== undefined) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  if (menu) {
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-expanded', 'false');
  }
  b.onclick = (ev) => {
    ev?.stopPropagation?.();
    run?.(b);
  };
  return b;
}

/**
 * Whether the notes show as on a phone. It goes by the width, as the styles do, and not by the bar at the foot: that steps aside
 * while the user draws or types.
 */
export const isPhoneWide = ({ hostEl }) => {
  const wide = hostEl.getBoundingClientRect?.().width;
  return Boolean(wide) && wide <= 700;
};

export const isMac = () => /Mac|iP(?:hone|ad)/.test(globalThis.navigator?.platform || '');

/** Tells which keys do the same as a button, for people who see it and for screen readers. */
export function withKeys(button, keys, shown = keys) {
  button.title = `${button.title} (${shown})`;
  button.setAttribute('aria-keyshortcuts', keys);
  return button;
}

/** Lets the user change a title where it stands. Enter, Escape and leaving it save. An empty one goes back.
 * `save` also gets what was saved from here before, if anything. */
/** `onType` hears what stands there after each change, and null when the title is left as it was. */
export function editTitle(title, saved, save, onType = null) {
  let again;
  title.contentEditable = 'plaintext-only';
  title.spellcheck = true;
  title.onkeydown = (ev) => {
    // The keyboard of some languages uses these keys to choose letters.
    if ((ev.key !== 'Enter' && ev.key !== 'Escape') || ev.isComposing) return;
    ev.preventDefault();
    if (ev.key === 'Escape') ev.stopPropagation();
    title.blur();
  };
  title.oninput = () => {
    title.dataset.typed = 'yes';
    onType?.(String(title.textContent || '').trim() || null);
  };
  title.onblur = () => {
    const next = String(title.textContent || '').trim();
    const isNew = next && next !== saved;
    title.dataset.typed = isNew ? 'saves' : '';
    // Pressed again before the screen is drawn, it starts from what it says now.
    if (isNew) [saved, again] = [next, next, save(next, again)];
    else {
      title.textContent = saved;
      onType?.(null);
    }
  };
}

/** One row in a panel. A `checked` row says so in words for screen readers, and shows a tick. */
export function menuRow(doc, { key, label, hint = null, run, checked, disabled = false }) {
  const b = mk(doc, 'button', `tk-nm-row${checked ? ' is-on' : ''}`);
  b.type = 'button';
  b.dataset.k = key;
  b.disabled = disabled;
  b.appendChild(mk(doc, 'span', 'tk-nm-label', label));
  if (hint) b.appendChild(mk(doc, 'span', 'tk-nm-hint', hint));
  if (checked !== undefined) b.setAttribute('aria-pressed', checked ? 'true' : 'false');
  if (checked) b.appendChild(icon(doc, 'check'));
  b.onclick = () => run?.();
  return b;
}

export function menuHeading(doc, text) {
  return mk(doc, 'h3', 'tk-nm-head', text);
}

/** An assistant's window may not do this job, so it says where to do it. */
export function renderElsewhere(doc, body, { text, url, key }) {
  body.append(mk(doc, 'p', 'tk-nm-note', text));
  if (!url) return;
  const link = mk(doc, 'a', 'tk-nm-row tk-nc-link', say('openInApp'));
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.dataset.k = key;
  body.append(link, mk(doc, 'p', 'tk-nm-note tk-nc-url', url));
}

const FOCUSABLE = 'button:not([disabled]):not([hidden]), input, select, [tabindex="0"]';

export function findKey(root, key) {
  // A key can have quotes of its own, such as that of a number in a pivot.
  return key ? root.querySelector?.(`[data-k="${key.replace(/["\\]/g, '\\$&')}"]`) || null : null;
}

/** Runs `draw` and puts focus back on the same control, because drawing replaces it. */
export function keepFocus(doc, hostEl, draw) {
  const active = doc.activeElement;
  const key = active?.dataset?.k && hostEl.contains?.(active) ? active.dataset.k : null;
  const out = draw();
  // A box that took the focus while it was drawn, such as the name of a new view, keeps it.
  const now = doc.activeElement;
  const isTaken = now && now !== active && now !== hostEl && hostEl.contains?.(now);
  if (key && active.isConnected === false && !isTaken) findKey(hostEl, key)?.focus?.();
  return out;
}

function placeUnder(hostEl, panel, anchor) {
  const host = hostEl.getBoundingClientRect?.();
  const a = anchor?.getBoundingClientRect?.();
  if (!host || !a) return;
  const width = panel.offsetWidth || 320;
  const left = Math.min(Math.max(8, a.left - host.left), Math.max(8, host.width - width - 8));
  const below = a.top - host.top < host.height / 2;
  const room = below ? host.bottom - a.bottom : a.top - host.top;
  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = below ? `${Math.round(a.bottom - host.top + 6)}px` : 'auto';
  panel.style.bottom = below ? 'auto' : `${Math.round(host.bottom - a.top + 6)}px`;
  panel.style.maxHeight = `${Math.max(160, Math.round(room - 18))}px`;
}

/** Keeps a bar next to an item or to words while the note is scrolled or zoomed, and hides it when they are out of sight. */
export function placeBeside({ ui, hostEl }, at, bar = ui.itemBar, { isBelow = false, gap = 6 } = {}) {
  const a = at.getBoundingClientRect?.();
  const s = ui.scroll.getBoundingClientRect?.();
  const h = hostEl.getBoundingClientRect?.();
  if (!a || !s || !h) return;
  const phone = h.width <= 700;
  bar.style.visibility = !phone && (a.bottom < s.top || a.top > s.bottom) ? 'hidden' : '';
  const barH = bar.offsetHeight || 52;
  const barW = bar.offsetWidth || 240;
  const above = a.top - barH - 6;
  const left = Math.max(h.left + 8, Math.min(a.right - barW, s.right - barW - 8));
  // Search stands at the foot. A bar that would be behind it goes just above it.
  const find = phone ? null : hostEl.querySelector?.('.tk-find:not([hidden])')?.getBoundingClientRect?.();
  const isBeside = !find || left > find.right || left + barW < find.left;
  const foot = isBeside ? s.bottom : Math.min(s.bottom, find.top);
  const top = above >= s.top && !isBelow ? above : a.bottom + gap;
  bar.style.top = `${Math.round(Math.max(s.top, Math.min(top, foot - barH - 8)) - h.top)}px`;
  bar.style.left = `${Math.round(left - h.left)}px`;
}

/** Keeps the panels of the screen. Only one is open at a time. While `isBusy`, Escape is for something else. */
export function createPanels({ doc, hostEl, onChange = null, isBusy = () => false }) {
  const panels = new Map();
  /** What is in a panel now, for one that shows several things. */
  const ownNames = new Map();
  let openKey = null;
  let anchorKey = null;

  const syncButtons = () => {
    for (const b of hostEl.querySelectorAll?.('[aria-haspopup="dialog"]') || []) {
      // Many items can have a button for the same panel. Only the one that was pressed is open.
      const isIts = b.dataset.panel === openKey && (!b.dataset.each || b.dataset.k === anchorKey);
      b.setAttribute('aria-expanded', openKey && isIts ? 'true' : 'false');
    }
  };
  const close = ({ refocus = true } = {}) => {
    if (!openKey) return;
    const closed = openKey;
    panels.get(openKey).hidden = true;
    openKey = null;
    syncButtons();
    if (refocus) findKey(hostEl, anchorKey)?.focus?.();
    onChange?.(null, closed);
  };
  const open = (key, anchor) => {
    if (openKey) close({ refocus: false });
    const panel = panels.get(key);
    if (!panel) return;
    openKey = key;
    anchorKey = anchor?.dataset?.k || null;
    onChange?.(key);
    panel.hidden = false;
    placeUnder(hostEl, panel, anchor);
    syncButtons();
    (panel.querySelector?.('[data-first]') || panel.querySelector?.(FOCUSABLE))?.focus?.();
  };

  hostEl.addEventListener?.('pointerdown', (ev) => {
    if (!openKey || panels.get(openKey).contains?.(ev.target)) return;
    if (ev.target?.closest?.('[aria-haspopup="dialog"], [data-panel]')) return;
    close({ refocus: false });
  });
  // On the document, because focus can be on nothing just after a control was drawn again.
  const onKey = (ev) => {
    // A list that is open under a box closes first, and the box sees to that.
    if (ev.key !== 'Escape' || !openKey || isBusy() || ev.target?.dataset?.hasList) return;
    // The screen itself can be a dialog, and Escape would close that too.
    ev.preventDefault();
    ev.stopPropagation();
    close();
  };
  doc.addEventListener?.('keydown', onKey, true);

  const nameHead = (head, key, label) => {
    head.textContent = '';
    head.append(
      mk(doc, 'span', 'tk-nm-title', label),
      barButton(doc, { key: `${key}-close`, label: say('close', { label }), iconName: 'close', run: () => close() }),
    );
  };

  const nameOne = (key, label) => {
    const panel = panels.get(key);
    if (panel.getAttribute('aria-label') === label) return;
    panel.setAttribute('aria-label', label);
    nameHead(panel.children[0], key, label);
  };

  return {
    /** Names one panel after what is in it now, until it gets another name. */
    nameAs(key, label) {
      ownNames.set(key, label);
      nameOne(key, label);
    },
    /** Gives the panels their names again, where the user has chosen another language. */
    rename(nameOf) {
      for (const key of panels.keys()) nameOne(key, ownNames.get(key) ?? nameOf(key));
    },
    add(key, label) {
      const panel = mk(doc, 'div', `tk-nm tk-nm-${key}`);
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', label);
      panel.hidden = true;
      panel.tabIndex = -1;
      const head = mk(doc, 'div', 'tk-nm-top');
      nameHead(head, key, label);
      const body = mk(doc, 'div', 'tk-nm-body');
      panel.append(head, body);
      panels.set(key, panel);
      hostEl.appendChild(panel);
      return body;
    },
    toggle: (key, anchor) => (openKey === key ? close() : open(key, anchor)),
    open,
    close,
    /** Keeps focus in the open panel when the control that had it was drawn again. */
    holdFocus() {
      if (openKey && doc.activeElement === doc.body) panels.get(openKey).focus?.();
    },
    syncButtons,
    current: () => openKey,
  };
}

/** A button that opens one of the screen's panels. */
export function panelButton(screen, doc, key, panel, props) {
  const b = barButton(doc, { key, menu: true, run: (el) => screen.panels.toggle(panel, el), ...props });
  b.dataset.panel = panel;
  return b;
}

/** A count on the corner of a button, which keeps its size. `label` makes its name from the one without a count. */
export function showCount(doc, button, count, label) {
  button.querySelector?.('.tk-nb-count')?.remove();
  const name = (button.dataset.name ??= button.getAttribute('aria-label'));
  const full = count > 0 ? label(name) : name;
  button.setAttribute('aria-label', full);
  button.title = full;
  if (count > 0) button.append(mk(doc, 'span', 'tk-nb-count', region().number(count)));
}

/** Puts the focus on the first of these controls that is in the note and can be used, after that was drawn again. */
export function focusKey({ ui }, ...keys) {
  const all = [...(ui.treeHost.querySelectorAll?.('[data-k]') ?? [])].filter((el) => !el.disabled);
  keys
    .map((k) => all.find((el) => el.dataset.k === k))
    .find(Boolean)
    ?.focus?.({ preventScroll: true });
}
