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
  a.line === b.line && a.nth === b.nth && a.at.every((n, i) => n === b.at[i]) && ['width', 'height'].every((way) => a.by[way] === b.by[way]); // prettier-ignore

/**
 * Draws only the lines again that are others now. False when it has to be drawn as a whole: it has other lines or another
 * order, or something else is in it, such as an effect of a timeline.
 */
export function changePicture(svg, drawings, measured) {
  const was = shown.get(svg);
  const now = partsOf(drawings, measured);
  const isIts = ({ drawing, line }, i) => was[i].drawing === drawing && was[i].line.id === line.id;
  if (!was || was.length !== now.length || !now.every(isIts)) return false;
  const own = new Set(was.flatMap(({ el }) => [el, lookOn(el)]));
  if (![...svg.children].every((el) => own.has(el) || el.dataset?.grain)) return false;
  const next = now.map((part, i) => {
    const { el } = was[i];
    if (isSame(was[i], part) && isPlain(el)) return was[i];
    const line = addPart(svg, part);
    el.before(...[line, lookOn(line)].filter(Boolean));
    removeLine(el);
    return { ...part, el: line };
  });
  shown.set(svg, next);
  return true;
}
