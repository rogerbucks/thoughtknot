// How items look with several timelines at once (#3402, #3588): what one timeline does to an item adds to what another does.

import { clockOf } from './group-clocks.js';
import { evaluateTimelineAt } from './timeline-engine.js';

/** Two looks of one item as one: fades, sizes and moves add up, and for colour the first one wins. */
export function bothLooks(a, b) {
  if (!a || !b) return a ?? b;
  const out = { ...b, ...a };
  const add = (key, none, sum) => {
    if (key in a || key in b) out[key] = sum(a[key] ?? none, b[key] ?? none);
  };
  for (const key of ['dx', 'dy']) add(key, 0, (x, y) => x + y);
  for (const key of ['opacity', 'scale']) add(key, 1, (x, y) => Number((x * y).toFixed(4)));
  for (const key of ['highlight', 'spot']) add(key, 0, (x, y) => Math.max(Number(x), Number(y)));
  add('visible', true, (x, y) => x !== false && y !== false);
  return out;
}

/** The looks of all items. `when` gives the time on a clock: that of a group, or null for the timeline of the note. */
export function looksOn(cues, when, isCalm) {
  const sum = new Map();
  for (const [clock, its] of Map.groupBy(cues, (cue) => clockOf(cue))) {
    for (const [key, look] of evaluateTimelineAt(its, when(clock), { isCalm }).overrides) {
      sum.set(key, bothLooks(sum.get(key), look));
    }
  }
  return sum;
}
