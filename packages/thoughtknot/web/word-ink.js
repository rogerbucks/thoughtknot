// Rings, underlines and strikes that stay on their words (#3382). A drawing is kept as it was made, with the box that its
// words had then. Here it is found out which words a drawing is on, and it is drawn again round the box they have now.

import { addLineTo } from './ink-line.js';
import { stacked } from './ink-order.js';
import { upright } from './item-turn.js';
import { piecesOf } from './markdown-body.js';
import { wordsIn } from './drawn-words.js';

const SVG = 'http://www.w3.org/2000/svg';
const { min, max, hypot } = Math;
/** How many times as high as its words a ring can be. */
const MOST_HIGH = 3.2;
const middle = (at) => at.top + at.height / 2;
const box = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const around = (all) =>
  box(
    all.reduce((n, one) => min(n, one.left), Infinity),
    all.reduce((n, one) => min(n, one.top), Infinity),
    all.reduce((n, one) => max(n, one.right), -Infinity),
    all.reduce((n, one) => max(n, one.bottom), -Infinity),
  );

/** Puts what is next to each other in one line together. Each needs a place on the screen under `at`. */
function inLines(all) {
  const lines = [];
  for (const one of all.filter(({ at }) => at.width > 0 && at.height > 0)) {
    const y = middle(one.at);
    const line = lines.find((its) => {
      const { top, bottom } = around(its.map(({ at }) => at));
      return y > top && y < bottom;
    });
    if (line) line.push(one);
    else lines.push([one]);
  }
  return lines;
}

const sizeOf = (points) => around(points.map(([x, y]) => box(x, y, x, y)));
const isFlat = (size) => size.width > 8 && size.height < size.width / 2;

/** Whether a line comes back to where it began, more or less. */
function isRing(points, size) {
  const long = points.reduce((n, [x, y], i) => (i ? n + hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);
  const [[ax, ay], [bx, by]] = [points[0], points.at(-1)];
  const round = size.width + size.height;
  return long > round * 1.15 && hypot(ax - bx, ay - by) < round * 0.35;
}

/** Whether a stroke has the shape of one on words, so that it is worth looking for them. */
export function canBeOnWords(points) {
  const size = sizeOf(points);
  return points.length > 1 && (isFlat(size) || isRing(points, size));
}

const overlap = (a, b) => max(0, min(a.right, b.right) - max(a.left, b.left));

/** The words of one line that a flat stroke is under or through. */
function onLine(lines, size) {
  const y = middle(size);
  const near = lines.filter((line) => {
    const { top, bottom, height } = around(line.map(({ at }) => at));
    return size.height < height * 0.7 && y > top + height * 0.2 && y < bottom + height * 0.4;
  });
  const far = (line) => Math.abs(around(line.map(({ at }) => at)).bottom - y);
  const [line] = near.sort((a, b) => far(a) - far(b));
  return (line || []).filter(({ at }) => overlap(at, size) > min(at.width, size.width) * 0.5);
}

/**
 * The words that a stroke is on, as `{ start, end }`, or null when it is a picture: an arrow, a sketch, or a ring round
 * more than one line. `words` are those near it, each with its place in the text and `at`, where it is on the screen.
 */
export function wordsUnder(points, words) {
  if (!canBeOnWords(points)) return null;
  const size = sizeOf(points);
  const lines = inLines(words);
  let on = isFlat(size) ? onLine(lines, size) : [];
  if (on.length === 0 && isRing(points, size)) {
    const isIn = ({ at }) => overlap(at, size) > at.width * 0.6 && middle(at) > size.top && middle(at) < size.bottom;
    const found = lines.map((line) => line.filter(isIn)).filter((line) => line.length > 0);
    // One that is much higher than the words is round something else as well.
    const isClose = found.length === 1 && size.height < around(found[0].map(({ at }) => at)).height * MOST_HIGH;
    on = isClose ? found[0] : [];
  }
  if (on.length === 0) return null;
  return { start: min(...on.map((one) => one.start)), end: max(...on.map((one) => one.end)) };
}

/** The boxes of some words in these pieces of text. */
function measure(doc, pieces, start, end) {
  // Around a word in bold there is a box for the word and one for the bold, so only the text itself is measured.
  const all = pieces.flatMap(({ node, at }) => {
    const [from, to] = [max(0, start - at), min(node.textContent.length, end - at)];
    if (to <= from) return [];
    const range = doc.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    return [...range.getClientRects()];
  });
  return inLines(all.map((at) => ({ at }))).map((line) => around(line.map(({ at }) => at)));
}

/** The boxes that some words have on the screen, one for each line they fall on. */
export const boxesOf = (doc, el, start, end) => (doc.createRange ? measure(doc, piecesOf(el), start, end) : []);

/** The words of `el` that are near something, for `wordsUnder`. A long text is only measured where it is near. */
export function wordsNear(doc, el, text, isNear) {
  const pieces = piecesOf(el).filter(({ node }) => {
    const range = doc.createRange();
    range.selectNodeContents(node);
    return isNear(range.getBoundingClientRect());
  });
  if (pieces.length === 0) return [];
  const last = pieces.at(-1);
  // A word can go on in the next piece, when a part of it is bold.
  let [from, to] = [pieces[0].at, last.at + last.node.textContent.length];
  while (from > 0 && /\S/.test(text[from - 1])) from -= 1;
  while (to < text.length && /\S/.test(text[to])) to += 1;
  const all = piecesOf(el);
  let n = 0;
  return wordsIn(el, text, from, to).flatMap(({ start, end }) => {
    while (n < all.length && all[n].at + all[n].node.textContent.length <= start) n += 1;
    let stop = n;
    while (stop < all.length && all[stop].at < end) stop += 1;
    return measure(doc, all.slice(n, stop), start, end)
      .filter(isNear)
      .map((at) => ({ start, end, at }));
  });
}

/**
 * Where the points of a line go when its words have another box. `was` is the box they had, in the measure of the points,
 * and `size` that measure in pixels. What sticks out on the left and right keeps its width, however long the words are.
 */
export function stretch(points, was, size, now) {
  const [left, top, width, height] = was;
  const by = now.height / (height * size.height);
  return points.map(([x, y]) => {
    const [out, over] = [min(0, x - left), max(0, x - left - width)];
    const inside = (x - left - out - over) / width;
    return [
      now.left + inside * now.width + (out + over) * size.width * by,
      now.top + ((y - top) / height) * now.height,
    ];
  });
}

/** The other way round: where points on the words as they are now go in the measure that a drawing is stored in. */
export function unstretch(points, was, size, now) {
  const [left, top, width, height] = was;
  const by = now.height / (height * size.height);
  return points.map(([x, y]) => {
    const [out, over] = [min(0, x - now.left), max(0, x - now.left - now.width)];
    const inside = (x - now.left - out - over) / now.width;
    return [left + inside * width + (out + over) / (size.width * by), top + ((y - now.top) / now.height) * height];
  });
}

/**
 * The lines of all drawings on some words from the back to the front, each for every box that its words have. `nth` says
 * when it was drawn, where that is not the order here, because effects play in that one.
 */
export function inOrder(drawings, boxesFor) {
  const runs = drawings.flatMap((drawing) =>
    // Words on two lines have two boxes, and then a line of the drawing is there twice.
    boxesFor(drawing).map((now) => ({
      drawing,
      now,
      place: drawing.place ?? 0,
      lines: drawing.lines.map((one) => ({ ...one })),
    })),
  );
  return stacked(runs).map(({ i, ...one }) => ({ ...one, drawing: runs[i].drawing, now: runs[i].now }));
}

const held = new WeakMap();
let watcher = null;

function draw(doc, el, drawings) {
  let svg = [...el.children].find((one) => one.classList.contains('tk-word-ink'));
  if (!svg) {
    svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'tk-word-ink');
    svg.setAttribute('aria-hidden', 'true');
    el.append(svg);
    el.classList.add('has-word-ink');
  }
  svg.textContent = '';
  const at = el.getBoundingClientRect();
  // The page can be zoomed, and then what is measured is not what is drawn in.
  const zoom = at.width / el.offsetWidth || 1;
  const [dx, dy] = [el.scrollLeft - el.clientLeft, el.scrollTop - el.clientTop];
  for (const { drawing, now, line, nth } of inOrder(drawings, ({ start, end }) => boxesOf(doc, el, start, end))) {
    const [left, top] = [(now.left - at.left) / zoom + dx, (now.top - at.top) / zoom + dy];
    const here = box(left, top, left + now.width / zoom, top + now.height / zoom);
    const { id: part, points, size, place: _place, ...looks } = line;
    const to = stretch(points, drawing.box, size, here);
    const text = to.map((xy) => xy.map((n) => n.toFixed(1)).join(',')).join(' ');
    const own = { drawing: drawing.id, line: part, ...(nth === undefined ? {} : { nth }) };
    Object.assign(addLineTo(svg, { ...looks, points: text }).dataset, own);
  }
}

/** Draws the drawings that are on the words of `el`, and draws them again whenever the words get another width. */
export function drawWordInk(doc, el, drawings) {
  if (!doc.createRange || (drawings.length === 0 && !held.has(el))) return;
  held.set(el, () => upright(el, () => draw(doc, el, drawings)));
  held.get(el)();
  watcher ??=
    globalThis.ResizeObserver && new ResizeObserver((all) => all.forEach(({ target }) => held.get(target)?.()));
  watcher?.observe(el);
}

const read = new WeakMap();
/** The points of a line that is stored. They are read once, and nobody changes them (#3962). */
function pointsIn(row) {
  const { path_json: path } = row;
  if (typeof path !== 'string') return path;
  const was = read.get(row);
  if (was?.path === path) return was.points;
  const points = Object.freeze(JSON.parse(path));
  read.set(row, { path, points });
  return points;
}

/** The lines of a drawing as they are needed here. */
export function linesOf(strokes, drawing) {
  return strokes
    .filter((one) => one.ink_node_id === drawing && !one.deleted_at)
    .sort((a, b) => a.seq - b.seq || (a.stroke_id < b.stroke_id ? -1 : 1))
    .map((row) => [row, pointsIn(row)])
    .map(([{ stroke_id: id, color, width, pen, front, seq, ref_w: w, ref_h: h }, points]) => ({
      id,
      place: front ?? seq,
      points,
      size: { width: w || 1, height: h || 1 },
      color,
      width,
      ...(pen ? { pen } : {}),
    }));
}
