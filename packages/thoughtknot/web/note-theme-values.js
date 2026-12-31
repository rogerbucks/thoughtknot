// What a look is made of (#3380): the themes a note can have, the roles in it, and what can be set for each. The last one
// that says something wins: the theme, then a change to a role in the note, then a change to one item. The colours
// themselves are in `note-theme.css`, so each has a light and a dark version.

/** The themes, by the name that is stored. `roles` is what differs from the plain one. */
export const THEMES = Object.freeze({
  chalk: { name: 'Chalkboard', roles: { 'head.color': 'yellow', 'head.size': 1.25, 'box.corners': 'square' } },
  notebook: { name: 'Notebook', roles: { 'head.color': 'blue', 'box.corners': 'square' } },
  blueprint: { name: 'Blueprint', roles: { 'head.color': 'blue', 'box.fill': 'none', 'box.corners': 'square' } },
  lively: {
    name: 'Lively',
    roles: { 'head.color': 'pink', 'head.size': 1.25, 'box.fill': 'stripes', 'box.color': 'pink' },
  },
});

const COLOURS = Object.freeze([
  ['ink', 'Plain'],
  ['pink', 'Pink'],
  ['yellow', 'Yellow'],
  ['green', 'Green'],
  ['blue', 'Blue'],
  ['violet', 'Violet'],
]);
const SIZES = Object.freeze([
  [0.85, 'Small'],
  [1, 'Normal'],
  [1.25, 'Large'],
  [1.6, 'Huge'],
]);

/** What can be set, for each role: its name, what it is called, and the choices. The first of `usual` is the plain look. */
export const ROLES = Object.freeze({
  head: { name: 'Headings', sets: { color: ['Colour', COLOURS, 'ink'], size: ['Size', SIZES, 1] } },
  body: { name: 'Words', sets: { color: ['Colour', COLOURS, 'ink'], size: ['Size', SIZES, 1] } },
  box: {
    name: 'Boxes',
    sets: {
      fill: [
        'Fill',
        [
          ['card', 'Usual'],
          ['none', 'None'],
          ['plain', 'Colour'],
          ['stripes', 'Stripes'],
          ['hatch', 'Hatch'],
          ['dots', 'Dots'],
          ['grid', 'Squares'],
        ],
        'card',
      ],
      color: ['Fill colour', COLOURS.slice(1), 'blue'],
      corners: [
        'Corners',
        [
          ['round', 'Round'],
          ['square', 'Square'],
        ],
        'round',
      ],
      edge: [
        'Edge',
        [
          ['line', 'Line'],
          ['none', 'None'],
          ['strong', 'Strong'],
        ],
        'line',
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
