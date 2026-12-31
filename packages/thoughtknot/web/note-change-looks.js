// A change of how a note looks, shown the way it would be noticed (#3457): what moved from where to where, the order, the
// layout by its name, a colour as a colour, and when things move on a timeline. The words beside a picture say the same.

import { layoutName } from './layout-picker.js';
import { playButton } from './note-play-change.js';
import { barButton, mk } from './note-screen-menus.js';
import { clock, nameOfEffect } from './note-timeline-fx.js';
import { region } from './region.js';
import { drawTracked } from './track-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('changedLooks', {
  after: 'After',
  andSize: '{moved}, {size}',
  auto: 'Chosen by the app',
  before: 'Before',
  bigger: 'now bigger',
  changes: 'Changes',
  down: 'moved down',
  downLeft: 'moved down and left',
  downRight: 'moved down and right',
  goneFields: 'Not shown on the items any more: {names}. The values are kept.',
  someFields: 'Only some of these still show: {names}. The values are kept.',
  gone: 'back in the list, with no place of its own',
  left: 'moved left',
  more: { one: 'And {count} more.', other: 'And {count} more.' },
  narrower: 'now narrower and taller',
  none: 'Not there',
  picture: 'Where the items stand. The list below says what moved.',
  place: '{title}: place {now} of {count}, was place {was}',
  put: 'given a place of its own',
  right: 'moved right',
  row: '{number}. {title}: {what}',
  smaller: 'now smaller',
  span: '{from} to {to}',
  timing: '{when}: {name}, {span}',
  up: 'moved up',
  upLeft: 'moved up and left',
  upRight: 'moved up and right',
  what: 'What to show',
  wider: 'now wider and lower',
});

const SVG = 'http://www.w3.org/2000/svg';
/** How big an item is drawn when nobody gave it a size. */
const [WIDE, HIGH] = [220, 120];
const PAD = 24;
const [NARROWEST, WIDEST] = [0.9, 2.4];
const VIEWS = ['changes', 'after', 'before'];

/** Which way something went: up, level or down, and in each of those left, neither or right. */
const WAYS = [
  ['upLeft', 'up', 'upRight'],
  ['left', null, 'right'],
  ['downLeft', 'down', 'downRight'],
];

const boxOf = (one) => one && { x: one.x, y: one.y, w: one.w || WIDE, h: one.h || HIGH };

/** What is drawn from edge to edge. A long, thin one gets room beside it, so the picture always fits a phone. */
function edgesOf(boxes) {
  const [l, t] = ['x', 'y'].map((key) => Math.min(...boxes.map((one) => one[key])) - PAD);
  let w = Math.max(...boxes.map((one) => one.x + one.w)) + PAD - l;
  let h = Math.max(...boxes.map((one) => one.y + one.h)) + PAD - t;
  w = Math.max(w, h * NARROWEST);
  h = Math.max(h, w / WIDEST);
  return { l, t, w, h };
}

function whatMoved({ was, now }) {
  if (!was) return say('put');
  if (!now) return say('gone');
  const [a, b] = [boxOf(was), boxOf(now)];
  const [dx, dy] = [b.x - a.x, b.y - a.y].map((n) => (Math.abs(n) < 1 ? 0 : n));
  const way = WAYS[Math.sign(dy) + 1][Math.sign(dx) + 1];
  const moved = way ? say(way) : '';
  const [wider, higher] = [Math.sign(b.w - a.w), Math.sign(b.h - a.h)];
  if (!wider && !higher) return moved;
  const size = wider * higher < 0 ? (wider > 0 ? 'wider' : 'narrower') : wider + higher > 0 ? 'bigger' : 'smaller';
  return moved ? say('andSize', { moved, size: say(size) }) : say(size);
}

/** One item on the picture. The places are of the page itself, so they are the same in every language. */
function drawBox(doc, edges, box, cls, text) {
  const el = mk(doc, 'span', `tk-look-box${cls ? ` ${cls}` : ''}`, text);
  const set = (name, part, whole) => el.style.setProperty(name, `${((part / whole) * 100).toFixed(2)}%`);
  set('--at-x', box.x - edges.l, edges.w);
  set('--at-y', box.y - edges.t, edges.h);
  set('--w', box.w, edges.w);
  set('--h', box.h, edges.h);
  return el;
}

function drawLine(doc, edges, from, to) {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tk-look-line');
  svg.setAttribute('viewBox', `0 0 ${edges.w} ${edges.h}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  const line = doc.createElementNS(SVG, 'line');
  const middle = ({ x, y, w, h }) => [x + w / 2 - edges.l, y + h / 2 - edges.t];
  const [[x1, y1], [x2, y2]] = [middle(from), middle(to)];
  for (const [name, value] of Object.entries({ x1, y1, x2, y2 })) line.setAttribute(name, String(value));
  svg.append(line);
  return svg;
}

/** The items as they stand, with a number on each that moved. The chosen one shows where it was, with a line. */
function drawStage(doc, stage, { look, view, chosen, edges }) {
  stage.textContent = '';
  for (const one of look.still) stage.append(drawBox(doc, edges, boxOf(one), '', one.title));
  const which = view === 'before' ? 'was' : 'now';
  const pick = view === 'changes' ? look.moves[chosen] : null;
  const [from, to] = [boxOf(pick?.was), boxOf(pick?.now)];
  for (const one of look.others ?? []) {
    if (one[which]) stage.append(drawBox(doc, edges, boxOf(one[which]), 'is-moved', one.title));
  }
  look.moves.forEach((one, i) => {
    const box = boxOf(one[which]);
    if (!box) return;
    const el = drawBox(doc, edges, box, `is-moved${one === pick ? ' is-chosen' : ''}`);
    el.append(mk(doc, 'span', 'tk-look-number', region().number(i + 1)), mk(doc, 'span', '', one.title));
    stage.append(el);
  });
  if (!from) return;
  stage.append(drawBox(doc, edges, from, 'is-old'));
  if (to) stage.append(drawLine(doc, edges, from, to));
}

function drawPlaces(doc, look) {
  const moved = [...look.moves, ...(look.others ?? [])];
  const boxes = [...look.still, ...moved.flatMap((one) => [one.was, one.now])].filter(Boolean).map(boxOf);
  const edges = edgesOf(boxes);
  const state = { look, edges, view: 'changes', chosen: 0 };
  const stage = mk(doc, 'div', 'tk-look-stage');
  stage.dir = 'ltr';
  stage.setAttribute('role', 'img');
  stage.setAttribute('aria-label', say('picture'));
  stage.style.setProperty('--shape', `${Math.round(edges.w)} / ${Math.round(edges.h)}`);
  const choose = mk(doc, 'div', 'tk-look-views');
  choose.setAttribute('role', 'group');
  choose.setAttribute('aria-label', say('what'));
  const views = VIEWS.map((view) => {
    const run = () => show({ view });
    return barButton(doc, { key: `look-${view}`, label: say(view), text: say(view), run, pressed: view === 'changes' });
  });
  choose.append(...views);
  const rows = look.moves.map((one, i) => {
    const text = say('row', { number: region().number(i + 1), title: one.title, what: whatMoved(one) });
    const run = () => show({ view: 'changes', chosen: i });
    return barButton(doc, { key: `look-move-${i}`, label: text, text, run, pressed: i === 0 });
  });
  function show(more) {
    Object.assign(state, more);
    views.forEach((b, i) => b.setAttribute('aria-pressed', String(VIEWS[i] === state.view)));
    rows.forEach((b, i) => b.setAttribute('aria-pressed', String(state.view === 'changes' && i === state.chosen)));
    drawStage(doc, stage, state);
  }
  show({});
  const list = mk(doc, 'div', 'tk-look-moves');
  list.append(...rows);
  return [choose, stage, list];
}

const drawOrder = (doc, { moves, count }) => {
  const number = (n) => region().number(n);
  return moves.map(({ title, was, now }) =>
    mk(doc, 'p', 'tk-look-said', say('place', { title, was: number(was), now: number(now), count: number(count) })),
  );
};

/** When an effect runs, before and after, on one scale. */
function drawTiming(doc, { items }, _words, ctx) {
  const longest = Math.max(1, ...items.flatMap((one) => [one.was?.end ?? 0, one.now?.end ?? 0]));
  return items.map((item, i) => {
    const { title, was, now } = item;
    const box = mk(doc, 'div', 'tk-look-timing');
    if (title) box.append(mk(doc, 'p', 'tk-bin-title', title));
    for (const [when, one, cls] of [
      [say('before'), was, 'is-old'],
      [say('after'), now, ''],
    ]) {
      const name = one ? nameOfEffect({ name: one.name, cues: [{ props: one.props }] }) : null;
      const span = one ? say('span', { from: clock(one.at), to: clock(one.end) }) : '';
      const line = mk(doc, 'p', 'tk-bin-hint', one ? say('timing', { when, name, span }) : `${when}: ${say('none')}`);
      const bar = mk(doc, 'div', `tk-look-bar${cls ? ` ${cls}` : ''}`);
      bar.setAttribute('aria-hidden', 'true');
      if (one) {
        const run = mk(doc, 'span', '');
        run.style.setProperty('--from', `${((one.at / longest) * 100).toFixed(2)}%`);
        run.style.setProperty('--long', `${(((one.end - one.at) / longest) * 100).toFixed(2)}%`);
        bar.append(run);
      }
      box.append(line, bar);
    }
    box.append(...playButton(ctx, item, i));
    return box;
  });
}

/** The colours themselves, as in the panel where they are chosen, then their names. */
function drawColour(doc, { was, now }, words) {
  const line = mk(doc, 'p', 'tk-look-said tk-look-colours');
  for (const colour of [was, now].filter(Boolean)) {
    const dot = mk(doc, 'span', 'tk-look-dot');
    dot.dataset.color = colour;
    dot.setAttribute('aria-hidden', 'true');
    line.append(dot);
  }
  return [line, drawTracked(doc, words.was, words.now)];
}

/** The fields that don't show any more. A picture of amounts or days still shows the ones it goes by. */
function drawGone(doc, { gone, isSome }) {
  if (!gone?.length) return [];
  const names = region().list(gone);
  return [mk(doc, 'p', 'tk-look-said', isSome ? say('someFields', { names }) : say('goneFields', { names }))];
}

const KINDS = {
  layout: (doc, look) => {
    const [a, b] = [look.was, look.now].map((one) => (one ? layoutName(one) : say('auto')));
    return [drawTracked(doc, a, b), ...drawGone(doc, look)];
  },
  columns: (doc, look, { was, now }) => [drawTracked(doc, was, now), ...drawGone(doc, look)],
  places: drawPlaces,
  order: drawOrder,
  timing: drawTiming,
  colour: drawColour,
};

/** Whether this part of a change says anything beyond that the look changed. */
export const saysLook = ({ look, was, now }) => Boolean(was || now || Object.hasOwn(KINDS, look?.kind ?? ''));

/** One part of a change that is about the look. */
export function drawLook(ctx, { look, was, now }) {
  const { doc } = ctx;
  if (Object.hasOwn(KINDS, look?.kind ?? '')) {
    const more = look.more > 0 ? [mk(doc, 'p', 'tk-nm-note', say('more', { count: look.more }))] : [];
    return [...KINDS[look.kind](doc, look, { was, now }, ctx), ...more];
  }
  return [drawTracked(doc, was, now)];
}
