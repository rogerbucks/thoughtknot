// The moving styles of a line (#3402): dashes that run along it, arrows that go along it, a wobble, and a pulse. They are a
// part of its look, like its width, and never change its points. What moves here is moved by note-motion.css, and only in a
// note that is open, so a line stands still in a list, in print and in a picture.

import { drawLine, evenly, gapsOf, isFilled, lengthOf, partsOf, readPen } from './ink-style.js';
import { ringsOf } from './ink-rings.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** What marks a line that moves, for the button that pauses them. */
export const MOVING = 'is-ink-moving';

/** The fills with a pattern, which are the ones that can be seen to drift. */
export const CAN_DRIFT = Object.freeze(['stripes', 'hatch', 'dots', 'grid']);

/** Whether an item has a look that moves where it is shown. A row of a table and the note itself have none. */
function isMovingBox({ classList: has, dataset }) {
  const isBox = has.contains('tk-element') || (has.contains('tk-container') && !has.contains('chrome-unbounded'));
  if (!isBox || has.contains('is-root')) return false;
  if (dataset.lookBoxMove !== 'drift') return ['border', 'pulse'].includes(dataset.lookBoxMove);
  // A colour of its own takes the place of the pattern.
  return CAN_DRIFT.includes(dataset.lookBoxFill) && !['tk-r-tint', 'look-ground'].some((name) => has.contains(name));
}

/** All that moves by itself: lines, and items with a style that does. */
export const moversIn = (root) =>
  [...(root.querySelectorAll?.(`.${MOVING}, [data-look-box-move]`) ?? [])].filter(
    (el) => el.classList.contains(MOVING) || isMovingBox(el),
  );

/** How far dashes and arrows go in a second, and how long one round of the others takes, in milliseconds. */
const SPEED = Object.freeze({
  flow: { slow: 20, medium: 45, fast: 90 },
  arrows: { slow: 40, medium: 80, fast: 160 },
});
const ROUND = Object.freeze({
  wobble: { slow: 1800, medium: 1350, fast: 1050 },
  pulse: { slow: 4000, medium: 2500, fast: 1400 },
});
/** Nothing comes by more than three times in a second. */
export const SOONEST = 340;
const MOST_ARROWS = 16;
/** So that a line that is drawn again goes on from where it was. */
const DAY = 86_400_000;

const make = (doc, name) => doc.createElementNS(SVG_NS, name);
const round = (n) => Math.round(n * 10) / 10;

/** When each was made, for a timeline that holds it. */
const made = new WeakMap();
export const madeAt = (el) => made.get(el);

/** Starts it as if it had been going all along. `part` is how much of a round it is ahead of the others. */
function run(el, name, ms, part = 0) {
  el.classList.add(name);
  const long = Math.max(SOONEST, Math.round(ms));
  el.style.animationDuration = `${long}ms`;
  const now = Date.now();
  made.set(el, now);
  const since = (now % DAY) % long;
  el.style.animationDelay = `${-Math.round(since + part * long)}ms`;
}

/** How long each round takes, in milliseconds. `far` is how far that is, for what goes along the line. */
export function roundOf(move, pace = 'medium', far = 0) {
  const ms = SPEED[move] ? (far / SPEED[move][pace]) * 1000 : ROUND[move][pace];
  return Math.max(SOONEST, Math.round(ms));
}

/** The line as if it was drawn again by hand: a little off, and as long. The ends move less. */
export function redrawn(points, width, take) {
  const gap = Math.max(9, width * 1.5);
  const all = evenly(points, gap);
  const most = Math.min(3, 0.9 + width * 0.12);
  // Waves that don't fit each other look as if there is no order in them, and are the same each time.
  const wave = (i, by) => Math.sin(i * 1.7 + take * 2.1 + by) * 0.6 + Math.sin(i * 0.63 + take * 4.7 + by * 3) * 0.4;
  return all.map(([x, y, ...more], i) => {
    const part = Math.min(1, (Math.min(i, all.length - 1 - i) + 1) / 3) * most;
    return [round(x + wave(i, 0) * part), round(y + wave(i, 2) * part), ...more];
  });
}

/** Dashes run along it, so it has dashes. The other tips are shapes that stay, so it has a round one. */
function flowing(doc, points, look) {
  const { tip: _tip, ...pen } = readPen(look.pen);
  const its = { ...pen, dash: pen.dash ?? 'dash' };
  const group = drawLine(doc, points, { ...look, pen: its });
  const far = gapsOf(its, look.width).map(round).reduce((sum, n) => sum + n, 0); // prettier-ignore
  for (const path of group.children) {
    if (!path.getAttribute('stroke-dasharray')) continue;
    // It goes from there to nothing. A whole dash and gap further looks the same.
    path.style.strokeDashoffset = `${pen.course ? -far : far}px`;
    run(path, 'is-ink-flow', roundOf('flow', pen.pace, far));
  }
  return group;
}

function withArrows(doc, points, look) {
  const pen = readPen(look.pen);
  const group = drawLine(doc, points, look);
  for (const ring of ringsOf(points, pen)) addArrows(doc, group, ring, { ...look, pen });
  return group;
}

/** The arrows that go along one line, or round one of the rings of a shape with holes. */
function addArrows(doc, group, points, { pen, ...look }) {
  const long = lengthOf(points);
  if (long < 6) return;
  const size = Math.min(long * 0.6, Math.max(9, look.width * 2.2));
  const count = Math.min(MOST_ARROWS, Math.max(1, Math.round(long / Math.max(70, size * 5))));
  const path = `path('M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join('L')}')`;
  for (let i = 0; i < count; i += 1) {
    const head = make(doc, 'path');
    const [back, side] = [round(size * 0.8), round(size * 0.55)];
    head.setAttribute('d', `M${-back} ${-side}L0 0L${-back} ${side}`);
    const width = String(round(Math.max(1.5, look.width * (pen.tip ? 0.6 : 1))));
    for (const [name, value] of Object.entries({ fill: 'none', stroke: look.paint, 'stroke-width': width }))
      head.setAttribute(name, value);
    for (const name of ['stroke-linecap', 'stroke-linejoin']) head.setAttribute(name, 'round');
    head.style.offsetPath = path;
    head.style.offsetRotate = pen.course ? 'reverse' : 'auto';
    // Where they are while nothing moves.
    head.style.offsetDistance = `${round(((i + 0.5) / count) * 100)}%`;
    if (pen.course) head.style.animationDirection = 'reverse';
    run(head, 'is-ink-arrow', roundOf('arrows', pen.pace, long), i / count);
    group.appendChild(head);
  }
}

function wobbling(doc, points, look) {
  const pen = readPen(look.pen);
  const group = drawLine(doc, points, look);
  const own = [...group.children].filter((el) => el.getAttribute('class') !== 'tk-ink-fill');
  if (own.length === 0) return group;
  const { strength: _strength, fill: _fill, rim: _rim, inside: _inside, ...line } = pen;
  const first = make(doc, 'g');
  first.append(...own);
  const rings = ringsOf(points, pen);
  const along = (take) => rings.flatMap((ring) => partsOf(redrawn(ring, look.width, take), line, look.width));
  const again = [1, 2].map((take) => drawLine(doc, points, { ...look, pen: line, along: along(take) }));
  for (const [i, el] of [first, ...again].entries()) {
    el.setAttribute('class', `is-ink-take${i > 0 ? ' is-again' : ''}`);
    run(el, 'is-ink-wobble', roundOf('wobble', pen.pace), i / 3);
    group.appendChild(el);
  }
  return group;
}

function pulsing(doc, points, look) {
  const group = drawLine(doc, points, look);
  // How strong the line is stays on the group.
  const inner = make(doc, 'g');
  inner.append(...group.children);
  run(inner, 'is-ink-pulse', roundOf('pulse', readPen(look.pen).pace));
  group.append(inner);
  return group;
}

const WAYS = { flow: flowing, arrows: withArrows, wobble: wobbling, pulse: pulsing };

/** The line as an SVG group, with what moves in it. `look` has its pen, width and paint. */
export function drawMoving(doc, points, look) {
  const { move } = readPen(look.pen);
  // An outline that is hidden has nothing that could go along it. Its fill can still pulse.
  const isAlone = look.pen.rim === 'hidden' && isFilled(points, look.pen);
  if (!move || (isAlone && move !== 'pulse')) return drawLine(doc, points, look);
  const group = WAYS[move](doc, points, look);
  group.setAttribute('class', MOVING);
  return group;
}
