// One line of a drawing on the screen (#3337). It is always a polyline with its own points, colour and width, because
// that is what a press, the eraser and the timeline read. A line with a pen of its own shows that right after it, and the
// polyline itself is then not seen.

import { grainPaint } from './ink-grain.js';
import { drawMoving } from './ink-motion.js';
import { colourOf, drawFill, isFilled, readPen } from './ink-style.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const LOOK = 'tk-ink-look';

/** What shows for a line, and what it is drawn from. */
const looks = new WeakMap();

const readPoints = (text) =>
  text
    .trim()
    .split(/\s+/)
    .map((at) => at.split(',').map(Number));

/** The points of a line in pixels. */
const stretched = (line, { stretch: [x, y] }) =>
  readPoints(line.getAttribute('points')).map((at) => [at[0] * x, at[1] * y]);

function drawLook(line, put = (el) => line.after(el)) {
  const look = looks.get(line);
  const [x, y] = look.stretch;
  const color = colourOf(look.pen, line.getAttribute('stroke'));
  const next = drawMoving(look.doc, stretched(line, look), {
    pen: look.pen,
    width: Number(line.getAttribute('stroke-width')),
    paint: grainPaint(look.svg, { grain: look.pen.grain, color, doc: look.doc }),
  });
  next.classList.add(LOOK);
  if (x !== 1 || y !== 1) next.setAttribute('transform', `scale(${1 / x} ${1 / y})`);
  if (line.style.visibility) next.style.visibility = line.style.visibility;
  if (look.el) look.el.replaceWith(next);
  else put(next);
  look.el = next;
}

/**
 * Adds a line to a picture. `points` is the text of its points, and `stretch` how many pixels one is worth when the
 * picture is stretched.
 */
export function addLineTo(svg, { points, color, width, pen, stretch = [1, 1], doc = svg.ownerDocument }) {
  const line = doc.createElementNS(SVG_NS, 'polyline');
  line.setAttribute('points', points);
  line.setAttribute('stroke', color);
  line.setAttribute('stroke-width', String(width));
  svg.appendChild(line);
  givePen(line, pen, { svg, stretch, doc }, (el) => svg.appendChild(el));
  return line;
}

/** Gives a line that is in a picture the look of a pen. The plain pen is the polyline itself. */
function givePen(line, raw, { svg, stretch, doc }, put) {
  const pen = readPen(raw);
  if (Object.keys(pen).length === 0) return;
  line.classList.add('has-look');
  looks.set(line, { pen, svg, stretch, doc, el: null });
  drawLook(line, put);
}

/** What shows for a line that has a pen of its own. */
export const lookOn = (line) => looks.get(line)?.el ?? null;

/** The pen that a line on the screen has. */
export const penOn = (line) => looks.get(line)?.pen ?? {};

/** Whether a line has a fill, also with other `points` in pixels, and whether that shows without the line. */
export function fillOn(line, points = null) {
  const look = looks.get(line);
  if (!look || !isFilled(points ?? stretched(line, look), look.pen)) return null;
  return { isAlone: look.pen.rim === 'hidden' };
}

/** The fill of a line by itself, for an effect: `strength` of what it has. */
export function fillFor(line, strength, points = null) {
  const look = looks.get(line);
  const [x, y] = look.stretch;
  const fill = drawFill(look.doc, points ?? stretched(line, look), look.pen, strength * (look.pen.strength ?? 1));
  if (x !== 1 || y !== 1) fill.setAttribute('transform', `scale(${1 / x} ${1 / y})`);
  return fill;
}

/** Changes where a line goes, such as while it is drawn. */
export function setPoints(line, points) {
  line.setAttribute('points', points);
  if (looks.has(line)) drawLook(line);
}

/** Hides a line while another one is shown for it, or shows it again. */
export function showLine(line, isShown) {
  const visibility = isShown ? '' : 'hidden';
  line.style.visibility = visibility;
  const el = looks.get(line)?.el;
  if (el) el.style.visibility = visibility;
  // What an effect shows for it goes along.
  const effect = (el ?? line).nextElementSibling;
  if (effect?.classList.contains('is-ink-effect')) effect.style.visibility = visibility;
}

export function removeLine(line) {
  looks.get(line)?.el?.remove();
  line.remove();
}

/**
 * A line with the same look that no tool knows of, right after it or `into` a group. It can have other points, a colour
 * of its own, and be so many times as wide. It has no fill when that is drawn apart from it.
 */
export function copyLine(
  line,
  className,
  { points = null, color = null, width = 1, into = null, hasFill = true } = {},
) {
  const copy = line.cloneNode();
  for (const name of ['data-drawing', 'data-line']) copy.removeAttribute(name);
  copy.setAttribute('class', className);
  if (points) copy.setAttribute('points', points);
  if (color) copy.setAttribute('stroke', color);
  if (width !== 1) copy.setAttribute('stroke-width', String(Number(copy.getAttribute('stroke-width')) * width));
  const look = looks.get(line);
  if (into) into.appendChild(copy);
  else (look?.el ?? line).after(copy);
  if (look) givePen(copy, { ...look.pen, ...(color && { tone: 'own' }), ...(!hasFill && { fill: 'none' }) }, look);
  return copy;
}

/** Makes a copy of the page show its drawings as they are kept, whatever the timeline has just played. */
export function showAsKept(copy) {
  for (const el of [...copy.querySelectorAll('.is-ink-effect'), ...copy.querySelectorAll('.is-tl-part')]) el.remove();
  for (const line of copy.querySelectorAll('polyline'))
    line.classList.remove('is-tl-undrawn', 'is-tl-faint', 'is-tl-other', 'is-tl-mine');
}
