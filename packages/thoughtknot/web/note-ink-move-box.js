// The box on the page that shows where a Move takes ink to (#3402). It is there while that effect is open in the timeline:
// drag it to slide, its corner to size and its top to turn. It has keys too, and the panel has the same as lists.

import { whereIs } from './drawn-lines.js';
import { groupBox } from './group-boxes.js';
import { MOVE_LIMITS, readInkEffect } from './ink-effect.js';
import { alongWay, far, moveAt, moved, planMoves } from './ink-moves.js';
import { areLettersOff } from './letter-keys.js';
import { placesOf, unitOf } from './note-ink-effects.js';
import { mk } from './note-screen-menus.js';
import { targetOf } from './note-timeline-data.js';
import { clock } from './note-timeline-fx.js';
import { turnHandle } from './note-turn.js';
import { parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

const say = wordsFor('ink-move-box', {
  about:
    'Where the ink goes to. Arrow keys move it, plus and minus make it bigger or smaller, comma and full stop turn it.',
  size: 'Drag to make it bigger or smaller',
  saved: 'It goes there by {time}.',
});

const SVG_NS = 'http://www.w3.org/2000/svg';
const { PI, atan2, max, min, round } = Math;
/** How far the box is outside the ink, and the least it measures, in pixels. */
const AROUND = 8;
const WAY_STEPS = 40;
const LEAST = 28;
const NUDGE = 6;
const TURN = 5;
const REST_MS = 700;
const SLIP = 4;

const within = (key, n) => min(MOVE_LIMITS[key][1], max(MOVE_LIMITS[key][0], n));
const fit = ({ dx, dy, size, turn }) => ({
  dx: round(within('dx', dx)),
  dy: round(within('dy', dy)),
  size: Number(within('size', size).toFixed(2)),
  turn: Number(within('turn', turn).toFixed(1)),
});
const degrees = ([ax, ay], [bx, by]) => (atan2(by - ay, bx - ax) * 180) / PI;

/** The Move that is open in the timeline, when it goes somewhere. */
export function openMove(ctx, tl) {
  if (!ctx.local.timelineOpen || !tl.data || tl.data.days || tl.isAside || tl.isRunning() || ctx.show?.isOn())
    return null;
  if (tl.picked?.kind !== 'cue' || ctx.local.ink.full || ctx.local.ink.isRubbing) return null;
  const cue = tl.data.cues.find(({ id }) => id === tl.picked.id);
  if (!cue || targetOf(cue) !== tl.chosenItem()?.id) return null;
  const ink = cue && readInkEffect(parseCueProps(cue.props_json).ink);
  return ink?.kind === 'move' && !ink.wave ? { cue, ink } : null;
}

/** Just before the end of its first run, where it is at its goal, also when it goes back. */
const atGoal = (cue) => cue.at_ms + cue.duration_ms * 0.9999;

/** The moves of a group that has no ink in it, as one thing in the pixels of the note. */
function planOfItems(root, tl, group) {
  const its = groupBox(root, tl.data.groups.get(group) ?? { of: [] }, placesOf);
  if (!its) return null;
  const about = new Map([[group, its.box]]);
  const effects = (tl.moving?.cues ?? tl.data.cues)
    .map((cue) => ({ cue, ink: readInkEffect(parseCueProps(cue.props_json).ink) }))
    .filter(({ ink }) => ink?.group === group)
    .map(({ cue, ink }) => ({ ...ink, id: cue.id, order: 'once', at: cue.at_ms, length: cue.duration_ms, strokes: [group], about })); // prettier-ignore
  const { left, top, width } = root.getBoundingClientRect();
  const by = width / (root.offsetWidth || width) || 1;
  const to = ([x, y]) => [left + x * by, top + y * by];
  return { moves: planMoves(effects, new Map([[group, 1]]), new Map()), to, isCalm: tl.isCalm() };
}

/** Where the ink of a Move is on the screen at its goal: the corners, the middle, and where the middle was at first. */
export function goalOf(root, tl, { cue, ink }) {
  const isIn = (all) => all?.moves.some(({ effects }) => effects.some(({ effect }) => effect.id === cue.id));
  const { keys } = tl.ink;
  const items = ink.group && !isIn(tl.ink.plan) ? planOfItems(root, tl, ink.group) : null;
  const plan = items ?? tl.ink.plan;
  const nth = plan?.moves.findIndex(({ effects }) => effects.some(({ effect }) => effect.id === cue.id)) ?? -1;
  if (nth < 0) return null;
  const { ids, box, middle } = plan.moves[nth];
  const [id] = ids;
  const line = items ? null : [...keys.keys()].find((one) => keys.get(one) === id);
  const svg = line?.closest('svg');
  if (!items && (!svg || line.isConnected === false)) return null;
  const { to } = items ?? whereIs(svg);
  const [w, h] = (line && unitOf(line)) ?? [1, 1];
  const at = (parts) => {
    const put = moveAt(parts, id, atGoal(cue), plan.isCalm) ?? [1, 0, 0, 1, 0, 0];
    return (place) => {
      const [x, y] = moved(put, place);
      return to([x / w, y / h]);
    };
  };
  // What is larger moves this part as well, and its own slide is inside that.
  const [outer, all] = [at(plan.moves.slice(0, nth)), at(plan.moves.slice(0, nth + 1))];
  const [left, top, right, bottom] = box;
  const corners = [[left, top], [right, top], [right, bottom], [left, bottom]].map(all); // prettier-ignore
  const from = outer(middle);
  const [x, y] = [
    [middle[0] + 1, middle[1]],
    [middle[0], middle[1] + 1],
  ].map((one) => outer(one).map((n, i) => n - from[i]));
  // The way it goes there. Any other move of the part shows only in where it ends.
  const { path = null, dx, dy } = tl.moving ? { ...ink, ...tl.moving.next } : ink;
  const steps = path ? WAY_STEPS : 1;
  const way = Array.from({ length: steps + 1 }, (_, i) => {
    const by = i / steps;
    const on = path ? alongWay(path, by) : { dx: 0, dy: 0 };
    return outer([middle[0] + on.dx + dx * by, middle[1] + on.dy + dy * by]);
  });
  return { corners, middle: all(middle), from, x, y, way };
}

/** A step on the screen as a step of the ink. */
export function stepIn({ x, y }, dx, dy) {
  const all = x[0] * y[1] - x[1] * y[0] || 1;
  return [(dx * y[1] - dy * y[0]) / all, (dy * x[0] - dx * x[1]) / all];
}

/** What a drag from one place to another makes of a Move. */
export function draggedTo({ part, ink, goal, start, was = 0 }, at, isFree = false) {
  if (part === 'size') return { ...ink, size: (ink.size * far(goal.middle, at)) / max(1, far(goal.middle, start)) };
  if (part === 'turn') {
    const by = degrees(goal.middle, at) - degrees(goal.middle, start);
    // The short way round from where it was, so that it can go round more than once.
    const now = was + ((((by - was) % 360) + 540) % 360) - 180;
    const turn = ink.turn + now;
    return { ...ink, turn: isFree ? turn : round(turn / TURN) * TURN, turned: now };
  }
  const [dx, dy] = stepIn(goal, at[0] - start[0], at[1] - start[1]);
  return { ...ink, dx: ink.dx + dx, dy: ink.dy + dy };
}

function keyTo(ink, goal, ev, hasLetters) {
  const step = ev.shiftKey ? NUDGE * 4 : NUDGE;
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
  if (way) {
    const [dx, dy] = stepIn(goal, way[0] * step, way[1] * step);
    return { ...ink, dx: ink.dx + dx, dy: ink.dy + dy };
  }
  const by = { '+': 1.1, '=': 1.1, '-': 1 / 1.1 }[ev.key];
  if (by) return { ...ink, size: ink.size * by };
  const turn = hasLetters && { ',': -TURN, '.': TURN }[ev.key];
  return turn ? { ...ink, turn: ink.turn + turn } : null;
}

export function bindMoveBox(ctx, tl) {
  const { doc, ui, hostEl } = ctx;
  tl.moving = null;
  tl.placeBox = () => {};
  tl.showWaying ??= () => {};
  if (!ui.stageBody.addEventListener) return;
  const box = mk(doc, 'div', 'tk-ink-box tk-tl-goal');
  Object.assign(box, { hidden: true, tabIndex: 0 });
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', say('about'));
  const corner = mk(doc, 'span', 'tk-ink-corner');
  corner.title = say('size');
  const handle = turnHandle(doc);
  box.append(corner, handle);
  const way = doc.createElementNS(SVG_NS, 'svg');
  way.setAttribute('class', 'tk-tl-way');
  way.setAttribute('aria-hidden', 'true');
  const dashes = doc.createElementNS(SVG_NS, 'polyline');
  way.appendChild(dashes);
  ui.stageBody.append(way, box);
  let drag = null;
  let resting = null;

  tl.placeBox = () => {
    tl.showWaying();
    const open = openMove(ctx, tl);
    const goal = open && goalOf(ui.stageBody, tl, open);
    box.hidden = !goal;
    hostEl.classList?.toggle('has-tl-goal', Boolean(goal));
    if (!goal) return void dashes.setAttribute('points', '');
    const { corners, middle } = goal;
    const at = ui.stageBody.getBoundingClientRect();
    const px = (n) => `${n.toFixed(1)}px`;
    const [w, h] = [corners[1], corners[3]].map((one) => max(LEAST, far(corners[0], one) + AROUND * 2));
    const [x, y] = [middle[0] - at.left, middle[1] - at.top];
    // A flat drawing has no top edge to go by, but its side has a direction too.
    const isFlat = far(corners[0], corners[1]) < 0.5;
    const turn = isFlat ? degrees(corners[0], corners[3]) - 90 : degrees(corners[0], corners[1]);
    Object.assign(box.style, { left: px(x - w / 2), top: px(y - h / 2), width: px(w), height: px(h) });
    box.style.rotate = `${turn.toFixed(1)}deg`;
    handle.style.setProperty?.('--tk-turned', `${(-turn).toFixed(1)}deg`);
    dashes.setAttribute(
      'points',
      goal.way.map((one) => one.map((n, k) => (n - [at.left, at.top][k]).toFixed(1)).join(',')).join(' '),
    );
  };

  /** Shows the ink where it would go, before that is saved. */
  const show = (cue, ink) => {
    const next = fit(ink);
    const change = (one) => {
      const props = parseCueProps(one.props_json);
      return { ...one, props_json: { ...props, ink: { ...props.ink, ...next } } };
    };
    tl.moving = {
      id: cue.id,
      end: cue.at_ms + cue.duration_ms,
      next,
      cues: tl.player.cues.map((one) => (one.id === cue.id ? change(one) : one)),
    };
    tl.jump(atGoal(cue));
    tl.paint();
  };
  const save = async () => {
    clearTimeout(resting);
    resting = null;
    const { moving } = tl;
    if (!moving) return;
    await tl.change(
      (data) => {
        const own = data.cues.find(({ id }) => id === moving.id);
        if (!own) return null;
        const props = parseCueProps(own.props_json);
        const props_json = { ...props, ink: { ...props.ink, ...moving.next } };
        return { cues: { update: [{ id: own.id, expected_rev: own.rev, patch: { props_json } }] } };
      },
      say('saved', { time: clock(moving.end) }),
    );
    // Another drag can have begun while this one was saved.
    if (tl.moving === moving) tl.moving = null;
    tl.paint();
  };
  const letGo = () => {
    drag = null;
    delete handle.dataset.now;
  };
  const isIn = (ev) => box.contains(ev.target);

  box.addEventListener('pointerdown', (ev) => {
    if (ev.button || drag) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (resting) return void save();
    const open = openMove(ctx, tl);
    const goal = open && !tl.moving && goalOf(ui.stageBody, tl, open);
    if (!goal) return;
    box.focus({ preventScroll: true });
    const part = corner.contains(ev.target) ? 'size' : handle.contains(ev.target) ? 'turn' : 'slide';
    drag = { ...open, goal, part, pen: ev.pointerId, start: [ev.clientX, ev.clientY] };
    box.setPointerCapture?.(ev.pointerId);
  });
  box.addEventListener('pointermove', (ev) => {
    if (!drag || drag.pen !== ev.pointerId) return;
    // The page can scroll meanwhile, because the box makes it wider or higher.
    const now = goalOf(ui.stageBody, tl, drag)?.from ?? drag.goal.from;
    const at = [ev.clientX, ev.clientY].map((n, i) => n - now[i] + drag.goal.from[i]);
    if (!tl.moving && far(drag.start, at) < SLIP) return;
    const ink = draggedTo(drag, at, ev.shiftKey);
    drag.was = ink.turned;
    show(drag.cue, ink);
    if (drag.part === 'turn') handle.dataset.now = `${round(tl.moving.next.turn)}°`;
  });
  box.addEventListener('pointerup', (ev) => {
    if (!drag || drag.pen !== ev.pointerId) return;
    letGo();
    void save();
  });
  box.addEventListener('pointercancel', (ev) => {
    if (!drag || drag.pen !== ev.pointerId) return;
    letGo();
    tl.moving = null;
    tl.paint();
  });
  box.addEventListener('keydown', (ev) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey || drag) return;
    const open = openMove(ctx, tl);
    const goal = open && goalOf(ui.stageBody, tl, open);
    const ink = goal && keyTo({ ...open.ink, ...tl.moving?.next }, goal, ev, !areLettersOff(doc));
    if (!ink) return;
    ev.preventDefault();
    ev.stopPropagation();
    // The last one is still being saved.
    if (tl.moving && !resting) return;
    show(open.cue, ink);
    clearTimeout(resting);
    resting = setTimeout(() => void save(), REST_MS);
  });
  box.addEventListener('focusout', () => resting && void save());
  // A press on it is not a press on what is under it.
  for (const type of ['click', 'dblclick'])
    hostEl.addEventListener?.(type, (ev) => isIn(ev) && ev.stopPropagation(), true);
}
