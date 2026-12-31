// The sketch of the New note box (#3532). Its lines are kept with the words of the note, in the pixels of the pad.

import { wordsFor } from './words.js';

const say = wordsFor('note-sketch', { sketch: 'Sketch' });
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Room around the lines, for their own width. */
const EDGE = 4;

const isPoint = (at) => Array.isArray(at) && at.length >= 2 && at.slice(0, 2).every(Number.isFinite);

const strokesOf = ({ content_json: raw }) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw)?.ink_strokes;
  } catch {
    return null;
  }
};

/** The sketch of a note, or null. It is just as large as its lines, which can go past the sides of the pad. */
export function drawSketch(doc, node) {
  const strokes = strokesOf(node);
  const lines = (Array.isArray(strokes) ? strokes : [])
    .map((line) => (Array.isArray(line) ? line.filter(isPoint) : []))
    .filter((line) => line.length >= 2);
  if (lines.length === 0) return null;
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
