// The lines of drawings as they are on the screen, and what a press, an eraser and a handle do to them (#3382). A line
// is `{ drawing, id, points, width, scale }`: its points are places on the screen, and `scale` is how much bigger than
// its own pixels it shows.

import { HOLED, holed, ringsOf } from './ink-rings.js';
import { isFilled } from './ink-style.js';
import { onScreen, turnedAround, zoomAround } from './item-turn.js';

const { min, max, hypot } = Math;
/** The least points of a line that are looked at between two of its own, in pixels. */
const STEP = 3;

const numbers = (text) =>
  (text.match(/-?\d*\.?\d+(?:e-?\d+)?/g) || []).reduce((all, n, i) => {
    if (i % 2 === 0) all.push([Number(n)]);
    else all.at(-1).push(Number(n));
    return all;
  }, []);

/** One line that is drawn in `svg`. Old drawings are drawn in a square of 1 by 1 that is stretched over the note. */
function readLine(el, at) {
  const { drawing, line: id } = el.dataset;
  const { to, scale } = at;
  const points = numbers(el.getAttribute('points')).map(to);
  return { el, drawing, id, points, scale, width: Number(el.getAttribute('stroke-width')) };
}

/** On an item that is turned, a drawing turns along. Its middle is the only place that the screen has right. */
function whereTurned(svg, slot) {
  const { left, top, right, bottom } = svg.getBoundingClientRect();
  const middle = slot.getBoundingClientRect();
  let own = zoomAround(slot);
  for (let el = svg.parentElement; el && el !== slot; el = el.parentElement) own *= Number(el.style.zoom) || 1;
  const [wide, high] = [svg.clientWidth, svg.clientHeight];
  const [x, y] = svg.hasAttribute('viewBox') ? [wide, high] : [1, 1];
  // From the middle of the drawing, as if it were the middle of the item.
  const [byX, byY] = [(left + right - middle.left - middle.right) / 2, (top + bottom - middle.top - middle.bottom) / 2];
  const part = own / zoomAround(slot);
  const to = ([a, b]) => {
    const [atX, atY] = onScreen(slot, [(a * x - wide / 2) * part, (b * y - high / 2) * part]);
    return [atX + byX, atY + byY];
  };
  return { to, scale: own };
}

/** Where the places in a drawing are on the screen. */
export function whereIs(svg) {
  const slot = turnedAround(svg);
  if (slot) return whereTurned(svg, slot);
  const { left, top, width, height } = svg.getBoundingClientRect();
  if (svg.hasAttribute('viewBox')) return { to: ([a, b]) => [left + a * width, top + b * height], scale: 1 };
  const scale = width / (svg.parentElement.clientWidth || width) || 1;
  return { to: ([a, b]) => [left + a * scale, top + b * scale], scale };
}

/** Every line on the screen that can be picked. One on words that wrap is drawn for each line of words. */
export function readLines(svgs, isWanted = () => true) {
  return svgs.flatMap((svg) => {
    const its = [...svg.querySelectorAll('polyline')].filter((el) => el.dataset.drawing && isWanted(el));
    const at = its.length > 0 ? whereIs(svg) : null;
    return its.map((el) => readLine(el, at));
  });
}

export function boxOf(lines) {
  const all = lines.flatMap(({ points }) => points);
  const [xs, ys] = [0, 1].map((n) => all.map((at) => at[n]));
  const [least, most] = [min, max].map((fn) => (list) => list.reduce((a, b) => fn(a, b)));
  return { left: least(xs), top: least(ys), right: most(xs), bottom: most(ys) };
}

/** Whether one of the lines is by some words. The others can be further away, such as an arrow to a ring. */
export const isBy = (lines, at) =>
  lines.some((line) => {
    const { left, right, top, bottom } = boxOf([line]);
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const { height } = at;
    return Math.abs(at.top + height / 2 - y) <= height && x > at.left - height && x < at.left + at.width + height;
  });

/** How far a place is from a straight piece of a line. */
export function farFrom([x, y], [ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const part = max(0, min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return hypot(x - ax - part * dx, y - ay - part * dy);
}

/** How far a line is from a place, up to its edge. */
const distance = ({ points, width, scale }, at) =>
  points.slice(1).reduce((least, to, i) => min(least, farFrom(at, points[i], to)), Infinity) - (width * scale) / 2;

/** The line under a press. Of two, the nearest one. */
export function lineAt(lines, at, reach) {
  const all = lines.map((line) => ({ line, far: distance(line, at) })).filter(({ far }) => far <= reach);
  return all.sort((a, b) => a.far - b.far)[0]?.line ?? null;
}

/** Whether a place is inside a closed line. */
export const isInside = ([x, y], points) =>
  points.reduce((isIn, [ax, ay], i) => {
    const [bx, by] = points.at(i - 1);
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !isIn : isIn;
  }, false);

/**
 * What a press picks: a line under it, or else the filled shape it is in. The one in front wins, and a line that a shape
 * covers there can't be seen. `lines` come from the back to the front.
 */
export function shapeAt(lines, at, reach, penOf) {
  const top = lines.findLastIndex((line) => isFilled(line.points, penOf(line)) && isInside(at, line.points));
  return lineAt(top < 0 ? lines : lines.slice(top), at, reach) ?? lines[top] ?? null;
}

/**
 * What is left of a line after an eraser went over it: its parts, each with the points it had, and with a new end where
 * it was cut. Null when nothing of it was touched.
 */
export function rubOut({ points, width, scale }, path, reach) {
  const isGone = (at) => path.some((spot) => hypot(at[0] - spot[0], at[1] - spot[1]) < reach + (width * scale) / 2);
  const parts = [];
  let part = null;
  let touched = false;
  const see = (at, isOwn) => {
    if (isGone(at)) {
      touched = true;
      if (part) parts.push(part.end ? [...part.points, part.end] : part.points);
      part = null;
      return;
    }
    part ??= { points: isOwn ? [] : [at], end: null };
    if (isOwn) part.points.push(at);
    part.end = isOwn ? null : at;
  };
  see(points[0], true);
  for (let i = 1; i < points.length; i += 1) {
    const [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
    const n = Math.ceil(hypot(bx - ax, by - ay) / STEP);
    for (let k = 1; k < n; k += 1) see([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n], false);
    see(points[i], true);
  }
  if (part) parts.push(part.end ? [...part.points, part.end] : part.points);
  return touched ? parts.filter((one) => one.length > 1) : null;
}

export const moved = (lines, dx, dy) =>
  lines.map((line) => ({ ...line, points: line.points.map(([x, y]) => [x + dx, y + dy]) }));

/** Makes lines bigger or smaller from the corner at the top left. */
export function sized(lines, by) {
  const { left, top } = boxOf(lines);
  const to = ([x, y]) => [left + (x - left) * by, top + (y - top) * by];
  return lines.map((line) => ({ ...line, points: line.points.map(to), width: line.width * Math.sqrt(by) }));
}

/** Whether an eraser is near a line at all, which is quick to see. */
function isNear(line, path, reach) {
  const [on, by] = [boxOf([line]), boxOf([{ points: path }])];
  const far = reach + (line.width * line.scale) / 2;
  return on.left < by.right + far && on.right > by.left - far && on.top < by.bottom + far && on.bottom > by.top - far;
}

/**
 * What is left of a shape with holes. While its outline is whole, the whole holes stay in it. Without that, a hole is only
 * a line, so it is cut in two: one that goes round would be filled.
 */
function partsLeft(rings, left) {
  const [outline, ...holes] = rings.map((ring) => left.includes(ring));
  const whole = rings.slice(1).filter((_, i) => holes[i]);
  const others = left.filter((ring) => !rings.includes(ring));
  if (outline) return [holed([rings[0], ...whole]), ...others];
  const halves = ([...ring]) => [ring.slice(0, (ring.length >> 1) + 1), ring.slice(ring.length >> 1)];
  return [...others, ...whole.flatMap(halves)];
}

/**
 * Goes on with an eraser. Each of `cuts` is a line with its pen and what is left of it so far, and no parts when it was not
 * touched. Says whether anything went.
 */
export function rubMore(cuts, path, reach) {
  let went = false;
  for (const cut of cuts) {
    if (cut.line.pen?.inside === HOLED) cut.rings ??= ringsOf(cut.line.points, cut.line.pen);
    const was = cut.left ?? cut.rings ?? [cut.line.points];
    let isCut = false;
    const now = was.flatMap((points) => {
      const one = { ...cut.line, points };
      const left = isNear(one, path, reach) ? rubOut(one, path, reach) : null;
      isCut ||= Boolean(left);
      return left ?? [points];
    });
    if (isCut) Object.assign(cut, { left: now, parts: cut.rings ? partsLeft(cut.rings, now) : now });
    went ||= isCut;
  }
  return went;
}

/** How much bigger lines get when the corner at the bottom right goes by `dx` and `dy`, along the way it points. */
export function growth({ left, top, right, bottom }, dx, dy) {
  const [w, h] = [max(1, right - left), max(1, bottom - top)];
  return max(0.2, min(6, 1 + (dx * w + dy * h) / (w * w + h * h)));
}

/** Makes lines wider or higher from the corner at the top left, each way by its own measure. */
export function stretched(lines, byX, byY) {
  const { left, top } = boxOf(lines);
  const to = ([x, y]) => [left + (x - left) * byX, top + (y - top) * byY];
  return lines.map((line) => ({ ...line, points: line.points.map(to) }));
}

const across = (a, b) => ({ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, r: hypot(a[0] - b[0], a[1] - b[1]) / 2 });
/** The circle through three points, or null when they are on one line. */
function through([ax, ay], [bx, by], [cx, cy]) {
  const [px, py, qx, qy] = [bx - ax, by - ay, cx - ax, cy - ay];
  const flat = 2 * (px * qy - py * qx);
  if (Math.abs(flat) < 1e-9) return null;
  const [p, q] = [px * px + py * py, qx * qx + qy * qy];
  const [x, y] = [(qy * p - py * q) / flat, (px * q - qx * p) / flat];
  return { x: ax + x, y: ay + y, r: hypot(x, y) };
}

/**
 * The middle that lines turn round: that of the smallest circle round them. The middle of the box round them is another
 * place after each turn, and then turning back would not bring them back to where they were.
 */
export function middleOf(lines) {
  const all = lines.flatMap(({ points }) => points);
  const isIn = (c, at) => c && hypot(at[0] - c.x, at[1] - c.y) <= c.r * (1 + 1e-9) + 1e-9;
  // Looked at in a mixed order, because in their own it could take very long. It is the same one each time.
  const mixed = [...all];
  let seed = 1;
  for (let i = mixed.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((seed / 4294967296) * (i + 1));
    [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
  }
  let circle = null;
  mixed.forEach((a, i) => {
    if (isIn(circle, a)) return;
    circle = { x: a[0], y: a[1], r: 0 };
    for (let j = 0; j < i; j += 1) {
      if (isIn(circle, mixed[j])) continue;
      circle = across(a, mixed[j]);
      for (let k = 0; k < j; k += 1) {
        if (!isIn(circle, mixed[k])) circle = through(a, mixed[j], mixed[k]) ?? circle;
      }
    }
  });
  return [circle.x, circle.y];
}

/** Turns lines round their middle, to the right. */
export function turned(lines, degrees, [mx, my] = middleOf(lines)) {
  const turn = (degrees * Math.PI) / 180;
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
  const to = ([x, y]) => [mx + (x - mx) * cos - (y - my) * sin, my + (x - mx) * sin + (y - my) * cos];
  return lines.map((line) => ({ ...line, points: line.points.map(to) }));
}
