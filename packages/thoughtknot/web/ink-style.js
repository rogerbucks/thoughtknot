// How a line is drawn from its points and its style (#3337). The points never change, only the style does. A style has
// only what was chosen: what is missing comes from the plain pen, so a line without one is drawn as it always was.

import { ringsOf } from './ink-rings.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The choices. The first of each is the plain pen. Their names are with the panel that shows them. */
export const PEN = Object.freeze({
  /** A colour of the theme. It changes with the theme, and with light and dark. */
  tone: ['own', 'ink', 'pink', 'yellow', 'green', 'blue', 'violet'],
  dash: ['solid', 'dash', 'dot'],
  tip: ['round', 'flat', 'brush'],
  end: ['none', 'end', 'both'],
  grain: ['none', 'chalk', 'pencil', 'crayon'],
  /** What is inside a closed line (#3401): a paint of the theme, with a dark and a light side. */
  fill: ['none', 'sky', 'grass', 'soil', 'sunny', 'rose', 'lilac', 'grey', 'paper'],
  /** A line with a fill can do without itself. */
  rim: ['shown', 'hidden'],
  /** How it moves by itself (#3402), how fast, and which way along the line. */
  move: ['still', 'flow', 'arrows', 'wobble', 'pulse'],
  pace: ['medium', 'slow', 'fast'],
  course: ['on', 'back'],
  /** Whether the line has holes, which are then in its points. See ink-rings.js. */
  inside: ['whole', 'holes'],
});
/** The paint of a fill, as CSS. */
export const paintOf = (fill) => `var(--look-paint-${fill})`;

/** The colour that a line is drawn with. `color` is its own one, which stays the same in every theme. */
export const colourOf = ({ tone }, color) => (!tone ? color : tone === 'ink' ? 'var(--tk-ink)' : `var(--look-${tone})`);

export const WIDTH = Object.freeze({ least: 0.5, most: 60 });
export const STRENGTH = Object.freeze({ least: 0.1, most: 1 });

const isWithin = (n, { least, most }) => Number.isFinite(n) && n >= least && n <= most;

/** Only what can be read, and only what differs from the plain pen. */
export function readPen(raw) {
  const given = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [key, choices] of Object.entries(PEN)) {
    const value = given[key];
    if (choices.includes(value) && value !== choices[0]) out[key] = value;
  }
  if (isWithin(given.strength, STRENGTH) && given.strength < 1) out.strength = given.strength;
  return out;
}

/** Whether all of it can be read, for what is about to be stored. */
export function isPen(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  return Object.entries(raw).every(([key, value]) => {
    if (key === 'strength') return isWithin(value, STRENGTH);
    return Object.hasOwn(PEN, key) && PEN[key].includes(value);
  });
}

const round = (n) => Math.round(n * 10) / 10;
const at = ([x, y]) => `${round(x)} ${round(y)}`;
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lengthOf = (points) => points.slice(1).reduce((sum, p, i) => sum + apart(p, points[i]), 0);
const pressOf = (p) => p[2] ?? 0.5;

/** The same line with its points at even gaps. How hard the pen was pressed goes along. */
export function evenly(points, gap) {
  const out = [points[0]];
  let left = gap;
  for (let i = 1; i < points.length; i++) {
    let from = points[i - 1];
    const to = points[i];
    let far = apart(from, to);
    while (far >= left && far > 0) {
      const part = left / far;
      from = [
        from[0] + (to[0] - from[0]) * part,
        from[1] + (to[1] - from[1]) * part,
        pressOf(from) + (pressOf(to) - pressOf(from)) * part,
      ];
      out.push(from);
      far -= left;
      left = gap;
    }
    left -= far;
  }
  if (apart(out.at(-1), points.at(-1)) > 0.2 || out.length < 2) out.push(points.at(-1));
  return out;
}

/** A path through the points, rounded between them. */
export function smoothPath(points) {
  if (points.length === 1) return `M${at(points[0])}l.01 0`;
  if (points.length === 2) return `M${points.map(at).join('L')}`;
  const bends = points.slice(1, -1).map((p, i) => {
    const next = points[i + 2];
    return `Q${at(p)} ${at([(p[0] + next[0]) / 2, (p[1] + next[1]) / 2])}`;
  });
  return `M${at(points[0])}${bends.join('')}L${at(points.at(-1))}`;
}

/** How long the dashes are, and the room between them. */
export function gapsOf({ dash, tip }, width) {
  const isFlat = tip === 'flat';
  if (dash === 'dash') return [Math.max(5, width * 2.4), Math.max(5, width * (isFlat ? 1.4 : 2.2))];
  return [isFlat ? Math.max(1, width * 0.3) : 0.01, Math.max(4, width * (isFlat ? 1.2 : 2))];
}

/** The pieces of a dashed line, for the tips that are drawn as shapes. */
function piecesOf(points, pen, width) {
  if (!pen.dash) return [points];
  const [on, off] = gapsOf(pen, width);
  const all = evenly(points, 1);
  const step = Math.max(1, Math.round(on + off));
  const out = [];
  for (let i = 0; i < all.length; i += step) out.push(all.slice(i, i + Math.max(2, Math.round(on) + 1)));
  return out.filter((piece) => piece.length > 1);
}

/** Four corners as a path that always turns the same way, or two of them would leave a hole where they cross. */
function quad(corners) {
  const turn = corners.reduce((sum, [x, y], i) => {
    const [nextX, nextY] = corners[(i + 1) % corners.length];
    return sum + x * nextY - nextX * y;
  }, 0);
  return `M${(turn < 0 ? [...corners].reverse() : corners).map(at).join('L')}Z`;
}

const NIB = [Math.cos(-0.7), Math.sin(-0.7)];
/** As a broad pen that is held at one angle. */
function flatPath(points, width) {
  const [x, y] = NIB.map((n) => n * width * 0.46);
  return points
    .slice(1)
    .map((b, i) => [points[i], b])
    .filter(([a, b]) => apart(a, b) > 0.01)
    .map(([a, b]) =>
      quad([
        [a[0] - x, a[1] - y],
        [a[0] + x, a[1] + y],
        [b[0] + x, b[1] + y],
        [b[0] - x, b[1] - y],
      ]),
    )
    .join('');
}

/** Fine at both ends. It is thicker where a point says that the pen was pressed harder, which is not recorded yet. */
function brushPath(points, width, isWhole) {
  const all = evenly(points, Math.max(1.2, width / 7));
  const long = lengthOf(points);
  const taper = Math.min(long * 0.35, width * 3.5 + 14) || 1;
  let gone = 0;
  let last = null;
  let path = '';
  for (const p of all) {
    if (last) gone += apart(p, last.p);
    const near = Math.min(1, Math.max(0, Math.min(gone, long - gone)) / taper);
    const fine = isWhole ? 0.12 + 0.88 * Math.sin((near * Math.PI) / 2) : 1;
    const r = Math.max(0.35, (width / 2) * (0.35 + 1.2 * pressOf(p)) * fine);
    const [a, d] = [round(r), round(2 * r)];
    path += `M${at([p[0] - r, p[1]])}a${a} ${a} 0 1 1 ${d} 0a${a} ${a} 0 1 1 ${-d} 0Z`;
    if (last) {
      const side = Math.atan2(p[1] - last.p[1], p[0] - last.p[0]) + Math.PI / 2;
      const [c, s] = [Math.cos(side), Math.sin(side)];
      const off = (q, by) => [q[0] + c * by, q[1] + s * by];
      path += quad([off(last.p, last.r), off(p, r), off(p, -r), off(last.p, -last.r)]);
    }
    last = { p, r };
  }
  return path;
}

/** The heads of an arrow. They point the way that the line goes where it ends. */
function headsPath(points, { end }, width) {
  const long = lengthOf(points);
  if (!end || long < 6) return '';
  const size = Math.max(11, width * 2.6);
  const head = (from) => {
    const [tip] = from;
    let gone = 0;
    const back = from.find((p, i) => i > 0 && (gone += apart(p, from[i - 1])) > size * 0.9) ?? from.at(-1);
    const way = Math.atan2(back[1] - tip[1], back[0] - tip[0]);
    const far = Math.min(size, long * 0.6);
    const barb = (by) => at([tip[0] + Math.cos(way + by) * far, tip[1] + Math.sin(way + by) * far]);
    return `M${barb(-0.55)}L${at(tip)}L${barb(0.55)}`;
  };
  return head([...points].reverse()) + (end === 'both' ? head(points) : '');
}

/**
 * The shapes that make up a line, each with whether it is filled or drawn along. Points and width are in pixels. The
 * strength goes on all of it together, so a line is never darker where it crosses itself.
 */
export function partsOf(points, raw, width) {
  const pen = readPen(raw);
  const { inside, ...own } = pen;
  return inside ? ringsOf(points, pen).flatMap((ring) => alongOf(ring, own, width)) : alongOf(points, own, width);
}

function alongOf(points, pen, width) {
  const parts = [];
  if (!pen.tip) {
    parts.push({
      d: smoothPath(points),
      width,
      ...(pen.dash ? { dashes: gapsOf(pen, width).map(round).join(' ') } : {}),
    });
  } else {
    for (const piece of piecesOf(points, pen, width)) {
      const d = pen.tip === 'flat' ? flatPath(piece, width) : brushPath(piece, width, !pen.dash);
      if (d) parts.push({ d, isFilled: true });
    }
  }
  const heads = headsPath(points, pen, width);
  if (heads) parts.push({ d: heads, width: Math.max(1, pen.tip ? width * 0.6 : width) });
  return parts;
}

/** The largest gap between the ends of a line that counts as closed, as a part of its length. */
const GAP = 0.12;
/** Whether a line goes round something, so that it can have a fill. */
export const canFill = (points) => points.length > 3 && apart(points[0], points.at(-1)) < lengthOf(points) * GAP;

/** Whether a line shows with a fill. */
export const isFilled = (points, pen) => Boolean(readPen(pen).fill) && canFill(points);

/** The fill of a line, as a shape. It is as strong as `strength` says. */
export function drawFill(doc, points, pen, strength = 1) {
  const path = doc.createElementNS(SVG_NS, 'path');
  const rings = ringsOf(points, pen);
  path.setAttribute('d', rings.map((ring) => `${smoothPath(ring)}Z`).join(''));
  if (pen.inside) path.setAttribute('fill-rule', 'evenodd');
  path.setAttribute('class', 'tk-ink-fill');
  path.style.fill = paintOf(pen.fill);
  if (strength < 1) path.setAttribute('opacity', String(round(strength * 10) / 10));
  return path;
}

/**
 * The line as an SVG group. `paint` is a colour, or the address of a pattern with its grain. `along` are its parts when
 * they are not where its points say.
 */
export function drawLine(doc, points, { pen, width, paint, along = null }) {
  const group = doc.createElementNS(SVG_NS, 'g');
  const { strength, rim } = readPen(pen);
  if (strength) group.setAttribute('opacity', String(strength));
  const hasFill = isFilled(points, pen);
  if (hasFill) group.appendChild(drawFill(doc, points, pen));
  if (hasFill && rim) return group;
  for (const part of along ?? partsOf(points, pen, width)) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', part.d);
    path.setAttribute('fill', part.isFilled ? paint : 'none');
    if (!part.isFilled) {
      path.setAttribute('stroke', paint);
      path.setAttribute('stroke-width', String(round(part.width)));
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      if (part.dashes) path.setAttribute('stroke-dasharray', part.dashes);
    }
    group.appendChild(path);
  }
  return group;
}
