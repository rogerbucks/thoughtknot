// The ruler of a timeline with its moments and playhead, and in Details a row for each item with its effects as bars and
// dots (#3345). Everything that can be dragged can also be moved with the arrow keys, and has buttons in the strip above.

import { mk } from './note-screen-menus.js';
import { renderInnerRow, renderSoundRow } from './note-timeline-clips.js';
import { renderClip } from './note-group-clock.js';
import { dayTicks, renderDayRows } from './note-timeline-dates.js';
import { effectsIn, endOf, lengthOf } from './note-timeline-data.js';
import {
  LANE,
  STEPS,
  follow,
  movable,
  moveCues,
  moveMoment,
  percent,
  roomFor,
  snapTime,
  spanOf,
} from './note-timeline-drag.js';
import { bandsOf } from './ink-bars.js';
import { clock, describeLook, nameOfEffect } from './note-timeline-fx.js';
import { choose, titleOf } from './note-timeline-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTimelineRows', {
  dragMove: '{name}, {time}. Drag to move it',
  moment: 'Moment {name}, at {time}',
  playhead: 'Playhead',
  moments: 'Moments',
  fromTo: '{title}: {name}, {from} to {to}',
  dragNamed: '{name}. Drag to move it',
  at: '{title} at {time}: {look}',
  dragDot: '{words}. Drag to move it',
  nothingHappensYet: 'Nothing happens yet.',
});

function renderMoment(ctx, tl, moment, span) {
  const { doc } = ctx;
  const b = mk(doc, 'button', 'tk-tl-moment', moment.name);
  b.type = 'button';
  b.dataset.k = `tl-m-${moment.id}`;
  b.dataset.at = String(moment.at);
  b.title = say('dragMove', { name: moment.name, time: clock(moment.at) });
  b.setAttribute('aria-label', say('moment', { name: moment.name, time: clock(moment.at) }));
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
    const { days } = tl.data;
    const far = days ? days.perDay * (ev.shiftKey ? 7 : 1) : ev.shiftKey ? 1000 : 100;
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

/** The times that the ruler names. */
function ticksOf({ days }, span) {
  if (days) return dayTicks(days);
  const step = STEPS.find((s) => span / s <= 12) ?? STEPS.at(-1);
  return Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => ({ at: i * step, text: clock(i * step) }));
}

function renderRuler(ctx, tl, span) {
  const { doc } = ctx;
  const row = mk(doc, 'div', 'tk-tl-row-top');
  const ruler = mk(doc, 'div', 'tk-tl-ruler');
  ruler.dataset.k = 'tl-ruler';
  ruler.tabIndex = 0;
  for (const [name, value] of [
    ['role', 'slider'],
    ['aria-label', say('playhead')],
    ['aria-valuemin', 0],
    ['aria-valuemax', span / 1000],
  ])
    ruler.setAttribute(name, String(value));
  for (const { at, text } of ticksOf(tl.data, span)) {
    const tick = mk(doc, 'span', 'tk-tl-tick', text);
    tick.style.left = percent(at, span);
    ruler.append(tick);
  }
  bindRuler(tl, ruler, span);
  // Over the ruler and not in it: what is in a slider is only decoration to a screen reader.
  const moments = mk(doc, 'div', 'tk-tl-moments');
  moments.setAttribute('role', 'group');
  moments.setAttribute('aria-label', say('moments'));
  // On dates they are the days themselves, and there is nothing to name or move.
  for (const moment of tl.data.days ? [] : tl.data.moments) moments.append(renderMoment(ctx, tl, moment, span));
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
  for (const { kind, from, long } of effect.cues.length > 1 && effect.cues[0].props.ink ? bandsOf(effect) : []) {
    const band = mk(doc, 'i', 'tk-tl-band');
    band.dataset.kind = kind ?? '';
    Object.assign(band.style, { left: `${from * 100}%`, width: `${long * 100}%` });
    bar.append(band);
  }
  bar.setAttribute('aria-label', say('fromTo', { title, name, from: clock(effect.at), to: clock(effect.end) }));
  bar.setAttribute('aria-pressed', String(effect.cues.some((c) => c.id === tl.picked?.id)));
  bar.title = say('dragNamed', { name });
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
  // The change is chosen after that, because choosing another drawing lets go of it.
  if (tl.chosenItem()?.id !== effect.target) await choose(ctx, effect.target);
  tl.jump(endOf(cue));
  tl.pick({ kind: 'cue', id: cue.id });
}

function renderDot(ctx, tl, { effect, cue, lane, span, title }) {
  const { doc } = ctx;
  const dot = mk(doc, 'button', 'tk-tl-dot');
  dot.type = 'button';
  dot.dataset.k = `tl-c-${cue.id}`;
  const words = say('at', { title, time: clock(endOf(cue)), look: describeLook(cue.props) });
  dot.setAttribute('aria-label', words);
  dot.setAttribute('aria-pressed', String(tl.picked?.id === cue.id));
  dot.title = say('dragDot', { words });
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
  const here = [...(ctx.ui.treeHost.querySelectorAll?.('[data-node-id]') ?? [])].map((el) => el.dataset.nodeId);
  // A group is with the first of what is in it.
  const { groups, clips } = ctx.timeline.data;
  const place = (id) => {
    const at = (groups.get(id)?.of ?? [id]).map((one) => here.indexOf(one)).filter((n) => n >= 0);
    return at.length > 0 ? Math.min(...at) - (groups.has(id) ? 0.5 : 0) : Infinity;
  };
  const all = [...effects.map((e) => e.target), ...clips.map((one) => one.id)];
  return [...new Set(all)].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}

function renderItem(ctx, tl, { id, effects, span }) {
  const { doc } = ctx;
  const title = titleOf(ctx, id);
  const row = mk(doc, 'div', `tk-tl-item${tl.chosenItem()?.id === id ? ' is-on' : ''}`);
  const name = mk(doc, 'button', 'tk-tl-name', title);
  name.type = 'button';
  name.dataset.k = `tl-i-${id}`;
  name.title = title;
  name.onclick = () => choose(ctx, id);
  const line = mk(doc, 'div', 'tk-tl-line');
  const lanes = lanesOf(effects);
  // The group's own timeline is one bar, under what is done to the group itself.
  const clip = tl.data.clips.find((one) => one.id === id);
  const own = Math.max(-1, ...lanes) + 1;
  line.style.height = `${(clip ? own + 1 : own) * LANE}px`;
  for (const [i, effect] of effects.entries()) {
    line.append(...renderBar(ctx, tl, effect, { lane: lanes[i], span, title }));
  }
  if (clip) line.append(renderClip(ctx, tl, clip, { lane: own, span, title }));
  row.append(name, line);
  return row;
}

/** The ruler, and in Details the rows under it, with one playhead through all of them. */
export function renderRows(ctx, tl) {
  const { doc } = ctx;
  const span = spanOf(tl.data);
  const box = mk(doc, 'div', 'tk-tl-rows');
  box.append(renderRuler(ctx, tl, span));
  if (tl.isDetails && tl.data.days) box.append(...renderDayRows(ctx, tl));
  else if (tl.isDetails) {
    const effects = effectsIn(tl.data.cues);
    for (const id of targetsOf(ctx, effects)) {
      box.append(renderItem(ctx, tl, { id, effects: effects.filter((e) => e.target === id), span }));
    }
    for (const sound of tl.data.sounds) box.append(renderSoundRow(ctx, tl, sound, span));
    const inner = (tl.data.inner ?? []).filter((one) => one.how !== 'press');
    for (const one of inner) box.append(renderInnerRow(ctx, tl, one, span));
    if (effects.length + tl.data.clips.length + tl.data.sounds.length + inner.length === 0)
      box.append(mk(doc, 'p', 'tk-tl-hint', say('nothingHappensYet')));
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
