// The lines between linked items on the open canvas (#3609). They lie under the items and go round them. Where each goes
// is worked out in `canvas-lines.js`, a few at a time when there are many. The user can lead one another way by dragging
// it, or from its panel in `note-screen-line-panel.js`.

import { ledPast, linesBetween, linesQuickly, routeLines } from './canvas-lines.js';
import { MOST_PLACES, pairsOf } from './canvas-links.js';
import { canvasOf, linesOnMap, spotOf, whenPlaced } from './item-place.js';
import { optionsOf, setOptions } from './note-options.js';
import { holdView } from './note-screen-canvas.js';
import { idIn, slotsOf } from './note-screen-map.js';
import { allLinks } from './note-screen-used.js';
import { readTableLinks } from './data-table-map.js';

const SVG = 'http://www.w3.org/2000/svg';
/** With more than this, only the lines of what is selected show. */
export const MOST_LINES = 500;
/** So long, in milliseconds, it works on lines before the screen gets a turn. */
const SLICE_MS = 8;
const SLIP = 5;
const ARROW = 7;
const { abs, hypot, max, min, round } = Math;

const rootOf = ({ ui }) => ui.treeHost.querySelector?.('.is-root') ?? null;

/** The open canvas with the box of each of its items, or null. An item that is there twice goes by its first place. */
function canvasNow(ctx) {
  const root = rootOf(ctx);
  const canvas = canvasOf(root);
  if (!canvas) return null;
  const boxes = new Map();
  for (const slot of slotsOf(canvas)) if (!boxes.has(idIn(slot))) boxes.set(idIn(slot), spotOf(slot));
  return { canvas, root, id: root.dataset.nodeId, boxes };
}

const pickedIds = ({ local }) => new Set([...(local.picked?.ids ?? []), local.selectedNodeId]);

/** The linked items on the canvas, and whether there are too many lines to show all. */
export function linkedPairs(ctx, id, ids) {
  const { past } = optionsOf(ctx, id).links;
  const all = pairsOf(allLinks(ctx.local), ids).map((pair) => ({ ...pair, via: past[pair.key] ?? [] }));
  if (all.length <= MOST_LINES) return { pairs: all, isCut: false };
  const picked = pickedIds(ctx);
  return { pairs: all.filter(({ from, to }) => picked.has(from) || picked.has(to)).slice(0, MOST_LINES), isCut: true };
}

const pathOf = (points) => points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join('');

/** The point of an arrow at the end of a line. */
function arrowAt([x, y], [fromX, fromY]) {
  const long = hypot(x - fromX, y - fromY) || 1;
  const [dx, dy] = [(x - fromX) / long, (y - fromY) / long];
  const [bx, by] = [x - dx * ARROW, y - dy * ARROW];
  const side = ARROW * 0.6;
  return `M${x} ${y}L${bx - dy * side} ${by + dx * side}L${bx + dy * side} ${by - dx * side}Z`;
}

const make = (doc, tag, attrs) => {
  const el = doc.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  return el;
};

/** What a line looks like where it goes now. */
function shapesOf({ isFrom, isTo }, { points }) {
  const heads = [isTo ? arrowAt(points.at(-1), points.at(-2)) : '', isFrom ? arrowAt(points[0], points[1]) : ''].join(
    '',
  );
  return { way: pathOf(points), heads };
}

function lineFor(ctx, pair, line) {
  const { doc, local } = ctx;
  const { way, heads } = shapesOf(pair, line);
  const isOn = local.lineOn === pair.key;
  const look = [pair.isChecked ? 'is-checked' : '', isOn ? 'is-on' : '', line.isShut ? 'is-shut' : ''];
  const g = make(doc, 'g', { class: ['tk-link', ...look].filter(Boolean).join(' '), 'data-line': pair.key });
  g.append(
    make(doc, 'path', { class: 'tk-link-way', d: way }),
    make(doc, 'path', { class: 'tk-link-heads', d: heads }),
    // As wide as a finger needs, and not seen.
    make(doc, 'path', { class: 'tk-link-press', d: way }),
  );
  return g;
}

/** The drawing of the lines of this canvas, and not of a network or another canvas that shows on it. */
const linesOn = (canvas) => [...canvas.children].find((el) => el.getAttribute?.('class') === 'tk-links');

/** Draws the lines where they were found to go. */
function paint(ctx, now, pairs, lines) {
  const svg = make(ctx.doc, 'svg', { class: 'tk-links', 'aria-hidden': 'true' });
  for (const pair of pairs) if (lines.has(pair.key)) svg.append(lineFor(ctx, pair, lines.get(pair.key)));
  linesOn(now.canvas)?.remove();
  // First, so that every item lies over it.
  now.canvas.insertBefore(svg, now.canvas.children[0] ?? null);
  listen(ctx, svg);
}

/** Gives the canvas room for lines that go past its items, and fills an open panel again. Nothing moves under a drag. */
function drawn(ctx, now, found) {
  giveRoom(ctx, now, found);
  ctx.lines.changed();
}

function giveRoom(ctx, now, found) {
  const reach = [...found.values()].map(({ points }) => {
    const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
    return { l: min(...xs), r: max(...xs), t: min(...ys), b: max(...ys) };
  });
  if (!ctx.local.linesMoved && linesOnMap(now.canvas, reach)) holdView(ctx);
}

/** Finds the way of every line, and draws them. What was found is kept for as long as nothing moves. */
function route(ctx) {
  const { local } = ctx;
  const now = canvasNow(ctx);
  local.linesRun = {};
  if (!now) return;
  const { pairs, isCut } = linkedPairs(ctx, now.id, new Set(now.boxes.keys()));
  if (optionsOf(ctx, now.id).links.isOff || pairs.length === 0) {
    // It still has to say that there are too many, and what shows them.
    local.lines = isCut ? { key: null, id: now.id, found: new Map(), pairs, isCut } : null;
    linesOn(now.canvas)?.remove();
    return void drawn(ctx, now, new Map());
  }
  const key = JSON.stringify([now.id, [...now.boxes], pairs.map((pair) => [pair.key, pair.via])]);
  if (local.lines?.key === key) {
    Object.assign(local.lines, { pairs, isCut });
    paint(ctx, now, pairs, local.lines.found);
    return void drawn(ctx, now, local.lines.found);
  }
  const run = local.linesRun;
  const all = routeLines(now.boxes, pairs);
  const go = () => {
    // Something moved, or another note is open.
    if (local.linesRun !== run || !now.canvas.parentElement) return;
    const until = performance.now() + SLICE_MS;
    let next = all.next();
    while (!next.done && performance.now() < until) next = all.next();
    if (!next.done) return void setTimeout(go);
    local.lines = { key, id: now.id, found: next.value, pairs, isCut };
    paint(ctx, now, pairs, next.value);
    drawn(ctx, now, next.value);
  };
  // Until they are found, the canvas keeps the room it had for them, so that the view does not jump.
  const before = local.lines?.id === now.id ? local.lines.found : null;
  go();
  if (before && local.lines?.key !== key) giveRoom(ctx, now, before);
}

/**
 * Shows the lines of the open canvas, and again each time that its items get other places. `ctx.lines` has what opens the
 * panel of a line, and what to do once they are drawn.
 */
export function showLinks(ctx) {
  void readTableLinks(ctx);
  const root = rootOf(ctx);
  if (!canvasOf(root)) {
    ctx.local.lines = null;
    ctx.local.linesRun = {};
    return;
  }
  whenPlaced(root, () => route(ctx), 'lines');
  route(ctx);
}

/** Where there are too many lines to show them all, choosing another item shows its lines. */
export const linesOfChosen = (ctx) => void (ctx.local.lines?.isCut && route(ctx));

/** Draws some lines another way for now, without looking at the others. */
function redraw(ctx, now, boxes, pairs, findWays = linesBetween) {
  const found = findWays(boxes, pairs);
  for (const pair of pairs) {
    const g = [...(linesOn(now.canvas)?.children ?? [])].find((one) => keyOn(one) === pair.key);
    const line = found.get(pair.key);
    if (!g || !line) continue;
    const { way, heads } = shapesOf(pair, line);
    g.children[0].setAttribute('d', way);
    g.children[1].setAttribute('d', heads);
    g.children[2].setAttribute('d', way);
  }
  return found;
}
const keyOn = (g) => g.getAttribute('data-line');

/** While items are dragged, their lines go along. `moved` has their boxes by id, or is null when they are let go. */
export function linesAlong(ctx, moved) {
  const { local } = ctx;
  if (!moved && !local.linesMoved) return;
  local.linesMoved = moved ? local.linesMoved || true : false;
  const now = local.lines && canvasNow(ctx);
  if (!now) return;
  if (!moved) return paint(ctx, now, local.lines.pairs, local.lines.found);
  const its = local.lines.pairs.filter(({ from, to }) => moved.has(from) || moved.has(to));
  const boxes = new Map([...now.boxes, ...moved]);
  // Once that was too much for one drag it stays so, or the lines would jump from one to the other.
  const most = local.linesMoved === 'plain' ? 0 : SLICE_MS;
  const found = redraw(ctx, now, boxes, its, (...all) => linesQuickly(...all, most));
  if (its.length > 0 && [...found.values()].every(({ isShut }) => isShut)) local.linesMoved = 'plain';
}

/** The straight piece of a line that is nearest to a place. */
function pieceAt(points, [x, y]) {
  const far = points.slice(1).map((b, i) => {
    const a = points[i];
    const [nx, ny] = [0, 1].map((n) => max(min(a[n], b[n]), min(max(a[n], b[n]), [x, y][n])));
    return hypot(nx - x, ny - y);
  });
  return far.indexOf(min(...far));
}

/** Keeps where a line goes. No places give it back, so that its way is found again. */
export function keepWay(ctx, id, key, via) {
  return setOptions(ctx, id, ({ links }) => {
    const { [key]: _was, ...past } = links.past;
    return { links: { ...links, past: via.length > 0 ? { ...past, [key]: via } : past } };
  });
}

/** One step from the panel: moves the longest piece of a line that goes the other way. Null when it has none. */
export function stepped(line, via, way, by) {
  const isAcross = way === 'left' || way === 'right';
  const pieces = line.points.slice(1).map((b, i) => {
    const a = line.points[i];
    return (isAcross ? a[0] === b[0] : a[1] === b[1]) ? abs(a[0] - b[0]) + abs(a[1] - b[1]) : 0;
  });
  const nth = pieces.indexOf(max(...pieces));
  if (line.isShut || !(pieces[nth] > 0)) return null;
  const sign = way === 'left' || way === 'up' ? -1 : 1;
  const [x, y] = line.points[nth];
  return ledPast({ points: line.points, via }, nth, [x + by * sign, y + by * sign]).slice(0, MOST_PLACES);
}

/** A press on a line opens its panel, and a drag leads it another way. By touch it has to be chosen first. */
function listen(ctx, svg) {
  const { local, doc } = ctx;
  let drag = null;
  let pressed = null;
  const pairAt = (ev) => {
    const g = ev.target?.closest?.('.tk-link');
    return g ? (local.lines?.pairs.find(({ key }) => key === keyOn(g)) ?? null) : null;
  };
  const end = (isKept) => {
    const was = drag;
    drag = null;
    doc.removeEventListener?.('keydown', onKey, true);
    if (!was?.via) return;
    local.lineDragged = true;
    if (isKept) void keepWay(ctx, was.now.id, was.pair.key, was.via);
    else linesBack(ctx);
  };
  const onKey = (ev) => {
    if (ev.key !== 'Escape' || !drag) return;
    ev.preventDefault();
    ev.stopPropagation();
    end(false);
  };
  svg.addEventListener?.('pointerdown', (ev) => {
    const pair = pairAt(ev);
    local.lineDragged = false;
    pressed = pair;
    if (!pair || ev.button !== 0) return;
    ev.stopPropagation();
    const line = local.lines.found.get(pair.key);
    const canLead = ctx.userApi() && !line.isShut && (ev.pointerType !== 'touch' || local.lineOn === pair.key);
    if (!canLead) return;
    const now = canvasNow(ctx);
    const at = now.canvas.getBoundingClientRect();
    const zoom = at.width / now.canvas.offsetWidth || 1;
    const placeOf = ({ clientX, clientY }) => [(clientX - at.left) / zoom, (clientY - at.top) / zoom];
    drag = { pair, line, now, placeOf, from: [ev.clientX, ev.clientY], nth: pieceAt(line.points, placeOf(ev)) };
    svg.setPointerCapture?.(ev.pointerId);
    doc.addEventListener?.('keydown', onKey, true);
  });
  svg.addEventListener?.('pointermove', (ev) => {
    if (!drag) return;
    const { pair, line, now, nth, from, placeOf } = drag;
    if (!drag.via && hypot(ev.clientX - from[0], ev.clientY - from[1]) < SLIP) return;
    const to = placeOf(ev).map(round);
    drag.via = ledPast({ points: line.points, via: pair.via }, nth, to).slice(0, MOST_PLACES);
    redraw(ctx, now, now.boxes, [{ ...pair, via: drag.via }]);
  });
  svg.addEventListener?.('pointerup', () => end(true));
  svg.addEventListener?.('pointercancel', () => end(false));
  svg.addEventListener?.('click', (ev) => {
    // The pointer can be held by the whole drawing, and then the press is not on a line.
    const pair = pairAt(ev) ?? pressed;
    if (!pair && !local.lineDragged) return;
    ev.stopPropagation();
    if (local.lineDragged) return;
    // The drawing is as large as the canvas, so the panel goes to where the line was pressed.
    const { clientX: x, clientY: y } = ev;
    const spot = { left: x, right: x, width: 0, top: y, bottom: y, height: 0 };
    ctx.lines.open(pair.key, { getBoundingClientRect: () => spot });
  });
}

/** Draws every line where it belongs again. */
export function linesBack(ctx) {
  const now = ctx.local.lines && canvasNow(ctx);
  if (now) paint(ctx, now, ctx.local.lines.pairs, ctx.local.lines.found);
}
