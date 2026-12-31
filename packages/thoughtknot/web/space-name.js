// The name of this workspace where notes are made and read (#3553, docs/design/workspaces.md, "Opening and switching"):
// beside the title of an open note, in the boxes that make something, and as a shape in the tab of the browser. The tab never
// has the name, because a browser may copy its history to a cloud. With one workspace there is nothing to tell apart.
import { mk } from './note-screen-menus.js';

const SHAPES = Object.freeze({
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  square: 'M5 5h14v14H5z',
  triangle: 'M12 4l9 16H3z',
  diamond: 'M12 3l9 9-9 9-9-9z',
  star: 'M12 3l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.2l-5.6 3.1 1.2-6.3L3 9.6l6.3-.8z',
  hexagon: 'M7.5 4h9l4.5 8-4.5 8h-9L3 12z',
  leaf: 'M5 19C4 9 10 4 20 4c0 10-5 16-15 15z',
});
const SVG_NS = 'http://www.w3.org/2000/svg';
/** What each document shows now. */
const shown = new WeakMap();

/** The shape of a workspace in its colour. The name always stands beside it. */
export function mark(doc, { colour, symbol }) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tk-space-mark');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-colour', colour ?? 'grey');
  const shape = doc.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', SHAPES[symbol] ?? SHAPES.circle);
  svg.append(shape);
  return svg;
}

function fill(doc, tag) {
  const one = shown.get(doc);
  tag.textContent = '';
  tag.hidden = !one;
  if (one) tag.append(mark(doc, one), mk(doc, 'span', '', one.name));
}

/** The name, to put beside a title. It follows when the name is known later, or changes. */
export function spaceTag(doc) {
  const tag = mk(doc, 'span', 'tk-space-tag');
  fill(doc, tag);
  return tag;
}

/** The colour as the page shows it, because a picture in the tab knows none of its style. */
function colourOf(doc, svg) {
  doc.body.append(svg);
  const { fill: colour } = doc.defaultView.getComputedStyle(svg);
  svg.remove();
  return colour;
}

function showInTab(doc, one) {
  const link = doc.querySelector?.('link[rel="icon"]');
  if (!link || !doc.defaultView?.getComputedStyle) return;
  link.dataset.own ??= link.getAttribute('href');
  if (!one) return void link.setAttribute('href', link.dataset.own);
  const svg = mark(doc, one);
  const colour = colourOf(doc, svg);
  const picture = `<svg xmlns="${SVG_NS}" viewBox="0 0 24 24"><path fill="${colour}" d="${svg.firstChild.getAttribute('d')}"/></svg>`;
  link.setAttribute('href', `data:image/svg+xml,${encodeURIComponent(picture)}`);
}

/** `one` is this workspace with `{ name, colour, symbol }`, or null when there is only one or nobody is signed in. */
export function showSpaceName(doc, one) {
  shown.set(doc, one);
  // Beside an assistant there is no button to switch, so the name stands there by itself.
  const slot = doc.getElementById?.('spaceSlot');
  if (slot && !slot.firstElementChild) slot.append(spaceTag(doc));
  // The box for a new note is in the page from the start.
  const title = doc.getElementById?.('floatingNoteTitle');
  if (title && !title.parentElement.querySelector('.tk-space-tag')) title.after(spaceTag(doc));
  for (const tag of doc.querySelectorAll?.('.tk-space-tag') ?? []) fill(doc, tag);
  showInTab(doc, one);
}
