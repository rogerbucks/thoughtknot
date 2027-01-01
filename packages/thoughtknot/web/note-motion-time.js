// A timeline starts, stops, or changes the speed of what moves by itself (#3402). Nothing is drawn for it: what the browser
// already moves is held, or goes faster or slower. Each thing goes on from where it was, so nothing jumps.

import { readInkEffect } from './ink-effect.js';
import { penOn } from './ink-line.js';
import { SOONEST, madeAt, moversIn } from './ink-motion.js';
import { timeFor } from './ink-passes.js';
import { parseCueProps } from './timeline-engine.js';

const ITEM = '[data-node-id]';
/** How fast each pace is, next to the others. */
const FAST = Object.freeze({ slow: 0.5, medium: 1, fast: 2 });

/** The changes of a timeline that are about what moves, the first one first. */
export const motionIn = (cues) =>
  cues
    .map((cue) => ({ ...readInkEffect(parseCueProps(cue.props_json).ink), target: cue.target_node_id, at: cue.at_ms }))
    .filter(({ kind }) => kind === 'motion')
    .sort((a, b) => a.at - b.at);

/** The line that something on the page is drawn for. Its look, and what an effect shows for it, come right after it. */
function lineOf(el) {
  let at = el.closest('.is-ink-effect') ?? el.closest('.tk-ink-look');
  while (at && !at.dataset?.drawing) at = at.previousElementSibling;
  return at;
}

/** What something that moves is: a line or an item, where it is, and the pace it has by itself. */
export function moverOf(el) {
  const line = lineOf(el);
  const item = (line ?? el).closest(ITEM);
  const id = item?.classList.contains('is-root') ? null : item?.dataset.nodeId;
  if (!line) return { item: id, pace: item?.dataset.lookBoxPace ?? 'medium' };
  const { drawing, line: own, limb = own } = line.dataset;
  return { item: id, drawing, line: limb, pace: penOn(line).pace ?? 'medium' };
}

/** Whether a change is about it. One on an item is also about the lines on that item. */
function isAbout(one, mover, { parts, groups }) {
  if (one.group) return [mover.item, mover.drawing].some((id) => id && groups?.get(one.group)?.of.includes(id));
  if (one.item) return mover.item === one.target;
  return mover.drawing === one.target && (!one.part || Boolean(parts?.get(one.part)?.lines.includes(mover.line)));
}

/** What a timeline does to it at a time: `start`, `stop` or a pace, or nothing. It is still until it is started. */
export function doesAt(all, mover, { ms, ...more }) {
  const its = all.filter((one) => isAbout(one, mover, more));
  const since = ({ clock = null, at }) => (ms.since ? ms.since(clock, at) : timeFor({ clock }, ms) - at);
  const first = ({ clock = null, at }) => ms.first?.(clock, at) ?? at;
  let last = null;
  for (const one of its) {
    const ago = since(one);
    if (ago !== null && ago >= 0 && !(ago > last?.ago)) last = { ago, does: one.does };
  }
  if (last) return last.does;
  const begins = its.reduce((least, one) => (!least || first(one) < first(least) ? one : least), null);
  return begins?.does === 'start' ? 'stop' : null;
}

/** How many times its own speed that is. Nothing comes by more than three times in a second, and it does so `times` a round. */
export function rateFor(does, pace, long, times = 1) {
  if (does === 'stop') return 0;
  return Math.min((FAST[does] ?? FAST[pace]) / FAST[pace], Math.max(1, long / (SOONEST * times)));
}

/** Whether something of an item, a drawing or a group moves, so that a timeline can do something with it. */
export const isMoving = (root, { id, isInk, isGroup }, groups) =>
  moversIn(root).some((el) => isAbout({ target: id, item: !isInk, group: isGroup && id }, moverOf(el), { groups }));

/**
 * Puts it on the page. `state` is kept from one time to the next, and `runs` has the changes of each timeline that plays,
 * with its own time.
 */
export function showMotion(root, state, runs) {
  state.held ??= new Map();
  state.read ??= new WeakMap();
  const all = runs.map((run) => {
    if (!state.read.has(run.cues)) state.read.set(run.cues, motionIn(run.cues));
    return { run, its: state.read.get(run.cues) };
  });
  const isNone = all.every(({ its }) => its.length === 0);
  if ((isNone && state.held.size === 0) || !root.getAnimations) return;
  const now = Date.now();
  const clocks = (state.clocks ??= new Map());
  const held = new Map();
  for (const one of root.getAnimations({ subtree: true })) {
    const el = one.effect?.target;
    if (!el || !/^tk-(ink|box)-/.test(one.animationName ?? '')) continue;
    const mover = moverOf(el);
    const does = all.map(({ run, its }) => doesAt(its, mover, run)).findLast(Boolean);
    const long = Number(one.effect.getComputedTiming().duration);
    // One round of a wobble shows three takes.
    const rate = does ? rateFor(does, mover.pace, long, one.animationName === 'tk-ink-take' ? 3 : 1) : 1;
    const made = madeAt(el);
    // What shows for a line is often drawn again, so each line keeps the time of its own movement.
    const key = mover.line ? `${mover.item} ${mover.drawing} ${mover.line}` : null;
    const clock = clocks.get(key) ?? { at: now, seen: now, rate: 1 };
    if (key && clock.seen !== now) Object.assign(clock, { at: clock.at + (now - clock.seen) * clock.rate, seen: now });
    if (key && does && !state.held.has(one) && made) one.currentTime = (((clock.at - made) % long) + long) % long;
    if (key) clocks.set(key, Object.assign(clock, { rate }));
    if (does) held.set(one, rate);
    if (!does && !state.held.has(one)) continue;
    if (state.held.get(one) === rate) continue;
    if (rate === 0) one.pause();
    else {
      one.updatePlaybackRate(rate);
      if (one.playState === 'paused') one.play();
    }
  }
  state.held = held;
  if (isNone) clocks.clear();
}
