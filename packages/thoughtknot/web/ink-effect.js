// An effect on ink as it is stored (#3402): `ink` in the look of a change on a timeline. The rules are in
// docs/design/ink-effects.md. Only what was chosen is stored, and the rest is as the design rules start it.

import { FLIP, GOES, MOTION, STARTS_AS, lastsFor } from './ink-passes.js';
import { PEN } from './ink-style.js';

const VERSION = 1;

/** The names are with what shows them. */
export const INK_EFFECT = Object.freeze({
  kind: ['on', 'off', 'style', 'move', 'morph', 'zoom', FLIP, MOTION],
  // What a timeline does to what moves by itself.
  does: ['start', 'stop', 'slow', 'medium', 'fast'],
  // Which way the frames of a flip-book go. There and back is `back`.
  way: ['forward', 'back'],
  // Whether a longer bar plays slower, or more rounds.
  speed: ['fit', 'steady'],
  // Where a photo is gone closer to.
  towards: ['middle', 'left', 'right', 'top', 'bottom'],
  // Into one of these, or into other lines of the drawing.
  shape: ['circle', 'square', 'star', 'heart', 'tick', 'lines'],
  edge: ['sharp', 'faded', 'even'],
  from: ['start', 'middle', 'end'],
  order: ['drawn', 'last', 'once', 'mine'],
  pace: ['steady', 'smooth', 'springy'],
  color: PEN.tone,
});
const NUMBERS = Object.freeze({
  // How much closer a photo is gone to.
  near: [1.1, 5],
  ...{ amount: [0.1, 1], pause: [0, 1000], width: [0.5, 5], strength: [0.1, 1] },
  // How far a move goes, in the pixels that the drawing was drawn in, to what size, and how far round in degrees.
  ...{ dx: [-5000, 5000], dy: [-5000, 5000], size: [0.1, 4], turn: [-720, 720] },
});
export const MOVE_LIMITS = NUMBERS;
const MOST_RUNS = 20;
/** A round of a flip-book is short. */
export const MOST_ROUNDS = 99;
/** `wave` rocks to both sides, `grow` starts from nothing, and `faces` turns ink along its `path`. */
const ONLY_MOVE = ['dx', 'dy', 'size', 'turn', 'wave', 'grow', 'path', 'faces'];
/** A way that was drawn: places from its start, in the pixels of the drawing. */
export const MOST_PLACES = 60;
const isWay = (path) =>
  Array.isArray(path) &&
  path.length > 1 &&
  path.length <= MOST_PLACES &&
  path.every(
    (at) => Array.isArray(at) && at.length === 2 && at.every((n) => Number.isFinite(n) && Math.abs(n) <= NUMBERS.dx[1]),
  );
/** What it starts with or after: another change on the timeline, by its id. */
export const FOLLOWS = Object.freeze(['with', 'after']);

export const isFollow = (raw) =>
  Boolean(raw) &&
  typeof raw === 'object' &&
  Object.keys(raw).length === 2 &&
  typeof raw.id === 'string' &&
  raw.id.length > 0 &&
  raw.id.length <= 100 &&
  FOLLOWS.includes(raw.how);
const ONLY_STYLE = ['color', 'width', 'strength'];
/** `to` names the part with those lines, and with `here` they come to where the ink is. */
const ONLY_MORPH = ['shape', 'to', 'here'];
const ONLY_ZOOM = ['near', 'towards'];
/** A flip is always of a part, because that is what has the frames. */
const ONLY_FLIP = ['way', 'speed', 'smooth'];
const ON_MOTION = ['does', 'item', 'part', 'group', 'clock', 'follows'];
const ON_FLIP = [...ONLY_FLIP, 'part', 'clock', 'repeat', 'back', 'follows'];
/** What an effect on the photo or the words of an item can have. `item` says that it is about those, and not about ink. */
const ON_ITEM = ['item', 'does', 'clock', 'edge', 'from', 'pace', 'repeat', 'back', 'follows', 'color', ...ONLY_ZOOM];
/** What is about an edge that goes along the ink. One that takes the ink somewhere has none. */
const ONLY_EDGE = [...ONLY_STYLE, 'edge', 'from', 'amount'];

/**
 * Whether all of it can be read. One from a newer app may have more in it, and then it does nothing here, because part of
 * an effect could be a different one.
 */
export function isInkEffect(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const { v, kind, ...more } = raw;
  if (v !== VERSION || !INK_EFFECT.kind.includes(kind)) return false;
  if (kind === MOTION ? !(more.does && Object.keys(more).every((key) => ON_MOTION.includes(key))) : more.does)
    return false;
  // Only a photo is gone closer to, and an item has other ways to move.
  if (kind === 'zoom' ? !more.item : more.item && GOES.includes(kind)) return false;
  // A group goes and shows as a whole, and has no shape of its own.
  if (more.group !== undefined && (more.item || more.part || ['morph', 'zoom'].includes(kind))) return false;
  if (more.item && !Object.keys(more).every((key) => ON_ITEM.includes(key))) return false;
  if (kind === FLIP && !(more.part && Object.keys(more).every((key) => ON_FLIP.includes(key)))) return false;
  return Object.entries(more).every(([key, value]) => {
    if (ONLY_FLIP.includes(key) && kind !== FLIP) return false;
    if (ONLY_STYLE.includes(key) && kind !== 'style') return false;
    if (ONLY_MOVE.includes(key) && kind !== 'move') return false;
    if (ONLY_MORPH.includes(key) && kind !== 'morph') return false;
    if (ONLY_ZOOM.includes(key) && kind !== 'zoom') return false;
    if (key === 'item') return value === true;
    if ([...GOES, 'zoom'].includes(kind) ? ONLY_EDGE.includes(key) : value === 'springy') return false;
    if (Object.hasOwn(INK_EFFECT, key)) return INK_EFFECT[key].includes(value);
    if (['part', 'to', 'group', 'clock'].includes(key))
      return typeof value === 'string' && value.length > 0 && value.length <= 100;
    if (key === 'path') return isWay(value);
    if (key === 'follows') return isFollow(value);
    if (key === 'repeat')
      return Number.isInteger(value) && value >= 1 && value <= (kind === FLIP ? MOST_ROUNDS : MOST_RUNS);
    if (['back', 'wave', 'grow', 'here', 'faces', 'smooth'].includes(key)) return typeof value === 'boolean';
    const [least, most] = Object.hasOwn(NUMBERS, key) ? NUMBERS[key] : [1, 0];
    return typeof value === 'number' && value >= least && value <= most;
  });
}

/** An effect with everything it has, or null when it can't be read. */
export function readInkEffect(raw) {
  if (!isInkEffect(raw)) return null;
  const { v: _v, back = false, ...own } = raw;
  const more =
    own.kind === 'move'
      ? { dx: 0, dy: 0, size: 1, turn: 0 }
      : ['morph', FLIP, MOTION].includes(own.kind)
        ? {}
        : own.kind === 'zoom'
          ? { near: 1.8, towards: 'middle' }
          : { amount: 1 };
  return { ...more, repeat: 1, pause: 0, ...STARTS_AS[own.kind], ...own, isBack: back };
}

/** How long a change on a timeline takes in all. `duration_ms` is one run. */
export function takesIn({ duration_ms }, props) {
  const ink = readInkEffect(props?.ink);
  return ink ? lastsFor({ ...ink, length: duration_ms }) : duration_ms;
}
