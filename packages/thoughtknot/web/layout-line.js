// Draws the line style of a chart (#3840). It takes plain data: amounts in words, and places in parts of the picture.

import { mk } from './note-screen-menus.js';

const SVG = 'http://www.w3.org/2000/svg';
const part = (n) => `${n.toFixed(2)}%`;
const setAll = ({ style }, values) => {
  for (const [name, value] of Object.entries(values)) style.setProperty?.(name, value);
};

/** `marks` are `{ at, text }` from the bottom up, and `points` are `{ x, y, name, text }`. The same is in words under it. */
export function renderLineLayout(doc, { label, marks, points }) {
  const wrap = mk(doc, 'div', 'tk-line-chart');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', label);
  const scale = mk(doc, 'div', 'tk-line-scale');
  // The widest amount makes the room for all of them.
  const widest = marks.reduce((a, { text }) => (text.length > a.length ? text : a), '');
  scale.append(mk(doc, 'span', 'tk-line-room', widest));
  const plot = mk(doc, 'div', 'tk-line-plot');
  for (const { at, text } of marks) {
    const words = mk(doc, 'span', 'tk-line-mark', text);
    const rule = mk(doc, 'span', 'tk-line-rule');
    for (const el of [words, rule]) setAll(el, { '--tk-y': part(at) });
    scale.append(words);
    plot.append(rule);
  }
  const svg = doc.createElementNS(SVG, 'svg');
  const path = doc.createElementNS(SVG, 'path');
  for (const [name, value] of Object.entries({ class: 'tk-line', viewBox: '0 0 100 100', preserveAspectRatio: 'none' }))
    svg.setAttribute(name, value);
  path.setAttribute(
    'd',
    points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${(100 - y).toFixed(2)}`).join(''),
  );
  svg.append(path);
  plot.append(svg);
  for (const { x, y, name, text } of points) {
    const dot = mk(doc, 'span', 'tk-line-dot');
    dot.title = `${name}: ${text}`;
    setAll(dot, { '--tk-x': part(x), '--tk-y': part(y) });
    plot.append(dot);
  }
  // Only the two ends have a name, so that names never cover each other.
  const ends = mk(doc, 'div', 'tk-line-ends');
  ends.append(...[...new Set([points[0], points.at(-1)])].map(({ name }) => mk(doc, 'span', '', name)));
  wrap.append(scale, plot, ends);
  return wrap;
}
