// Shows the effects on photos and words at a time (#3402). Nothing in the note is changed. A box gets a mask, a picture is
// cut off and made larger, and words are marked for the stylesheet, which colours them or leaves them out.

import { boxElOf } from './item-size.js';
import { cellOf, closerAt, maskFor, planItems, showsAt, tonesAt, zoomFor } from './item-passes.js';

const ITEM = '[data-node-id]';
/** Not words of the item itself, or words that are being typed. A title can always be typed in, and counts. */
const NO_WORDS = 'button, input, textarea, select, svg, style, [hidden], [contenteditable="true"], .tk-altitude-pill';
/** How strong words can be while they come: in so many steps, each with a style of its own. */
const STEPS = 8;
/** How much of a hidden item shows while it is chosen, so that it can be found. */
const FAINT = 0.25;

const itemsWith = (root, id) =>
  [...(root.querySelectorAll?.(ITEM) ?? [])].filter(
    (el) => el.dataset.nodeId === id && !el.classList.contains('is-root'),
  );
const isIts = (el, one) => one.closest(ITEM) === el;
const picturesIn = (el, kind = 'img') => [...el.querySelectorAll(kind)].filter((one) => isIts(el, one));
const hasVideo = (el) => picturesIn(el, 'video').length > 0;

const hasItems = (el) => Boolean(el.querySelector?.(ITEM));

/** What an item is to these effects: a photo, a video, words, a box with items in it, or nothing when it is not on the page. */
export function kindOfItem(root, id) {
  const [el] = itemsWith(root, id);
  if (!el || el.tagName === 'TR') return null;
  if (hasVideo(el)) return 'video';
  if (picturesIn(el).length > 0) return 'photo';
  return hasItems(el) ? 'box' : 'words';
}

/** Each word of an item as a range, in the order they are read. Nothing where words can't be marked. */
function wordsIn(el) {
  const doc = el.ownerDocument;
  const view = doc.defaultView;
  if (!view?.CSS?.highlights || !doc.createTreeWalker) return null;
  const walker = doc.createTreeWalker(el, view.NodeFilter.SHOW_TEXT);
  const words = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isIts(el, node.parentElement) || node.parentElement.closest(NO_WORDS)) continue;
    for (const { index, 0: word } of node.data.matchAll(/\S+/g)) {
      words.push(new view.StaticRange({ startContainer: node, startOffset: index, endContainer: node, endOffset: index + word.length })); // prettier-ignore
    }
  }
  return words;
}

/** The words of an item, found again when they are others. */
function wordsNow(state, el) {
  const { textContent: text } = el;
  if (state.words.get(el)?.text !== text) state.words.set(el, { text, words: wordsIn(el) });
  return state.words.get(el).words;
}

const names = new Set();
/** Marks words for the stylesheet, by the name of how they look. */
function markWords(view, marks) {
  const all = view?.CSS?.highlights;
  if (!all) return;
  for (const name of names) if (!marks.has(name)) all.delete(name);
  names.clear();
  for (const [name, ranges] of marks) {
    const one = new view.Highlight(...ranges);
    // Words that are not there have no colour either.
    one.priority = name.startsWith('tk-tl-w') ? 3 : 2;
    all.set(name, one);
    names.add(name);
  }
}

const put = (el, looks) => Object.assign(el.style, looks);
const CLEAR = Object.freeze({ maskImage: '', webkitMaskImage: '' });
const PLAIN = Object.freeze({ scale: '', transformOrigin: '', clipPath: '' });

/** What to do with the box and the words of one item. */
function lookOf(el, plan, ms, { least, words }) {
  const shows = showsAt(plan, ms);
  const tones = tonesAt(plan, ms);
  const marks = [];
  let mask = shows && maskFor(shows, least);
  if (words && (shows || tones)) {
    // The box itself is there as soon as one of its words is. Where words only get faint, they do that by themselves.
    if (least > 0 || shows?.some((n) => n > 0.01)) mask = null;
    for (const [i, range] of words.entries()) {
      const cell = cellOf(i, words.length);
      const step = Math.round((least + (1 - least) * (shows?.[cell] ?? 1)) * STEPS);
      if (step < STEPS) marks.push([`tk-tl-w${step}`, range]);
      const { tone, by } = tones?.[cell] ?? {};
      if (tone && tone !== 'own' && by >= 0.5) marks.push([`tk-tl-${tone}`, range]);
    }
  }
  return { mask, marks };
}

/**
 * Puts the effects on the page. `state` is kept from one time to the next. `runs` has the changes of each timeline that
 * plays, with its own time. What is hidden of the item `faintId` shows faintly, so that it can be found.
 */
export function showItems(root, state, { runs = [], isCalm = false, faintId = null } = {}) {
  state.shown ??= new Map();
  state.words ??= new WeakMap();
  const key = [isCalm, runs.length];
  if (!state.runs || state.key?.some((n, i) => n !== key[i]) || runs.some(({ cues }, i) => state.runs[i] !== cues)) {
    Object.assign(state, { key, runs: runs.map(({ cues }) => cues), words: new WeakMap() });
    state.plans = runs.map(({ cues }) => planItems(cues, { isCalm }));
  }
  if (state.shown.size === 0 && names.size === 0 && state.plans.every((one) => one.size === 0)) return;
  const now = new Map();
  const marks = new Map();
  for (const [i, plans] of state.plans.entries()) {
    const { ms } = runs[i];
    for (const [id, plan] of plans) {
      const closer = closerAt(plan, ms);
      for (const el of itemsWith(root, id)) {
        const pictures = picturesIn(el);
        const isWords = pictures.length === 0 && !hasVideo(el) && !hasItems(el);
        const words = isWords ? wordsNow(state, el) : null;
        const look = lookOf(el, plan, ms, { least: id === faintId ? FAINT : 0, words });
        if (look.mask) now.set(boxElOf(el), { maskImage: look.mask, webkitMaskImage: look.mask });
        for (const one of closer ? pictures : []) now.set(one, zoomFor(closer));
        for (const [name, range] of look.marks) {
          if (!marks.has(name)) marks.set(name, []);
          marks.get(name).push(range);
        }
      }
    }
  }
  for (const [el] of state.shown) if (!now.has(el)) put(el, { ...CLEAR, ...PLAIN });
  for (const [el, looks] of now) put(el, looks);
  state.shown = now;
  markWords(root.ownerDocument?.defaultView, marks);
}
