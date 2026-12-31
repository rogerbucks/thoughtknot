// Reads Markdown for the box where words are typed as they will look (#3451). It says what each line is and which of its
// letters are only signs. It never changes the text, so what the app does not know stays there as it is, and shows.
// It has to agree with mm-markdown.js, which draws the same words for reading. A test compares the two.

import { readEmbed } from './note-embed-line.js';

const HEADING = /^#{1,4}\s+/;
const RULE = /^(?:---+|\*\*\*+|___+)\s*$/;
const FENCE = /^(`{3,}|~{3,})[^\n`~]*$/;
const QUOTE = /^\s*>\s?/;
const BULLET = /^(\s*)[-*+]\s+/;
const STEP = /^(\s*)\d+[.)]\s+/;
const TASK = /^\[([ xX])\]\s+/;
const TABLE_LINE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const SAFE_LINK = /^(?:#[A-Za-z0-9_-]+|https:\/\/[^\s<>]+)$/i;
const FROM_RIGHT = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Where bold and italic end when they are in each other. mm-markdown.js has the same two rules. */
function endOfBold(src, from) {
  const close = src.indexOf('**', from);
  const isThree = close > -1 && src[close + 2] === '*' && src[close + 3] !== '*';
  // The first of the three is for italic only when italic is open in here.
  return isThree && src.slice(from, close).split('*').length % 2 === 0 ? close + 1 : close;
}
function endOfItalic(src, from) {
  for (let i = src.indexOf('*', from); i > -1; i = src.indexOf('*', i + 2)) if (src[i + 1] !== '*') return i;
  return -1;
}

const PAIRS = [
  { sign: '**', look: 'bold', endOf: endOfBold, is: (src, i) => src.startsWith('**', i) },
  { sign: '~~', look: 'gone', endOf: (src, from) => src.indexOf('~~', from), is: (src, i) => src.startsWith('~~', i) },
  { sign: '*', look: 'italic', endOf: endOfItalic, is: (src, i) => src[i] === '*' && src[i + 1] !== '*' },
];

/** The way that words are read: that of their first letter, or null when there is none. */
export function wayFrom(words) {
  const [letter] = /\p{L}/u.exec(words) ?? [];
  return letter ? (FROM_RIGHT.test(letter) ? 'rtl' : 'ltr') : null;
}

export const wayOf = (words) => wayFrom(words) ?? 'ltr';

const isSafe = (address) => {
  if (!SAFE_LINK.test(address)) return false;
  return address.startsWith('#') || (globalThis.URL?.canParse?.(address) ?? true);
};

/** The next pair of signs that starts right here, or null. Places are in `src`. */
function pairAt(src, i) {
  if (src[i] === '`') {
    const close = src.indexOf('`', i + 1);
    return close > i + 1 ? { look: 'code', open: 1, close, end: close + 1 } : null;
  }
  if (src[i] === '[') {
    const close = src.indexOf(']', i + 1);
    const end = close > i + 1 && src[close + 1] === '(' ? src.indexOf(')', close + 2) : -1;
    if (end <= close + 2) return null;
    const isLink = isSafe(src.slice(close + 2, end).trim());
    return { look: isLink ? 'link' : 'plain', open: 1, close, end: end + 1 };
  }
  const found = PAIRS.find(({ is }) => is(src, i));
  if (!found) return null;
  const { sign, look, endOf } = found;
  const close = endOf(src, i + sign.length);
  if (close <= i + sign.length) return null;
  if (sign === '*' && (src[i + 1] === ' ' || src[close - 1] === ' ')) return null;
  return { look, open: sign.length, close, end: close + sign.length };
}

/**
 * The parts of one line of words. `pairs` are the signs around words, and `parts` all of the letters in order. In a link
 * that has the cursor (`at`), the address shows too, so that it can be changed.
 */
function readInline(src, from, at, looks, out) {
  let i = 0;
  let plain = 0;
  const put = (a, b, more = {}) => b > a && out.parts.push({ from: from + a, to: from + b, looks, ...more });
  while (i < src.length) {
    const pair = pairAt(src, i);
    if (!pair) {
      i += 1;
      continue;
    }
    const { look, open, close, end } = pair;
    const isOpen = look === 'link' && at !== null && at >= from + i && at <= from + end;
    if (look === 'plain' || isOpen) {
      if (isOpen) {
        put(plain, i);
        put(i, end, { looks: [...looks, 'address'] });
        plain = end;
      }
      i = end;
      continue;
    }
    put(plain, i);
    out.pairs.push({ look, from: from + i, start: from + i + open, end: from + close, to: from + end });
    put(i, i + open, { isSign: true });
    if (look === 'code') put(i + open, close, { looks: [...looks, look] });
    else readInline(src.slice(i + open, close), from + i + open, at, [...looks, look], out);
    put(close, end, { isSign: true });
    i = end;
    plain = end;
  }
  put(plain, src.length);
}

/** The signs at the start of a line, one for each thing it is in: a quote, a list, and a to-do in a list. */
function readStart(line) {
  const signs = [];
  let at = 0;
  let kind = 'text';
  let found;
  const take = (name) => {
    signs.push({ name, from: at, to: at + found[0].length });
    at += found[0].length;
  };
  while ((found = QUOTE.exec(line.slice(at)))) take('quote');
  const rest = line.slice(at);
  if (RULE.test(rest)) return { signs, at, kind: 'rule' };
  if ((found = HEADING.exec(rest))) {
    kind = 'heading';
    take(kind);
  } else if ((found = BULLET.exec(rest))) {
    kind = 'bullet';
    take(kind);
    if ((found = TASK.exec(line.slice(at)))) {
      kind = 'task';
      take(kind);
    }
  } else if ((found = STEP.exec(rest))) {
    kind = 'step';
    take(kind);
  }
  return { signs, at, kind };
}

/** A blank line that only parts two paragraphs is drawn as the space between them, and the cursor skips it. */
function findGaps(lines) {
  const isBlank = (line) => line && line.kind === 'text' && line.from === line.to;
  for (let i = 0; i < lines.length; i += 1) {
    if (!isBlank(lines[i])) continue;
    let end = i;
    while (isBlank(lines[end + 1])) end += 1;
    const [hasBefore, hasAfter] = [i > 0, end < lines.length - 1];
    const n = end - i + 1;
    if (hasBefore && (hasAfter || n > 1)) lines[i].isGap = true;
    if (hasAfter && (hasBefore ? n > 2 : n > 1)) lines[end].isGap = true;
    i = end;
  }
}

/** The signs of the quotes that a line is in, `most` of them at the most. */
function quoteOf(line, most = Infinity) {
  let at = 0;
  for (let n = 0, found; n < most && (found = QUOTE.exec(line.slice(at))); n += 1) at += found[0].length;
  return line.slice(0, at);
}
const depthOf = (line) => quoteOf(line).split('>').length - 1;

/**
 * Every line of the text: where it is, what kind it is, the signs it starts with, its parts, and the way it is read.
 * `at` is where the cursor is, or null.
 */
export function readLines(text, at = null) {
  const lines = [];
  let from = 0;
  let fence = null;
  let isTable = false;
  let step = 0;
  const all = text.split('\n');
  for (const [i, src] of all.entries()) {
    const to = from + src.length;
    const line = { from, to, start: from, kind: 'text', signs: [], pairs: [], parts: [], isGap: false };
    const raw = (kind) => {
      line.kind = kind;
      if (src) line.parts.push({ from, to, looks: [] });
    };
    if (isTable && !(src.trim() && src.includes('|') && !FENCE.test(src))) isTable = false;
    // Code can be inside a quote, and ends with it at the latest.
    if (fence && depthOf(src) < fence.depth) fence = null;
    const inside = src.slice(quoteOf(src, fence?.depth).length);
    const [marks] = FENCE.exec(inside)?.slice(1) ?? [];
    if (fence) {
      raw('code');
      const end = inside.trim();
      if (end.length >= fence.marks.length && end === fence.marks[0].repeat(end.length)) fence = null;
    } else if (marks) {
      fence = { marks, depth: depthOf(src) };
      raw('code');
    } else if (isTable || (src.includes('|') && all[i + 1]?.includes('|') && TABLE_LINE.test(all[i + 1]))) {
      isTable = true;
      raw('table');
    } else if (readEmbed(src)) {
      // One closed thing: the cursor can be before it or behind it, and never in it (#3459).
      line.kind = 'embed';
      line.parts.push({ from, to, looks: [], isSign: true });
    } else if (src) {
      const { signs, at: start, kind } = readStart(src);
      const place = (sign) => ({ ...sign, from: from + sign.from, to: from + sign.to });
      Object.assign(line, { kind, start: from + start, signs: signs.map(place) });
      line.parts.push(...line.signs.map((sign) => ({ from: sign.from, to: sign.to, looks: [], isSign: true })));
      if (kind === 'heading') line.level = src.slice(signs.at(-1).from, signs.at(-1).to).trim().length;
      if (kind === 'task') line.isDone = /x/i.test(src[signs.at(-1).from + 1]);
      if (kind === 'rule') line.parts.push({ from: line.start, to, looks: [] });
      else readInline(src.slice(start), line.start, at, [], line);
    }
    step = line.kind === 'step' ? step + 1 : 0;
    if (step) line.step = step;
    line.way = line.kind === 'code' ? 'ltr' : wayOf(seenIn(text, line));
    lines.push(line);
    from = to + 1;
  }
  findGaps(lines);
  return lines;
}

/** The letters of a line that show. */
export const seenIn = (text, line) =>
  line.parts
    .filter(({ isSign }) => !isSign)
    .map((part) => text.slice(part.from, part.to))
    .join('');

export const lineAt = (lines, at) => lines.find((line) => at <= line.to) ?? lines.at(-1);
