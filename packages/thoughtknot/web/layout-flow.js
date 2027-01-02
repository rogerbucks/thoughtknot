// Draws the flow style of a chart (#3840). It takes plain data: names and amounts in words, and places in parts of the picture.

import { mk } from './note-screen-menus.js';

const SVG = 'http://www.w3.org/2000/svg';

function make(doc, tag, attributes) {
  const el = doc.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  return el;
}

/** A band with the same width all the way, from `a` down on the one side to `b` down on the other. */
const bandPath = ({ a, b, high }) => {
  const at = (n) => n.toFixed(2);
  return [
    `M0 ${at(a)}C50 ${at(a)} 50 ${at(b)} 100 ${at(b)}`,
    `L100 ${at(b + high)}C50 ${at(b + high)} 50 ${at(a + high)} 0 ${at(a + high)}Z`,
  ].join('');
};

function sideOf(doc, cls, ends, places) {
  const side = mk(doc, 'div', `tk-flow-side ${cls}`);
  for (const [i, { name, text }] of ends.entries()) {
    const end = mk(doc, 'div', 'tk-flow-end');
    end.style.setProperty?.('--tk-y', `${places[i].at.toFixed(2)}%`);
    end.style.setProperty?.('--tk-h', `${places[i].high.toFixed(2)}%`);
    const words = mk(doc, 'span', 'tk-flow-name', name);
    words.dir = 'auto';
    words.title = name;
    end.append(words, mk(doc, 'span', 'tk-flow-text', text));
    side.append(end);
  }
  return side;
}

/** `left` and `right` are the places of the ends, and `bands` are `{ a, b, high }`. The same is in words under the picture. */
export function renderFlowLayout(doc, { label, starts, ends, left, right, bands, rows }) {
  const wrap = mk(doc, 'div', 'tk-flow-map');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', label);
  wrap.style.setProperty?.('--tk-rows', String(rows));
  const svg = make(doc, 'svg', { class: 'tk-flow-bands', viewBox: '0 0 100 100', preserveAspectRatio: 'none' });
  for (const band of bands) svg.append(make(doc, 'path', { d: bandPath(band) }));
  wrap.append(sideOf(doc, 'is-start', starts, left), svg, sideOf(doc, 'is-end', ends, right));
  return wrap;
}
