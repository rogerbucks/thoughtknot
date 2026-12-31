// Between the words on the screen and the words as they are stored (#3377). The signs for bold, lists and such are in
// the stored ones and are not drawn, so a place in one is another place in the other.

import { keepPieces, piecesOf } from './markdown-body.js';
import { wordsFor } from './words.js';

const say = wordsFor('drawnWords', {
  highlighted: 'Highlighted in {color}',
});

const WORD = /[\p{L}\p{N}]+/gu;
const lengthOf = ({ node }) => node.textContent.length;

/** The stored words between two places, without the spaces at both ends. Null when nothing is left. */
function trimmed(text, start, end) {
  const words = text.slice(start, end);
  const from = start + words.length - words.trimStart().length;
  const to = end - (words.length - words.trimEnd().length);
  return to > from ? { start: from, end: to, words: text.slice(from, to) } : null;
}

/** Where the words that the user selected are in the stored ones. */
export function placeOfRange(el, range, text) {
  const chosen = piecesOf(el).flatMap((piece) => {
    const { node, at } = piece;
    if (!range.intersectsNode(node)) return [];
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : lengthOf(piece);
    return to > from ? [[at + from, at + to]] : [];
  });
  return chosen.length > 0 ? trimmed(text, chosen[0][0], chosen.at(-1)[1]) : null;
}

/** The other way round: a place in the stored words, as a node and an offset on the screen. */
export function spotAt(el, at) {
  const all = piecesOf(el);
  const piece = all.find((one) => at <= one.at + lengthOf(one)) || all.at(-1);
  return piece ? { node: piece.node, offset: Math.max(0, Math.min(at - piece.at, lengthOf(piece))) } : null;
}

/** The stored place of a node and an offset on the screen, or null when they are not in the words. */
export function placeOfSpot(el, node, offset) {
  const piece = piecesOf(el).find((one) => one.node === node);
  return piece ? piece.at + offset : null;
}

/** Every word that is drawn, in order, or those in a part of the text. A language without spaces has words too. */
export function wordsIn(el, whole, from = 0, to = whole.length) {
  const text = whole.slice(from, to);
  const found = globalThis.Intl?.Segmenter
    ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].filter((one) => one.isWordLike)
    : [...text.matchAll(WORD)].map((one) => ({ index: one.index, segment: one[0] }));
  const pieces = piecesOf(el);
  let n = 0;
  return found
    .map(({ index, segment }) => ({ start: from + index, end: from + index + segment.length }))
    .filter(({ start, end }) => {
      while (n < pieces.length && pieces[n].at + lengthOf(pieces[n]) <= start) n += 1;
      return n < pieces.length && pieces[n].at < end;
    });
}

/** Puts one end of a highlight a word further on or back. Null when there is no word to go to. */
export function stepBy(words, { start, end }, side, by) {
  if (side === 'start') {
    const to =
      by < 0 ? words.findLast((word) => word.start < start) : words.find((w) => w.start > start && w.start < end);
    return to ? { start: to.start, end } : null;
  }
  const to = by > 0 ? words.find((word) => word.end > end) : words.findLast((w) => w.end < end && w.end > start);
  return to ? { start, end: to.end } : null;
}

/** Puts one end of a highlight at the word that is nearest to a place. It always keeps one word. */
export function dragTo(words, { start, end }, side, at) {
  const isStart = side === 'start';
  const all = words.filter((word) => (isStart ? word.start < end : word.end > start));
  const far = (word) => Math.abs((isStart ? word.start : word.end) - at);
  const best = all.reduce((a, b) => (a && far(a) <= far(b) ? a : b), null);
  if (!best) return { start, end };
  return isStart ? { start: best.start, end } : { start, end: best.end };
}

const newMark = (doc, words, over) => {
  const el = doc.createElement('mark');
  // Where two of them overlap, the shorter one is on top, or it could not be seen or pressed.
  const [top] = over;
  el.className = 'tk-hl';
  Object.assign(el.dataset, { marks: over.map((one) => one.id).join(' '), color: top.color });
  el.title = say('highlighted', { color: top.color });
  el.setAttribute('aria-description', el.title);
  el.append(words);
  return el;
};

/** Draws highlights in the words. The words themselves, and the signs for bold and links around them, stay as they are. */
export function drawMarks(doc, el, marks) {
  const byLength = [...marks].sort((a, b) => a.end - a.start - (b.end - b.start));
  if (byLength.length === 0) return;
  const pieces = piecesOf(el).flatMap((piece) => {
    const { node, at } = piece;
    const stop = at + lengthOf(piece);
    const inside = byLength.filter((one) => one.start < stop && one.end > at);
    if (inside.length === 0) return [piece];
    const cuts = [at, stop, ...inside.flatMap((one) => [one.start, one.end])].filter((n) => n >= at && n <= stop);
    const edges = [...new Set(cuts)].sort((a, b) => a - b);
    const words = node.textContent;
    const parts = edges.slice(1).map((end, i) => {
      const start = edges[i];
      const text = doc.createTextNode(words.slice(start - at, end - at));
      const over = inside.filter((one) => one.start <= start && one.end >= end);
      return { node: text, at: start, drawn: over.length > 0 ? newMark(doc, text, over) : text };
    });
    node.replaceWith(...parts.map((part) => part.drawn));
    return parts.map(({ node: text, at: start }) => ({ node: text, at: start }));
  });
  keepPieces(el, pieces);
}
