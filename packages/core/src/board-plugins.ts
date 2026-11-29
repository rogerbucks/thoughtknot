// Board item kinds and templates a plug-in adds (editor spec §45, board_item_plugins). They come through the plug-in
// interface, as diagram types do: its `boardkinds` and `boardtemplates` points (plugins.ts). Both are data alone, so a
// plug-in run apart adds them as well as one run in the host.
// - A kind has its own name, as a board writes it, and is drawn, edited and said like a built-in kind it names. It may
//   have its own size and hue, a design token's, never a colour of its own.
// - A template is a board written as text, which starts a board as a built-in template does (board-templates.ts).
// The host hands the board what its plug-ins added with `useBoardPlugins`. Pure and host-free.

/** The built-in kinds a plug-in's kind may be drawn and edited like. */
export const BOARD_KIND_BASES = ['Sticky', 'Card', 'Text', 'Shape', 'Frame'] as const;

/** An item kind a plug-in adds. */
export interface PluginBoardKind {
  /** Its name, as a board writes it: a capitalised word no built-in kind has, such as `Poll`. */
  name: string;
  /** The built-in kind it is drawn, edited and laid out like. */
  like: (typeof BOARD_KIND_BASES)[number];
  /** What it is called, in words: its kind in the outline and to a screen reader. */
  said: string;
  /** Its size where an item of it has none written; else the size of the kind it is like. */
  size?: { w: number; h: number };
  /** A hue of the style, such as 'purple': its fill and line where an item has no style of its own. */
  hue?: string;
}

/** A template a plug-in adds. */
export interface PluginBoardTemplate {
  /** Its own name, lower case: `acme.kanban`. */
  id: string;
  /** Its name, in words, as a person picks it. */
  name: string;
  /** The board it starts, written as a board block's text. */
  board: string;
}

let kinds = new Map<string, PluginBoardKind>();
let templates = new Map<string, PluginBoardTemplate>();

/** Hands the board the kinds and templates the host's plug-ins added; each call replaces what the last one gave. */
export function useBoardPlugins(given: {
  kinds?: readonly PluginBoardKind[];
  templates?: readonly PluginBoardTemplate[];
}): void {
  kinds = new Map((given.kinds ?? []).map((k) => [k.name, { ...k }]));
  templates = new Map((given.templates ?? []).map((t) => [t.id, { ...t }]));
}

/** The kind a plug-in added under `name`, or undefined. */
export const pluginKind = (name: string): PluginBoardKind | undefined => kinds.get(name);

/** The names of the kinds the plug-ins added, in the order added. */
export const pluginKindNames = (): string[] => [...kinds.keys()];

/** The template a plug-in added under `id`, or undefined. */
export const pluginTemplate = (id: string): PluginBoardTemplate | undefined => templates.get(id);

/** The templates the plug-ins added, in the order added. */
export const pluginTemplates = (): PluginBoardTemplate[] => [...templates.values()];
