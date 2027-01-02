// A drawing shown in the words of a note (#3459): its lines alone, without what they were drawn on.

import { addLineTo } from './ink-line.js';
import { byPlace } from './ink-order.js';
import { boxRound } from './ink-under.js';
import { linesOf } from './word-ink.js';

const SVG = 'http://www.w3.org/2000/svg';
const EDGE = 6;

/** The lines of a drawing as a picture as large as they are, or null when it has none. */
export function drawInk(ctx, drawing, label) {
  const { doc, local } = ctx;
  const all = byPlace(linesOf(local.inkStrokes, drawing), ({ place }) => place);
  const lines = all.map(({ points, size, color, width, pen }) => {
    const at = points.map(([x, y]) => [x * size.width, y * size.height]);
    return { color, width, ...(pen ? { pen } : {}), at };
  });
  if (lines.length === 0) return null;
  const { left, right, top, bottom } = boxRound(lines.flatMap(({ at }) => at));
  const edge = EDGE + Math.max(...lines.map(({ width }) => width)) / 2;
  const [w, h] = [right - left + edge * 2, bottom - top + edge * 2].map(Math.ceil);
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tk-embed-ink');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', String(w));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  for (const { at, ...looks } of lines) {
    const points = at.map(([x, y]) => `${(x - left + edge).toFixed(1)},${(y - top + edge).toFixed(1)}`).join(' ');
    addLineTo(svg, { ...looks, points });
  }
  return svg;
}
