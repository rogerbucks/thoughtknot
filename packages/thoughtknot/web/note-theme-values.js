// What a look is made of (#3380): the themes a note can have, the roles in it, and what can be set for each. The last one
// that says something wins: the theme, then a change to a role in the note, then a change to one item. The colours
// themselves are in `note-theme.css`, so each has a light and a dark version.

import { wordsFor } from './words.js';

const say = wordsFor('themeWords', {
  chalk: 'Chalkboard',
  notebook: 'Notebook',
  blueprint: 'Blueprint',
  lively: 'Lively',
  head: 'Headings',
  body: 'Words',
  box: 'Boxes',
  color: 'Colour',
  size: 'Size',
  fill: 'Fill',
  fillColor: 'Fill colour',
  corners: 'Corners',
  edge: 'Edge',
  plain: 'Plain',
  pink: 'Pink',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  violet: 'Violet',
  small: 'Small',
  normal: 'Normal',
  large: 'Large',
  huge: 'Huge',
  usual: 'Usual',
  none: 'None',
  oneColour: 'Colour',
  stripes: 'Stripes',
  hatch: 'Hatch',
  dots: 'Dots',
  grid: 'Squares',
  round: 'Round',
  square: 'Square',
  line: 'Line',
  strong: 'Strong',
  movement: 'Movement',
  still: 'Still',
  runs: 'Border runs round',
  drifts: 'Fill drifts',
  pulse: 'Pulse',
  speed: 'Speed',
  slow: 'Slow',
  medium: 'Medium',
  fast: 'Fast',
});
/** The name of a theme, a role, a thing to set or a choice, by its key. */
export const lookName = (key) => say(key);

/** The themes, by the name that is stored. `roles` is what differs from the plain one. */
export const THEMES = Object.freeze({
  chalk: { roles: { 'head.color': 'yellow', 'head.size': 1.25, 'box.corners': 'square' } },
  notebook: { roles: { 'head.color': 'blue', 'box.corners': 'square' } },
  blueprint: { roles: { 'head.color': 'blue', 'box.fill': 'none', 'box.corners': 'square' } },
  lively: {
    roles: { 'head.color': 'pink', 'head.size': 1.25, 'box.fill': 'stripes', 'box.color': 'pink' },
  },
});

const COLOURS = Object.freeze([
  ['ink', 'plain'],
  ['pink', 'pink'],
  ['yellow', 'yellow'],
  ['green', 'green'],
  ['blue', 'blue'],
  ['violet', 'violet'],
]);
const SIZES = Object.freeze([
  [0.85, 'small'],
  [1, 'normal'],
  [1.25, 'large'],
  [1.6, 'huge'],
]);

/** What can be set, for each role: the key of its name, and the choices with the key of each. The first of `usual` is the plain look. */
export const ROLES = Object.freeze({
  head: { sets: { color: ['color', COLOURS, 'ink'], size: ['size', SIZES, 1] } },
  body: { sets: { color: ['color', COLOURS, 'ink'], size: ['size', SIZES, 1] } },
  box: {
    sets: {
      fill: [
        'fill',
        [
          ['card', 'usual'],
          ['none', 'none'],
          ['plain', 'oneColour'],
          ['stripes', 'stripes'],
          ['hatch', 'hatch'],
          ['dots', 'dots'],
          ['grid', 'grid'],
        ],
        'card',
      ],
      color: ['fillColor', COLOURS.slice(1), 'blue'],
      corners: [
        'corners',
        [
          ['round', 'round'],
          ['square', 'square'],
        ],
        'round',
      ],
      edge: [
        'edge',
        [
          ['line', 'line'],
          ['none', 'none'],
          ['strong', 'strong'],
        ],
        'line',
      ],
      // How it moves by itself (#3402), while the note is open and not paused.
      move: [
        'movement',
        [
          ['still', 'still'],
          ['border', 'runs'],
          ['drift', 'drifts'],
          ['pulse', 'pulse'],
        ],
        'still',
      ],
      pace: [
        'speed',
        [
          ['slow', 'slow'],
          ['medium', 'medium'],
          ['fast', 'fast'],
        ],
        'medium',
      ],
    },
  },
});

const setOf = (key) => {
  const [role, name] = String(key).split('.');
  return Object.hasOwn(ROLES, role) && Object.hasOwn(ROLES[role].sets, name) ? ROLES[role].sets[name] : null;
};
/** Every property, with the value of the plain look. */
export const USUAL = Object.freeze(
  Object.fromEntries(
    Object.entries(ROLES).flatMap(([role, { sets }]) =>
      Object.entries(sets).map(([name, [, , usual]]) => [`${role}.${name}`, usual]),
    ),
  ),
);

/** Takes every change away, but not what a newer app keeps beside them. */
export const NONE = Object.freeze(Object.fromEntries(Object.keys(USUAL).map((key) => [key, null])));

/** Only what can be read. What a newer app keeps beside it is left where it is stored. */
export const readRoles = (raw) =>
  Object.fromEntries(
    Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([key, value]) =>
      setOf(key)?.[1].some(([one]) => one === value),
    ),
  );
export const readTheme = (raw) => (typeof raw === 'string' && Object.hasOwn(THEMES, raw) ? raw : null);

/** The paints, in the order they are offered. Their colours are in `mission-theme.css`, each for light and for dark. */
export const PAINTS = Object.freeze(['sky', 'grass', 'soil', 'sunny', 'rose', 'lilac', 'grey', 'paper']);
/** What a fade starts with, from the top down. */
const FADE = Object.freeze({ top: 'sky', bottom: 'rose' });

/** What is behind all of a note (#3401): one paint, or a fade from one at the top to another at the bottom. Null is none. */
export function readGround(raw) {
  if (!['plain', 'fade'].includes(raw?.kind)) return null;
  const [top, bottom] = ['top', 'bottom'].map((end) => (PAINTS.includes(raw[end]) ? raw[end] : FADE[end]));
  return { kind: raw.kind, top, bottom };
}

/** Whether the colours of a note stay dark or light, whatever the app has. */
export const readTones = (raw) => (['dark', 'light'].includes(raw) ? raw : null);

/** The look around an item, from the note outside and the one that holds it. A theme of its own starts afresh. */
export const within = (around, { theme, roles }) =>
  theme ? { theme, roles } : { theme: around?.theme ?? null, roles: { ...around?.roles, ...roles } };

/** Every property of an item as it comes out. */
export const lookFrom = ({ theme, roles }, own = {}) => ({
  ...USUAL,
  ...(theme ? THEMES[theme].roles : {}),
  ...roles,
  ...own,
});

/** What was changed by hand on an item in its place. */
export function ownOf(place) {
  try {
    const props =
      typeof place?.properties_json === 'string' ? JSON.parse(place.properties_json) : place?.properties_json;
    return readRoles(props?.style);
  } catch {
    return {};
  }
}

/** The stored changes after one more. Null takes a change away, so that the item follows its note again. */
export const changed = (was, change) =>
  Object.fromEntries(Object.entries({ ...was, ...change }).filter(([, value]) => value !== null));
