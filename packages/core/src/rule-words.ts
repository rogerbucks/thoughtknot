// The words of a rule's look in the style graph (editor spec §56). A Look with a `when` or a `lens` is a rule: it
// finds its own things, and gives each its look. Its badge is a second sign, so a look is never colour alone.

/** The keys a rule adds to a Look. */
export const RULE_KEYS = ['when', 'lens', 'badge', 'shape', 'icon', 'weight', 'size', 'bands', 'steps', 'off'] as const;

/** The badges a rule's look may put on what it matches: a small sign beside a name (rule_look_not_colour_alone). */
export const BADGES = ['clock', 'flag', 'star', 'warning', 'check', 'cross', 'question', 'dot', 'up', 'down'] as const;
/** One of the badges. */
export type Badge = (typeof BADGES)[number];

/**
 * The second signs a look may add to a colour, as the notation's grammar lists them (look_rule_checked): a shape, an
 * icon, a line, a weight or a badge. Each is told without colour.
 */
export const SECOND_SIGNS = ['shape', 'icon', 'line', 'weight', 'badge'] as const;

/** The badge a look is drawn with until it picks a second sign, when it would change only a colour (look_rule_checked). */
export const DEFAULT_BADGE: Badge = 'dot';

/** The shapes a look may give what it matches: a small outline sign beside the name (look_signs_every_painter). */
export const SHAPES = ['circle', 'square', 'diamond', 'triangle'] as const;
/** One of the shapes. */
export type Shape = (typeof SHAPES)[number];
/** How each shape is drawn: a glyph, the same in every painter, since a painter reads it as part of the name. */
export const SHAPE_GLYPHS: Readonly<Record<Shape, string>> = { circle: '○', square: '□', diamond: '◇', triangle: '△' };

/** The icons a look may give what it matches: a small picture beside the name. */
export const ICONS = ['heart', 'sun', 'note', 'home', 'pencil'] as const;
/** One of the icons. */
export type Icon = (typeof ICONS)[number];
/** How each icon is drawn: a glyph, as the shapes are. */
export const ICON_GLYPHS: Readonly<Record<Icon, string>> = { heart: '♥', sun: '☼', note: '♪', home: '⌂', pencil: '✎' };

/** How heavy a look draws what it matches. */
export const WEIGHTS = ['light', 'heavy'] as const;
/** One of the weights. */
export type Weight = (typeof WEIGHTS)[number];

/** How big a look draws what it matches. */
export const SIZES = ['small', 'large'] as const;
/** One of the sizes. */
export type Size = (typeof SIZES)[number];

/** What a rule adds to a look. */
export interface RuleParts {
  /** A short test of each thing's or link's properties, run as a lens query (rule_look_when). */
  when?: string;
  /** The Lens thing whose things take this look. */
  lens?: string;
  /** A rule on links: their relationship type. */
  type?: string;
  /** The rule's second sign beside its colour (rule_look_not_colour_alone). */
  badge?: Badge;
  /** More second signs a look may carry (look_signs_every_painter). */
  shape?: Shape;
  icon?: Icon;
  weight?: Weight;
  size?: Size;
  /** Set when the badge is not one the look wrote but the default given because it changes only a colour. */
  badgeDefault?: boolean;
  /** A bands rule (rule_look_bands): the number property shaded in steps. */
  bands?: string;
  /** Where each step after the first starts, in rising order. */
  steps?: number[];
  /** Turned off: kept in the style graph, but nothing drawn by it (rule_look_off). */
  off?: boolean;
}

/**
 * The palette's colours in order, from cool to warm, that a bands rule shades its steps with. A rule of fewer steps
 * takes them spread out, so its first and last are always the coolest and the warmest.
 */
export const BAND_HUES = ['blue', 'cyan', 'green', 'yellow', 'orange', 'red'] as const;
/** The most steps a bands rule may draw: one for each colour. */
export const MOST_STEPS = BAND_HUES.length;

/** The hues of a bands rule of `n` steps, spread across the ordered colours. */
export const bandHues = (n: number): string[] =>
  Array.from({ length: n }, (_, i) => BAND_HUES[n < 2 ? 0 : Math.round((i * (MOST_STEPS - 1)) / (n - 1))] ?? 'blue');

/** Whether a look is a rule's: one with a `when`, a `lens` or `bands`. */
export const isRule = (l: RuleParts): boolean => l.when !== undefined || l.lens !== undefined || l.bands !== undefined;
