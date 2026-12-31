// The ruler of a timeline with its moments and playhead, and in Details a row for each item with its effects as bars and
// dots (#3345). Everything that can be dragged can also be moved with the arrow keys, and has buttons in the strip above.

import { mk } from './note-screen-menus.js';
import { effectsIn, endOf, lengthOf } from './note-timeline-data.js';
import { clock, describeLook, nameOfEffect } from './note-timeline-fx.js';
import { choose, titleOf } from './note-timeline-ink.js';
import { heardFor } from './note-timeline-sound.js';
import { setSound } from './note-timeline-sounds.js';

const LEAST = 10_000;
const STEPS = [500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000];
const FINE = 50;
/** How far a press moves before it is a drag, in pixels. */
const SLIP = 4;
const LANE = 34;

/** How much time the ruler shows: ten seconds or more, with room after the last effect. */
export function spanOf(data) {
  const long = Math.max(LEAST, lengthOf(data) * 1.15);
  const step = STEPS.find((s) => long / s <= 12) ?? STEPS.at(-1);
  return Math.ceil(long / step) * step;
}

const percent = (ms, span) => `${Number(((ms / span) * 100).toFixed(3))}%`;

/** Every time that a drag holds on to: moments, and where effects start and end. */
const stopsOf = ({ cues, moments, sounds = [] }) => [
  ...moments.map((m) => m.at),
  ...cues.flatMap((c) => [c.at_ms, endOf(c)]),
  ...sounds.map((one) => one.at),
];

/** The nearest of those times when it is close, and otherwise the time to a twentieth of a second. */
export function snapTime(data, ms, span, without = []) {
  const all = stopsOf(data).filter((at) => !without.includes(at));
  const near = all.reduce((best, at) => (Math.abs(at - ms) < Math.abs(best - ms) ? at : best), Infinity);
  return Math.abs(near - ms) < span / 110 ? near : Math.round(ms / FINE) * FINE;
}

/** Follows a pointer from its press. `move` gets how far it went, and `end` whether it was a drag. */
function follow(tl, el, ev, { move, end }) {
  let isDrag = false;
  tl.isHeld = true;
  tl.halt();
  el.setPointerCapture?.(ev.pointerId);
  const onMove = (e) => {
    if (e.pointerId !== ev.pointerId) return;
    if (!isDrag && Math.abs(e.clientX - ev.clientX) < SLIP) return;
    isDrag = true;
    move(e.clientX - ev.clientX, e);
  };
  const stop = (e) => {
    if (e.pointerId !== ev.pointerId) return;
    for (const [type, fn] of heard) el.removeEventListener(type, fn);
    tl.isHeld = false;
    end(isDrag, e.type === 'pointercancel');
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

const clamp = (n, { least, most }) => Math.min(most, Math.max(least, n));

/** How far a row can go: not before the start, and not past the other rows of its effect. */
export function roomFor(effect, cue) {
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
function movable(ctx, tl, el, { at, room, save, press, moves = [el] }) {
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

function renderMoment(ctx, tl, moment, span) {
  const { doc } = ctx;
  const b = mk(doc, 'button', 'tk-tl-moment', moment.name);
  b.type = 'button';
  b.dataset.k = `tl-m-${moment.id}`;
  b.dataset.at = String(moment.at);
  b.title = `${moment.name}, ${clock(moment.at)}. Drag to move it`;
  b.setAttribute('aria-label', `Moment ${moment.name}, at ${clock(moment.at)}`);
  b.setAttribute('aria-pressed', String(tl.picked?.id === moment.id));
  b.style.left = percent(moment.at, span);
  movable(ctx, tl, b, {
    at: moment.at,
    room: { least: -moment.at, most: Infinity },
    save: (by) => moveMoment(tl, moment.id, by),
    press: () => {
      tl.jump(moment.at, { see: moment });
      tl.pick({ kind: 'moment', id: moment.id });
    },
  });
  return b;
}

function bindRuler(tl, ruler, span) {
  const at = (ev) => {
    const box = ruler.getBoundingClientRect();
    return Math.min(span, Math.max(0, ((ev.clientX - box.left) / (box.width || 1)) * span));
  };
  const go = (ev) => tl.jump(snapTime(tl.data, at(ev), span));
  ruler.onpointerdown = (ev) => {
    if (ev.button) return;
    ev.preventDefault?.();
    ruler.focus({ preventScroll: true });
    follow(tl, ruler, ev, { move: (_dx, e) => go(e), end() {} });
    go(ev);
  };
  ruler.onkeydown = (ev) => {
    const far = ev.shiftKey ? 1000 : 100;
    const to = {
      ArrowLeft: tl.now() - far,
      ArrowRight: tl.now() + far,
      ArrowDown: tl.now() - far,
      ArrowUp: tl.now() + far,
      Home: 0,
      End: lengthOf(tl.data),
    }[ev.key];
    if (to === undefined || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    ev.preventDefault();
    tl.jump(to);
    tl.redraw();
  };
}

function renderRuler(ctx, tl, span) {
  const { doc } = ctx;
  const row = mk(doc, 'div', 'tk-tl-row-top');
  const ruler = mk(doc, 'div', 'tk-tl-ruler');
  ruler.dataset.k = 'tl-ruler';
  ruler.tabIndex = 0;
  for (const [name, value] of [
    ['role', 'slider'],
    ['aria-label', 'Playhead'],
    ['aria-valuemin', 0],
    ['aria-valuemax', span / 1000],
  ])
    ruler.setAttribute(name, String(value));
  const step = STEPS.find((s) => span / s <= 12) ?? STEPS.at(-1);
  for (let at = 0; at <= span; at += step) {
    const tick = mk(doc, 'span', 'tk-tl-tick', clock(at));
    tick.style.left = percent(at, span);
    ruler.append(tick);
  }
  bindRuler(tl, ruler, span);
  // Over the ruler and not in it: what is in a slider is only decoration to a screen reader.
  const moments = mk(doc, 'div', 'tk-tl-moments');
  moments.setAttribute('role', 'group');
  moments.setAttribute('aria-label', 'Moments');
  for (const moment of tl.data.moments) moments.append(renderMoment(ctx, tl, moment, span));
  Object.assign(tl, { ruler, moments });
  const both = mk(doc, 'div', 'tk-tl-over');
  both.append(ruler, moments);
  row.append(mk(doc, 'span', 'tk-tl-name'), both);
  return row;
}

/** Puts effects that overlap one under the other. */
export function lanesOf(effects) {
  const ends = [];
  return effects.map((effect) => {
    const free = ends.findIndex((end) => end <= effect.at);
    const lane = free < 0 ? ends.length : free;
    ends[lane] = Math.max(effect.end, effect.at + 1);
    return lane;
  });
}

function renderBar(ctx, tl, effect, { lane, span, title }) {
  const { doc } = ctx;
  const bar = mk(doc, 'button', 'tk-tl-effect');
  bar.type = 'button';
  bar.dataset.k = `tl-e-${effect.id}`;
  bar.dataset.effect = effect.name;
  const name = nameOfEffect(effect);
  bar.append(mk(doc, 'span', '', name));
  bar.setAttribute('aria-label', `${title}: ${name}, ${clock(effect.at)} to ${clock(effect.end)}`);
  bar.setAttribute('aria-pressed', String(effect.cues.some((c) => c.id === tl.picked?.id)));
  bar.title = `${name}. Drag to move it`;
  Object.assign(bar.style, { left: percent(effect.at, span), width: percent(effect.end - effect.at, span) });
  bar.style.top = `${lane * LANE + 3}px`;
  const dots = effect.cues.map((cue) => renderDot(ctx, tl, { effect, cue, lane, span, title }));
  movable(ctx, tl, bar, {
    at: effect.at,
    moves: [bar, ...dots],
    room: { least: -effect.at, most: Infinity },
    save: (by) =>
      moveCues(
        tl,
        effect.cues.map((c) => c.id),
        by,
      ),
    press: () => pickCue(ctx, tl, effect, effect.cues.at(-1)),
  });
  return [bar, ...dots];
}

/** Chooses a change of look, its item or drawing, and the time when it is complete. */
export async function pickCue(ctx, tl, effect, cue) {
  const { selectedNodeId, ink } = ctx.local;
  // The change is chosen after that, because choosing another drawing lets go of it.
  if (![selectedNodeId, ink.picked].includes(effect.target)) await choose(ctx, effect.target);
  tl.jump(endOf(cue));
  tl.pick({ kind: 'cue', id: cue.id });
}

function renderDot(ctx, tl, { effect, cue, lane, span, title }) {
  const { doc } = ctx;
  const dot = mk(doc, 'button', 'tk-tl-dot');
  dot.type = 'button';
  dot.dataset.k = `tl-c-${cue.id}`;
  const words = `${title} at ${clock(endOf(cue))}: ${describeLook(cue.props)}`;
  dot.setAttribute('aria-label', words);
  dot.setAttribute('aria-pressed', String(tl.picked?.id === cue.id));
  dot.title = `${words}. Drag to move it`;
  dot.style.left = percent(endOf(cue), span);
  dot.style.top = `${lane * LANE + LANE / 2}px`;
  movable(ctx, tl, dot, {
    at: endOf(cue),
    room: roomFor(effect, cue),
    save: (by) => moveCues(tl, [cue.id], by),
    press: () => pickCue(ctx, tl, effect, cue),
  });
  return dot;
}

/** The items in the order they are on the page, and then the ones that are not on it. */
function targetsOf(ctx, effects) {
  const all = [...(ctx.ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].map((el) => el.dataset.nodeId);
  const place = (id) => (all.includes(id) ? all.indexOf(id) : Infinity);
  return [...new Set(effects.map((e) => e.target))].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}

function renderItem(ctx, tl, { id, effects, span }) {
  const { doc, local } = ctx;
  const title = titleOf(ctx, id);
  const row = mk(doc, 'div', `tk-tl-item${[local.selectedNodeId, local.ink.picked].includes(id) ? ' is-on' : ''}`);
  const name = mk(doc, 'button', 'tk-tl-name', title);
  name.type = 'button';
  name.dataset.k = `tl-i-${id}`;
  name.title = title;
  name.onclick = () => choose(ctx, id);
  const line = mk(doc, 'div', 'tk-tl-line');
  const lanes = lanesOf(effects);
  line.style.height = `${(Math.max(...lanes) + 1) * LANE}px`;
  for (const [i, effect] of effects.entries()) {
    line.append(...renderBar(ctx, tl, effect, { lane: lanes[i], span, title }));
  }
  row.append(name, line);
  return row;
}

function renderSoundRow(ctx, tl, sound, span) {
  const { doc } = ctx;
  const row = mk(doc, 'div', 'tk-tl-item is-sound');
  const line = mk(doc, 'div', 'tk-tl-line');
  line.style.height = `${LANE}px`;
  const bar = mk(doc, 'button', `tk-tl-effect${sound.isOff ? ' is-off' : ''}`);
  bar.type = 'button';
  bar.dataset.k = `tl-s-${sound.id}`;
  bar.dataset.effect = sound.kind;
  bar.append(mk(doc, 'span', '', sound.name));
  const end = sound.at + heardFor(sound);
  bar.setAttribute('aria-label', `Sound ${sound.name}, ${clock(sound.at)} to ${clock(end)}`);
  bar.title = `${sound.name}. Drag to move it`;
  Object.assign(bar.style, { left: percent(sound.at, span), top: '3px' });
  // On clicks it can run on past the end of the ruler.
  bar.style.width = percent(Math.min(heardFor(sound), Math.max(0, span - sound.at)), span);
  movable(ctx, tl, bar, {
    at: sound.at,
    room: { least: -sound.at, most: Infinity },
    save: (by) => setSound(tl, sound.id, ({ at }) => ({ at: Math.max(0, at + by) })),
    press: () => {
      tl.jump(sound.at);
      tl.openSound = sound.id;
      ctx.screen.fill.sounds();
      ctx.screen.panels.open('sounds', bar);
    },
  });
  line.append(bar);
  row.append(mk(doc, 'span', 'tk-tl-name', sound.name), line);
  return row;
}

/** The ruler, and in Details the rows under it, with one playhead through all of them. */
export function renderRows(ctx, tl) {
  const { doc } = ctx;
  const span = spanOf(tl.data);
  const box = mk(doc, 'div', 'tk-tl-rows');
  box.append(renderRuler(ctx, tl, span));
  if (tl.isDetails) {
    const effects = effectsIn(tl.data.cues);
    for (const id of targetsOf(ctx, effects)) {
      box.append(renderItem(ctx, tl, { id, effects: effects.filter((e) => e.target === id), span }));
    }
    for (const sound of tl.data.sounds) box.append(renderSoundRow(ctx, tl, sound, span));
    if (effects.length + tl.data.sounds.length === 0) box.append(mk(doc, 'p', 'tk-tl-hint', 'Nothing happens yet.'));
  }
  const rail = mk(doc, 'div', 'tk-tl-rail');
  tl.head = mk(doc, 'div', 'tk-tl-playhead');
  rail.append(tl.head);
  box.append(rail);
  return box;
}

/** Moves the playhead and the time, without drawing the panel again. */
export function moveHeads(ctx, tl) {
  if (!tl.head || !tl.data) return;
  const span = spanOf(tl.data);
  const ms = tl.now();
  tl.head.style.left = percent(Math.min(ms, span), span);
  const words = tl.timeWords(ms);
  tl.ruler.setAttribute('aria-valuenow', String(Number((ms / 1000).toFixed(1))));
  tl.ruler.setAttribute('aria-valuetext', words);
  const time = ctx.ui.timelineHost.querySelector?.('.tk-tl-time');
  if (time) time.textContent = words;
  const reached = tl.data.moments.findLast((m) => m.at <= ms + 20);
  for (const b of tl.moments.querySelectorAll?.('.tk-tl-moment') ?? []) {
    b.classList.toggle('is-now', b.dataset.k === `tl-m-${reached?.id}`);
  }
}
