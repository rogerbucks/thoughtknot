// How the full view of a drawing shows: the lines, the box round them, and the zoom (#3382).

import { clampZoom, stepZoom } from './container-nav-bar.js';
import { addLineTo } from './ink-line.js';
import { boxOf } from './drawn-lines.js';
import { turnedBox } from './note-screen-ink-pick.js';
import { readNumbers } from './note-screen-ink-numbers.js';

const [LEAST, MOST] = [0.25, 8];
export const AROUND = 8;
const px = (n) => `${n.toFixed(1)}px`;

/** The whole drawing, or with its frames open, the whole pose. */
const wholeOf = (f) => (f.book?.at === 0 ? f.lines.filter(({ id }) => f.book.lines.includes(id)) : f.lines);

/** The lines that a change is for: the ones that are picked, or all of them. */
export const picked = (f) => (f.picks.length > 0 ? f.lines.filter(({ id }) => f.picks.includes(id)) : wholeOf(f));

const textOf = (points) => points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
/** Lines that are only to look at, such as those of the frames next to this one. */
function drawBehind(f) {
  const group = f.now.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
  group.setAttribute('class', 'tk-ink-near');
  f.now.append(group);
  for (const { points, width, color, pen, isNear } of f.behind) {
    addLineTo(isNear ? group : f.now, { points: textOf(points), width, color, pen, doc: f.now.ownerDocument });
  }
}

/** Draws the lines and the box round the ones that are selected. */
export function draw(f) {
  f.now.textContent = '';
  if (!f.shown && f.behind?.length > 0) drawBehind(f);
  const now = f.shown ?? f.lines;
  for (const { points, width, color, pen } of f.live ? [...now, f.live] : now) {
    addLineTo(f.now, {
      points: points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' '),
      width,
      color,
      pen,
    });
  }
  for (const { points } of f.ghosts?.() ?? []) {
    const ghost = addLineTo(f.now, {
      ...{ points: points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ') },
      ...{ width: 1.5 / f.zoom, color: 'currentColor', pen: {} },
    });
    ghost.classList.add('tk-ink-ghost');
  }
  if (f.ring) {
    const points = [...f.ring, f.ring[0]].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
    addLineTo(f.now, { points, width: 1.5 / f.zoom, color: 'currentColor', pen: {} }).classList.add('tk-ink-ghost');
  }
  f.marks?.();
  const its = picked(f);
  f.box.hidden = its.length === 0 || Boolean(f.shown);
  if (f.box.hidden) return;
  // While it turns, the box turns along.
  const { at = boxOf(its), by = 0, middle: [mx, my] = [0, 0] } = f.turning ?? {};
  Object.assign(f.box.style, {
    left: px((at.left + f.round) * f.zoom - AROUND),
    top: px((at.top + f.round) * f.zoom - AROUND),
    width: px((at.right - at.left) * f.zoom + AROUND * 2),
    height: px((at.bottom - at.top) * f.zoom + AROUND * 2),
    ...turnedBox(by, (mx - at.left) * f.zoom + AROUND, (my - at.top) * f.zoom + AROUND),
  });
  readNumbers(f, its);
}

/** Where a place on the screen is on the paper. */
export function placeOf(f, x, y) {
  const at = f.sheet.getBoundingClientRect();
  return [(x - at.left) / f.zoom - f.round, (y - at.top) / f.zoom - f.round];
}

/** The middle of what shows of the paper. */
export const middle = (f) => {
  const { left, top, width, height } = f.paper.getBoundingClientRect();
  return [left + width / 2, top + height / 2];
};

/** Zooms, and keeps what is at `at` there. `spot` is what comes there, when it is something else. */
export function zoomTo(f, zoom, at = middle(f), spot = placeOf(f, ...at)) {
  f.zoom = clampZoom(zoom, LEAST, MOST);
  const { width, height } = f.size;
  const [by, round] = [f.zoom, f.round];
  Object.assign(f.sheet.style, { width: px((width + round * 2) * by), height: px((height + round * 2) * by) });
  Object.assign(f.layer.style, { width: px(width), left: px(round * by), top: px(round * by) });
  f.layer.style.transform = `scale(${by})`;
  let dots = 16 * by;
  while (dots < 14) dots *= 2;
  while (dots > 40) dots /= 2;
  f.sheet.style.backgroundSize = `${px(dots)} ${px(dots)}`;
  draw(f);
  const now = placeOf(f, ...at);
  f.paper.scrollLeft += (spot[0] - now[0]) * by;
  f.paper.scrollTop += (spot[1] - now[1]) * by;
  f.nav.setZoom(f.zoom);
  f.nav.setDisabled({ zoomIn: f.zoom >= MOST, zoomOut: f.zoom <= LEAST });
}

export const zoomBy = (f, way, at) => zoomTo(f, stepZoom(f.zoom, way, 1.4, LEAST, MOST), at);
