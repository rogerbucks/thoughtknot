// The way that ink goes along when it moves (#3402): straight, drawn on the page, or as a line of the drawing goes. That
// last one needs no drag. What is stored is the way itself, so the line can go later.

import { MOST_PLACES } from './ink-effect.js';
import { far, longOf, sampled } from './ink-moves.js';
import { linesOn, placesOf } from './note-ink-effects.js';
import { goalOf, openMove, stepIn } from './note-ink-move-box.js';
import { lineIds } from './note-ink-parts.js';
import { barButton, mk } from './note-screen-menus.js';
import { parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-way', {
  way: 'Way',
  straight: 'Straight',
  own: 'As you drew it',
  line: 'As line {number}',
  draw: 'Draw the way',
  drawing: 'Draw it on the page',
  faces: 'Face the way',
  short: 'That was too short. Press, and drag along the way it should go.',
});

const SVG_NS = 'http://www.w3.org/2000/svg';
/** A shorter way than this was a press, in pixels. */
const LEAST = 12;
/** Its points are this far apart. */
const STEP = 12;
/** How far a Move goes when it is new. */
const SLIDE = 120;

/** A way as it is stored: from its start, in whole pixels, with no more places than it needs. */
export function wayOf(points) {
  const long = longOf(points);
  if (long < LEAST) return null;
  const count = Math.max(2, Math.min(MOST_PLACES, Math.ceil(long / STEP) + 1));
  const all = sampled(points, 0, 1, count);
  return all.map((at) => at.map((n, i) => Math.round(n - all[0][i]) + 0));
}

/** Saves the way of a Move, or makes it straight again. A new way has no slide beside it. */
const saveWay = (tl, cue, path) =>
  tl.change((data) => {
    const own = data.cues.find(({ id }) => id === cue.id);
    if (!own) return null;
    const props = parseCueProps(own.props_json);
    const { path: _path, faces, dx: _dx, dy: _dy, ...ink } = props.ink;
    const next = path ? { ...ink, path, ...(faces !== undefined && { faces }) } : { ...ink, dx: SLIDE };
    return {
      cues: { update: [{ id: own.id, expected_rev: own.rev, patch: { props_json: { ...props, ink: next } } }] },
    };
  });

/** The settings of the way. */
export function renderWay(ctx, cue, ink, save) {
  const { doc, timeline: tl, ui } = ctx;
  // A group has no lines of its own to go along.
  const all = ink.group ? [] : lineIds(ctx, cue.target_node_id);
  const own = tl.data.parts.get(ink.part)?.lines ?? [];
  const value = ink.path ? 'own' : 'straight';
  const list = mk(doc, 'select', 'tk-tl-select');
  list.dataset.k = 'tl-ink-way';
  const option = (id, text) => {
    const one = mk(doc, 'option', '', text);
    one.value = id;
    list.append(one);
  };
  option('straight', say('straight'));
  if (ink.path) option('own', say('own'));
  all.forEach((id, i) => own.includes(id) || option(id, say('line', { number: i + 1 })));
  list.value = value;
  list.onchange = () => {
    if (list.value === value) return;
    const line = linesOn(ui.stageBody, cue.target_node_id)
      .flat()
      .find((one) => one.dataset.line === list.value);
    const path = line && wayOf(placesOf(line));
    if (line && !path) ctx.setStatus(say('short'));
    else void saveWay(tl, cue, path);
  };
  const label = mk(doc, 'label', 'tk-tl-label', `${say('way')} `);
  label.append(list);
  const isOn = Boolean(tl.waying);
  const start = () => {
    tl.halt();
    tl.waying = isOn ? null : { points: [], pen: null };
    tl.redraw();
  };
  const words = { label: say('draw'), text: say(isOn ? 'drawing' : 'draw') };
  const box = [label, barButton(doc, { key: 'tl-way-draw', ...words, pressed: isOn, run: start })];
  if (ink.path) {
    const run = () => save('faces', !ink.faces);
    box.push(
      barButton(doc, {
        key: 'tl-way-faces',
        label: say('faces'),
        text: say('faces'),
        pressed: Boolean(ink.faces),
        run,
      }),
    );
  }
  return box;
}

/** Drawing a way on the page. It is one drag, and a press on anything there waits meanwhile. */
export function bindWay(ctx, tl) {
  const { doc, ui, hostEl } = ctx;
  const host = ui.stageBody;
  tl.waying = null;
  if (!host.addEventListener) return;
  let line = null;
  let ended = 0;
  /** The effect that it is for, as long as that one is open. */
  const open = () => (tl.waying && openMove(ctx, tl)) || null;
  tl.showWaying = () => {
    if (tl.waying && !open()) tl.waying = null;
    hostEl.classList?.toggle('is-tl-waying', Boolean(tl.waying));
    if (!tl.waying) line?.remove();
  };
  const take = (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  const stop = () => {
    tl.waying = null;
    line?.remove();
    line = null;
    tl.redraw();
  };
  const add = (ev) => {
    const { points } = tl.waying;
    const at = [ev.clientX, ev.clientY];
    if (points.length === 0 || far(points.at(-1), at) >= 2) points.push(at);
    const { left, top } = host.getBoundingClientRect();
    line.firstChild.setAttribute('points', points.map(([x, y]) => `${x - left},${y - top}`).join(' '));
  };
  const isMine = (ev) => Boolean(tl.waying) && tl.waying.pen === ev.pointerId;
  const on = (type, run) => host.addEventListener(type, run, true);
  on('pointerdown', (ev) => {
    if (!open() || ev.button || tl.waying.pen !== null) return;
    take(ev);
    tl.waying.pen = ev.pointerId;
    host.setPointerCapture?.(ev.pointerId);
    line = doc.createElementNS(SVG_NS, 'svg');
    line.setAttribute('class', 'tk-tl-way');
    line.appendChild(doc.createElementNS(SVG_NS, 'polyline'));
    host.append(line);
    add(ev);
  });
  on('pointermove', (ev) => {
    if (!isMine(ev)) return;
    take(ev);
    add(ev);
  });
  on('pointerup', (ev) => {
    if (!isMine(ev)) return;
    take(ev);
    const its = open();
    const { points } = tl.waying;
    ended = Date.now();
    const goal = its && goalOf(ui.stageBody, tl, its);
    const path = goal && wayOf(points.map((at) => stepIn(goal, at[0] - points[0][0], at[1] - points[0][1])));
    stop();
    if (path) void saveWay(tl, its.cue, path);
    else ctx.setStatus(say('short'));
  });
  on('pointercancel', (ev) => isMine(ev) && stop());
  // The press at the end of it is no press on what is under it.
  const isIts = (ev) => host.contains(ev.target) && (tl.waying || Date.now() - ended < 400);
  hostEl.addEventListener?.('click', (ev) => isIts(ev) && take(ev), true);
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (!tl.waying || ev.key !== 'Escape') return;
      take(ev);
      stop();
    },
    true,
  );
}
