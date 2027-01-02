// The picture of the drawings on one item or note (#3337). After a move only the lines that changed are drawn again, and
// the rest stays, because there can be hundreds (#3962).

import { addLineTo, lookOn, removeLine } from './ink-line.js';
import { stacked } from './ink-order.js';

const SVG = 'http://www.w3.org/2000/svg';
/** What each picture shows, from the back to the front, with the element of each line. */
const shown = new WeakMap();

const pointsOf = (points, by, [left, top]) =>
  points.map(([x, y]) => `${(x * by.width - left).toFixed(1)},${(y * by.height - top).toFixed(1)}`).join(' ');

/** What to show of each line: where it starts, and how large what it is a part of is now. */
const partsOf = (drawings, { left, top, size, shifts }) =>
  stacked(drawings).map(({ i, line, nth }) => ({
    ...{ line, nth, drawing: drawings[i].id, by: drawings[i].isFree ? size : line.size },
    at: [left - shifts[i][0], top - shifts[i][1]],
  }));

function addPart(svg, { line: own, nth, drawing, by, at }) {
  const { id, points, size: _size, place: _place, ...looks } = own;
  const line = addLineTo(svg, { ...looks, points: pointsOf(points, by, at) });
  Object.assign(line.dataset, { drawing, line: id, ...(nth === undefined ? {} : { nth }) });
  return line;
}

/** The lines of all drawings on `el`, in its own pixels. */
export function picture(el, drawings, measured) {
  const svg = el.ownerDocument.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tk-kept-ink');
  svg.setAttribute('aria-hidden', 'true');
  const parts = partsOf(drawings, measured);
  shown.set(
    svg,
    parts.map((part) => ({ ...part, el: addPart(svg, part) })),
  );
  return svg;
}

/** Nothing was done to it since, such as hiding it while it is dragged. */
const isPlain = (line) =>
  !line.style.visibility &&
  ['', 'has-look'].includes(line.getAttribute('class') ?? '') &&
  !lookOn(line)?.style.visibility;

const isSame = (a, b) =>
  a.line === b.line && a.at.every((n, i) => n === b.at[i]) && ['width', 'height'].every((way) => a.by[way] === b.by[way]); // prettier-ignore
const keyOf = ({ drawing, line }) => `${drawing}/${line.id}`;

/**
 * Draws only the lines again that are others now, puts in those that are new, and takes away those that are gone. False
 * when it has to be drawn as a whole: the order is another one, or something else is in it, such as an effect of a
 * timeline.
 */
export function changePicture(svg, drawings, measured) {
  const was = new Map((shown.get(svg) ?? []).map((part) => [keyOf(part), part]));
  const now = partsOf(drawings, measured);
  const own = new Set([...was.values()].flatMap(({ el }) => [el, lookOn(el)]));
  if (was.size === 0 || ![...svg.children].every((el) => own.has(el) || el.dataset?.grain)) return false;
  const keys = now.map(keyOf);
  const isIn = new Set(keys);
  const stays = [...was.keys()].filter((key) => isIn.has(key));
  const order = keys.filter((key) => was.has(key));
  if (isIn.size !== keys.length || !stays.every((key, i) => key === order[i])) return false;
  for (const [key, { el }] of was) if (!isIn.has(key)) removeLine(el);
  // From the front to the back, so that each goes right behind the one before it here.
  let front = null;
  const next = now.toReversed().map((part, i) => {
    const old = was.get(keys[keys.length - 1 - i]);
    let el = old?.el;
    if (!old || !isSame(old, part) || !isPlain(el)) {
      el = addPart(svg, part);
      const its = [el, lookOn(el)].filter(Boolean);
      if (front) front.before(...its);
      if (old) removeLine(old.el);
    } else if (old.nth !== part.nth) {
      if (part.nth === undefined) delete el.dataset.nth;
      else el.dataset.nth = part.nth;
    }
    front = el;
    return { ...part, el };
  });
  shown.set(svg, next.reverse());
  return true;
}
