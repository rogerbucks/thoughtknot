// The plain notation's words and marks, mirrored from the grammar file, and the reading of one name, value or quoted run.
// Part of the plain notation's reader: see ../notation.js.
'use strict';

const { S, N, isSpace, trim } = require('../whitespace.js');

// The notation's format, which its blocks name on their first line (decision D-03). Format 1, or none, is GQL.
const NOTATION_FORMAT = 2;
// The newest Graph Spec this reader implements, as the GQL header's SPEC_READ.
const SPEC_READ = 1;
// The nine blocks, Things first: the default when a graph line names none.
const BLOCKS = ['Things', 'Kinds', 'Lists', 'Numbers', 'Questions', 'Story', 'Screen', 'Layout', 'Looks'];
// The old role words, each the block it reads as, matched in its own case only (decision D-17).
/** @type {Record<string, string>} */
const OLD_WORDS = {
  SCHEMA: 'Kinds',
  QUERY: 'Questions',
  BOARD: 'Screen',
  SKETCH: 'Screen',
  LAYOUT: 'Layout',
  STYLE: 'Looks',
};
// The words the TAXONOMY and MODEL drafts used, never introduced: each names the block meant instead.
/** @type {Record<string, string>} */
const RETIRED = { TAXONOMY: 'Lists', MODEL: 'Numbers' };
// Words a graph line may carry that the GQL header gives a meaning: kept, and read by it alone.
const KEPT = new Set(['excerpt', 'CHANGE', 'schema', 'FROM', 'for']);
// The property lines under a line become, in the blocks that take a route.
/** @type {Record<string, string>} */
const ROUTES = { Questions: 'path', Story: 'highlight', Screen: 'arrow' };
// The tk links a line may name with no arrow, as Person matches foaf:Person, by block.
/** @type {Record<string, string[]>} */
const SENTENCE_LINKS = { Kinds: ['kind of', 'matches'], Lists: ['matches'] };
// The link type an entry under another is stored with, narrower to broader.
const UNDER = 'under';
// First values, tuned in SL2a (notation_limits). Apart from the GQL reader's LIMITS.nesting of paths.
const NOTATION_LIMITS = Object.freeze({ group_nesting: 16, list_depth: 32, subkind_chain: 32, use_chain: 8 });
// Each quote mark, and the mark that closes it.
/** @type {Record<string, string>} */
const QUOTES = { '"': '"', "'": "'", '“': '”', '‘': '’' };
/** @type {Record<string, string>} */
const CLOSE = { '{': '}', '(': ')', '[': ']' };
// The marks a quote may open after, besides a space and the line's start.
const OPENS_AFTER = ',;{}()[]:=>';
// The characters a run of an arrow is made of.
const DASHES = '-–—=';

// A block's first line, // graph: and what follows it.
const GRAPH_LINE = new RegExp(`^${S}*//${S}*graph:([^\n]*)$`);
// A graph's name: letters, digits and underscores, not starting with a digit.
const GRAPH_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
// The part of a graph line naming the format, as format 2.
const FORMAT = new RegExp(`^format${S}+(\\d+)(?:\\.\\d+)?$`);
// The part of a graph line naming the Graph Spec, as spec 1.0.
const SPEC = new RegExp(`^spec${S}+(\\d+)(?:\\.\\d+)?$`);
// decision D-07: a GQL line opens with INSERT, MATCH or SET as a word, with ( then a name then : or ), or with gql:
const GQL_START = new RegExp(`^(?:(?:INSERT|MATCH|SET)(?![A-Za-z0-9_])|\\(${S}*[A-Za-z_][A-Za-z0-9_]*${S}*[:)]|gql:)`);
// The gql: mark at the start of a GQL line, taken off before the GQL reader reads it.
const GQL_MARK = new RegExp(`^gql:${S}*`);
// A bullet, or a number of at most 9 digits then . or ), at the start of an item.
const MARKER = new RegExp(`^(?:[-*+]|(\\d{1,9})[.)])${S}+`);
// A use line, and the text after the word use.
const USE = new RegExp(`^use${S}+([^\n]*)$`);
// A use line's text naming a source and its version, as foaf@0.1.
const USE_VERSION = new RegExp(`^([A-Za-z_][A-Za-z0-9_-]*)@(${N}+)$`);
// A use line's text naming a source and its address, as foaf = https://xmlns.com/foaf/0.1/.
const USE_ADDRESS = new RegExp(`^([A-Za-z_][A-Za-z0-9_-]*)${S}*=${S}*(${N}+)$`);
// A use line's text naming a source alone.
const USE_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
// A word NAME:WORD, a term from source NAME.
const PREFIX = new RegExp(`^([A-Za-z][A-Za-z0-9_-]*):${N}`);
// A run of spaces of any kind.
const SPACES = new RegExp(`${S}+`, 'g');
// A run of spaces or underscores, one space in a name's key.
const RUNS = new RegExp(`(?:${S}|_)+`, 'g');
// A line ending in an arrow, which runs on to the next line.
const ENDS_IN_ARROW = /(?:[-–—=<]>|[→↔←]|<[-–—=]+)$/;
// the words that give a kind and properties (grammar file, notation.words): whole words, spaces round them, any case
const IS_A = new RegExp(`^${S}+is${S}+an?${S}+`, 'i');
// and a or and an, which adds a kind.
const AND_A = new RegExp(`^${S}+and${S}+an?${S}+`, 'i');
// with, which starts the properties.
const WITH = new RegExp(`^${S}+with${S}+`, 'i');
// kind of after is a, which in Kinds is the kind-of link.
const KIND_OF = new RegExp(`^kind${S}+of${S}+`, 'i');
// A number, kept as its text.
const NUMBER = /^-?\d+(?:\.\d+)?$/;
// A date, YYYY-MM-DD.
const DATE = /^(\d{4})-(\d\d)-(\d\d)$/;
// A time, H:MM or HH:MM, with :SS allowed.
const TIME = /^(\d{1,2}):(\d\d)(?::(\d\d))?$/;
// A web address.
const LINK = new RegExp(`^https?://${N}+$`);
// Yes, in any case.
const YES = /^(?:yes|true)$/i;
// No, in any case.
const NO = /^(?:no|false)$/i;

/** A line that cannot be read: its line and its code (grammar file, notation.problems). */
class Unread extends Error {
  /** @param {number} line @param {string} code */
  constructor(line, code) {
    super(`line ${line}: ${code}`);
    this.line = line;
    this.code = code;
  }
}

/** The key two names are the same thing by (name_identity): NFC, lower case, each run of spaces and underscores one
 * space, trimmed.
 * @param {string} name */
const nameKey = (name) => trim(name.normalize('NFC').toLowerCase().replace(RUNS, ' '));
/**
 * The format a block is written in, read from its first line with the notation header's separator rule (grammar file,
 * notation.header.format_of): 2 for format 2 and 2.N, 1 for format 1 or none named, and the number for a newer one. It
 * judges the format alone, so a block with another fault in its header still has the format it names.
 * @param {string} block @returns {number}
 */
function formatOf(block) {
  const first = block.split('\n').find((l) => trim(l));
  const m = first === undefined ? null : GRAPH_LINE.exec(first);
  if (!m) return 1;
  let format = 1;
  for (const part of m[1].split(/[·|]/).slice(1)) {
    const f = FORMAT.exec(trim(part));
    if (!f) continue;
    format = +f[1];
    if (format > NOTATION_FORMAT) break;
  }
  return format;
}

/** A name as written: trimmed, each tab and run of spaces one space. @param {string} s */
const cleanName = (s) => trim(s.replace(SPACES, ' '));

/** A line's indent, a tab counting to the next multiple of 4, as Markdown counts it. @param {string} raw */
function indentOf(raw) {
  let col = 0;
  for (const c of raw) {
    if (!isSpace(c)) break;
    col = c === '\t' ? col + 4 - (col % 4) : col + 1;
  }
  return col;
}

/** Whether a quote mark at s[k] opens a quoted text: at a name's or a value's start. @param {string} s @param {number} k */
const opensQuote = (s, k) => k === 0 || isSpace(s[k - 1]) || OPENS_AFTER.includes(s[k - 1]);

/**
 * A line's code with its comment taken off (comment_after_space). // is a comment at the line's start or after a
 * space. Straight after a colon it is part of a word, and straight after other code it is GN103. A GQL line's quotes are
 * GQL's, a backslash escaping; the notation's are any quote mark, a closing mark written twice being one of the text.
 * @param {string} raw @param {boolean} gql
 * @returns {{ code: string, touching: boolean }}
 */
function codeOf(raw, gql) {
  let q = '';
  for (let k = 0; k < raw.length; k++) {
    const c = raw[k];
    if (q) {
      if (gql && c === '\\') k++;
      else if (c === q) {
        if (!gql && raw[k + 1] === q) k++;
        else q = '';
      }
      continue;
    }
    if (gql ? c === "'" : c in QUOTES && opensQuote(raw, k)) {
      q = gql ? "'" : QUOTES[c];
      continue;
    }
    if (c === '/' && raw[k + 1] === '/') {
      if (k === 0 || isSpace(raw[k - 1])) return { code: raw.slice(0, k), touching: false };
      if (raw[k - 1] === ':') {
        k++;
        continue;
      }
      return { code: raw, touching: true };
    }
  }
  return { code: raw, touching: false };
}

/**
 * Where brackets and quotes stand at the end of a text, carried on from `state`. It holds the closing marks still
 * awaited, the quote still open, and the first fault. GN556 is a close with no open.
 * @typedef {{ stack: string[], q: string, prev: string, fault: string }} Scan
 * @param {string} s @param {Scan} state @returns {Scan}
 */
function scan(s, state) {
  const stack = state.stack.slice();
  let { q, prev, fault } = state;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (q) {
      if (c === q) {
        if (s[k + 1] === q) k++;
        else q = '';
      }
    } else if (c in QUOTES && (prev === '' || isSpace(prev) || OPENS_AFTER.includes(prev))) q = QUOTES[c];
    else if (c in CLOSE) stack.push(CLOSE[c]);
    else if (c === '}' || c === ')' || c === ']') {
      if (stack.length && stack[stack.length - 1] === c) stack.pop();
      else if (!fault) fault = 'GN556';
    }
    prev = s[k];
  }
  return { stack, q, prev, fault };
}

/**
 * The text split at each comma or semicolon outside brackets and quotes (`marks` says which), each piece as written.
 * @param {string} s @param {string} [marks] @returns {string[]}
 */
function splitAt(s, marks = ',;') {
  const out = [],
    stack = [];
  let q = '',
    start = 0;
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (q) {
      if (c === q) {
        if (s[k + 1] === q) k++;
        else q = '';
      }
    } else if (c in QUOTES && opensQuote(s, k)) q = QUOTES[c];
    else if (c in CLOSE) stack.push(CLOSE[c]);
    else if (c === '}' || c === ')' || c === ']') stack.pop();
    else if (!stack.length && marks.includes(c)) {
      out.push(s.slice(start, k));
      start = k + 1;
    }
  }
  out.push(s.slice(start));
  return out;
}

/** Whether s[k] is a colon mark: a colon with a space after it, at the end, or with a space before it.
 * @param {string} s @param {number} k */
const colonMark = (s, k) => s[k] === ':' && (k + 1 >= s.length || isSpace(s[k + 1]) || (k > 0 && isSpace(s[k - 1])));

/** Where the first colon mark outside brackets and quotes is, or -1. @param {string} s */
function topColon(s) {
  const stack = [];
  let q = '';
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (q) {
      if (c === q) {
        if (s[k + 1] === q) k++;
        else q = '';
      }
    } else if (c in QUOTES && opensQuote(s, k)) q = QUOTES[c];
    else if (c in CLOSE) stack.push(CLOSE[c]);
    else if (c === '}' || c === ')' || c === ']') stack.pop();
    else if (!stack.length && colonMark(s, k)) return k;
  }
  return -1;
}

/** Whether a day or a time of these parts is a real one. */
/** @param {number} y @param {number} mo @param {number} d */
function realDay(y, mo, d) {
  if (y < 1 || mo < 1 || mo > 12 || d < 1) return false;
  const t = new Date(0);
  t.setUTCFullYear(y, mo, 0);
  return d <= t.getUTCDate();
}

/** @typedef {[string, unknown]} NValue A value as [type, value] (grammar file, notation.reading.value). */

/**
 * A value read by its shape (grammar file, notation.values). It is quoted text, a list, a number, yes or no, a
 * date, a time, a link, or else text.
 * A list inside a list counts towards the group nesting limit (GN565), as a group inside a group does.
 * @param {string} raw @param {number} line @param {number} [depth] @returns {NValue}
 */
function valueOf(raw, line, depth = 0) {
  const v = trim(raw);
  if (v && v[0] in QUOTES) {
    const [text, end] = quoted(v, 0, line);
    if (trim(v.slice(end))) throw new Unread(line, 'GN554');
    return ['text', text];
  }
  if (v[0] === '[') {
    if (v[v.length - 1] !== ']') throw new Unread(line, 'GN554');
    if (depth + 1 > NOTATION_LIMITS.group_nesting) throw new Unread(line, 'GN565');
    return [
      'list',
      splitAt(v.slice(1, -1))
        .filter((x) => trim(x))
        .map((x) => valueOf(x, line, depth + 1)),
    ];
  }
  const text = cleanTabs(v);
  if (NUMBER.test(text)) return ['number', text];
  if (YES.test(text)) return ['boolean', true];
  if (NO.test(text)) return ['boolean', false];
  const d = DATE.exec(text);
  if (d) {
    if (!realDay(+d[1], +d[2], +d[3])) throw new Unread(line, 'GN562');
    return ['date', text];
  }
  const t = TIME.exec(text);
  if (t) {
    if (+t[1] > 23 || +t[2] > 59 || +(t[3] ?? 0) > 59) throw new Unread(line, 'GN562');
    return ['time', text];
  }
  if (LINK.test(text)) return ['link', text];
  return ['text', text];
}
/** A text with each tab a space. @param {string} s */
const cleanTabs = (s) => s.replace(/\t/g, ' ');

/**
 * The quoted text that opens at s[k], and where it ends: the closing mark written twice is one of the text.
 * @param {string} s @param {number} k @param {number} line @returns {[string, number]}
 */
function quoted(s, k, line) {
  const close = QUOTES[s[k]];
  let out = '';
  for (let i = k + 1; i < s.length; i++) {
    if (s[i] === close) {
      if (s[i + 1] === close) {
        out += close;
        i++;
      } else return [out, i + 1];
    } else out += s[i];
  }
  throw new Unread(line, 'GN561');
}

/** @typedef {{ kind: string | null, props: Record<string, NValue>, empty: string[] }} Desc A bracket after a thing:
 * its kind, its properties, and its keys with no value. */

/** @typedef {{ kind: string, text: string } | null} Arrow */

/** @typedef {{ from: string, type: string | null, to: string, direction: string, props: Record<string, NValue>, order: number | null, line: number }} NLink */

/** @typedef {{ name: string, kinds: string[], props: Record<string, NValue>, line: number }} NThing */

/** @typedef {{ name: string, version: string | null, address: string | null, line: number }} NUse */

/** @typedef {{ graph: string | null, block: string, format: number | null, things: NThing[], links: NLink[], uses: NUse[], problems: { line: number, code: string, block?: string }[] }} Reading */

/** @typedef {{ op: 'thing', name: string, kinds: string[], props: Record<string, NValue> } | { op: 'link', link: Omit<NLink, 'line'> } | { op: 'use', use: Omit<NUse, 'line'> }} Op */

/** @typedef {{ n: number, indent: number, gql: boolean, text: string, order: number | null, fault: string, children: Line[] }} Line */

module.exports = {
  NOTATION_FORMAT,
  SPEC_READ,
  BLOCKS,
  OLD_WORDS,
  RETIRED,
  KEPT,
  ROUTES,
  SENTENCE_LINKS,
  UNDER,
  NOTATION_LIMITS,
  QUOTES,
  CLOSE,
  OPENS_AFTER,
  DASHES,
  GRAPH_LINE,
  GRAPH_NAME,
  FORMAT,
  SPEC,
  GQL_START,
  GQL_MARK,
  MARKER,
  USE,
  USE_VERSION,
  USE_ADDRESS,
  USE_NAME,
  PREFIX,
  SPACES,
  RUNS,
  ENDS_IN_ARROW,
  IS_A,
  AND_A,
  WITH,
  KIND_OF,
  NUMBER,
  DATE,
  TIME,
  LINK,
  YES,
  NO,
  Unread,
  nameKey,
  formatOf,
  cleanName,
  indentOf,
  opensQuote,
  codeOf,
  scan,
  splitAt,
  colonMark,
  topColon,
  realDay,
  valueOf,
  cleanTabs,
  quoted,
};
