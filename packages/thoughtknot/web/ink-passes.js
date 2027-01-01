// Draw on, Rub out and Restyle, worked out (#3402). An effect is a pass: an edge that travels along the ink, and leaves it
// showing, gone or restyled behind it. The rules are in docs/design/ink-effects.md, "How each effect is worked out". The
// same time always gives the same picture, so nothing here depends on what was shown before. No stroke is ever changed.

/** Each stroke is cut into this many pieces of the same length. */
export const CELLS = 60;
/** How much of a run is the soft side of the edge. */
const SOFT = Object.freeze({ sharp: 0, faded: 0.45, even: 1 });
/** Pauses between strokes never take more of the time than this. */
export const MOST_PAUSED = 0.7;
const ALMOST = 1e-6;
const { floor, max, min, round } = Math;
const clamp = (n, least = 0, most = 1) => max(least, min(most, n));

const PACES = Object.freeze({
  steady: (p) => p,
  smooth: (p) => p * p * (3 - 2 * p),
  // Goes a little too far, and comes back.
  springy: (p) => 1 - Math.exp(-6 * p) * Math.cos(9 * p),
});

/** What an effect has when nothing else is said. Times are in milliseconds. */
export const STARTS_AS = Object.freeze({
  on: { edge: 'sharp', from: 'start', order: 'drawn', pace: 'steady' },
  off: { edge: 'sharp', from: 'end', order: 'last', pace: 'steady' },
  style: { edge: 'even', from: 'start', order: 'once', pace: 'smooth' },
  move: { order: 'once', pace: 'smooth' },
  morph: { order: 'once', pace: 'smooth', shape: 'circle' },
  zoom: { order: 'once', pace: 'smooth' },
  motion: {},
  flip: { order: 'once', pace: 'steady', way: 'forward', smooth: false },
});
/** Those that take ink somewhere else. The others are passes. */
export const GOES = Object.freeze(['move', 'morph']);
/** It says which frame shows, and changes no line. */
export const FLIP = 'flip';
/** It starts, stops or changes the speed of what moves by itself, and changes no line either. */
export const MOTION = 'motion';
const REST = Object.freeze({ amount: 1, repeat: 1, isBack: false, pause: 0, width: 1, strength: 1, color: null });
const filled = (effect) => ({ ...REST, ...STARTS_AS[effect.kind], ...effect });

/** How long an effect takes in all. `length` is one run. */
export const lastsFor = ({ length, repeat = 1, isBack = false }) => length * repeat * (isBack ? 2 : 1);

/**
 * The time that counts for an effect. A time is a number, or a function that gives it for a clock, because what is in a
 * group can run on a time of its own.
 */
export const timeFor = ({ clock = null }, when) => (typeof when === 'function' ? when(clock) : when);

/** How far through a run an effect is at a time, from 0 to 1. At the end it holds what it came to. */
export function phaseAt({ at, length, repeat = 1, isBack = false, pace = 'steady', clock }, when, isCalm = false) {
  const ms = timeFor({ clock }, when);
  if (ms < at) return 0;
  const runs = (ms - at) / length;
  if (runs >= lastsFor({ length: 1, repeat, isBack }) - ALMOST) return isBack ? 0 : 1;
  // With less motion on, each run is at its end at once.
  if (isCalm) return 1;
  const nth = floor(runs);
  const part = runs - nth;
  return PACES[pace](isBack && nth % 2 === 1 ? 1 - part : part);
}

/** The pieces of a stroke in the order that the edge reaches them. From the middle, it goes both ways at once. */
function reached(from) {
  const all = Array.from({ length: CELLS }, (_, i) => i);
  if (from === 'end') return all.reverse();
  if (from !== 'middle') return all;
  const half = CELLS / 2;
  return Array.from({ length: half }, (_, i) => [half - 1 - i, half + i]).flat();
}

/** The strokes of a part in the order of an effect. The user's own order can miss some, and those come last. */
export function inOrder({ strokes, order }) {
  if (order === 'last') return [...strokes].reverse();
  if (!Array.isArray(order)) return strokes;
  const own = order.filter((id) => strokes.includes(id));
  return [...own, ...strokes.filter((id) => !own.includes(id))];
}

/** Which pieces of each stroke an effect is about: only its share, and none that are like that already. */
function jobsOf(effect, lengths, ends) {
  const { kind, amount, order, from } = effect;
  const ids = inOrder(effect).filter((id) => lengths.get(id) > 0);
  const isOnce = order === 'once';
  // In turn, a share is of all the strokes together, so it can be one whole stroke and a part of the next.
  let left = amount * ids.reduce((sum, id) => sum + lengths.get(id), 0);
  return ids
    .map((id) => {
      const long = lengths.get(id);
      const share = isOnce ? amount : clamp(left / long);
      left -= long;
      const wanted = kind === 'on' ? 1 : 0;
      const cells = reached(from)
        .slice(0, round(share * CELLS))
        .filter((cell) => kind === 'style' || ends.get(id)[cell] !== wanted);
      return { id, cells, long: (long * cells.length) / CELLS };
    })
    .filter(({ cells }) => cells.length > 0);
}

/** When each piece begins to change and for how long, from the start of a run. */
function timesOf({ length, edge, order, from, pause }, jobs) {
  const ramp = length * SOFT[edge];
  const isOnce = order === 'once';
  const between = isOnce ? 0 : jobs.length - 1;
  const gap = between > 0 ? min(pause, ((length - ramp) * MOST_PAUSED) / between) : 0;
  const run = length - ramp - gap * between;
  const all = jobs.reduce((sum, { long }) => sum + long, 0);
  const wide = from === 'middle' ? 2 : 1;
  let start = 0;
  return jobs.map(({ id, cells, long }) => {
    const time = isOnce ? run : (run * long) / all;
    const steps = Math.ceil(cells.length / wide);
    const begin = start;
    if (!isOnce) start += time + gap;
    const each = cells.map((cell, i) => [
      cell,
      { start: begin + (floor(i / wide) / steps) * time, takes: time / steps + ramp },
    ]);
    return { id, cells: new Map(each) };
  });
}

/**
 * Works out the effects of a drawing once, so that a picture at some time only looks things up. `lengths` gives how long
 * each stroke is, by its id. An effect has `id`, `kind` (on, off or style), `strokes`, `at` and `length`, and the settings
 * in the design rules. One that is on strokes that are not there any more does nothing to those.
 */
export function planPasses(effects, lengths, how = {}) {
  // What is in a group runs on its own time, and what is done to the group comes on top of that.
  const clocks = Map.groupBy(effects, ({ clock = null }) => clock);
  const inside = [...clocks.keys()].filter((clock) => clock !== null);
  const plans = [...inside, null].map((clock) => ({ clock, ...planOn(clocks.get(clock) ?? [], lengths, how) }));
  const passes = new Map([...lengths.keys()].map((id) => [id, plans.flatMap((one) => one.passes.get(id))]));
  return { passes, plans, isCalm: how.isCalm ?? false };
}

/** The same for the effects on one clock. */
function planOn(effects, lengths, { isCalm = false }) {
  const all = effects.filter(({ length, kind }) => length > 0 && ![...GOES, FLIP].includes(kind)).map(filled);
  all.sort((a, b) => a.at - b.at);
  const first = new Map();
  const ends = new Map([...lengths.keys()].map((id) => [id, Array(CELLS).fill(1)]));
  for (const { kind, strokes } of all.filter((one) => one.kind !== 'style')) {
    for (const id of strokes.filter((one) => lengths.has(one) && !first.has(one))) {
      // A stroke that is first drawn on is not there before that.
      first.set(id, kind === 'on' ? 0 : 1);
      ends.get(id).fill(first.get(id));
    }
  }
  const passes = new Map([...lengths.keys()].map((id) => [id, []]));
  for (const effect of all) {
    const isStyle = effect.kind === 'style';
    const to = effect.kind === 'on' ? 1 : 0;
    const isRound = effect.isBack || effect.repeat > 1;
    for (const { id, cells } of timesOf(effect, jobsOf(effect, lengths, ends))) {
      const its = passes.get(id);
      for (const [cell, { start }] of isStyle ? [] : cells) {
        const before = its.findLast((one) => one.effect.kind !== 'style' && one.cells.has(cell));
        const isBefore = before && !isRound && !before.isRound && !isCalm;
        // This edge gets here first, so the one before never does. That is how the two edges meet.
        if (isBefore && effect.at + start <= before.effect.at + before.cells.get(cell).start) {
          before.cells.delete(cell);
          cells.delete(cell);
          ends.get(id)[cell] = to;
        } else if (!effect.isBack) ends.get(id)[cell] = to;
      }
      its.push({ effect, to, isRound, cells });
    }
  }
  return { passes, first };
}

/** How far each piece of a stroke is with one pass, from 0 to 1. Nothing when it has not begun. */
function progressOf({ effect, cells }, ms, isCalm) {
  const now = phaseAt(effect, ms, isCalm) * effect.length;
  if (now <= 0) return null;
  return (cell) => {
    const its = cells.get(cell);
    // The last piece can end a hair after the run does.
    return its && now > its.start ? min(1, (now - its.start) / its.takes + ALMOST) : 0;
  };
}

/** How much each piece of a stroke shows at a time, from 0 to 1. */
export function showingAt({ plans, isCalm }, id, ms) {
  const all = plans.map(({ passes, first }) => {
    const shows = Array(CELLS).fill(first.get(id) ?? 1);
    for (const pass of passes.get(id) ?? []) {
      const progress = pass.effect.kind === 'style' ? null : progressOf(pass, ms, isCalm);
      if (progress) shows.forEach((was, i) => (shows[i] = was + (pass.to - was) * progress(i)));
    }
    return shows;
  });
  return all.reduce((sum, shows) => sum.map((n, i) => n * shows[i]));
}

/** A colour on its way to another one. Where nothing changes it is the very same one, so that it can be told. */
function mixed(from, to, by) {
  if (!to || by === 0 || from === to) return from;
  return by === 1 ? to : from.map((n, k) => n + (to[k] - n) * by);
}

/**
 * How each piece of a stroke looks at a time: its `color` as three numbers, how many times as wide it is, and how strong.
 * `own` is the colour that the stroke has. The answer is one look when all of it is the same.
 */
export function styleAt({ passes, isCalm }, id, ms, own) {
  const looks = Array.from({ length: CELLS }, () => ({ color: own, width: 1, strength: 1 }));
  let isSame = true;
  for (const pass of passes.get(id) ?? []) {
    const progress = pass.effect.kind === 'style' ? progressOf(pass, ms, isCalm) : null;
    if (!progress) continue;
    const { width, strength, color, edge, amount } = pass.effect;
    isSame &&= edge === 'even' && amount === 1;
    const to = color === 'own' ? own : color;
    looks.forEach((was, i) => {
      const by = progress(i);
      const mix = (a, b) => a + (b - a) * by;
      looks[i] = {
        color: mixed(was.color, to, by),
        width: mix(was.width, width),
        strength: mix(was.strength, strength),
      };
    });
  }
  return isSame ? [looks[0]] : looks;
}

/** The stretches of a stroke that show, as [from, to, how much], from 0 to 1 along it. */
export function stretchesOf(shows) {
  const out = [];
  shows.forEach((much, i) => {
    if (much < 0.004) return;
    const [from, to] = [i / CELLS, (i + 1) / CELLS];
    const last = out.at(-1);
    if (last && last[1] === from && Math.abs(last[2] - much) < 0.02) last[1] = to;
    else out.push([from, to, much > 0.996 ? 1 : much]);
  });
  return out;
}
