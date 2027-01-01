// What an item can do on a timeline, in the user's words, and the rows that make it (#3345).

import { endOf, newId } from './note-timeline-data.js';
import { region } from './region.js';
import { cueTargetKey, evaluateTimelineAt, parseCueProps } from './timeline-engine.js';
import { wordsFor } from './words.js';

/** The name of each effect. */
const sayName = wordsFor('timelineEffects', {
  appear: 'Appear',
  slide: 'Slide in',
  highlight: 'Highlight',
  spotlight: 'Spotlight',
  grow: 'Grow',
  dim: 'Dim',
  leave: 'Disappear',
  draw: 'Draw on',
  rub: 'Rub out',
  restyle: 'Restyle',
  move: 'Move',
  morph: 'Change shape',
  flip: 'Play the frames',
  stay: 'Show for a while',
  travel: 'Travel through',
  pulse: 'Pulse',
  wiggle: 'Wiggle',
  light: 'Highlight ink',
  pop: 'Pop in',
  fly: 'Fly away',
  wipein: 'Wipe in',
  wipeout: 'Wipe out',
  closer: 'Go closer',
  words: 'Word by word',
  wordsout: 'Words go',
  tint: 'Colour the words',
  starts: 'Start moving',
  stops: 'Stop moving',
  speed: 'Change its speed',
});
/** The message after one was added. */
const sayDone = wordsFor('timelineEffectsDone', {
  appear: '"{title}" appears at {time}.',
  slide: '"{title}" slides in at {time}.',
  highlight: '"{title}" is highlighted at {time}.',
  spotlight: '"{title}" has the spotlight at {time}.',
  grow: '"{title}" grows at {time}.',
  dim: '"{title}" dims at {time}.',
  leave: '"{title}" disappears at {time}.',
  draw: '"{title}" has its ink drawn at {time}.',
  rub: '"{title}" has its ink rubbed out at {time}.',
  restyle: '"{title}" has its ink restyled at {time}.',
  move: '"{title}" has its ink moved at {time}.',
  morph: '"{title}" has its ink change shape at {time}.',
  flip: '"{title}" plays its frames at {time}.',
  stay: '"{title}" has its ink drawn at {time}, and rubbed out after a while.',
  travel: 'Ink travels through "{title}" at {time}.',
  pulse: '"{title}" pulses at {time}.',
  wiggle: '"{title}" wiggles at {time}.',
  light: '"{title}" has its ink highlighted at {time}.',
  pop: '"{title}" pops in at {time}.',
  fly: '"{title}" flies away at {time}.',
  wipein: '"{title}" is wiped in at {time}.',
  wipeout: '"{title}" is wiped out at {time}.',
  closer: 'It goes closer to "{title}" at {time}.',
  words: 'The words of "{title}" come one by one at {time}.',
  wordsout: 'The words of "{title}" go one by one at {time}.',
  tint: 'The words of "{title}" get another colour at {time}.',
  starts: '"{title}" starts to move at {time}.',
  stops: '"{title}" stops moving at {time}.',
  speed: '"{title}" moves at another speed from {time}.',
});
export const effectName = (name) => sayName(name);
export const effectDone = (name, values) => sayDone(name, values);

const sayPace = wordsFor('timelinePaces', {
  'ease-in-out': 'Smooth',
  linear: 'Even',
  bounce: 'Bounce',
  step: 'Sudden',
});
/** How a change goes, with its name. */
export const paceNames = () => ['ease-in-out', 'linear', 'bounce', 'step'].map((pace) => [pace, sayPace(pace)]);

const sayTint = wordsFor('timelineTints', { amber: 'Amber', green: 'Green', blue: 'Blue', red: 'Red' });
export const TINTS = Object.freeze(['amber', 'green', 'blue', 'red']);
export const tintName = (tint) => sayTint(tint);

/** How something looks, in the middle of a sentence. */
const sayLook = wordsFor('timelineLooks', {
  hidden: 'hidden',
  dimmed: 'dimmed',
  shown: 'shown',
  normal: 'normal size',
  bigger: 'bigger',
  smaller: 'smaller',
  highlighted: 'highlighted',
  notHighlighted: 'no highlight',
  inSpotlight: 'in the spotlight',
  noSpotlight: 'spotlight off',
  moved: 'moved',
  inPlace: 'in its place',
  drawn: 'ink drawn',
  notDrawn: 'ink not drawn',
  rubbed: 'ink rubbed out',
  restyled: 'ink restyled',
  inkMoved: 'ink moved',
  reshaped: 'shape changed',
  closer: 'closer',
  framed: 'frames played',
  paced: 'movement changed',
  coloured: 'words coloured',
  newer: 'changed by a newer version',
  amber: 'amber',
  green: 'green',
  blue: 'blue',
  red: 'red',
  noTint: 'no tint',
  changed: 'changed',
});

const DIM = 0.25;
const LARGEST = 3; // As far as A+ goes.
/** Long enough to see each line of a drawing go by. */
const timeFor = (lines) => Math.max(800, Math.min(2500, 500 + 250 * lines));
const larger = (scale) => Math.max(scale, Math.min(LARGEST, Number((scale + 0.12).toFixed(2))));

const onItem = (kind, how) => ({ ink: { v: 1, kind, item: true, ...how } });
/** It is done at once, and a bar has to be long enough to press. */
const motion = (does) => ({ needsMotion: true, rows: () => [[0, 300, { ink: { v: 1, kind: 'motion', does } }]] });
const inkMove = (how) => ({ ink: { v: 1, kind: 'move', ...how } });

/**
 * Every effect, with its rows as [start, length, look]. A row without a length says how the item is before the effect.
 * `now` is how the item looks at the time it starts.
 */
export const EFFECTS = Object.freeze({
  appear: {
    rows: () => [
      [0, 0, { opacity: 0 }],
      [0, 800, { opacity: 1 }],
    ],
  },
  slide: {
    rows: () => [
      [0, 0, { opacity: 0, dy: 40 }],
      [0, 800, { opacity: 1, dy: 0 }],
    ],
  },
  highlight: {
    rows: () => [
      [0, 400, { highlight: 1 }],
      [2000, 400, { highlight: 0 }],
    ],
  },
  spotlight: {
    rows: () => [
      [0, 400, { highlight: 1, spot: 1 }],
      [3000, 400, { highlight: 0, spot: 0 }],
    ],
  },
  grow: {
    rows: (now) => [[0, 600, { scale: larger(now.scale ?? 1) }]],
  },
  dim: { rows: () => [[0, 600, { opacity: DIM }]] },
  leave: { rows: () => [[0, 800, { opacity: 0 }]] },
  draw: {
    needsInk: true,
    rows: (_now, lines) => [[0, timeFor(lines), { ink: { v: 1, kind: 'on' } }]],
  },
  rub: {
    needsInk: true,
    rows: (_now, lines) => [[0, timeFor(lines), { ink: { v: 1, kind: 'off' } }]],
  },
  restyle: {
    needsInk: true,
    rows: () => [[0, 1200, { ink: { v: 1, kind: 'style', color: 'pink', width: 2 } }]],
  },
  move: {
    needsInk: true,
    rows: () => [[0, 1200, inkMove({ dx: 120 })]],
  },
  morph: {
    hasShape: true,
    needsInk: true,
    rows: () => [[0, 1400, { ink: { v: 1, kind: 'morph', shape: 'circle' } }]],
  },
  // Only for a drawing with frames. How long it takes comes from those.
  flip: {
    needsInk: true,
    hasFrames: true,
    rows: (_now, _lines, { length, ink }) => [[0, length, { ink }]],
  },
  // `isFor` is what an item can be: a photo, a video, words, or a box with items in it, such as a group.
  wipein: { isFor: ['photo', 'video', 'box'], rows: () => [[0, 1200, onItem('on')]] },
  wipeout: { isFor: ['photo', 'video', 'box'], rows: () => [[0, 1200, onItem('off', { from: 'start' })]] },
  closer: { isFor: ['photo'], rows: () => [[0, 1600, onItem('zoom')]] },
  words: { isFor: ['words'], rows: () => [[0, 1800, onItem('on')]] },
  wordsout: { isFor: ['words'], rows: () => [[0, 1800, onItem('off', { from: 'start' })]] },
  tint: { isFor: ['words'], rows: () => [[0, 1200, onItem('style', { color: 'pink', edge: 'sharp' })]] },
  // Only for what moves by itself (#3402).
  starts: motion('start'),
  stops: motion('stop'),
  speed: motion('fast'),
  // Made of the ones above, and each part can be changed.
  stay: {
    needsInk: true,
    isReady: true,
    rows: (_now, lines) => [
      [0, timeFor(lines), { ink: { v: 1, kind: 'on' } }],
      [timeFor(lines) + 2000, timeFor(lines), { ink: { v: 1, kind: 'off' } }],
    ],
  },
  travel: {
    needsInk: true,
    isReady: true,
    rows: (_now, lines) => [
      [0, timeFor(lines), { ink: { v: 1, kind: 'on' } }],
      [Math.round(timeFor(lines) * 0.4), timeFor(lines), { ink: { v: 1, kind: 'off', from: 'start', order: 'drawn' } }],
    ],
  },
  pulse: {
    needsInk: true,
    isReady: true,
    rows: () => [[0, 400, inkMove({ size: 1.25, back: true, repeat: 3 })]],
  },
  wiggle: {
    needsInk: true,
    isReady: true,
    rows: () => [[0, 600, inkMove({ turn: 10, wave: true, repeat: 3, pace: 'steady' })]],
  },
  light: {
    needsInk: true,
    isReady: true,
    rows: () => [[0, 600, { ink: { v: 1, kind: 'style', color: 'yellow', width: 2, back: true } }]],
  },
  pop: {
    needsInk: true,
    isReady: true,
    rows: () => [
      [0, 100, { ink: { v: 1, kind: 'on', edge: 'even', order: 'once' } }],
      [0, 900, inkMove({ grow: true, pace: 'springy' })],
    ],
  },
  fly: {
    needsInk: true,
    isReady: true,
    rows: () => [
      [400, 1000, { ink: { v: 1, kind: 'off', edge: 'even', order: 'once' } }],
      [0, 1400, inkMove({ dx: 160, dy: -70, turn: 20 })],
    ],
  },
});

/** How an item looks at a time. */
export const lookAt = (cues, target, ms) =>
  evaluateTimelineAt(cues, ms).overrides.get(cueTargetKey({ target_node_id: target })) ?? {};

/** The rows of a new effect, ready to be saved. `lines` is how many lines of ink the item has, and `flip` what
 * plays its frames. */
export function makeEffect({ track, cues }, name, target, at, lines = 1, flip = null) {
  const fx = { v: 1, id: newId('fx'), name };
  return EFFECTS[name].rows(lookAt(cues, target, at), lines, flip).map(([start, length, props]) => ({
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

const placeWord = (_n, { dx, dy }) => (dx || dy ? 'moved' : 'inPlace');
const INK_SAYS = Object.freeze({
  on: 'drawn',
  off: 'rubbed',
  style: 'restyled',
  move: 'inkMoved',
  morph: 'reshaped',
  flip: 'framed',
  motion: 'paced',
});
const GROUP_SAYS = Object.freeze({ on: 'shown', off: 'hidden', style: 'restyled', move: 'moved', motion: 'paced' });
const ITEM_SAYS = Object.freeze({ on: 'shown', off: 'hidden', style: 'coloured', zoom: 'closer', motion: 'paced' });
/** For each part of a look, the key of the word for it. */
const SAYS = Object.freeze({
  opacity: (n) => (n <= 0 ? 'hidden' : n < 1 ? 'dimmed' : 'shown'),
  scale: (n) => (n === 1 ? 'normal' : n > 1 ? 'bigger' : 'smaller'),
  highlight: (n) => (Number(n) > 0 ? 'highlighted' : 'notHighlighted'),
  spot: (n) => (n > 0 ? 'inSpotlight' : 'noSpotlight'),
  dx: placeWord,
  dy: placeWord,
  stroke_progress: (n) => (n >= 1 ? 'drawn' : 'notDrawn'),
  ink: ({ kind, item, group }) => (item ? ITEM_SAYS : group ? GROUP_SAYS : INK_SAYS)[kind] ?? 'newer',
  fill: (tint) => (TINTS.includes(tint) ? tint : 'noTint'),
});

/** What one row changes, in words. */
export function describeLook(props) {
  const keys = Object.keys(SAYS)
    .filter((key) => key in props)
    .map((key) => SAYS[key](props[key], props));
  if (keys.length === 0) return sayLook('changed');
  return region().list(
    [...new Set(keys)].map((key) => sayLook(key)),
    'unit',
  );
}

export function nameOfEffect(effect) {
  // Several that were joined have the names of all.
  const names = [...new Set(effect.cues.map(({ props }) => props.fx?.name))];
  if (names.length > 1 && names.every((name) => Object.hasOwn(EFFECTS, name))) return names.map(effectName).join(' + ');
  if (Object.hasOwn(EFFECTS, effect.name)) return sayName(effect.name);
  const words = describeLook(effect.cues.at(-1).props);
  return words[0].toLocaleUpperCase(region().language) + words.slice(1);
}

/** A time in the user's words, such as 0:04 or 0:04.5. */
export function clock(ms, { tenths = false } = {}) {
  const all = Math.round(ms / 100);
  const [min, sec, part] = [Math.floor(all / 600), Math.floor((all % 600) / 10), all % 10];
  return `${min}:${String(sec).padStart(2, '0')}${part || tenths ? `.${part}` : ''}`;
}
