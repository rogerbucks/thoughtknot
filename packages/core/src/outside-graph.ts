// A graph from outside the vault: from a plug-in, a repository or a parcel (ES§77, outside_graph_limited). It is read
// with no source resolved and every named place refused, and it may bring things and links only.
// - A block that draws FROM another place, or holds a `use` line, is not read: no source is fetched or resolved.
// - A block that is not a graph of things and links is left out. That covers a schema, a style, a step, a board and a
//   layout. It covers notation blocks of kinds, lists, numbers, questions, a story, a screen or looks.
// - An item that is not a thing or a link is left out: SET and MATCH.
// - So is an item with a property that names a place. That is a file, an icon, a theme or an address, or a value
//   shaped like a path or a web address. Unsure is refused.
// - What was left out is said by block and line, never by its text, so no place a graph names is shown.
import gs from '@thoughtknot/graph-spec';
import { blankText, items, lineIndex, without } from './block-items.ts';
import { dataKind, firstLine, gqlBlocks, isGraphLine, isSourceBlock, isStepBlock } from './blocks.ts';
import { readNote } from './drawing.ts';
import type { NoteReading } from './note-reading.ts';
import { S, SPACE, trim, trimStart } from './whitespace.ts';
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
/** A notation block that is not Things: its name in the graph line, read with whitespace as GQL names it (GS§3). */
const OTHER_LAYER = new RegExp(
  `^${S}*//${S}*graph:[^\\n]*[·|]${S}*(Kinds|Lists|Numbers|Questions|Story|Screen|Layout|Looks)(?![\\p{L}\\p{N}_])`,
  'iu',
);
/** Whitespace within one line: a pattern built on it never runs across lines, however many blank ones there are. */
const INLINE = `[${SPACE.replace('\n', '')}]`;
/** A notation `use` line, read only in Kinds or Lists but refused wherever it is. */
const USE_LINE = new RegExp(`^${INLINE}*use${S}`, 'im');
const KEYWORD = new RegExp(`^${S}*(SET|MATCH)(?![A-Za-z])`, 'i');
const INSERT = new RegExp(`^${S}*INSERT(?![A-Za-z])`, 'i');
/** The schemes that name a place, refused even with a space after them. */
const SCHEMES = /^(javascript|vbscript|data|file|https?|ftp|mailto|obsidian|blob)$/i;
/** A host and then a path, with no scheme: `example.org/x.png`. */
const HOST_PATH = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}[\p{L}\p{N}-]*(?::\d+)?[/\\]/u;
const HAS_SPACE = new RegExp(`[${SPACE}]`);

/**
 * Whether a value is shaped like a place. It is judged as a reader would see it: compatibility forms made plain, and
 * control and format characters taken out. A place is a path from the root, a drive or the home folder. It is also a
 * scheme, a part that starts with a dot, a wiki link, or a host followed by a path. Unsure is refused.
 */
export function looksLikePlace(value: string): boolean {
  const v = trim(value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, ''));
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(v)?.[1];
  // a scheme in a value of one word, a drive letter, or a scheme known to name a place even with words after it
  const named = scheme !== undefined && (scheme.length === 1 || SCHEMES.test(scheme) || !HAS_SPACE.test(v));
  return named || /^[/\\~]/.test(v) || /(^|[/\\])\./.test(v) || v.includes('[[') || HOST_PATH.test(v);
}

/** A text value as the reader reads it, its escapes undone; null when the reader cannot read it. */
function decoded(raw: string): string | null {
  try {
    const store = gs.read([`// graph: g\n(q {v: ${raw}})\n`]) as unknown as {
      graphs: Record<string, { nodes: Map<string, { props: Record<string, unknown> }> } | undefined>;
    };
    const v = [...(store.graphs.g?.nodes.values() ?? [])][0]?.props.v;
    return typeof v === 'string' ? v : null;
  } catch {
    return null;
  }
}

/**
 * Whether one item names a place, by a property's name or by what a text value reads as. Keys and values are taken from
 * the reader's own tokens, so whitespace and escapes are read as the reader reads them. An item it cannot read is refused.
 */
function namesPlace(item: string): boolean {
  let t: ReturnType<typeof gs.tokens>;
  try {
    t = gs.tokens(item);
  } catch {
    return true;
  }
  return t.some((tok, i) => {
    const key = tok[0] === 'id' && /^[{,]$/.test(t[i - 1]?.[1] ?? '') && t[i + 1]?.[1] === ':';
    if (key && PLACE_KEYS.has(tok[3].normalize('NFKC').toLowerCase())) return true;
    if (tok[0] !== 'str') return false;
    const value = decoded(tok[1]);
    return value === null || looksLikePlace(value);
  });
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
    // a block with no graph line, as a repository's notes often hold, draws nothing and is only filtered by item
    if (OTHER_LAYER.test(firstLine(block)) || isStepBlock(block) || (isGraphLine(block) && dataKind(block) !== 'data'))
      return say(n, 0, 'layer');
    const all = items(block);
    const lineOf = lineIndex(block);
    const drop = all.filter((it) => {
      const written = block.slice(it.from, it.to);
      const blanked = blankText(written);
      const notPath = KEYWORD.test(blanked) || !trimStart(blanked.replace(INSERT, '')).startsWith('(');
      const why = notPath ? 'items' : namesPlace(written) ? 'place' : null;
      if (why) say(n, lineOf(it.from), why);
      return why !== null;
    });
    texts.push(drop.length ? without(block, all, drop) : block);
  });
  return { texts, left };
}
