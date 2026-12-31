// A map as it is shown in the words of a note (#3459): each item by its name, where it is on the map. It is about half as
// large, grows with the size of the text, and scrolls where it does not fit. Positions never turn with the language.

import { renderMini } from './layout-dates.js';
import { wordsFor } from './words.js';

const say = wordsFor('map-small', { label: 'Map. It can be scrolled.' });

/** How much of an item's own size its name gets here. */
const SCALE = 0.5;
const EDGE = 8;

/** `items` are `{ node, placement, x, y, w, h }`, in the pixels of the map. */
export function renderSmallMap(doc, { items }, { callbacks }) {
  const [left, top] = ['x', 'y'].map((at) => Math.min(...items.map((one) => one[at])));
  const right = Math.max(...items.map(({ x, w }) => x + w));
  const bottom = Math.max(...items.map(({ y, h }) => y + h));
  const size = (el, all) => {
    for (const [name, value] of Object.entries(all)) el.style.setProperty?.(`--tk-${name}`, `${Math.round(value)}px`);
  };
  const scroll = doc.createElement('div');
  scroll.className = 'tk-map-small';
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'group');
  scroll.setAttribute('aria-label', say('label'));
  const map = doc.createElement('div');
  map.className = 'tk-map-small-in';
  size(map, { w: (right - left) * SCALE + EDGE * 2, h: (bottom - top) * SCALE + EDGE * 2 });
  for (const item of items) {
    const { slot } = renderMini(doc, item, { callbacks });
    const [x, y] = [(item.x - left) * SCALE + EDGE, (item.y - top) * SCALE + EDGE];
    size(slot, { x, y, w: item.w * SCALE, h: item.h * SCALE });
    map.append(slot);
  }
  scroll.append(map);
  return scroll;
}
