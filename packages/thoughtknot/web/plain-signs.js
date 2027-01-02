// Plain icons (#3595): the pictures before the words of a button, a label or a heading are drawn as one-colour lines, in the
// colour of the words. The words of a screen keep their emoji in the code, so a new screen needs nothing. Settings can
// bring the colour emoji back, and a menu has them from the start. An emoji that a user typed in a note is never touched.

import { icon } from './note-screen-menus.js';

/** Drawn like the icons in note-screen-menus.js: lines on a 24 by 24 grid. A name in place of a path is an icon there. */
const SIGNS = Object.freeze({
  '📊': 'M4 4v16h16M9 16v-4M13 16V8M17 16v-6',
  '📈': 'M4 4v16h16M8 14l4-4 3 3 5-6',
  '🧭': 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM15.5 8.5l-2 5-5 2 2-5z',
  '📅': '=calendar',
  '🗓': '=calendar',
  '💳': 'M3 6h18v12H3zM3 10h18M6.5 14.5h4',
  '⚠': 'M12 4l9 16H3zM12 10v4.5M12 17.3h.01',
  '🔬': 'M9 4h4v9H9zM11 13v3M6 20h13M8 16h6M13 7a6.5 6.5 0 0 1 3 13',
  '📚': 'M5 4h4v16H5zM9 4h4v16H9zM14 5.5l3.5-1L21 19l-3.5 1z',
  '📖': 'M12 7c-2-1.7-5-2-8-2v13c3 0 6 .3 8 2 2-1.7 5-2 8-2V5c-3 0-6 .3-8 2zM12 7v13',
  '📡': 'M5 9a8 8 0 0 0 10 10zM11 13l3.5-3.5M13 4.5a7 7 0 0 1 6.5 6.5M13.5 8a3.5 3.5 0 0 1 2.5 2.5',
  '📰': 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7 9h7M7 12.5h7M7 16h4',
  '✨': 'M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8zM19 16v4M17 18h4',
  '💬': '=comment',
  '⚙': 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2.1 2.1M15.9 15.9L18 18M18 6l-2.1 2.1M8.1 15.9L6 18',
  '🔒': 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  '🔑': 'M8 12a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 13l8-8M16 8l3 3M14 10l2 2',
  '⚡': 'M13 3L5 14h6l-1 7 8-11h-6z',
  '🔥': 'M12 3c1 4 5.5 5.5 5.5 11a5.5 5.5 0 0 1-11 0c0-2 1-3.5 2-4.5.3 1.5 1 2.2 1.8 2.5C10 9 10.5 6 12 3z',
  '📌': 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  '📍': 'M12 21c4-4.5 6-7.8 6-11a6 6 0 0 0-12 0c0 3.2 2 6.5 6 11zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  '🎯': 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01',
  '🏁': 'M6 21V4h12l-2.5 4L18 12H6',
  '🗺': 'M4 6.5L9 4l6 2.5L20 4v13.5L15 20l-6-2.5L4 20zM9 4v13.5M15 6.5V20',
  '🕸': 'M6 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM10 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 6.3l8 1.4M7 8l2.5 8M16.5 9.5l-5 7',
  '🔗': '=link',
  '🔍': '=search',
  '📎': 'M19 11l-7.5 7.5a4.5 4.5 0 0 1-6.4-6.4L12.5 4.7a3 3 0 0 1 4.3 4.3L9.5 16.2a1.5 1.5 0 0 1-2.1-2.1L14 7.5',
  '✏': '=pen',
  '✎': '=pen',
  '✒': '=pen',
  '🖍': '=highlight',
  '🎨': '=style',
  '🌐': 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM4 12h16M12 4c5 5 5 11 0 16M12 4c-5 5-5 11 0 16',
  '🗄': 'M5 4h14v16H5zM5 12h14M10.5 8h3M10.5 16h3',
  '🔌': 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  '📋': 'M6 5h12v16H6zM9 3h6v4H9zM9 12h6M9 16h4',
  '📄': '=note',
  '📑': '=note',
  '🧾': '=note',
  '📦': 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  '👁': 'M3 12c5-7 13-7 18 0-5 7-13 7-18 0zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  '👥': 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM3.5 19c0-7 11-7 11 0M15.5 5.5a3 3 0 0 1 0 5.5M17 14c2.5.5 3.5 2.5 3.5 5',
  '🕒': 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5V12l3 2',
  '⏱': 'M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9.5V13M10 3h4',
  '⏳': 'M7 4h10M7 20h10M8 4v3l4 5 4-5V4M8 20v-3l4-5 4 5v3',
  '⏸': '=pause',
  '⏪': 'M12 6l-7 6 7 6zM20 6l-7 6 7 6z',
  '💤': 'M5 6h7l-7 8h7M14 12h5l-5 6h5',
  '💾': 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  '🖨': 'M7 8V4h10v4M7 17H4V8h16v9h-3M7 14h10v6H7z',
  '🎛': '=options',
  '🎞': 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h16',
  '🧠': 'M12 4v16M12 6a3 3 0 0 0-5 1 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 5 1M12 6a3 3 0 0 1 5 1 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-5 1',
  '🧪': 'M9 4h6M10 4v6L5 19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1l-5-9V4M7.5 15h9',
  '🛡': 'M12 3.5l7 2.5v6c0 4-3 7-7 8.5C8 19 5 16 5 12V6z',
  '⚖': 'M12 4v16M8 20h8M5 7h14M5 7l-2.5 6h5zM19 7l-2.5 6h5z',
  '🏦': 'M4 9l8-5 8 5zM6 9v8M10 9v8M14 9v8M18 9v8M4 20h16',
  '🏷': 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  '📏': 'M3 9h18v6H3zM7 9v3M11 9v3M15 9v3M19 9v3',
  '📐': 'M5 4v15h15zM9 13v2h2',
  '🚨': 'M7 17v-5a5 5 0 0 1 10 0v5M5 17h14v3H5zM12 3v1.5M4 7l1.5 1M20 7l-1.5 1',
  '🚧': 'M3 8h18v6H3zM7 14v6M17 14v6M8 8l-3 6M14 8l-3 6M20 8l-3 6',
  '🔁': 'M5 11V9a2 2 0 0 1 2-2h11M15 4l3 3-3 3M19 13v2a2 2 0 0 1-2 2H6M9 20l-3-3 3-3',
  '🔄': 'M5 11a7 7 0 0 1 12-4l2 2M19 4v5h-5M19 13a7 7 0 0 1-12 4l-2-2M5 20v-5h5',
  '🔮': 'M12 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM6 20.5h12M8.5 9a4 4 0 0 1 3-2.5',
  '⛰': 'M3 19l6-11 4 6 2.5-3.5L21 19z',
  '💡': 'M9 17h6M10 20h4M9 17c0-2-3-3.5-3-7a6 6 0 0 1 12 0c0 3.5-3 5-3 7',
  '📝': '=note',
  '👆': '=pointer',
  '➕': '=add',
  '↩': 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3',
  '↪': 'M15 6l5 5-5 5M20 11H10a5 5 0 0 0 0 10h3',
  '🗑': '=bin',
  '🔤': 'M3 18l4-11 4 11M4.5 14.5h5M14 7v11M14 12a3 3 0 1 1 0 4',
  '🔀': 'M4 7h3l9 10h4M4 17h3l9-10h4M17.5 4.5L20 7l-2.5 2.5M17.5 14.5L20 17l-2.5 2.5',
  '🔓': 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
  '🏠': 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  '✅': '=check',
  '🚪': 'M6 20V4h11v16M4 20h16M13.5 12h.01',
  '❓': '=help',
  '🌊': 'M3 9c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0',
});

const LEAD = new RegExp(`^(\\s*(?:\\+ )?)(${Object.keys(SIGNS).join('|')})\\uFE0F?(?=\\s|$)`, 'u');
/** Places where the app writes the words: buttons, headings and labels. */
const OURS =
  'button, summary, a, h1, h2, h3, h4, label, .mm-badge, .badge, .mm-dash-pill, .kb-chip, .tk-map-chip, .mm-sub, .tk-settings-search-icon, .mm-rv-conflict-line, .fab-circle-btn, .filter-trigger-btn';
/** Places that hold a user's own words, or that can't have a drawing in them. */
const THEIRS =
  '.tk-note-screen, .tk-container, [contenteditable], .tk-md, .tk-pub-prose, svg, select, textarea, script, style, .tk-sign';

/** The round buttons at the bottom right. Notes draws the same ones, so here they are always that drawing, never an emoji. */
const ROUND = '.fab-circle-btn, .filter-trigger-btn';

/** The part of `text` that is a sign: what is before it, the sign, and the rest. Null when it does not start with one. */
export function splitSign(text) {
  const found = LEAD.exec(text || '');
  if (!found) return null;
  return {
    before: found[1],
    sign: found[0].slice(found[1].length),
    rest: text.slice(found[0].length),
    path: SIGNS[found[2]],
  };
}

/** Draws the sign that a text node starts with, unless the words are a user's own. */
export function draw(node) {
  const home = node.parentElement;
  if (!home || !home.closest(OURS) || home.closest(THEIRS)) return;
  const parts = splitSign(node.data);
  if (!parts) return;
  const doc = node.ownerDocument;
  if (home.closest(ROUND) && parts.path.startsWith('=')) {
    node.before(icon(doc, parts.path.slice(1)));
    node.data = parts.rest;
    return;
  }
  const box = doc.createElement('span');
  box.className = 'tk-sign';
  const emoji = doc.createElement('span');
  emoji.className = 'tk-sign-emoji';
  emoji.textContent = parts.sign;
  const svg = icon(doc, parts.path.startsWith('=') ? parts.path.slice(1) : '');
  if (!parts.path.startsWith('=')) svg.firstChild.setAttribute('d', parts.path);
  svg.setAttribute('class', 'tk-sign-line');
  box.append(emoji, svg);
  // The words of the button stay the same for code that reads them.
  node.before(...(parts.before ? [doc.createTextNode(parts.before)] : []), box);
  node.data = parts.rest;
}

function drawAll(root) {
  if (root.nodeType === 3) return draw(root);
  if (root.nodeType !== 1 || root.closest(THEIRS)) return;
  const walk = root.ownerDocument.createTreeWalker(root, 4);
  const found = [];
  while (walk.nextNode()) if (LEAD.test(walk.currentNode.data)) found.push(walk.currentNode);
  found.forEach(draw);
}

/** Draws the signs that are on the page, and each one that comes later, before it is seen. */
export function startPlainSigns(doc) {
  if (!globalThis.MutationObserver) return;
  drawAll(doc.body);
  new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) if (node.isConnected) drawAll(node);
  }).observe(doc.body, { subtree: true, childList: true });
}
