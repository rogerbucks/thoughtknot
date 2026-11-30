// What reading one block holds while it reads, the block's graph line, and the block name nearest a word.
// Part of the plain notation's reader: see ../notation.js.
'use strict';

const { trim } = require('../whitespace.js');
const {
  NOTATION_FORMAT,
  SPEC_READ,
  BLOCKS,
  OLD_WORDS,
  RETIRED,
  KEPT,
  UNDER,
  NOTATION_LIMITS,
  GRAPH_LINE,
  GRAPH_NAME,
  FORMAT,
  SPEC,
  SPACES,
  Unread,
  nameKey,
} = require('./text.js');
/** @typedef {import('./text.js').NLink} NLink */

/** @typedef {import('./text.js').NThing} NThing */

/** @typedef {import('./text.js').NUse} NUse */

/** @typedef {import('./text.js').Op} Op */

/** What reading one block holds while it reads. */
class ReaderState {
  /** @param {string} block */
  constructor(block) {
    this.block = block;
    this.defaultType = block === 'Things' ? 'RELATES_TO' : null;
    /** @type {Set<string>} */
    this.prefixes = new Set();
    /** @type {Map<string, NThing & { keys: Set<string> }>} */
    this.things = new Map();
    /** @type {NLink[]} */
    this.links = [];
    /** @type {NUse[]} */
    this.uses = [];
    /** @type {{ line: number, code: string }[]} */
    this.problems = [];
    // the links of a chain the limits count, narrower to broader: up from a thing, and down to it
    /** @type {Map<string, string[]>} */
    this.up = new Map();
    /** @type {Map<string, string[]>} */
    this.down = new Map();
  }
  /** The chain limit a link of this type counts towards in this block, or null. @param {string | null} type @returns {[number, string] | null} */
  chainLimit(type) {
    if (type === null) return null;
    const key = nameKey(type);
    if (this.block === 'Kinds' && (key === 'kind of' || key === 'subkind of'))
      return [NOTATION_LIMITS.subkind_chain, 'GN567'];
    if (this.block === 'Lists' && key === UNDER) return [NOTATION_LIMITS.list_depth, 'GN566'];
    return null;
  }
  /** Applies a line's staged ops, or none of them when a chain would run past its limit. @param {Op[]} ops @param {number} line */
  apply(ops, line) {
    /** @type {[string, string][]} */
    const added = [];
    for (const o of ops) {
      if (o.op !== 'link') continue;
      const limit = this.chainLimit(o.link.type);
      if (!limit) continue;
      const [a, b] = [nameKey(o.link.from), nameKey(o.link.to)];
      const long = longest(a, this.down) + 1 + longest(b, this.up);
      push(this.up, a, b);
      push(this.down, b, a);
      added.push([a, b]);
      if (long > limit[0]) {
        for (const [x, y] of added.reverse()) {
          /** @type {string[]} */ (this.up.get(x)).pop();
          /** @type {string[]} */ (this.down.get(y)).pop();
        }
        throw new Unread(line, limit[1]);
      }
    }
    for (const o of ops) {
      if (o.op === 'thing') {
        const key = nameKey(o.name);
        let t = this.things.get(key);
        if (!t) {
          t = { name: o.name, kinds: [], props: Object.create(null), line, keys: new Set() };
          this.things.set(key, t);
        }
        for (const kind of o.kinds)
          if (!t.keys.has(nameKey(kind))) {
            t.keys.add(nameKey(kind));
            t.kinds.push(kind);
          }
        Object.assign(t.props, o.props);
      } else if (o.op === 'link') this.links.push({ ...o.link, line });
      else this.uses.push({ ...o.use, line });
    }
  }
  /** The thing a name names, as first written. @param {string} name */
  nameOf(name) {
    return this.things.get(nameKey(name))?.name ?? name;
  }
}

/** @param {Map<string, string[]>} m @param {string} k @param {string} v */
function push(m, k, v) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/** The most links in one chain from a thing along `adj`, a loop cut where it closes. @param {string} start @param {Map<string, string[]>} adj */
function longest(start, adj) {
  /** @type {Map<string, number>} */
  const memo = new Map(),
    on = new Set();
  /** @param {string} x @returns {number} */
  const go = (x) => {
    const known = memo.get(x);
    if (known !== undefined) return known;
    on.add(x);
    let best = 0;
    for (const p of adj.get(x) ?? []) if (!on.has(p)) best = Math.max(best, 1 + go(p));
    on.delete(x);
    memo.set(x, best);
    return best;
  };
  return go(start);
}

/**
 * The header of a notation block: its graph, block and format, or the problem that stops it being read.
 * GN552 gives the block name nearest the word (block_names_table).
 * @param {string} first @returns {{ graph: string | null, block: string, format: number | null, problem: string | null, near?: string }}
 */
function notationHeader(first) {
  const out = {
    graph: /** @type {string | null} */ (null),
    block: 'Things',
    format: /** @type {number | null} */ (null),
  };
  const m = GRAPH_LINE.exec(first);
  if (!m) return { ...out, problem: 'GN101' };
  const parts = m[1].split(/[·|]/).map(trim);
  const name = parts[0];
  if (!GRAPH_NAME.test(name)) return { ...out, problem: 'GN102' };
  out.graph = name;
  let named = false;
  for (const part of parts.slice(1)) {
    if (!part) continue;
    const f = FORMAT.exec(part);
    if (f) {
      if (+f[1] > NOTATION_FORMAT) return { ...out, problem: 'GN106' };
      out.format = +f[1];
      continue;
    }
    const sp = SPEC.exec(part);
    if (sp) {
      if (+sp[1] > SPEC_READ) return { ...out, problem: 'GN107' };
      continue;
    }
    const word = part.split(SPACES)[0];
    // a block name is the whole part; an old word is matched as an own key only, never one every object has
    const block =
      part !== word
        ? undefined
        : (BLOCKS.find((b) => b.toLowerCase() === word.toLowerCase()) ??
          (Object.hasOwn(OLD_WORDS, word) ? OLD_WORDS[word] : undefined));
    if (block) {
      if (named) return { ...out, problem: 'GN553' };
      named = true;
      out.block = block;
    } else if (!KEPT.has(word)) return { ...out, problem: 'GN552', near: nearestBlock(word) };
  }
  return { ...out, problem: null };
}

/**
 * The block name nearest a word that names none: a retired word's block, an old word's block in any case, else the
 * fewest edits. @param {string} word
 */
function nearestBlock(word) {
  const up = word.toUpperCase();
  if (Object.hasOwn(RETIRED, up)) return RETIRED[up];
  if (Object.hasOwn(OLD_WORDS, up)) return OLD_WORDS[up];
  const w = word.toLowerCase();
  let best = BLOCKS[0],
    cost = Infinity;
  for (const b of BLOCKS) {
    const d = edits(w, b.toLowerCase());
    if (d < cost) [best, cost] = [b, d];
  }
  return best;
}
/** The edits from one text to another. @param {string} a @param {string} b */
function edits(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

module.exports = { ReaderState, push, longest, notationHeader, nearestBlock, edits };
