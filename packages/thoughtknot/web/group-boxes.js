// Where a group is on the page (#3402). What is in it can be in different pictures and boxes, each with its own pixels, and
// all of it goes round one middle. Places are measured without what the timeline does to them.

import { placeIn } from './ink-on-items.js';
import { boxRound } from './ink-under.js';

const ITEM = '[data-node-id]';

/** The items of a group on the page, by element. One inside another goes with it, so it is left out. */
export function itemsOf(root, { of }) {
  const all = [...(root.querySelectorAll?.(ITEM) ?? [])].filter(
    (el) => of.includes(el.dataset.nodeId) && !el.classList.contains('is-root'),
  );
  return all.filter((el) => !all.some((one) => one !== el && one.contains(el)));
}

/** The lines of a group on the page, without those on one of its items, because those go with it. */
export function linesOf(root, group) {
  const items = itemsOf(root, group);
  return [...(root.querySelectorAll?.('polyline') ?? [])].filter(
    (line) => group.of.includes(line.dataset.drawing) && !items.some((el) => el.contains(line)),
  );
}

/** Where a picture has its first pixel, in the pixels of the note. */
export function originOf(root, svg) {
  const parent = svg.parentElement;
  let [x, y] = [0, 0];
  for (let at = parent; at && at !== root; at = at.offsetParent) {
    x += (at.offsetLeft || 0) + (at === parent ? 0 : at.clientLeft || 0);
    y += (at.offsetTop || 0) + (at === parent ? 0 : at.clientTop || 0);
  }
  const [own, its] = [svg, parent].map((el) => el.getBoundingClientRect());
  const by = its.width / (parent.offsetWidth || its.width) || 1;
  return [x + (own.left - its.left) / by, y + (own.top - its.top) / by];
}

export const middleOf = ([left, top, right, bottom]) => [(left + right) / 2, (top + bottom) / 2];
export const shifted = ([left, top, right, bottom], [x, y]) => [left - x, top - y, right - x, bottom - y];

/** The box round all of a group, in the pixels of the note. `pointsOf` gives where a line goes, in its picture. */
export function groupBox(root, group, pointsOf) {
  const points = [];
  for (const el of itemsOf(root, group)) {
    const at = placeIn(root, el);
    if (at) points.push([at.x, at.y], [at.x + at.w, at.y + at.h]);
  }
  const origins = new Map();
  for (const line of linesOf(root, group)) {
    const svg = line.closest('svg');
    if (!origins.has(svg)) origins.set(svg, originOf(root, svg));
    const [x, y] = origins.get(svg);
    for (const [a, b] of pointsOf(line)) points.push([a + x, b + y]);
  }
  if (points.length === 0) return null;
  const { left, top, right, bottom } = boxRound(points);
  return { box: [left, top, right, bottom], origins };
}
