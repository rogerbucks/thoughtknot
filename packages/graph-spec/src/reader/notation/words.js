// One item of a line, read: the taught words form (is a, and a, with) rewritten to its brackets, then its role.
// Part of the plain notation's reader: see ../notation.js.
'use strict';

const { isSpace, trim } = require('../whitespace.js');
const {
  SENTENCE_LINKS,
  UNDER,
  QUOTES,
  CLOSE,
  IS_A,
  AND_A,
  WITH,
  KIND_OF,
  Unread,
  nameKey,
  cleanName,
  opensQuote,
  splitAt,
  topColon,
  quoted,
} = require('./text.js');
const { Item, keyMark } = require('./item.js');
const { ReaderState } = require('./state.js');
/** @typedef {import('./text.js').Desc} Desc */

/** @typedef {import('./text.js').Op} Op */

/** @typedef {import('./text.js').Line} Line */

/**
 * One item of a line: a bracket header, a colon line, the entries of a list, a sentence with a tk link, or a chain.
 * @param {string} piece @param {Line} line @param {ReaderState} st @param {number} level
 * @returns {{ ops: Op[], heads: string[], role: { role: string, name?: string, type?: string | null, desc?: Desc, empty?: string } }}
 */
function readItem(piece, line, st, level) {
  const words = byWords(piece, st, line.n);
  if (words !== null && typeof words !== 'string') return words;
  if (words !== null) piece = words;
  const it = new Item(piece, line.n, st, level);
  it.ws();
  const s = piece;
  // a bracket header: {Person}: gives each item under it that bracket
  if (it.k < s.length && s[it.k] in CLOSE) {
    const at = it.k;
    const content = it.bracket();
    it.ws();
    if (s[it.k] === ':' && trim(s.slice(it.k + 1)) === '') {
      const desc = it.desc(content, false);
      return { ops: [], heads: [], role: { role: 'bracket_header', desc } };
    }
    it.k = at;
  }
  const colon = topColon(s);
  const before = colon >= 0 ? s.slice(0, colon) : '';
  if (colon >= 0 && !hasArrow(before) && !/[{([]/.test(before)) {
    const name = it.checked(nameText(before, line.n));
    const rest = trim(s.slice(colon + 1));
    if (st.block === 'Lists') {
      // NAME: entries, each under NAME
      it.thing(name);
      const entries = rest && rest[0] === '[' && rest[rest.length - 1] === ']' ? rest.slice(1, -1) : rest;
      for (const e of splitAt(entries, ',')) {
        if (!trim(e)) continue;
        const entry = it.checked(nameText(e, line.n));
        it.thing(entry);
        it.ops.push({
          op: 'link',
          link: { from: entry, type: UNDER, to: name, direction: 'one', props: Object.create(null), order: null },
        });
      }
      return { ops: it.ops, heads: [name], role: { role: 'header', name } };
    }
    if (!rest) {
      it.thing(name);
      return { ops: it.ops, heads: [name], role: { role: 'bare_header', name } };
    }
    if (!/[{([]/.test(rest) && !hasArrow(rest) && topColon(rest) < 0) {
      const type = it.checked(nameText(rest, line.n));
      it.thing(name);
      return { ops: it.ops, heads: [name], role: { role: 'header', name, type } };
    }
  }
  // a sentence with a tk link and no arrow: Person matches foaf:Person
  const phrases = SENTENCE_LINKS[st.block] ?? [];
  if (!hasArrow(s) && colon < 0 && !/[{([]/.test(s)) {
    const words = cleanName(s);
    for (const phrase of phrases) {
      const at = nameKey(words).indexOf(` ${phrase} `);
      if (at > 0 && words[0] && !(words[0] in QUOTES)) {
        const lower = nameKey(words);
        const fromText = trim(words.slice(0, at)),
          toText = trim(words.slice(at + phrase.length + 2));
        if (lower.slice(0, at) === nameKey(fromText) && fromText && toText) {
          const from = it.checked(fromText),
            to = it.checked(toText);
          it.thing(from);
          it.thing(to);
          it.ops.push({
            op: 'link',
            link: { from, type: phrase, to, direction: 'one', props: Object.create(null), order: null },
          });
          return { ops: it.ops, heads: [from], role: { role: 'thing', name: from } };
        }
      }
    }
  }
  const heads = it.chain();
  /** @type {string[]} */
  const empty = it.empty;
  if (empty.length) return { ops: it.ops, heads, role: { role: 'empty', name: heads[0], empty: empty[0] } };
  return { ops: it.ops, heads, role: { role: 'thing', name: heads[0] } };
}

/**
 * Where each word mark is in a text, outside brackets and quotes: a run of spaces, the words, a run of spaces. The
 * marks are whole words in any case (grammar file, notation.words).
 * @param {string} s @param {RegExp} re @returns {[number, number][]}
 */
function wordMarks(s, re) {
  /** @type {[number, number][]} */
  const out = [];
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
    else if (!stack.length && k > 0 && isSpace(c)) {
      const m = re.exec(s.slice(k));
      if (m) {
        out.push([k, k + m[0].length]);
        k += m[0].length - 1;
      }
    }
  }
  return out;
}

/** A name quoted, its closing mark doubled, so a bracket holds it whole. @param {string} name */
const quoteName = (name) => `"${name.replace(/"/g, '""')}"`;

/**
 * An item that gives its kind and properties in words, as its bracket form: Bob is a Person with age: 42 is
 * Bob {"Person"} {age: 42}. In Kinds, A is a kind of B is a kind-of link. Null when the item has no word mark.
 * @param {string} s @param {ReaderState} st @param {number} line
 * @returns {string | { ops: Op[], heads: string[], role: { role: string, name: string } } | null}
 */
function byWords(s, st, line) {
  const w = wordMarks(s, WITH)[0];
  const end = w ? w[0] : s.length;
  const isa = wordMarks(s.slice(0, end), IS_A)[0];
  if (!w && !isa) return null;
  let out = s.slice(0, isa ? isa[0] : end);
  if (isa) {
    const kinds = s.slice(isa[1], end);
    const kindOf = KIND_OF.exec(kinds);
    if (kindOf && st.block === 'Kinds' && !w) {
      const it = new Item(s, line, st, 0);
      const from = it.checked(nameText(out, line)),
        to = it.checked(kindName(kinds.slice(kindOf[0].length), line));
      it.thing(from);
      it.thing(to);
      it.ops.push({
        op: 'link',
        link: { from, type: 'kind of', to, direction: 'one', props: Object.create(null), order: null },
      });
      return { ops: it.ops, heads: [from], role: { role: 'thing', name: from } };
    }
    let from = 0;
    for (const [a, b] of [...wordMarks(kinds, AND_A), [kinds.length, kinds.length]]) {
      out += ` {${quoteName(kindName(kinds.slice(from, a), line))}}`;
      from = b;
    }
  }
  if (w) {
    const props = s.slice(w[1]);
    const items = splitAt(props).filter((p) => trim(p));
    if (!items.length) throw new Unread(line, 'GN554');
    if (items.some((p) => keyMark(trim(p)) < 0)) throw new Unread(line, 'GN557'); // with gives properties only
    out += ` {${props}}`;
  }
  return out;
}

/** The pieces of a segment split at its commas, all after its first with kept whole with the piece it starts in.
 * @param {string} seg */
function pieces(seg) {
  const w = wordMarks(seg, WITH)[0];
  if (!w) return splitAt(seg, ',');
  const before = splitAt(seg.slice(0, w[0]), ',');
  before[before.length - 1] += seg.slice(w[0]);
  return before;
}

/** A name written as a whole text, quoted or bare. @param {string} text @param {number} line */
function nameText(text, line) {
  const t = trim(text);
  if (t && t[0] in QUOTES) {
    const [inner, end] = quoted(t, 0, line);
    if (trim(t.slice(end))) throw new Unread(line, 'GN554');
    return inner;
  }
  const name = cleanName(t);
  if (!name) throw new Unread(line, 'GN554');
  return name;
}

/**
 * A kind written in words: a name as nameText reads it. Unquoted, it holds no colon mark, arrow or bracket, which
 * a name holding them needs quotes for (grammar file, notation.names.written).
 * @param {string} text @param {number} line
 */
function kindName(text, line) {
  const t = trim(text);
  if (t && !(t[0] in QUOTES) && (topColon(t) >= 0 || hasArrow(t) || [...t].some((c) => c in CLOSE)))
    throw new Unread(line, 'GN554');
  return nameText(text, line);
}

/** Whether a text holds an arrow outside its quotes. @param {string} text */
function hasArrow(text) {
  const it = new Item(text, 0, new ReaderState('Things'), 0);
  let q = '';
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (q) {
      if (c === q) {
        if (text[k + 1] === q) k++;
        else q = '';
      }
      continue;
    }
    if (c in QUOTES && opensQuote(text, k)) {
      q = QUOTES[c];
      continue;
    }
    it.k = k;
    const a = it.arrowAt();
    if (a && a.kind !== 'in') return true;
  }
  return false;
}

module.exports = { readItem, wordMarks, quoteName, byWords, pieces, nameText, kindName, hasArrow };
