// One item of a notation line, read left to right: a chain, a thing with its brackets, or a colon line.
// Part of the plain notation's reader: see ../notation.js.
'use strict';

const { isSpace, trim } = require('../whitespace.js');
const {
  NOTATION_LIMITS,
  QUOTES,
  CLOSE,
  DASHES,
  PREFIX,
  SPACES,
  Unread,
  nameKey,
  cleanName,
  opensQuote,
  splitAt,
  colonMark,
  topColon,
  valueOf,
  quoted,
} = require('./text.js');
/** @typedef {import('./text.js').NValue} NValue */

/** @typedef {import('./text.js').Desc} Desc */

/** @typedef {import('./text.js').Op} Op */

/** @typedef {import('./state.js').ReaderState} ReaderState */

/**
 * One item of a line, read left to right. It is a chain of things and links, a thing with its brackets, a colon
 * line, or a group. It stages what it reads in `ops`, applied only once the whole line reads.
 */
class Item {
  /** @param {string} s @param {number} line @param {ReaderState} st @param {number} depth */
  constructor(s, line, st, depth) {
    this.s = s;
    this.k = 0;
    this.line = line;
    this.st = st;
    this.depth = depth;
    /** @type {Op[]} */
    this.ops = [];
    // the keys with no value in the brackets of a lone thing: they take the lines under it
    /** @type {string[]} */
    this.empty = [];
  }
  fail(code = 'GN554') {
    return new Unread(this.line, code);
  }
  ws() {
    while (this.k < this.s.length && isSpace(this.s[this.k])) this.k++;
  }
  end() {
    this.ws();
    return this.k >= this.s.length;
  }
  /** The arrow that starts here, without taking it: its kind and length, or null. */
  arrowAt() {
    const s = this.s,
      k = this.k,
      c = s[k];
    if (c === '→') return { kind: 'one', len: 1 };
    if (c === '←') return { kind: 'back', len: 1 };
    if (c === '↔') return { kind: 'both', len: 1 };
    if (c === '<') {
      let j = k + 1;
      while (j < s.length && DASHES.includes(s[j])) j++;
      if (s[j] === '>') return { kind: 'both', len: j + 1 - k };
      if (j > k + 1) return { kind: 'back', len: j - k };
      return null;
    }
    if (!DASHES.includes(c)) return null;
    let j = k;
    while (j < s.length && DASHES.includes(s[j])) j++;
    if (s[j] === '>') return { kind: 'one', len: j + 1 - k };
    const spaced = k === 0 || isSpace(s[k - 1]);
    if (c === '-' && j === k + 1 && s[j] in CLOSE) return { kind: 'in', len: 1 };
    if (spaced && c === '-' && j === k + 1 && (j >= s.length || isSpace(s[j]))) return { kind: 'none', len: 1 };
    // -- then a space, or the long dash a Mac types for it: a -- likes --> b, a — likes —> b
    const long = j === k + 1 && (c === '–' || c === '—');
    if (spaced && ((c === '-' && j >= k + 2 && j - k === countDashes(s, k)) || long) && isSpace(s[j] ?? ''))
      return { kind: 'label', len: j - k };
    // a dash touching the word after it: a -likes-> b
    if (
      spaced &&
      c === '-' &&
      j === k + 1 &&
      j < s.length &&
      !isSpace(s[j]) &&
      !(s[j] in QUOTES) &&
      !',;:<>'.includes(s[j])
    )
      return { kind: 'label', len: 1 };
    return null;
  }
  /** Whether s[k] stops a bare name: a mark, a colon mark, or an arrow. */
  stops() {
    const c = this.s[this.k];
    return ',;{}()[]'.includes(c) || colonMark(this.s, this.k) || this.arrowAt() !== null;
  }
  /** A name, quoted or bare. A bare one runs to the next mark; an empty one cannot be read. */
  name() {
    this.ws();
    const s = this.s;
    if (this.k < s.length && s[this.k] in QUOTES) {
      const [text, end] = quoted(s, this.k, this.line);
      this.k = end;
      return text;
    }
    const start = this.k;
    while (this.k < s.length && !this.stops()) this.k++;
    const text = cleanName(s.slice(start, this.k));
    if (!text) throw this.fail();
    return text;
  }
  /** The bracket that opens here, its content as written, taken whole. */
  bracket() {
    const s = this.s,
      open = this.k,
      stack = [CLOSE[s[open]]];
    let q = '';
    for (let k = open + 1; k < s.length; k++) {
      const c = s[k];
      if (q) {
        if (c === q) {
          if (s[k + 1] === q) k++;
          else q = '';
        }
      } else if (c in QUOTES && opensQuote(s, k)) q = QUOTES[c];
      else if (c in CLOSE) stack.push(CLOSE[c]);
      else if (c === '}' || c === ')' || c === ']') {
        if (c !== stack.pop()) throw this.fail('GN556');
        if (!stack.length) {
          this.k = k + 1;
          return s.slice(open + 1, k);
        }
      }
    }
    throw this.fail(q ? 'GN561' : 'GN555');
  }
  /**
   * A bracket after a thing or on a link: its first item with no key is its kind; every other item has a key.
   * @param {string} content @param {boolean} onLink @returns {Desc}
   */
  desc(content, onLink) {
    /** @type {Desc} */
    const out = { kind: null, props: Object.create(null), empty: [] };
    let first = true;
    for (const piece of splitAt(content)) {
      const it = trim(piece);
      if (!it) continue;
      const mark = keyMark(it);
      if (mark >= 0) {
        const keyText = trim(it.slice(0, mark));
        const key = keyText && keyText[0] in QUOTES ? quoted(keyText, 0, this.line)[0] : cleanName(keyText);
        if (!key) throw this.fail();
        const raw = trim(it.slice(mark + 1));
        if (!raw) out.empty.push(key);
        else out.props[key] = valueOf(raw, this.line);
      } else if (first && !onLink)
        out.kind = this.checked(it[0] in QUOTES ? quoted(it, 0, this.line)[0] : cleanName(it));
      else throw this.fail('GN557');
      first = false;
    }
    return out;
  }
  /** A name read through the source rule: a word NAME:WORD in it needs a use line naming NAME (GN558). @param {string} name */
  checked(name) {
    for (const word of name.split(SPACES)) {
      const m = PREFIX.exec(word);
      if (m && nameKey(m[1]) !== 'tk' && !this.st.prefixes.has(nameKey(m[1]))) throw this.fail('GN558');
    }
    return name;
  }
  /** A thing named, staged with its kinds and properties. @param {string} name @param {Desc[]} descs */
  thing(name, descs = []) {
    const kinds = [],
      props = Object.create(null);
    for (const d of descs) {
      if (d.kind !== null) kinds.push(d.kind);
      Object.assign(props, d.props);
    }
    this.ops.push({ op: 'thing', name: this.checked(name), kinds, props });
    return name;
  }
  /**
   * One end of a link: a thing with the brackets after it, or a group whose items each give their first thing.
   * @returns {{ heads: string[], name: string | null, descs: Desc[] }}
   */
  endpoint() {
    this.ws();
    if (this.k < this.s.length && this.s[this.k] in CLOSE) {
      if (this.depth + 1 > NOTATION_LIMITS.group_nesting) throw this.fail('GN565');
      const content = this.bracket();
      const heads = [];
      for (const piece of splitAt(content)) {
        if (!trim(piece)) continue;
        if (topColon(piece) >= 0) throw this.fail(); // a group holds items with no key
        const inner = new Item(piece, this.line, this.st, this.depth + 1);
        heads.push(...inner.chain());
        this.ops.push(...inner.ops);
      }
      if (!heads.length) throw this.fail();
      return { heads, name: null, descs: [] };
    }
    const name = this.name();
    const descs = [];
    for (;;) {
      this.ws();
      if (this.k < this.s.length && this.s[this.k] in CLOSE) descs.push(this.desc(this.bracket(), false));
      else break;
    }
    return { heads: [name], name, descs };
  }
  /** The arrow here, taken, with its label's type and the bracket in it, if any. */
  arrow() {
    const a = /** @type {{ kind: string, len: number }} */ (this.arrowAt());
    this.k += a.len;
    /** @type {{ kind: string, type: string | null, props: Record<string, NValue> }} */
    const out = { kind: a.kind, type: null, props: Object.create(null) };
    if (a.kind === 'in') {
      out.props = this.desc(this.bracket(), true).props;
      this.ws();
      const after = this.arrowAt();
      if (!after || after.kind !== 'one') throw this.fail();
      this.k += after.len;
      out.kind = 'one';
    } else if (a.kind === 'label') {
      const start = this.k;
      let closed = -1;
      while (this.k < this.s.length) {
        if (this.s[this.k] in CLOSE) {
          const typeEnd = this.k;
          out.props = this.desc(this.bracket(), true).props;
          closed = typeEnd;
          continue;
        }
        const after = this.arrowAt();
        if (after && after.kind === 'one') {
          const text = cleanName(this.s.slice(start, closed >= 0 ? closed : this.k));
          this.k += after.len;
          if (!text) throw this.fail();
          out.type = this.checked(text);
          out.kind = 'one';
          return out;
        }
        this.k++;
      }
      throw this.fail();
    }
    return out;
  }
  /** A chain, staged, giving the first things of its first end. @returns {string[]} */
  chain() {
    const ends = [this.endpoint()],
      arrows = [];
    for (;;) {
      this.ws();
      if (this.k >= this.s.length || !this.arrowAt()) break;
      arrows.push(this.arrow());
      ends.push(this.endpoint());
    }
    this.ws();
    let type = null;
    if (colonMark(this.s, this.k)) {
      this.k++;
      this.ws();
      const start = this.k;
      if (this.k < this.s.length && this.s[this.k] in QUOTES) {
        const [text, end] = quoted(this.s, this.k, this.line);
        this.k = end;
        type = text;
      } else {
        while (this.k < this.s.length && !(this.s[this.k] in CLOSE)) this.k++;
        type = cleanName(this.s.slice(start, this.k));
        if (topColon(type) >= 0) throw this.fail(); // a type holding a colon needs quotes
      }
      if (!type) throw this.fail('GN559');
      type = this.checked(type);
    }
    const tail = [];
    for (;;) {
      this.ws();
      if (this.k < this.s.length && this.s[this.k] in CLOSE) tail.push(this.desc(this.bracket(), arrows.length > 0));
      else break;
    }
    if (!this.end()) throw this.fail();
    const last = ends[ends.length - 1];
    if (!arrows.length) {
      if (last.name === null) {
        if (tail.length || type !== null) throw this.fail(); // a group takes no kind, type or properties
        return last.heads;
      }
      const descs = [...last.descs, ...tail];
      if (type !== null) descs.unshift({ kind: type, props: Object.create(null), empty: [] });
      this.thing(last.name, descs);
      this.empty = descs.flatMap((d) => d.empty);
      return last.heads;
    }
    if (last.descs.some((d) => d.kind !== null)) throw this.fail('GN557'); // the end bracket is the link's
    const linkProps = Object.assign(
      Object.create(null),
      ...last.descs.map((d) => d.props),
      ...tail.map((d) => d.props),
    );
    ends.forEach((e, i) => {
      if (e.name !== null) this.thing(e.name, i === ends.length - 1 ? [] : e.descs);
    });
    arrows.forEach((a, i) => {
      for (const x of ends[i].heads)
        for (const y of ends[i + 1].heads) {
          const [from, to] = a.kind === 'back' ? [y, x] : [x, y];
          this.ops.push({
            op: 'link',
            link: {
              from,
              type: a.type ?? type ?? this.st.defaultType,
              to,
              direction: a.kind === 'both' ? 'both' : a.kind === 'none' ? 'none' : 'one',
              props: Object.assign(Object.create(null), linkProps, a.props),
              order: null,
            },
          });
        }
    });
    return ends[0].heads;
  }
}

/** How many dashes run from s[k]. @param {string} s @param {number} k */
function countDashes(s, k) {
  let j = k;
  while (s[j] === '-') j++;
  return j - k;
}

/** Where an item's key mark is: its first colon mark or its first =, outside quotes, or -1. @param {string} it */
function keyMark(it) {
  let q = '';
  for (let k = 0; k < it.length; k++) {
    const c = it[k];
    if (q) {
      if (c === q) {
        if (it[k + 1] === q) k++;
        else q = '';
      }
    } else if (c in QUOTES && opensQuote(it, k)) q = QUOTES[c];
    else if (c in CLOSE)
      return -1; // a bracket before any key mark: no key
    else if (c === '=' || colonMark(it, k)) return k;
  }
  return -1;
}

module.exports = { Item, countDashes, keyMark };
