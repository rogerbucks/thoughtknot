// Drawing items by their amounts (#3654): Scatter, Blocks by size, Hill and Dashboard. It takes plain data, with every
// amount in words already. Each point and block has a number, and the list under the picture has the same number and says all.

import { MOST_ON, hillAt } from './amounts.js';
import { untitled } from './common-words.js';
import { renderMini } from './layout-dates.js';
import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('layout-measures', {
  point: '{nth}. {name}: {words}',
  more: '+{count}',
  without: 'Without a number for this: {count}',
  start: 'Working it out',
  end: 'Making it happen',
  notStarted: 'Not started: {count}',
  drop: 'Drag an item onto the hill to say how far it is.',
  rest: { one: '{count} smaller one', other: '{count} smaller ones' },
  nothing: 'Nothing is in this note yet.',
  pictureScatter: '{across} from side to side, and {up} from bottom to top',
  pictureBlocks: 'Blocks as big as {name}',
  pictureHill: 'A hill, with {name} from 0 to 100% along it',
});

const number = (n) => region().number(n);
const setAll = ({ style }, values) => {
  for (const [name, value] of Object.entries(values)) style.setProperty?.(name, String(value));
};
const part = (n) => `${n.toFixed(2)}%`;
const nameOf = (node) => node.title || untitled();

/** An item as a point or block, with only its number and what is given. */
function markOf(doc, item, nth, cls, { callbacks }, more = []) {
  const { slot, el } = renderMini(doc, item, { callbacks });
  slot.classList.add('tk-mark', cls);
  const label = say('point', { nth: nth + 1, name: nameOf(item.node), words: item.words });
  el.setAttribute('aria-label', label);
  el.title = label;
  el.textContent = '';
  el.append(mk(doc, 'span', 'tk-mark-nth', number(nth + 1)), ...more);
  return slot;
}

/** The items with their amounts in words. `isNumbered` is for those that are in the picture. */
function listOf(doc, items, how) {
  const list = mk(doc, 'ol', 'tk-amounts');
  for (const [i, item] of items.entries()) {
    const row = mk(doc, 'li', 'tk-amount');
    const nth = mk(doc, 'span', 'tk-mark-nth', number(i + 1));
    nth.setAttribute('aria-hidden', 'true');
    const words = mk(doc, 'span', 'tk-amount-words', item.words);
    words.dir = 'auto';
    row.append(nth, renderMini(doc, item, how).slot, words);
    list.append(row);
  }
  return list;
}

function trayOf(doc, items, title, how) {
  const tray = mk(doc, 'section', 'tk-loose tk-measure-tray');
  tray.append(mk(doc, 'h4', 'tk-loose-head', title));
  const list = mk(doc, 'div', 'tk-loose-items');
  list.append(...items.map((item) => renderMini(doc, item, how).slot));
  tray.append(list);
  return tray;
}

function pictureOf(doc, cls, label) {
  const picture = mk(doc, 'div', `tk-picture ${cls}`);
  picture.setAttribute('role', 'group');
  picture.setAttribute('aria-label', label);
  return picture;
}

const moreOf = (doc, count) => mk(doc, 'span', 'tk-mark-more', say('more', { count }));
const wrapOf = (doc, cls) => mk(doc, 'div', `tk-measures ${cls}`);

/**
 * `items` are `{ node, placement, words }`, `places` are `{ x, y, nths }` with the numbers of the items on each, and
 * `axes` are two times `{ name, marks: [{ at, text }] }`, across and up.
 */
export function renderScatterLayout(doc, { items, places, axes, rest }, how) {
  const wrap = wrapOf(doc, 'tk-scatter');
  if (items.length > 0) {
    const [across, up] = axes;
    const plot = mk(doc, 'div', 'tk-plot');
    const picture = pictureOf(doc, 'tk-points', say('pictureScatter', { across: across.name, up: up.name }));
    for (const [axis, side] of [
      [across, 'across'],
      [up, 'up'],
    ])
      for (const { at, text } of axis.marks) {
        const mark = mk(doc, 'span', `tk-scale is-${side}`);
        setAll(mark, { '--tk-at': part(at) });
        mark.append(mk(doc, 'span', 'tk-scale-text', text));
        picture.append(mark);
      }
    for (const { x, y, nths } of places) {
      const point = markOf(doc, items[nths[0]], nths[0], 'tk-point', how);
      setAll(point, { '--tk-x': part(x), '--tk-y': part(y) });
      if (nths.length > 1) point.append(moreOf(doc, nths.length - 1));
      picture.append(point);
    }
    plot.append(mk(doc, 'span', 'tk-axis is-up', up.name), picture, mk(doc, 'span', 'tk-axis is-across', across.name));
    wrap.append(plot, listOf(doc, items, how));
  }
  if (rest.length > 0) wrap.append(trayOf(doc, rest, say('without', { count: rest.length }), how));
  return wrap;
}

/** `blocks` are the first of the items, each with its place for a wide and for a narrow screen, and `others` the rest. */
export function renderBlocksLayout(doc, { name, items, wide, narrow, others, rest }, how) {
  const wrap = wrapOf(doc, 'tk-blocks');
  if (items.length > 0) {
    const picture = pictureOf(doc, 'tk-block-map', say('pictureBlocks', { name }));
    for (const [i, box] of wide.entries()) {
      const isRest = others > 0 && i === wide.length - 1;
      const title = isRest ? '' : nameOf(items[i].node);
      const block = isRest
        ? mk(doc, 'div', 'tk-mark tk-block is-others', say('rest', { count: others }))
        : markOf(doc, items[i], i, 'tk-block', how, [
            mk(doc, 'span', 'tk-block-name', title),
            mk(doc, 'span', 'tk-block-words', items[i].words),
          ]);
      const small = narrow[i];
      setAll(block, {
        '--tk-x': part(box.x),
        '--tk-y': part(box.y),
        '--tk-w': part(box.wide),
        '--tk-h': part(box.high),
      });
      setAll(block, { '--tk-nx': part(small.x), '--tk-ny': part(small.y), '--tk-nw': part(small.wide), '--tk-nh': part(small.high) }); // prettier-ignore
      picture.append(block);
    }
    wrap.append(picture, listOf(doc, items, how));
  }
  if (rest.length > 0) wrap.append(trayOf(doc, rest, say('without', { count: rest.length }), how));
  return wrap;
}

const SVG = 'http://www.w3.org/2000/svg';
const HILL = Array.from({ length: 51 }, (_, i) => `${i === 0 ? 'M' : 'L'}${i * 2} ${(100 - hillAt(i * 2)).toFixed(2)}`);

function hillShape(doc) {
  const svg = doc.createElementNS(SVG, 'svg');
  for (const [name, value] of [
    ['class', 'tk-hill-shape'],
    ['viewBox', '0 0 100 100'],
    ['preserveAspectRatio', 'none'],
    ['aria-hidden', 'true'],
  ])
    svg.setAttribute(name, value);
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', HILL.join(''));
  svg.append(path);
  return svg;
}

/** `places` are `{ at, nths }`, in parts of the hill. The tray is always there, because an item can be dragged back to it. */
export function renderHillLayout(doc, { name, items, places, rest }, how) {
  const wrap = wrapOf(doc, 'tk-hill');
  const picture = pictureOf(doc, 'tk-hill-map', say('pictureHill', { name }));
  const land = mk(doc, 'div', 'tk-hill-land');
  land.append(hillShape(doc));
  for (const { at, nths } of places) {
    const stack = mk(doc, 'div', 'tk-hill-stack');
    setAll(stack, { '--tk-x': part(at), '--tk-y': part(hillAt(at)) });
    stack.append(...nths.slice(0, MOST_ON).map((nth) => markOf(doc, items[nth], nth, 'tk-point', how)));
    if (nths.length > MOST_ON) stack.append(moreOf(doc, nths.length - MOST_ON));
    land.append(stack);
  }
  const ends = mk(doc, 'div', 'tk-hill-ends');
  ends.append(mk(doc, 'span', '', say('start')), mk(doc, 'span', '', say('end')));
  picture.append(land, ends);
  wrap.append(picture);
  if (items.length > 0) wrap.append(listOf(doc, items, how));
  else if (how.callbacks.canChange) wrap.append(mk(doc, 'p', 'tk-linked-say', say('drop')));
  if (rest.length > 0) wrap.append(trayOf(doc, rest, say('notStarted', { count: rest.length }), how));
  return wrap;
}

function meter(doc, share) {
  const line = mk(doc, 'span', 'tk-meter');
  line.setAttribute('aria-hidden', 'true');
  setAll(line, { '--tk-share': part(Math.min(100, Math.max(0, share))) });
  return line;
}

/** `totals` are `{ name, text, share, more }`, and `items` have `facts`, each `{ name, text }`, and a `share` if any. */
export function renderDashboardLayout(doc, { totals, items }, how) {
  const wrap = wrapOf(doc, 'tk-dash');
  if (items.length === 0) wrap.append(mk(doc, 'p', 'tk-linked-say', say('nothing')));
  const tiles = mk(doc, 'dl', 'tk-dash-totals');
  for (const { name, text, share = null, more } of totals) {
    const tile = mk(doc, 'div', 'tk-dash-total');
    tile.append(mk(doc, 'dt', '', name), mk(doc, 'dd', '', text));
    if (share !== null) tile.append(meter(doc, share));
    if (more) tile.append(mk(doc, 'dd', 'tk-dash-more', more));
    tiles.append(tile);
  }
  const cards = mk(doc, 'div', 'tk-dash-items');
  for (const item of items) {
    const { slot, el } = renderMini(doc, item, how);
    for (const { name, text } of item.facts) {
      const fact = mk(doc, 'span', 'tk-dash-fact');
      fact.append(mk(doc, 'span', 'tk-dash-name', name), mk(doc, 'span', '', text));
      el.append(fact);
    }
    if (item.share !== null) el.append(meter(doc, item.share));
    cards.append(slot);
  }
  wrap.append(tiles, cards);
  return wrap;
}
