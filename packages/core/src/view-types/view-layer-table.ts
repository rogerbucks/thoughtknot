// The table of views by layer (editor spec §77, view_says_layer; docs/design/semantic-layers-next.md, Part 2). One entry
// for each view type and panel: the layers it reads, its band, and whether it finds groups itself. It sits beside the
// list of view types (view-types.ts). The label function (view-label.ts) reads it. The graph card shows that label (card-layer-label.ts).
// A layer is named by its block, as D-21 says: Things, Kinds, Lists, Numbers and Questions. Host-free and pure.
import type { ViewType } from './view-types.ts';

/** The five layers, named by their blocks. */
export const VIEW_BLOCKS = ['things', 'kinds', 'lists', 'numbers', 'questions'] as const;
/** One of the five layers. */
export type ViewBlock = (typeof VIEW_BLOCKS)[number];

/** The four bands of presentation. */
export const VIEW_BANDS = ['story', 'screen', 'layout', 'looks'] as const;
/** One of the four bands. */
export type ViewBand = (typeof VIEW_BANDS)[number];

/** The part of a mixed view that reads a layer of its own. */
export type ViewPart =
  | 'cells'
  | 'calculated-columns'
  | 'totals-row'
  | 'properties'
  | 'value-types'
  | 'calculated-values'
  | 'index-rows'
  | 'facet-totals'
  | 'saved-filter';

/** The panels and other views that are not a view type or a diagram type. */
export const PANEL_IDS = [
  'graph',
  'board',
  'sketch',
  'schema',
  'details',
  'overview',
  'dataset-table',
  'named-view',
  'filter-panel',
  'rules',
  'intent-overlay',
  'claude-show',
  'claude-present',
  'claude-decide',
  'shared-page',
  'paths',
  'play',
  'explore',
  'quick-info',
  'mini-map',
  'space',
  'bends',
  'semantic-zoom',
  'flow-motion',
  'certainty',
  'box-images',
  'group-by',
  'level-clouds',
  'level-roads',
  'level-colours',
  'picture-for-readers',
  'proposal',
  'changes',
  'editor',
  'process-debugger',
  'bases-graph',
] as const;
/** One panel or other view. */
export type PanelId = (typeof PANEL_IDS)[number];

/**
 * The diagram types, as style-graph.ts's DIAGRAM_TYPES. Copied, not imported, so the view types never depend on the
 * style area, which already depends on them. A test checks the two lists match.
 */
export const DIAGRAM_IDS = ['network', 'tree', 'flow', 'radial', 'lanes', 'timeline', 'table'] as const;
/** One diagram type. */
export type DiagramId = (typeof DIAGRAM_IDS)[number];

/** What names an entry: a view type, a diagram type or a panel. */
export type ViewId = ViewType | DiagramId | PanelId;

/** A view's reading of the layers. */
export interface ViewLayerEntry {
  /** The layers whose lines hold the data it shows. Empty when it shows none of them. */
  layers: readonly ViewBlock[];
  /** The band it belongs to. */
  band: ViewBand;
  /** Whether it works out groups for itself, which are not a written list. */
  finds: boolean;
  /** For a mixed view: which part reads which layer. */
  parts?: readonly { part: ViewPart; layer: ViewBlock }[];
  /** It takes its layers from the view it shows or draws. */
  borrows?: true;
  /** What it reads when that is not a layer: a run of a process, notes from the host, or a count. */
  other?: 'run' | 'notes' | 'count';
}

const T: readonly ViewBlock[] = ['things'];
const ALL: readonly ViewBlock[] = VIEW_BLOCKS;
/** A view of things only, in `band`; `finds` when it works out groups. */
const things = (band: ViewBand, finds = false): ViewLayerEntry => ({ layers: T, band, finds });
/** A view of presentation only: no layer of meaning. */
const bare = (band: ViewBand): ViewLayerEntry => ({ layers: [], band, finds: false });
/** A view that takes its layers from the view it shows. */
const borrowed = (band: ViewBand): ViewLayerEntry => ({ layers: [], band, finds: false, borrows: true });

/**
 * Each view and panel, with its layers, its band and whether it finds groups. The 15 mark views follow the owner's
 * choice of 1 Dec 2026. Matrix, treemap, grid, plan, centroid and density are screens. The other nine are layouts.
 */
export const VIEW_LAYER_TABLE: Readonly<Record<ViewId, ViewLayerEntry>> = {
  // the 15 mark views (view-types.ts)
  matrix: things('screen', true),
  treemap: things('screen', true),
  chord: things('layout', true),
  ego: things('layout'),
  force: things('layout'),
  density: { ...things('screen', true), other: 'count' },
  block: things('layout'),
  plan: things('screen'),
  centroid: things('screen', true),
  containment: things('layout'),
  arc: things('layout', true),
  hive: things('layout', true),
  grid: things('screen', true),
  map: things('layout'),
  pole: things('layout'),
  // the diagram types of a graph (style-graph.ts)
  network: things('layout'),
  tree: things('layout'),
  flow: things('layout'),
  radial: things('layout'),
  lanes: things('layout'),
  timeline: things('screen'),
  table: {
    layers: ['things', 'numbers'],
    band: 'screen',
    finds: false,
    parts: [
      { part: 'cells', layer: 'things' },
      { part: 'calculated-columns', layer: 'numbers' },
      { part: 'totals-row', layer: 'numbers' },
    ],
  },
  // the screens and panels
  graph: things('screen'),
  board: bare('screen'),
  sketch: bare('screen'),
  schema: { layers: ['kinds'], band: 'screen', finds: false },
  details: {
    layers: ['things', 'kinds', 'numbers'],
    band: 'screen',
    finds: false,
    parts: [
      { part: 'properties', layer: 'things' },
      { part: 'value-types', layer: 'kinds' },
      { part: 'calculated-values', layer: 'numbers' },
    ],
  },
  overview: {
    layers: ['things', 'numbers', 'questions'],
    band: 'screen',
    finds: false,
    parts: [
      { part: 'index-rows', layer: 'things' },
      { part: 'facet-totals', layer: 'numbers' },
      { part: 'saved-filter', layer: 'questions' },
    ],
  },
  'dataset-table': { layers: ['numbers'], band: 'screen', finds: false },
  'named-view': { layers: ['questions'], band: 'screen', finds: false },
  'filter-panel': { layers: ['questions'], band: 'screen', finds: false },
  rules: { layers: ['questions'], band: 'looks', finds: false },
  'intent-overlay': { layers: ['questions'], band: 'looks', finds: false },
  'claude-show': { layers: ['questions'], band: 'screen', finds: false },
  'claude-present': { layers: ['questions'], band: 'story', finds: false },
  'claude-decide': { layers: ['questions'], band: 'screen', finds: false },
  'shared-page': { layers: ['questions'], band: 'screen', finds: false },
  paths: things('story'),
  play: things('story'),
  explore: things('layout'),
  'quick-info': things('screen'),
  'mini-map': things('screen'),
  space: borrowed('layout'),
  bends: bare('layout'),
  'semantic-zoom': bare('layout'),
  'flow-motion': bare('looks'),
  certainty: things('looks'),
  'box-images': bare('looks'),
  'group-by': things('layout', true),
  'level-clouds': things('layout', true),
  'level-roads': things('layout', true),
  'level-colours': things('looks', true),
  'picture-for-readers': borrowed('screen'),
  proposal: { layers: ALL, band: 'screen', finds: false },
  changes: { layers: ALL, band: 'screen', finds: false },
  editor: { layers: ALL, band: 'screen', finds: false },
  'process-debugger': { layers: [], band: 'screen', finds: false, other: 'run' },
  'bases-graph': { layers: [], band: 'screen', finds: false, other: 'notes' },
};
