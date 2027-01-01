// Overview (#3851): the notes of a topic from further away. Each is a small picture of how it is laid out, a titled group is a
// box around its own, and a line goes between two that are linked. It is made from only what the screen was given and shows
// here, so a link to a note that is not here leaves no trace. Dragging, selecting and the menus are those of every layout.

import { NO_TOPIC } from './all-notes.js';
import { itemCount, untitled } from './common-words.js';
import { layoutPicture } from './layout-picker.js';
import { optionsOf, setOptions } from './note-options.js';
import { linkedPairs } from './note-screen-lines.js';
import { barButton, mk } from './note-screen-menus.js';
import { isGroup } from './note-screen-used.js';
import { canHaveViews, isTable, openView, viewsOf } from './note-views.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteOverview', {
  links: 'Links',
  showLinks: 'Show a line between notes that are linked',
  views: { one: '{count} view', other: '{count} views' },
});

export const OVERVIEW = 'overview';
const SVG = 'http://www.w3.org/2000/svg';
const { abs, max } = Math;

/** A group is a box with its notes in it, and so is the list of what is in no topic. */
export const isBox = (node) => isGroup(node) || node.id === NO_TOPIC;

/** How a note looks when it is opened, and how many views it has. */
function looksOf(ctx, node) {
  if (isTable(node) && !ctx.local.views) return { layout: 'table', views: 1 };
  if (node.role === 'element' && !isTable(node)) return { layout: 'document', views: 1 };
  if (!canHaveViews(ctx, node.id) || !ctx.local.views) return { layout: node.default_layout, views: 1 };
  const { look, draft } = openView(ctx, node.id);
  return { layout: { ...look, ...draft }.layout, views: viewsOf(ctx, node.id).length };
}

/** A note as a small picture with its name, or null for what Overview draws as a box. */
export function drawTile(ctx, node, count, { onPick, onOpen }) {
  const { doc } = ctx;
  if (isBox(node)) return null;
  const name = node.title || untitled();
  const { layout, views } = looksOf(ctx, node);
  const tile = mk(doc, 'article', 'tk-element tk-tile');
  tile.dataset.nodeId = node.id;
  tile.tabIndex = 0;
  tile.setAttribute('aria-label', name);
  const title = mk(doc, 'span', 'tk-element-title', name);
  title.dir = 'auto';
  const about = [count > 0 ? itemCount(count) : '', views > 1 ? say('views', { count: views }) : ''].filter(Boolean);
  tile.append(layoutPicture(doc, layout), title);
  if (about.length > 0) tile.append(mk(doc, 'span', 'tk-tile-about', about.join(' · ')));
  tile.onclick = (ev) => {
    ev?.stopPropagation?.();
    // A list that is not stored has nothing to choose.
    (node._virtual ? onOpen : onPick)(node.id);
  };
  tile.ondblclick = (ev) => {
    ev?.stopPropagation?.();
    onOpen(node.id);
  };
  return tile;
}

/** The layouts of the titled groups in it. They hold pictures as well, whatever they show as when the topic is a list. */
export function boxLayouts(nodesById, now) {
  for (const node of nodesById.values()) if (isBox(node)) now.set(node.id, { layout_mode: OVERVIEW });
  return now;
}

const make = (doc, tag, attrs) => {
  const el = doc.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
};

/** From the middle of one picture to that of another, a little bent, so that two lines one over the other can be told apart. */
function wayOf([ax, ay], [bx, by]) {
  const bend = max(abs(bx - ax), abs(by - ay)) * 0.08;
  const isFlat = abs(bx - ax) > abs(by - ay);
  const [x, y] = [(ax + bx) / 2 + (isFlat ? 0 : bend), (ay + by) / 2 - (isFlat ? bend : 0)];
  return `M${ax} ${ay}Q${x} ${y} ${bx} ${by}`;
}

const rootOf = ({ ui }) => {
  const root = ui.treeHost.querySelector?.('.is-root');
  return root?.classList.contains(`layout-${OVERVIEW}`) ? root : null;
};
const bodyOf = (root) => [...root.children].find((el) => el.classList.contains(`layout-body-${OVERVIEW}`)) ?? null;

/** Where the picture of each note is, by its id, from the corner of `body`. A note that is there twice goes by its first place. */
function placesIn(body) {
  const from = body.getBoundingClientRect();
  const places = new Map();
  for (const tile of body.querySelectorAll('.tk-tile')) {
    const { nodeId } = tile.dataset;
    if (places.has(nodeId)) continue;
    const box = (tile.querySelector('.tk-lay-pic') ?? tile).getBoundingClientRect();
    places.set(nodeId, [box.left - from.left + box.width / 2, box.top - from.top + box.height / 2]);
  }
  return { places, width: from.width, height: from.height };
}

const pickedIds = ({ local }) => new Set([...(local.picked?.ids ?? []), local.selectedNodeId]);

function drawLines(ctx, root, body) {
  const { doc } = ctx;
  const { nodeId: id } = root.dataset;
  body.querySelector('.tk-links')?.remove();
  if (optionsOf(ctx, id).linked.noLines) return;
  const { places, width, height } = placesIn(body);
  const { pairs, isCut } = linkedPairs(ctx, id, new Set(places.keys()));
  const svg = make(doc, 'svg', { class: 'tk-links', 'aria-hidden': 'true' });
  // The picture can be zoomed, and then it is measured at another size than it is laid out at.
  if (width > 0 && height > 0)
    for (const [name, value] of [
      ['viewBox', `0 0 ${width} ${height}`],
      ['preserveAspectRatio', 'none'],
    ])
      svg.setAttribute(name, value);
  for (const { from, to, isChecked } of pairs) {
    const g = make(doc, 'g', { class: `tk-link${isChecked ? ' is-checked' : ''}`, 'data-ends': `${from} ${to}` });
    g.append(make(doc, 'path', { class: 'tk-link-way', d: wayOf(places.get(from), places.get(to)) }));
    svg.append(g);
  }
  if (isCut) svg.setAttribute('data-cut', '1');
  body.insertBefore(svg, body.firstChild);
  light(ctx, svg);
}

/** The lines of what is selected stand out. */
function light(ctx, svg) {
  const on = pickedIds(ctx);
  for (const g of svg.children)
    g.setAttribute(
      'class',
      `${g.getAttribute('class').replace(' is-on', '')}${
        g
          .getAttribute('data-ends')
          .split(' ')
          .some((end) => on.has(end))
          ? ' is-on'
          : ''
      }`,
    );
}

/** For another choice. Where there are too many lines to show them all, it shows other ones. */
export function litOverview(ctx) {
  const root = rootOf(ctx);
  const svg = root && bodyOf(root)?.querySelector('.tk-links');
  if (!svg) return;
  if (svg.getAttribute('data-cut')) drawLines(ctx, root, bodyOf(root));
  else light(ctx, svg);
}

function drawBar(ctx, root, body) {
  const { nodeId: id } = root.dataset;
  const { noLines } = optionsOf(ctx, id).linked;
  const bar = mk(ctx.doc, 'div', 'tk-read-bar tk-over-bar');
  const run = () => void setOptions(ctx, id, ({ linked }) => ({ linked: { ...linked, noLines: !linked.noLines } }));
  const label = { label: say('showLinks'), text: say('links'), iconName: 'link', pressed: !noLines };
  bar.append(barButton(ctx.doc, { key: 'over-links', ...label, run }));
  [...root.children].find((el) => el.classList.contains('tk-over-bar'))?.remove();
  root.insertBefore(bar, body);
}

const watched = new WeakMap();

/** What goes by where the pictures are, once all of them are there. */
export function showOverview(ctx) {
  watched.get(ctx)?.disconnect();
  const root = rootOf(ctx);
  const body = root && bodyOf(root);
  if (!body) return;
  drawBar(ctx, root, body);
  drawLines(ctx, root, body);
  if (!globalThis.ResizeObserver) return;
  let size = null;
  // Another width puts the pictures in other places.
  const watch = new globalThis.ResizeObserver(() => {
    const now = `${body.offsetWidth},${body.offsetHeight}`;
    if (size !== null && now !== size) drawLines(ctx, root, body);
    size = now;
  });
  watch.observe(body);
  watched.set(ctx, watch);
}
