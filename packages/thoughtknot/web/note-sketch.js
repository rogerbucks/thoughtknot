// The sketch of the New note box (#3532). Its lines are kept with the words of the note, in the pixels of the pad.

import { wordsFor } from './words.js';

const say = wordsFor('note-sketch', { sketch: 'Sketch' });
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Room around the lines, for their own width. */
const EDGE = 4;

const isPoint = (at) => Array.isArray(at) && at.length >= 2 && at.slice(0, 2).every(Number.isFinite);

const contentOf = ({ content_json: raw }) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
  } catch {
    return {};
  }
};

/** Where a sketch was that is a drawing now, so that nothing moves under it. */
function roomFor(doc, high) {
  if (!Number.isInteger(high) || high < 1) return null;
  const el = doc.createElement('div');
  el.className = 'tk-mm-sketch-room';
  el.style.height = `${high}px`;
  return el;
}

/** The sketch of a note, or null. It is just as large as its lines, which can go past the sides of the pad. */
export function drawSketch(doc, node, { isPage = false } = {}) {
  const { ink_strokes: strokes, sketch_room: room } = contentOf(node);
  const lines = (Array.isArray(strokes) ? strokes : [])
    .map((line) => (Array.isArray(line) ? line.filter(isPoint) : []))
    .filter((line) => line.length >= 2);
  if (lines.length === 0) return isPage ? roomFor(doc, room) : null;
  const all = lines.flat();
  const [left, top] = [0, 1].map((n) => all.reduce((least, at) => Math.min(least, at[n]), Infinity) - EDGE);
  const [right, bottom] = [0, 1].map((n) => all.reduce((most, at) => Math.max(most, at[n]), -Infinity) + EDGE);
  const svg = doc.createElementNS(SVG_NS, 'svg');
  const about = {
    class: 'tk-mm-sketch',
    role: 'img',
    'aria-label': say('sketch'),
    viewBox: [left, top, right - left, bottom - top].join(' '),
    width: right - left,
    height: bottom - top,
  };
  for (const [name, value] of Object.entries(about)) svg.setAttribute(name, String(value));
  for (const line of lines) {
    const el = doc.createElementNS(SVG_NS, 'polyline');
    el.setAttribute('points', line.map(([x, y]) => `${x},${y}`).join(' '));
    svg.appendChild(el);
  }
  return svg;
}
