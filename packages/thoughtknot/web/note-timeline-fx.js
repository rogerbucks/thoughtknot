// What an item can do on a timeline, in the user's words, and the rows that make it (#3345).

import { endOf, newId } from './note-timeline-data.js';
import { cueTargetKey, evaluateTimelineAt, parseCueProps } from './timeline-engine.js';

const DIM = 0.25;
const LARGEST = 3; // As far as A+ goes.
/** Long enough to see each line of a drawing go by. */
const timeFor = (lines) => Math.max(800, Math.min(2500, 500 + 250 * lines));
const larger = (scale) => Math.max(scale, Math.min(LARGEST, Number((scale + 0.12).toFixed(2))));

/**
 * Every effect: its name, what a message says it does, and its rows as [start, length, look]. A row without a length
 * says how the item is before the effect. `now` is how the item looks at the time it starts.
 */
export const EFFECTS = Object.freeze({
  appear: {
    name: 'Appear',
    does: 'appears',
    rows: () => [
      [0, 0, { opacity: 0 }],
      [0, 800, { opacity: 1 }],
    ],
  },
  slide: {
    name: 'Slide in',
    does: 'slides in',
    rows: () => [
      [0, 0, { opacity: 0, dy: 40 }],
      [0, 800, { opacity: 1, dy: 0 }],
    ],
  },
  highlight: {
    name: 'Highlight',
    does: 'is highlighted',
    rows: () => [
      [0, 400, { highlight: 1 }],
      [2000, 400, { highlight: 0 }],
    ],
  },
  spotlight: {
    name: 'Spotlight',
    does: 'has the spotlight',
    rows: () => [
      [0, 400, { highlight: 1, spot: 1 }],
      [3000, 400, { highlight: 0, spot: 0 }],
    ],
  },
  grow: {
    name: 'Grow',
    does: 'grows',
    rows: (now) => [[0, 600, { scale: larger(now.scale ?? 1) }]],
  },
  dim: { name: 'Dim', does: 'dims', rows: () => [[0, 600, { opacity: DIM }]] },
  leave: { name: 'Disappear', does: 'disappears', rows: () => [[0, 800, { opacity: 0 }]] },
  draw: {
    name: 'Draw on',
    does: 'has its ink drawn',
    needsInk: true,
    rows: (_now, lines) => [[0, timeFor(lines), { ink: { v: 1, kind: 'on' } }]],
  },
  rub: {
    name: 'Rub out',
    does: 'has its ink rubbed out',
    needsInk: true,
    rows: (_now, lines) => [[0, timeFor(lines), { ink: { v: 1, kind: 'off' } }]],
  },
  restyle: {
    name: 'Restyle',
    does: 'has its ink restyled',
    needsInk: true,
    rows: () => [[0, 1200, { ink: { v: 1, kind: 'style', color: 'pink', width: 2 } }]],
  },
});

export const TINTS = Object.freeze({ amber: 'Amber', green: 'Green', blue: 'Blue', red: 'Red' });

export const PACES = Object.freeze([
  ['ease-in-out', 'Smooth'],
  ['linear', 'Even'],
  ['bounce', 'Bounce'],
  ['step', 'Sudden'],
]);

/** How an item looks at a time. */
export const lookAt = (cues, target, ms) =>
  evaluateTimelineAt(cues, ms).overrides.get(cueTargetKey({ target_node_id: target })) ?? {};

/** The rows of a new effect, ready to be saved. `lines` is how many lines of ink the item has. */
export function makeEffect({ track, cues }, name, target, at, lines = 1) {
  const fx = { v: 1, id: newId('fx'), name };
  return EFFECTS[name].rows(lookAt(cues, target, at), lines).map(([start, length, props]) => ({
    track_id: track.id,
    target_node_id: target,
    at_ms: at + start,
    duration_ms: length,
    easing: 'ease-in-out',
    props_json: { ...props, fx },
  }));
}

/** An exact look at a time. It changes one that is there already, or eases in over the second before. */
export function makeLook({ track, cues }, target, at, look) {
  const there = cues.find((cue) => {
    const { fx } = parseCueProps(cue.props_json);
    return cue.target_node_id === target && fx?.name === 'look' && Math.abs(endOf(cue) - at) < 20;
  });
  if (there) {
    const props_json = { ...parseCueProps(there.props_json), ...look };
    return { update: [{ id: there.id, expected_rev: there.rev, patch: { props_json } }] };
  }
  const length = Math.min(1000, at);
  const fx = { v: 1, id: newId('fx'), name: 'look' };
  const row = { track_id: track.id, target_node_id: target, at_ms: at - length, duration_ms: length };
  return { create: [{ ...row, easing: 'ease-in-out', props_json: { ...look, fx } }] };
}

const strength = (n) => (n <= 0 ? 'hidden' : n < 1 ? 'dimmed' : 'shown');
const INK_SAYS = Object.freeze({ on: 'ink drawn', off: 'ink rubbed out', style: 'ink restyled' });
const SAYS = Object.freeze({
  opacity: strength,
  scale: (n) => (n === 1 ? 'normal size' : n > 1 ? 'bigger' : 'smaller'),
  highlight: (n) => (Number(n) > 0 ? 'highlighted' : 'no highlight'),
  spot: (n) => (n > 0 ? 'in the spotlight' : 'spotlight off'),
  dx: (_n, { dx, dy }) => (dx || dy ? 'moved' : 'in its place'),
  dy: (_n, { dx, dy }) => (dx || dy ? 'moved' : 'in its place'),
  stroke_progress: (n) => (n >= 1 ? 'ink drawn' : 'ink not drawn'),
  ink: ({ kind }) => INK_SAYS[kind] ?? 'changed by a newer version',
  fill: (word) => (TINTS[word] ? TINTS[word].toLowerCase() : 'no tint'),
});

/** What one row changes, in words. */
export function describeLook(props) {
  const words = Object.keys(SAYS)
    .filter((key) => key in props)
    .map((key) => SAYS[key](props[key], props));
  return [...new Set(words)].join(', ') || 'changed';
}

export function nameOfEffect(effect) {
  if (Object.hasOwn(EFFECTS, effect.name)) return EFFECTS[effect.name].name;
  const words = describeLook(effect.cues.at(-1).props);
  return words[0].toUpperCase() + words.slice(1);
}

/** A time in the user's words, such as 0:04 or 0:04.5. */
export function clock(ms, { tenths = false } = {}) {
  const all = Math.round(ms / 100);
  const [min, sec, part] = [Math.floor(all / 600), Math.floor((all % 600) / 10), all % 10];
  return `${min}:${String(sec).padStart(2, '0')}${part || tenths ? `.${part}` : ''}`;
}
