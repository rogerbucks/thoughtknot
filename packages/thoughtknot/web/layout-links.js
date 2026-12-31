// Drawing the links between items (#3649): as branches on both sides of a middle, and as a ring with a line for each two
// that are linked. It takes plain data. Nothing is measured: the branches are lists, and the ring has a row for each item.

import { untitled } from './common-words.js';
import { renderMini } from './layout-dates.js';
import { branchList } from './layout-tree.js';
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('layout-links', {
  linksHere: 'Links to it',
  linksOn: 'It links to',
  also: 'Also linked to {name}',
  round: 'Goes round to {name}',
  loop: 'Goes round: {names}, and back to {first}',
  moreLoops: 'More links go round than are named here.',
  farther: { one: '{count} more is further out.', other: '{count} more are further out.' },
  apart: 'Not linked to it: {count}',
  alone: 'Not linked to anything here: {count}',
  to: 'Links to {names}.',
  from: 'Linked from {names}.',
  beside: 'Linked with {names}.',
  more: { one: '{count} other', other: '{count} others' },
  none: 'Nothing is linked here yet. Drag an item onto another one to link the two.',
  noneHere: 'Nothing is linked here yet.',
});

const SVG = 'http://www.w3.org/2000/svg';
const MOST_NAMED = 5;
/** With more linked items than these the lines can't be told apart. */
export const MOST_IN_RING = 60;
const { abs, ceil, max, min, sqrt } = Math;
const nameOf = (node) => node.title || untitled();

/** The items that stand apart, under a heading that says how many there are. */
function trayOf(doc, items, title, how) {
  const tray = mk(doc, 'section', 'tk-loose');
  tray.append(mk(doc, 'h4', 'tk-loose-head', title));
  const list = mk(doc, 'div', 'tk-loose-items');
  list.append(...items.map((item) => renderMini(doc, item, how).slot));
  tray.append(list);
  return tray;
}

/**
 * A mind map. `middle` is `{ node, placement }` for an item, or `{ note }` for the note itself. `start` and `end` are
 * branches as in `layout-tree.js`, `loops` are lists of items, and `loose` are the items that are not on a branch.
 */
export function renderMindLayout(doc, data, { callbacks }) {
  const { middle, start, end, loops, hasMore, farther, loose } = data;
  const wrap = mk(doc, 'div', 'tk-linked tk-mind');
  const scroll = mk(doc, 'div', 'tk-mind-scroll');
  const map = mk(doc, 'div', 'tk-mind-map is-across');
  const centre = mk(doc, 'div', 'tk-mind-middle');
  if (middle.note) {
    const box = mk(doc, 'div', 'tk-mind-note', nameOf(middle.note));
    box.dir = 'auto';
    centre.append(box);
  } else centre.append(renderMini(doc, middle, { callbacks }).slot);
  map.append(centre);
  const alsoText = ({ name, isLoop }) => say(isLoop ? 'round' : 'also', { name });
  for (const [side, branches, title] of [
    ['end', end, 'linksOn'],
    ['start', start, 'linksHere'],
  ]) {
    if (branches.length === 0) continue;
    centre.classList.add(`has-${side}`);
    if (!middle.note) map.append(mk(doc, 'h4', `tk-mind-head is-${side}`, say(title)));
    const part = mk(doc, 'div', `tk-mind-side is-${side}`);
    part.append(branchList(doc, branches, { callbacks, alsoText }));
    map.append(part);
  }
  scroll.append(map);
  wrap.append(scroll);
  if (loops.length > 0) {
    const list = mk(doc, 'ul', 'tk-loops');
    for (const loop of loops) {
      const names = region().list(loop.map(nameOf));
      list.append(mk(doc, 'li', 'tk-loop', say('loop', { names, first: nameOf(loop[0]) })));
    }
    if (hasMore) list.append(mk(doc, 'li', '', say('moreLoops')));
    wrap.append(list);
  }
  if (farther > 0) wrap.append(mk(doc, 'p', 'tk-linked-say', say('farther', { count: farther })));
  if (loose.length > 0) wrap.append(trayOf(doc, loose, say('apart', { count: loose.length }), { callbacks }));
  return wrap;
}

const ROW = 56;
const INNER = 40;

/** Where each item of a ring stands: half of them down the end side, and the others back up the start side. */
function placesFor(count) {
  const rows = ceil(count / 2);
  const high = rows * ROW;
  const wide = min(240, 90 + rows * 20);
  const at = (i) => {
    const isEnd = i < rows;
    const many = isEnd ? rows : count - rows;
    const row = isEnd ? i : count - 1 - i;
    const y = ((row + 0.5) * high) / many;
    const from = (2 * y) / high - 1;
    return { isEnd, y, x: INNER + (wide - INNER) * sqrt(max(0, 1 - from * from)) };
  };
  return { high, wide, places: Array.from({ length: count }, (_, i) => at(i)) };
}

/** A line from one place to another. It leaves both straight towards the middle, so it goes under no item. */
function wayOf(a, b) {
  const [ax, bx] = [a, b].map(({ isEnd, x }) => (isEnd ? x : -x));
  const pull = a.isEnd === b.isEnd ? min(170, 30 + abs(a.y - b.y) * 0.5) : (a.x + b.x) / 2;
  const [aTo, bTo] = [ax + (a.isEnd ? -pull : pull), bx + (b.isEnd ? -pull : pull)];
  return `M${ax} ${a.y}C${aTo} ${a.y} ${bTo} ${b.y} ${bx} ${b.y}`;
}

const headAt = ({ isEnd, x, y }) => {
  const [tip, back] = isEnd ? [x, x - 8] : [-x, 8 - x];
  return `M${tip} ${y}L${back} ${y - 5}L${back} ${y + 5}Z`;
};

function drawLines(doc, lines, { high, wide, places }) {
  const svg = doc.createElementNS(SVG, 'svg');
  const set = (el, attrs) => {
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
    return el;
  };
  set(svg, { class: 'tk-links', viewBox: `${-wide} 0 ${2 * wide} ${high}`, 'aria-hidden': 'true' });
  for (const { from, to, isFrom, isTo, isChecked } of lines) {
    const [a, b] = [places[from], places[to]];
    const g = set(doc.createElementNS(SVG, 'g'), { class: `tk-link${isChecked ? ' is-checked' : ''}` });
    g.dataset.ends = `${from} ${to}`;
    const heads = `${isTo ? headAt(b) : ''}${isFrom ? headAt(a) : ''}`;
    g.append(set(doc.createElementNS(SVG, 'path'), { class: 'tk-link-way', d: wayOf(a, b) }));
    if (heads) g.append(set(doc.createElementNS(SVG, 'path'), { class: 'tk-link-heads', d: heads }));
    svg.append(g);
  }
  return svg;
}

const listed = (nodes) => {
  const left = nodes.length - MOST_NAMED;
  const names = nodes.slice(0, left > 0 ? MOST_NAMED : nodes.length).map(nameOf);
  return region().list(left > 0 ? [...names, say('more', { count: left })] : names);
};

/**
 * A network. `ring` are the linked items, each `{ node, placement, to, from, beside }` with the items that it links to,
 * that link to it, and that it has a link with that goes no way. A line has the numbers of its two items in the ring, and which of its ends have an arrow.
 */
export function renderNetworkLayout(doc, { ring, lines, loose }, { callbacks }) {
  const wrap = mk(doc, 'div', 'tk-linked tk-net');
  const isRing = ring.length <= MOST_IN_RING;
  if (ring.length === 0) wrap.append(mk(doc, 'p', 'tk-linked-say', say(callbacks.canLink ? 'none' : 'noneHere')));
  else {
    const shape = placesFor(ring.length);
    const list = mk(doc, 'ul', `tk-net-list${isRing ? ' is-ring' : ''}`);
    const setAll = ({ style }, values) => {
      for (const [name, value] of Object.entries(values)) style.setProperty?.(name, String(value));
    };
    setAll(list, { '--tk-high': shape.high, '--tk-wide': shape.wide });
    for (const [i, item] of ring.entries()) {
      const { isEnd, x, y } = shape.places[i];
      const row = mk(doc, 'li', `tk-net-one ${isEnd ? 'is-end' : 'is-start'}`);
      row.dataset.nth = String(i);
      setAll(row, { '--tk-x': x.toFixed(1), '--tk-y': y.toFixed(1) });
      const words = [
        item.to.length > 0 ? say('to', { names: listed(item.to) }) : '',
        item.from.length > 0 ? say('from', { names: listed(item.from) }) : '',
        item.beside.length > 0 ? say('beside', { names: listed(item.beside) }) : '',
      ];
      const { slot, el } = renderMini(doc, item, { callbacks });
      el.title = nameOf(item.node);
      const told = mk(doc, 'span', 'tk-net-with', words.filter(Boolean).join(' '));
      told.dir = 'auto';
      row.append(slot, told);
      list.append(row);
    }
    if (isRing) list.append(drawLines(doc, lines, shape));
    wrap.append(list);
  }
  if (loose.length > 0) wrap.append(trayOf(doc, loose, say('alone', { count: loose.length }), { callbacks }));
  return wrap;
}

/** Makes the lines of these items stand out, in every ring in `root`. */
export function litLines(root, ids) {
  for (const list of root.querySelectorAll?.('.tk-net-list') ?? []) {
    const on = new Set();
    for (const row of list.querySelectorAll('.tk-net-one'))
      if (ids.has(row.querySelector('.tk-mini')?.dataset.nodeId)) on.add(row.dataset.nth);
    list.classList.toggle('has-on', on.size > 0);
    for (const line of list.querySelectorAll('.tk-link'))
      line.classList.toggle(
        'is-on',
        line.dataset.ends.split(' ').some((nth) => on.has(nth)),
      );
  }
}
