// The style graph's shape (editor spec §2, §6, §7, §14, §15): what a style block holds once read, and its words. It
// holds nudges, properties shown inline, looks for views and paths, and whether a view fades or hides what is outside.
// It holds how a view was shown, hidden arrowheads, the diagram type, how links move and pictures on boxes (§18). It is
// written in the same notation as the data, in its own block, never in the data.
import type { TimelineChoice } from './timeline.ts';
import { STYLE } from './layout.ts';
import type { LegendChoice } from './untangle-saved.ts';
import type { SavedFilter } from './filter-saved.ts';
import type { SavedExplore } from './explore-saved.ts';
import type { NamedFilter } from './filter-named.ts';
import type { SavedQuery } from './filter-manage.ts';
import type { LayoutOptions } from './layouts/layout-options.ts';
import type { Render } from './render-choice.ts';
import { RULE_KEYS } from './rule-words.ts';
import type { RuleParts } from './rule-words.ts';

/** The four words a nudge may be (§6, four_nudge_words). */
export const NUDGE_WORDS = ['beside', 'before', 'group', 'direction'] as const;
/** One of the four nudge words. */
export type NudgeWord = (typeof NUDGE_WORDS)[number];

/** The lines a look may draw a box's border or a link in. */
export const LINES = ['solid', 'dashed', 'dotted', 'bold'] as const;
/** One of the lines a look may give. */
export type LineStyle = (typeof LINES)[number];

/** The formats a look may give a box's text or a link's label. */
export const FORMATS = ['plain', 'bold', 'italic'] as const;
/** One of the formats a look may give. */
export type TextFormat = (typeof FORMATS)[number];

/** What a view does with the things outside it (§7, fade_or_hide_in_style): fade is the default when none is written. */
export const OUTSIDE = ['fade', 'hide'] as const;
/** Fade or hide. */
export type Outside = (typeof OUTSIDE)[number];

/**
 * The colours styling may use (ES§7, styling_keeps_locked_rules): the locked style's own hues, by name. They are its
 * kinds' and readings', and red and green, kept for meaning. Never a raw colour: a hue is drawn through the locked
 * blends (theme.ts, `hueColour`), so it meets the locked contrast in both themes.
 */
export const STYLE_HUES: readonly string[] = [...new Set([...STYLE.kind_hues, ...STYLE.edge_hues, 'red', 'green'])];

/** Whether a property is shown inline (§14, properties_switch): on, unless a Show switches it off. */
export const INLINE = ['on', 'off'] as const;
/** On or off. */
export type InlineSwitch = (typeof INLINE)[number];

/** Whether links are drawn with their arrowheads (§15, arrows_switchable): shown, unless the style graph hides them. */
export const ARROWHEADS = ['show', 'hide'] as const;
/** Show or hide. */
export type ArrowheadsChoice = (typeof ARROWHEADS)[number];

/** The diagram types (§15, diagram_type_set): what fits each, and how each is drawn, is in types.ts. */
export const DIAGRAM_TYPES = ['network', 'tree', 'flow', 'radial', 'lanes', 'timeline', 'table'] as const;
/** One of the diagram types. */
export type DiagramType = (typeof DIAGRAM_TYPES)[number];

/**
 * How a link moves to show flow (§7, links_show_flow). Dashes run along its arrow, a dot travels along it, or it is
 * still. Still takes back a movement chosen for a wider place. Links are still unless a Flow moves them (link-flow.ts).
 */
export const FLOW_MOTIONS = ['dashes', 'dot', 'still'] as const;
/** One of the ways a link may move, or still. */
export type FlowMotion = (typeof FLOW_MOTIONS)[number];

/**
 * How links are drawn (ES§25, untangle_routing): curved, straight, or with right angles. A dense graph can trade curves
 * for fewer crossings. Or direct (untangle_direct): one gentle curve, the boxes moved aside to make room (direct-links.ts).
 */
export const ROUTINGS = ['curved', 'straight', 'right-angled', 'direct'] as const;
/** One of the routings. */
export type Routing = (typeof ROUTINGS)[number];

/** A switch written in the style graph: links merged into trunks (§25, untangle_merge), or a view's switches saved. */
export const ON_OFF = ['on', 'off'] as const;
/** On or off. */
export type OnOff = (typeof ON_OFF)[number];

/**
 * The keys each kind of style thing may have (ES§2, style_words_checked), as `styleEdit` writes them and the checks read.
 * Any other is a problem, its fix the nearest of these. A thing's `id` is its name, not a key.
 */
export const STYLE_KEYS = {
  Nudge: ['word', 'thing', 'other', 'group', 'direction'],
  Show: ['property', 'kind', 'thing', 'type', 'view', 'inline'],
  Look: ['view', 'path', 'thing', 'kind', 'from', 'type', 'to', 'colour', 'line', 'format', 'means', ...RULE_KEYS],
  ViewStyle: ['view', 'outside'],
  Shown: [
    'view',
    'zoom',
    'x',
    'y',
    'frame',
    'selected',
    'labels',
    'hubs',
    'groups',
    'merge',
    'legend',
    'spacing',
    'link_length',
    'group_pull',
    'rounds',
    'layout_direction',
    'shape',
    'pinned',
    'layout_strategy',
  ],
  Arrows: ['arrowheads', 'view', 'type'],
  Diagram: ['type', 'view', 'relationship', 'order', 'by', 'show', 'centre'],
  Flow: ['motion', 'means', 'type', 'view'],
  Links: ['view', 'routing', 'merge'],
  Picture: ['property', 'kind', 'thing', 'view'],
  Filter: ['keep', 'view', 'poles'],
  Preset: ['preset'],
  Render: ['space', 'painter', 'bend', 'view'],
  Explore: ['centre', 'shown', 'shape', 'per_branch', 'view'],
  NamedFilter: ['name', 'kind', 'when'],
  SavedQuery: ['name', 'filter', 'words', 'show', 'locked', 'join', 'parts'],
} satisfies Record<string, readonly string[]>;
/**
 * Old keys a note may still hold, read as their new names and never offered as a fix. A Render's `lens` is its
 * `bend` (ES§77, bends_named_lens_saved), so old notes still read.
 */
export const OLD_STYLE_KEYS: Readonly<Record<string, readonly string[]>> = { Render: ['lens'] };
/** One of the kinds of thing a style graph holds. */
export type StyleKind = keyof typeof STYLE_KEYS;
/** The kinds of thing a style graph holds, by label, in the order the keys are listed. */
export const STYLE_KINDS = Object.freeze(Object.keys(STYLE_KEYS)) as readonly StyleKind[];

/** The starter view presets a graph may choose as its own (§69, view_presets_scoped): view-presets.ts holds each. */
export const PRESET_IDS = ['default', 'focus', 'calm', 'detail', 'big-picture', 'reading'] as const;
/** A graph's own view preset, by its id, which wins over the one the settings pick (§69). */
export interface PresetChoice {
  preset: (typeof PRESET_IDS)[number];
  at: StyleAt;
}

/** A word as a sentence says it before a kind's name: `an Arrows`, `a Show`. */
export const article = (word: string): string => (/^[AEIOU]/i.test(word) ? 'an' : 'a');

/** Where a thing of the style graph is written: its block (index in the note), its line there (1 = the graph line), its id. */
export interface StyleAt {
  block: number;
  line: number;
  id: string;
}

/** A nudge to the layout (§6): beside and before name two things, group a thing and its group, direction a direction. */
export interface Nudge {
  word: NudgeWord;
  thing?: string;
  other?: string;
  /** The group's label, as drawn on the box around its things. */
  group?: string;
  /** One of the locked style's directions (`STYLE.directions`). */
  direction?: string;
  at: StyleAt;
}

/**
 * A property switched on or off for showing inline (ES§14, properties_switch). It is for a kind's things, one thing, or
 * a type's links, in the whole graph or one view (properties_remembered). Drawn below its box (inline-properties.ts).
 */
export interface Show {
  property: string;
  kind?: string;
  thing?: string;
  /** A relationship type: the property of each of its links. */
  type?: string;
  /** The view it is chosen for; none, the whole graph. */
  view?: string;
  inline: InlineSwitch;
  at: StyleAt;
}

/**
 * Whether links are drawn with their arrowheads (§15, arrows_switchable). It covers every link, or the links of one
 * relationship type, in the whole graph or in one view. Shown unless hidden (arrows_shown_unless_hidden; arrows.ts).
 */
export interface Arrows {
  arrowheads: ArrowheadsChoice;
  /** The view it is chosen for; none, the whole graph. */
  view?: string;
  /** The relationship type whose links it is for; none, every link. */
  type?: string;
  at: StyleAt;
}

/**
 * The diagram type chosen (§15, type_remembered): for the whole graph, or for one view. For a tree, the relationship it
 * follows; for a radial drawing, the id of its `centre` (radial_centre_chosen). Drawn only while the data fits it.
 */
export interface Diagram extends TimelineChoice {
  type: DiagramType;
  /** A diagram type a plug-in adds, by its whole name (`pluginTypeOf`). Where none draws it, `type` is a network. */
  plugin?: string;
  /** The view it is chosen for; none, the whole graph. */
  view?: string;
  /** For a tree: the relationship type whose links are its branches; none, the one that makes the best tree. */
  relationship?: string;
  centre?: string;
  at: StyleAt;
}

/** How links are drawn (§25), graph-wide or in a view: routing (untangle_routing), trunks merged (untangle_merge). */
export interface Links {
  routing?: Routing;
  merge?: OnOff;
  /** The view it is chosen for; none, the whole graph. */
  view?: string;
  at: StyleAt;
}

/**
 * How links move (§7, flow_in_style_graph), of every link or one type's, in the whole graph or a view. A moving link
 * always says what its movement means (`means`, motion_not_alone): in its legend, to a screen reader, and by an icon.
 */
export interface Flow {
  motion: FlowMotion;
  /** What the movement means, in words: required for dashes and a dot, so movement is never the only signal. */
  means?: string;
  /** The view it is chosen for; none, the whole graph. */
  view?: string;
  /** The relationship type whose links it is for; none, every link. */
  type?: string;
  at: StyleAt;
}

/**
 * A thing's image drawn on its box (ES§18, animated_image_shown), from the property that holds it. It is for a kind's
 * things or one thing, in the whole graph or a view. The most particular decides (picture.ts).
 */
export interface Picture {
  property: string;
  kind?: string;
  thing?: string;
  /** The view it is chosen for; none, the whole graph. */
  view?: string;
  at: StyleAt;
}

/** A link, by its two ends and its relationship type. */
export interface LinkTarget {
  from: string;
  type: string;
  to: string;
}

/** A look (ES§7, styled_paths_and_views): a thing's, kind's or link's colour, line or format; a rule's: `when` (ES§56). */
export interface Look extends RuleParts {
  view?: string;
  path?: string;
  thing?: string;
  kind?: string;
  link?: LinkTarget;
  /** A hue of `STYLE_HUES`, always with `means`, so the legend says what it means. */
  colour?: string;
  line?: LineStyle;
  format?: TextFormat;
  means?: string;
  at: StyleAt;
}

/** What a view does with the things outside it. */
export interface ViewStyle {
  outside: Outside;
}

/** An area of the drawing, in its own units. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How a view was shown, saved when the user asked (ES§7, view_saved_as_shown): only what could be read. It keeps the View
 * menu's switches (ES§25, view_switch_view_only) and the legend's choices (ES§25, untangle_legend; untangle-saved.ts).
 */
export interface Shown {
  zoom?: number;
  x?: number;
  y?: number;
  frame?: Frame;
  selected?: string;
  labels?: OnOff;
  hubs?: OnOff;
  groups?: OnOff;
  merge?: OnOff;
  /** The legend's lines brought forward or hidden, when written: those that are sound, in the order written. */
  legend?: LegendChoice[];
  /** How the layout spaced it, each option written and in range (§53, layout_saved_with_view). */
  layout?: Partial<LayoutOptions>;
}

/** A graph's style, read from its style blocks and checked: only what is sound is here; the rest is in the problems. */
export interface StyleGraph {
  nudges: Nudge[];
  shows: Show[];
  looks: Look[];
  /** Each view's setting for what is outside it, by view name. */
  views: Map<string, ViewStyle>;
  /** How each view was shown, by view name. */
  shown: Map<string, Shown>;
  /** The direction a direction nudge sets, if any. */
  direction?: string;
  /** Where arrowheads are hidden or shown again, in the order written. */
  arrows: Arrows[];
  /** The diagram types chosen, for the whole graph or a view, in the order written. */
  diagrams: Diagram[];
  /** Where links move, and how, in the order written; none, every link still (flow_in_style_graph). */
  flows: Flow[];
  /** How links are routed and whether they are merged, for the whole graph or a view, in the order written. */
  links: Links[];
  /** The boxes drawn with a picture, and the property holding it, in the order written; none, no picture on a box. */
  pictures: Picture[];
  /** The filters saved for a graph too large to draw (§53), in the order written; the first for a view is used. */
  filters: SavedFilter[];
  /** The graph's own view preset (§69), in the order written; the first is used. */
  presets: PresetChoice[];
  /** The space and painter of the whole graph or a view (§68, render-choice.ts), in the order written. */
  renders: Render[];
  /** The explorations saved (§71, explore_saved), in the order written; the first for a view is used. */
  explores: SavedExplore[];
  /** The filters saved by name (ES§25, untangle_filter_saved), in the order written; the first of a name is used. */
  named: NamedFilter[];
  /** The queries saved by name (ES§75, ai_query_saved), in the order written, each with its filter found. */
  queries: SavedQuery[];
}

/** Where styling applies: a view, or a path; with neither, the plain drawing, which keeps the locked style. */
export interface StyleScope {
  view?: string;
  path?: string;
}

/** What a look is asked for: a thing, with its kinds as a box shows them (`A · B`), or a link. */
export type StyleTarget = { thing: string; kind?: string } | { link: LinkTarget };

/** The look of a thing or link, for the host to draw: a named hue, never a raw value; a line; a format. */
export interface ThingLook {
  hue?: string;
  line?: LineStyle;
  format?: TextFormat;
}

/** One row of a legend: a colour, and what it means. */
export interface LegendEntry {
  colour: string;
  means: string;
}

/** A style graph with nothing in it: the locked style. */
export function emptyStyle(): StyleGraph {
  return {
    nudges: [],
    shows: [],
    looks: [],
    views: new Map(),
    shown: new Map(),
    arrows: [],
    diagrams: [],
    flows: [],
    links: [],
    pictures: [],
    filters: [],
    presets: [],
    renders: [],
    explores: [],
    named: [],
    queries: [],
  };
}

// a plug-in's diagram type, by its name: plugin-type.ts
export { pluginTypeOf } from './plugin-type.ts';
// how a fault in the style graph is said, and its fix: style-fix.ts
export { orList, styleProblem, wordFix } from './style-fix.ts';
