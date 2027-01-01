// Time on the rows of a timeline (#3345): where a time stands, and dragging it or moving it with the arrow keys.

import { effectsIn, endOf, lengthOf } from './note-timeline-data.js';

const LEAST = 10_000;
export const STEPS = [500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000];
const FINE = 50;
/** How far a press moves before it is a drag, in pixels. */
const SLIP = 4;
export const LANE = 34;

/** How much time the ruler shows: ten seconds or more, with room after the last effect. */
export function spanOf(data) {
  if (data.days) return Math.max(1, lengthOf(data));
  const long = Math.max(LEAST, lengthOf(data) * 1.15);
  const step = STEPS.find((s) => long / s <= 12) ?? STEPS.at(-1);
  return Math.ceil(long / step) * step;
}

export const percent = (ms, span) => `${Number(((ms / span) * 100).toFixed(3))}%`;

/** Every time that a drag holds on to: moments, and where effects start and end. */
const stopsOf = ({ cues, moments, sounds = [], clips = [] }) => [
  ...moments.map((m) => m.at),
  ...cues.flatMap((c) => [c.at_ms, endOf(c)]),
  ...sounds.map((one) => one.at),
  ...clips.filter((one) => one.how !== 'press').flatMap((one) => [one.at, one.at + one.long]),
];

/** The nearest of those times when it is close, and otherwise the time to a twentieth of a second. */
export function snapTime(data, ms, span, without = []) {
  // Where each day begins.
  if (data.days) return Math.floor(ms / data.days.perDay) * data.days.perDay;
  const all = stopsOf(data).filter((at) => !without.includes(at));
  const near = all.reduce((best, at) => (Math.abs(at - ms) < Math.abs(best - ms) ? at : best), Infinity);
  return Math.abs(near - ms) < span / 110 ? near : Math.round(ms / FINE) * FINE;
}

/** Escape gives up what is being dragged. Nothing else may act on it then, such as closing the screen. */
export function bindLetGo({ doc }, tl) {
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (!tl.letGo || ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      tl.letGo();
    },
    true,
  );
}

/**
 * Follows a pointer from its press. `move` gets how far it went, and `end` whether it was a drag, and whether it was
 * given up. After Escape the pointer is still down, so it is followed until it is let go, but moves nothing any more.
 */
export function follow(tl, el, ev, { move, end }) {
  let isDrag = false;
  let isOff = false;
  const was = tl.now();
  tl.isHeld = true;
  tl.halt();
  tl.letGo = () => {
    if (isOff) return;
    isOff = true;
    // As after a drag, so that the press that is still to come does nothing.
    end(true, true);
    tl.jump(was);
  };
  el.setPointerCapture?.(ev.pointerId);
  const onMove = (e) => {
    if (isOff || e.pointerId !== ev.pointerId) return;
    if (!isDrag && Math.abs(e.clientX - ev.clientX) < SLIP) return;
    isDrag = true;
    move(e.clientX - ev.clientX, e);
  };
  const stop = (e) => {
    if (e.pointerId !== ev.pointerId) return;
    for (const [type, fn] of heard) el.removeEventListener(type, fn);
    Object.assign(tl, { isHeld: false, letGo: null });
    if (!isOff) end(isDrag, e.type === 'pointercancel');
    // Not at once, because a press that was no drag is still to come, on the element as it is now.
    setTimeout(() => tl.redraw(), 0);
  };
  const heard = [
    ['pointermove', onMove],
    ['pointerup', stop],
    ['pointercancel', stop],
  ];
  for (const [type, fn] of heard) el.addEventListener(type, fn);
}

/** Where the time runs, for turning pixels into time. */
const widthOf = (tl) => tl.ruler.getBoundingClientRect().width || 1;

export const clamp = (n, { least, most }) => Math.min(most, Math.max(least, n));

/** How far a row can go: not before the start, and not past the other rows of its effect. */
export function roomFor(effect, cue) {
  // Effects on ink can go at the same time.
  if (cue.props.ink) return { least: -cue.at_ms, most: Infinity };
  const i = effect.cues.findIndex((c) => c.id === cue.id);
  const [before, after] = [effect.cues[i - 1], effect.cues[i + 1]];
  return { least: (before ? before.at_ms : 0) - cue.at_ms, most: after ? after.at_ms - cue.at_ms : Infinity };
}

/** Moves a moment. A key that is held down asks many times, so each one starts from where the last one ended. */
export const moveMoment = (tl, id, by) =>
  tl.change((now) => {
    const found = now?.moments.find((m) => m.id === id);
    const at = Math.max(0, Math.round((found?.at ?? 0) + by));
    if (!found || found.at === at) return null;
    return { set: { moments: now.moments.map((m) => (m.id === id ? { ...m, at } : m)) } };
  });

/** Moves a whole effect, or one row of it, as far as there is room by then. Nothing happens when it is gone. */
export const moveCues = (tl, ids, by) =>
  tl.change((now) => {
    const effect = effectsIn(now?.cues ?? []).find((e) => e.cues.some((c) => c.id === ids[0]));
    const found = effect?.cues.filter((c) => ids.includes(c.id)) ?? [];
    if (found.length < ids.length) return null;
    const isWhole = found.length === effect.cues.length;
    const far = clamp(by, isWhole ? { least: -effect.at, most: Infinity } : roomFor(effect, found[0]));
    if (far === 0) return null;
    const update = found.map((c) => ({ id: c.id, expected_rev: c.rev, patch: { at_ms: c.at_ms + far } }));
    return { cues: { update } };
  });

/**
 * Lets something on the rows be dragged and moved with the arrow keys. `at` is the time it stands for, `room` how far it
 * can go, and `save` moves it for good.
 */
export function movable(ctx, tl, el, { at, room, save, press, moves = [el] }) {
  const span = spanOf(tl.data);
  el.onpointerdown = (ev) => {
    if (ev.button) return;
    ev.stopPropagation();
    let by = 0;
    const { data } = tl;
    follow(tl, el, ev, {
      move: (dx) => {
        el.classList.add('is-moving');
        const to = snapTime(data, at + (dx / widthOf(tl)) * span, span, [at]);
        by = Math.round(clamp(to - at, room));
        for (const one of moves) one.style.translate = `${(by / span) * widthOf(tl)}px`;
        tl.jump(at + by);
      },
      end: (isDrag, isOff) => {
        el.classList.remove('is-moving');
        el.wasDragged = isDrag;
        if (isDrag && by !== 0 && !isOff) return void save(by);
        for (const one of moves) one.style.translate = '';
      },
    });
  };
  el.onclick = (ev) => {
    ev?.stopPropagation?.();
    const { wasDragged } = el;
    el.wasDragged = false;
    if (!wasDragged) press();
  };
  el.onkeydown = (ev) => {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[ev.key];
    if (!way || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    ev.stopPropagation();
    const by = clamp(way * (ev.shiftKey ? 1000 : 100), room);
    if (by !== 0) void save(by);
  };
}
