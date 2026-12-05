// A graph from outside the vault: from a plug-in, a repository or a parcel (ES§77, outside_graph_limited). It is read
// with no source resolved and every named place refused, and it may bring things and links only.
// - A block that draws FROM another place, or holds a `use` line, is not read: no source is fetched or resolved.
// - A block that is not a graph of things and links is left out. That covers a schema, a style, a step, a board and a
//   layout. It covers notation blocks of kinds, lists, numbers, questions, a story, a screen or looks.
// - An item that is not a thing or a link is left out: SET and MATCH.
// - So is an item with a property that names a place. That is a file, an icon, a theme or an address, or a value
//   shaped like a path or a web address. Unsure is refused.
// - What was left out is said by block and line, never by its text, so no place a graph names is shown.
import { blankText, items, without } from './block-items.ts';
import { gqlBlocks, graphOfBlock, isSourceBlock, isStepBlock } from './blocks.ts';
import { readNote } from './drawing.ts';
import type { NoteReading } from './note-reading.ts';
import { word } from './words.ts';

/** Where a graph came from. */
export type OutsideOrigin = 'plug-in' | 'repository' | 'parcel';

/** What was left out of a block, and why. `line` is 1-based in the block; 0 when the whole block went. */
export interface OutsideLeft {
  block: number;
  line: number;
  why: 'source' | 'place' | 'layer' | 'items';
  /** The sentence from the catalogue; it never holds the text that was left out. */
  said: string;
}

/** A graph from outside, as read: the blocks kept with their places taken out, what they read as, and what was left. */
export interface OutsideRead {
  origin: OutsideOrigin;
  texts: string[];
  reading: NoteReading;
  left: OutsideLeft[];
}

/** A property name that names a place, in any case. */
const PLACE_KEYS = new Set([
  'file',
  'icon',
  'theme',
  'source',
  'use',
  'url',
  'uri',
  'href',
  'src',
  'path',
  'folder',
  'address',
]);
/** A notation block that is not Things: its name in the graph line. */
const OTHER_LAYER = /^\s*\/\/\s*graph:[^\n]*[·|]\s*(Kinds|Lists|Numbers|Questions|Story|Screen|Layout|Looks)\b/i;
/** A notation `use` line, read only in Kinds or Lists but refused wherever it is. */
const USE_LINE = /^\s*use\s/im;
const KEY = /[{,]\s*([A-Za-z_]\w*)\s*:/g;
const STRING = /'((?:[^'\\\n]|\\[^\n])*)'/g;
const KEYWORD = /^\s*(SET|MATCH)(?![A-Za-z])/i;

/** Whether a value is shaped like a place: a path out of the vault, a drive, a home folder, or an address with a scheme. */
export const looksLikePlace = (value: string): boolean =>
  /^\s*[/\\~]/.test(value) ||
  /^\s*[A-Za-z]:[/\\]/.test(value) ||
  /^\s*[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value) ||
  /^\s*(file|https?|ftp):/i.test(value) ||
  /^\s*\.\.?([/\\]|$)/.test(value) ||
  /(^|[/\\])\.\.([/\\]|$)/.test(value);

/** Whether one item names a place, by a property's name or by what a text value looks like. */
function namesPlace(item: string): boolean {
  const blanked = blankText(item);
  for (const m of blanked.matchAll(KEY)) if (PLACE_KEYS.has((m[1] ?? '').toLowerCase())) return true;
  for (const m of item.matchAll(STRING)) if (looksLikePlace(m[1] ?? '')) return true;
  return false;
}

/**
 * A graph's text from outside, read as a graph from outside is read. `text` is a note, whose gql blocks are read, or one
 * graph block as a file holds it. Nothing is fetched. A block's line is counted from its graph line.
 */
export function readOutside(text: string, origin: OutsideOrigin): OutsideRead {
  const { texts, left } = limitOutside(text, origin);
  return { origin, texts, reading: readNote(texts, undefined, []), left };
}

/** The blocks of a graph from outside that may be read, and what was left out. Nothing is read from them yet. */
export function limitOutside(text: string, origin: OutsideOrigin): { texts: string[]; left: OutsideLeft[] } {
  const found = gqlBlocks(text);
  const blocks = found.length ? found.map((b) => b.text) : [text];
  const left: OutsideLeft[] = [];
  const texts: string[] = [];
  const say = (block: number, line: number, why: OutsideLeft['why']) => {
    const key = `outside.left.${why}` as const;
    left.push({ block, line, why, said: word(key, { block: block + 1, line, origin }) });
  };
  blocks.forEach((block, n) => {
    if (isSourceBlock(block) || USE_LINE.test(block)) return say(n, 0, 'source');
    const first = block.split('\n').find((l) => l.trim()) ?? '';
    // a block with no graph line, as a repository's notes often hold, draws nothing and is only filtered by item
    const named = /^\s*\/\/\s*graph:/.test(first);
    if (OTHER_LAYER.test(first) || isStepBlock(block) || (named && graphOfBlock(block) === null))
      return say(n, 0, 'layer');
    const all = items(block);
    const lineOf = (from: number) => block.slice(0, from).split('\n').length;
    const drop = all.filter((it) => {
      const written = block.slice(it.from, it.to);
      const blanked = blankText(written);
      const notPath =
        KEYWORD.test(blanked) ||
        !blanked
          .replace(/^\s*INSERT(?![A-Za-z])/i, '')
          .trimStart()
          .startsWith('(');
      const why = notPath ? 'items' : namesPlace(written) ? 'place' : null;
      if (why) say(n, lineOf(it.from), why);
      return why !== null;
    });
    texts.push(drop.length ? without(block, all, drop) : block);
  });
  return { texts, left };
}
