// Two versions of the same words as one text with tracked changes (#3457): what went is struck through, and what came is
// underlined. When most of it is new, the old text comes first and the new one after it, because mixed they can't be read.

import { mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('track', { added: 'Added:', removed: 'Removed:', end: 'End of change.' });
/** More words than this are not compared one by one. */
const MOST = 1500;
const SAME_ENOUGH = 0.4;

/** Words, spaces and signs apart. A language without spaces is cut where the browser says its words end. */
function cut(text) {
  const words = region().splitWords(text);
  return words ?? text.split(/(\s+|[.,;:!?])/).filter(Boolean);
}

function pieces(a, b) {
  const long = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      long[i][j] = a[i] === b[j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
    }
  }
  const out = [];
  const add = (kind, text) => {
    const last = out.at(-1);
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      add('same', a[i]);
      i += 1;
      j += 1;
    } else if (j >= b.length || (i < a.length && long[i + 1][j] >= long[i][j + 1])) add('gone', a[i++]);
    else add('new', b[j++]);
  }
  return out;
}

/** Puts words that changed side by side together, also over the space between them. */
function joined(list) {
  const out = [];
  let [gone, came] = ['', ''];
  const flush = () => {
    if (gone) out.push({ kind: 'gone', text: gone });
    if (came) out.push({ kind: 'new', text: came });
    [gone, came] = ['', ''];
  };
  list.forEach(({ kind, text }, i) => {
    const isGap = kind === 'same' && !text.trim() && (gone || came) && list[i + 1] && !text.includes('\n');
    if (kind === 'gone') gone += text;
    else if (kind === 'new') came += text;
    else if (isGap) [gone, came] = [gone && gone + text, came && came + text];
    else {
      flush();
      out.push({ kind, text });
    }
  });
  flush();
  return out;
}

const whole = (was, now) => [
  ...(was ? [{ kind: 'gone', text: was }] : []),
  ...(was && now ? [{ kind: 'same', text: '\n' }] : []),
  ...(now ? [{ kind: 'new', text: now }] : []),
];

/** The change as a list of pieces: `same`, `gone` or `new`, in reading order. */
export function trackWords(was, now) {
  const [a, b] = [cut(was), cut(now)];
  if (!was || !now || a.length > MOST || b.length > MOST) return whole(was, now);
  const list = pieces(a, b);
  const letters = (text) => text.replace(/\s/g, '').length;
  const same = list.reduce((n, one) => n + (one.kind === 'same' ? letters(one.text) : 0), 0);
  return same < SAME_ENOUGH * Math.max(letters(was), letters(now)) ? whole(was, now) : joined(list);
}

/**
 * Draws it. Colour is never the only sign, and a screen reader says what was removed and added. A
 * value, such as an amount, is replaced as one, because half a number can't be read.
 */
export function drawTracked(doc, was, now, { isValue = false, tag = 'p' } = {}) {
  const out = mk(doc, tag, 'tk-track');
  out.dir = 'auto';
  let last = null;
  for (const { kind, text } of isValue ? whole(was, now) : trackWords(was, now)) {
    // What went and what came would otherwise read as one word.
    if (last?.kind === 'gone' && kind === 'new' && !/\s$/.test(last.text)) out.append(' ');
    last = { kind, text };
    if (kind === 'same') {
      out.append(mk(doc, 'span', '', text));
      continue;
    }
    const el = mk(doc, kind === 'gone' ? 'del' : 'ins', '');
    const hidden = (words) => mk(doc, 'span', 'sr-only', words);
    el.append(
      hidden(`${say(kind === 'gone' ? 'removed' : 'added')} `),
      mk(doc, 'span', '', text),
      hidden(` ${say('end')} `),
    );
    out.append(el);
  }
  return out;
}
