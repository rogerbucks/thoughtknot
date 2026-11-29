// The plug-in points for board item kinds and templates (editor spec ES§45, board_item_plugins): `boardkinds` and
// `boardtemplates`. Each addition is checked as it is added, as every point's is (plugins.ts). A kind is refused when:
// - its name is not one capitalised word, or is a built-in kind's;
// - it is like no built-in kind a person can write, or says nothing;
// - its size is not positive, or its hue is not one of the style's.
// A template is refused when its id is not its plug-in's, it has no name, or its board does not read cleanly.
import { BOARD_KINDS, readItems } from './board.ts';
import { BOARD_KIND_BASES, type PluginBoardKind, type PluginBoardTemplate } from './board-plugins.ts';
import { shelf, type Shelf } from './plugin-shelf.ts';
import { STYLE_HUES } from './style-graph.ts';

/** The board points a plug-in is given, when its manifest names them. */
export interface BoardPoints {
  /** Item kinds of its own, drawn and edited like a built-in kind (board-plugins.ts). */
  boardkinds?: { add: (kind: PluginBoardKind) => void };
  /** Templates of its own, each a board written as text. */
  boardtemplates?: { add: (template: PluginBoardTemplate) => void };
}

/** What a registry says of the board points: what was added to each, in the order added. */
export interface BoardPluginCalls {
  boardKinds: () => PluginBoardKind[];
  boardTemplates: () => PluginBoardTemplate[];
}

const NAME = /^[A-Z][A-Za-z0-9]*$/;
const WORD = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const positive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Why the kind `k` is refused, given who added each kind's name so far; or null. */
export function boardKindProblem(k: PluginBoardKind, _plugin: string, taken: Map<string, string>): string | null {
  if (typeof k.name !== 'string' || !NAME.test(k.name))
    return `the board kind "${k.name}" must be one word starting with a capital, such as Poll`;
  if ((BOARD_KINDS as readonly string[]).includes(k.name) || k.name === 'Layer')
    return `the board kind ${k.name} is a built-in kind's name`;
  if (!(BOARD_KIND_BASES as readonly string[]).includes(k.like))
    return `the board kind ${k.name} must be like one of ${BOARD_KIND_BASES.join(', ')}`;
  if (typeof k.said !== 'string' || !k.said.trim()) return `the board kind ${k.name} must have said words`;
  if (k.size !== undefined && !(positive(k.size?.w) && positive(k.size?.h)))
    return `the board kind ${k.name} must have a size above nothing`;
  if (k.hue !== undefined && !STYLE_HUES.includes(k.hue))
    return `the board kind ${k.name} must have a hue of the style: ${STYLE_HUES.join(', ')}`;
  const by = taken.get(k.name);
  return by ? `the board kind ${k.name} is added already by ${by}` : null;
}

/** Why the template `t` of `plugin` is refused, given the kinds a board may hold and who added each id; or null. */
export function boardTemplateProblem(
  t: PluginBoardTemplate,
  plugin: string,
  taken: Map<string, string>,
  kinds: readonly PluginBoardKind[],
): string | null {
  const id = String(t.id);
  if (!id.startsWith(`${plugin}.`) || !WORD.test(id.slice(plugin.length + 1)))
    return `the board template "${id}" is not named ${plugin}.<word>`;
  if (typeof t.name !== 'string' || !t.name.trim()) return `the board template ${id} must have a name`;
  const held = new Set<string>([...BOARD_KINDS, ...kinds.map((k) => k.name)]);
  const unknown = (kind: string) => ({ code: 'GN901', message: `an item of kind ${kind}`, fix: '' });
  const read = typeof t.board === 'string' ? readItems(t.board, null, held, unknown, undefined, 0, true) : null;
  if (!read || read.problems.length)
    return `the board template ${id} has a board that does not read: ${read?.problems[0]?.message ?? 'no text'}`;
  const by = taken.get(id);
  return by ? `the board template ${id} is added already by ${by}` : null;
}

/** A point's additions, checked by `problem` and kept aside on `mine` until the plug-in has registered. */
type OnShelf = <T>(
  mine: Shelf<T>,
  all: Shelf<T>,
  problem: (t: T, plugin: string, taken: Map<string, string>) => string | null,
) => { add: (t: T) => void };

/** The registry's own shelves for the board points, and what it says of them. */
export function boardShelves() {
  const kinds = shelf<PluginBoardKind>('name');
  const templates = shelf<PluginBoardTemplate>('id');
  const calls: BoardPluginCalls = {
    boardKinds: () => kinds.items.map((k) => ({ ...k })),
    boardTemplates: () => templates.items.map((t) => ({ ...t })),
  };
  return { kinds, templates, calls };
}

/** The board points one plug-in is given, from those its manifest `uses`. */
export function boardPoints(
  uses: (point: 'boardkinds' | 'boardtemplates') => boolean,
  onShelf: OnShelf,
  all: ReturnType<typeof boardShelves>,
): BoardPoints {
  const mine = shelf<PluginBoardKind>('name');
  const points: BoardPoints = {};
  if (uses('boardkinds')) points.boardkinds = onShelf(mine, all.kinds, boardKindProblem);
  if (uses('boardtemplates'))
    points.boardtemplates = onShelf(shelf<PluginBoardTemplate>('id'), all.templates, (t, plugin, taken) =>
      boardTemplateProblem(t, plugin, taken, [...all.kinds.items, ...mine.items]),
    );
  return points;
}
