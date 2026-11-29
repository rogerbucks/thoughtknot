// The board graph (editor spec §45, board_is_text and board_checked): a whiteboard kept as its own gql block in the
// note, `// graph: ideas · BOARD ON trip`. Each item is a thing of one board kind, with its place, size, text and style
// as properties; each connector is a CONNECTS link. It is read with the reader the data is read with, checked, and
// written back in one fixed form. So the note's text stays the only store, and every board edit is a change to it.
import gs from '@thoughtknot/graph-spec';
import type { Value } from '@thoughtknot/graph-spec';
import { boardOf } from './blocks.ts';
import { pluginKind, pluginKindNames } from './board-plugins.ts';
import { quoted } from './lock.ts';
import type { Problem } from './note-reading.ts';
import { readBlocks, REREAD_BUDGET } from './partial-read.ts';
import { word } from './words.ts';
import { writtenIn } from './written-things.ts';

export { boardOf };

/** The kinds of item a board holds. A plug-in may add more later (board_item_plugins). */
export const BOARD_KINDS = ['Sticky', 'Card', 'Text', 'Shape', 'Frame', 'Ink', 'Image', 'Glyph', 'View'] as const;

/** One kind of board item. */
export type BoardKind = (typeof BOARD_KINDS)[number];

/** One item on a board: its name in the block, kind, place (whole numbers) and what else it holds. */
export interface BoardItem {
  id: string;
  kind: BoardKind;
  /** The kind a plug-in added, as the board writes it, where it is one: `kind` is then the built-in it is like. */
  as?: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
  /** Which items are drawn over which: higher is on top. */
  layer?: number;
  text?: string;
  /** A design token, such as 'accent', never a colour of its own. */
  style?: string;
  /** The thing of the board's graph this item became (board_graph_linked). */
  graph?: string;
  /** The group this item belongs to: items with the same name move and layer as one (board_items). */
  group?: string;
  locked?: boolean;
  /** Any other property, kept as written, in the order written. */
  more: Record<string, Value>;
}

/** The ways a connector may be told to run from one item to the other. */
export const ROUTES = ['straight', 'elbow', 'curved'] as const;
/** One way a connector runs. */
export type Route = (typeof ROUTES)[number];
/** Where a connector may have an arrowhead: at its end, at both ends, or at neither. */
export const TIPS = ['end', 'both', 'none'] as const;
/** Where a connector has its arrowheads. */
export type Tips = (typeof TIPS)[number];

/** A connector between two items: a CONNECTS link, with its label, route and arrowheads where it has them. */
export interface Connector {
  from: string;
  to: string;
  label?: string;
  /** How it runs; without one it is straight, and bows round an item in its way. */
  route?: Route;
  /** Where its arrowheads are; without it, one at its end. */
  tips?: Tips;
}

/**
 * A named layer of a board (board_layers): `(notes:Layer {name: 'Notes', order: 1})`. An item is in it by its
 * `in_layer` property. A layer holds no place, so every view can show it.
 */
export interface BoardLayer {
  id: string;
  name: string;
  /** Which layers are drawn over which: higher is on top. Items in no layer are at 0. */
  order: number;
  hidden?: boolean;
  locked?: boolean;
  /** Shown over every view of the board's graph too, as drawings are (board_layers_over). */
  over?: boolean;
  /** Any other property, kept as written, in the order written. */
  more: Record<string, Value>;
}

/** A board as read from its block. */
export interface Board {
  name: string;
  /** The graph its items decompose into, or null for a free board. */
  on: string | null;
  items: BoardItem[];
  connectors: Connector[];
  /** Its named layers, in the order written; left out when it has none. */
  layers?: BoardLayer[];
}

// the properties every item may have, in the order they are written
const NUMBERS = ['x', 'y', 'w', 'h', 'layer'] as const;
const TEXTS = ['text', 'style', 'graph', 'group'] as const;
const OWN = new Set<string>([...NUMBERS, ...TEXTS, 'locked']);
const KINDS = new Set<string>(BOARD_KINDS);

/**
 * The board a block holds, with its problems. `things` are the names of the things in the board's graph. Each item's
 * link is checked against them, and not checked when they are not given. `block` is the block's place in the note, for
 * the problems. Whatever can be read is on the board, so it can still be drawn; nothing is ever written to the note.
 */
export function readBoard(text: string, things?: Set<string>, block = 0): { board: Board; problems: Problem[] } {
  return readItems(
    text,
    boardOf(text),
    new Set([...KINDS, ...pluginKindNames()]),
    (kind, id) => ({
      code: 'GN901',
      message: word('board.kind-unknown', { kind, id }),
      fix: word('board.kind-unknown.fix', { kinds: [...BOARD_KINDS, ...pluginKindNames()].join(', ') }),
    }),
    things,
    block,
    true,
  );
}

/** The problem of an item whose kind a block does not hold: its code, what is wrong and its fix. */
export type KindProblem = (kind: string, id: string) => { code: string; message: string; fix: string };

/**
 * The items a block holds, read as a board's are, with their problems. `line` is what its graph line says. `kinds` are
 * the kinds of item it may hold, and `unknown` is the problem of any other kind. Drawings over a graph (sketch.ts) are
 * read with it too, with fewer kinds.
 */
export function readItems(
  text: string,
  line: { name: string; on: string | null } | null,
  kinds: ReadonlySet<string>,
  unknown: KindProblem,
  things?: Set<string>,
  block = 0,
  layered = false,
): { board: Board; problems: Problem[] } {
  const board: Board = { name: line?.name ?? '', on: line?.on ?? null, items: [], connectors: [] };
  const read = readBlocks([text], [], REREAD_BUDGET, () => 'data');
  const problems: Problem[] = read.problems
    .filter((p) => p.severity !== 'hint')
    .map((p) => ({ ...p, graph: board.name, block }));
  const problem = (at: number, code: string, message: string, fix: string) =>
    problems.push({ graph: board.name, block, line: at, severity: 'error', code, message, fix });
  // the line each thing is written on, the first time it is written
  const lineOf = new Map<string, number>();
  const lineAt = linesOfText(text);
  for (const w of writtenIn(text))
    if (w.writes && w.variable && !lineOf.has(w.variable.name)) lineOf.set(w.variable.name, lineAt(w.open));
  const graph = gs.worldFromStore(read.store)[board.name];
  for (const [id, [labels, props]] of graph?.nodes ?? []) {
    const at = lineOf.get(id) ?? 1;
    if (layered && labels.size === 1 && labels.has('Layer')) {
      (board.layers ??= []).push(layerRead(id, props));
      continue;
    }
    const kind = [...labels].find((l) => kinds.has(l));
    if (!kind || labels.size !== 1) {
      const { code, message, fix } = unknown([...labels].join(':') || '(none)', id);
      problem(at, code, message, fix);
      continue;
    }
    const whole = (v: Value | undefined) => typeof v === 'number' && Number.isInteger(v);
    if (!whole(props.x) || !whole(props.y)) problem(at, 'GN902', word('board.place', { id }), word('board.place.fix'));
    const own = layered ? pluginKind(kind) : undefined; // a plug-in's kind, read as the built-in it is like
    const item: BoardItem = {
      id,
      kind: (own?.like ?? kind) as BoardKind,
      x: placeOf(props.x),
      y: placeOf(props.y),
      more: {},
    };
    if (own) item.as = own.name;
    for (const key of NUMBERS.slice(2)) if (typeof props[key] === 'number') item[key] = Math.round(props[key]);
    for (const key of TEXTS) if (typeof props[key] === 'string') item[key] = props[key];
    if (typeof props.locked === 'boolean') item.locked = props.locked;
    // the reader gives each thing its name as id too: that is not a property of the item
    for (const [key, v] of Object.entries(props)) if (!OWN.has(key) && !(key === 'id' && v === id)) item.more[key] = v;
    if (item.graph !== undefined && things && board.on && !things.has(item.graph))
      problem(
        at,
        'GN903',
        word('board.link-gone', { id, thing: item.graph, graph: board.on }),
        word('board.link-gone.fix', { thing: item.graph, graph: board.on }),
      );
    board.items.push(item);
  }
  const held = new Set(board.items.map((i) => i.id));
  const seen = new Map<string, number>();
  for (const [from, type, to, props] of graph?.edges ?? []) {
    const nth = (seen.get(type) ?? 0) + 1;
    seen.set(type, nth);
    if (type !== 'CONNECTS') {
      problem(linkLine(text, type, nth), 'GN904', word('board.link-kind', { type }), word('board.link-kind.fix'));
      continue;
    }
    if (!held.has(from) || !held.has(to)) continue;
    const c: Connector = { from, to };
    if (typeof props.label === 'string') c.label = props.label;
    if (ROUTES.includes(props.route as Route)) c.route = props.route as Route;
    if (props.tips === 'both' || props.tips === 'none') c.tips = props.tips;
    board.connectors.push(c);
  }
  problems.sort((a, b) => a.line - b.line);
  return { board, problems };
}

/** A layer as read from its thing: a name not written is its id, an order not written is 1. */
function layerRead(id: string, props: Record<string, Value>): BoardLayer {
  const layer: BoardLayer = { id, name: typeof props.name === 'string' ? props.name : id, order: 1, more: {} };
  if (typeof props.order === 'number' && Number.isFinite(props.order)) layer.order = Math.round(props.order);
  if (props.hidden === true) layer.hidden = true;
  if (props.locked === true) layer.locked = true;
  if (props.over === true) layer.over = true;
  const own = new Set(['name', 'order', 'hidden', 'locked', 'over']);
  for (const [key, v] of Object.entries(props)) if (!own.has(key) && !(key === 'id' && v === id)) layer.more[key] = v;
  return layer;
}

/** One layer written as GQL, in the one fixed order. Showing and unlocked are not written. */
export function layerGql(layer: BoardLayer): string {
  const props = [`name: ${quoted(layer.name)}`, `order: ${layer.order}`];
  if (layer.hidden) props.push(`hidden: ${layer.hidden}`);
  if (layer.locked) props.push(`locked: ${layer.locked}`);
  if (layer.over) props.push(`over: ${layer.over}`);
  for (const [key, v] of Object.entries(layer.more)) props.push(`${key}: ${valueGql(v)}`);
  return `(${layer.id}:Layer {${props.join(', ')}})`;
}

/** A place read as the nearest whole number; a place not written, or not a number, is 0. */
const placeOf = (v: Value | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0);

/**
 * The line (1-based) of each place in `text`, found by halving among its line breaks. So finding the line of every
 * thing of a block of 5,000 does not read the block 5,000 times (board_speed).
 */
function linesOfText(text: string): (at: number) => number {
  const breaks: number[] = [];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) breaks.push(i);
  return (at) => {
    let lo = 0,
      hi = breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((breaks[mid] as number) < at) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
}

/** The line the nth link of a type is written on (1-based), or 1 when it cannot be found. */
function linkLine(text: string, type: string, nth: number): number {
  const lines = text.split('\n');
  let count = 0;
  for (let i = 0; i < lines.length; i++) if ((lines[i] ?? '').includes(`[:${type}`) && ++count === nth) return i + 1;
  return 1;
}

/** A property value written as GQL. */
function valueGql(v: Value): string {
  if (typeof v === 'string') return quoted(v);
  if (Array.isArray(v)) return `[${v.map(valueGql).join(', ')}]`;
  if (v instanceof gs.GTime) return `${v.kind.toUpperCase()} ${quoted(v.s)}`;
  return String(v);
}

/** One item written as GQL, its properties in the one fixed order: its own first, then the rest as written. */
export function itemGql(item: BoardItem): string {
  const props: string[] = [];
  for (const key of NUMBERS) if (item[key] !== undefined) props.push(`${key}: ${item[key]}`);
  for (const key of TEXTS) if (item[key] !== undefined) props.push(`${key}: ${quoted(item[key])}`);
  if (item.locked !== undefined) props.push(`locked: ${item.locked}`);
  for (const [key, v] of Object.entries(item.more)) props.push(`${key}: ${valueGql(v)}`);
  return `(${item.id}:${item.as ?? item.kind} {${props.join(', ')}})`;
}

/**
 * A board written as its block, in the one fixed form: the board line, each layer and each item on a line, then each
 * connector.
 */
export function writeBoard(board: Board): string {
  const head = `// graph: ${board.name} · BOARD${board.on ? ` ON ${board.on}` : ''}`;
  const lines = [
    ...(board.layers ?? []).map(layerGql),
    ...board.items.map(itemGql),
    ...board.connectors.map((c) => {
      const props = [
        ...(c.label !== undefined ? [`label: ${quoted(c.label)}`] : []),
        ...(c.route ? [`route: '${c.route}'`] : []),
        ...(c.tips && c.tips !== 'end' ? [`tips: '${c.tips}'`] : []),
      ];
      return `(${c.from})-[:CONNECTS${props.length ? ` {${props.join(', ')}}` : ''}]->(${c.to})`;
    }),
  ];
  return [head, ...lines.map((l, i) => (i < lines.length - 1 ? `${l},` : l))].join('\n');
}

/**
 * The block with one item moved to a new place, rounded to whole numbers. Only that item's own text changes, written
 * in the fixed form; everything else in the block, its notes and comments too, stays as it was. A block that does not
 * hold the item is given back as it was.
 */
export function moveItem(text: string, id: string, x: number, y: number): string {
  const item = readBoard(text).board.items.find((i) => i.id === id);
  const w = writtenIn(text).find((t) => t.writes && t.variable?.name === id);
  if (!item || !w) return text;
  const moved = itemGql({ ...item, x: Math.round(x), y: Math.round(y) });
  return text.slice(0, w.open) + moved + text.slice(w.close + 1);
}
