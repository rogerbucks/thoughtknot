// An effect on ink as it is stored (#3402): `ink` in the look of a change on a timeline. The rules are in
// docs/design/ink-effects.md. Only what was chosen is stored, and the rest is as the design rules start it.

import { STARTS_AS, lastsFor } from './ink-passes.js';
import { PEN } from './ink-style.js';

const VERSION = 1;

/** The names are with what shows them. */
export const INK_EFFECT = Object.freeze({
  kind: ['on', 'off', 'style'],
  edge: ['sharp', 'faded', 'even'],
  from: ['start', 'middle', 'end'],
  order: ['drawn', 'last', 'once', 'mine'],
  pace: ['steady', 'smooth'],
  color: PEN.tone,
});
const NUMBERS = Object.freeze({ amount: [0.1, 1], pause: [0, 1000], width: [0.5, 5], strength: [0.1, 1] });
const MOST_RUNS = 20;
const ONLY_STYLE = ['color', 'width', 'strength'];

/**
 * Whether all of it can be read. One from a newer app may have more in it, and then it does nothing here, because part of
 * an effect could be a different one.
 */
export function isInkEffect(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const { v, kind, ...more } = raw;
  if (v !== VERSION || !INK_EFFECT.kind.includes(kind)) return false;
  return Object.entries(more).every(([key, value]) => {
    if (ONLY_STYLE.includes(key) && kind !== 'style') return false;
    if (Object.hasOwn(INK_EFFECT, key)) return INK_EFFECT[key].includes(value);
    if (key === 'part') return typeof value === 'string' && value.length > 0 && value.length <= 100;
    if (key === 'repeat') return Number.isInteger(value) && value >= 1 && value <= MOST_RUNS;
    if (key === 'back') return typeof value === 'boolean';
    const [least, most] = Object.hasOwn(NUMBERS, key) ? NUMBERS[key] : [1, 0];
    return typeof value === 'number' && value >= least && value <= most;
  });
}

/** An effect with everything it has, or null when it can't be read. */
export function readInkEffect(raw) {
  if (!isInkEffect(raw)) return null;
  const { v: _v, back = false, ...own } = raw;
  return { amount: 1, repeat: 1, pause: 0, ...STARTS_AS[own.kind], ...own, isBack: back };
}

/** How long a change on a timeline takes in all. `duration_ms` is one run. */
export function takesIn({ duration_ms }, props) {
  const ink = readInkEffect(props?.ink);
  return ink ? lastsFor({ ...ink, length: duration_ms }) : duration_ms;
}
