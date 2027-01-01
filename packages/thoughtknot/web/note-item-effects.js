// Shows the effects on photos and words at a time (#3402). Nothing in the note is changed. A box gets a mask, a picture is
// cut off and made larger, and words are marked for the stylesheet, which colours them or leaves them out.

import { groupBox, itemsOf, middleOf, shifted } from './group-boxes.js';
import { readInkEffect } from './ink-effect.js';
import { moveAt, planMoves } from './ink-moves.js';
import { placeIn } from './ink-on-items.js';
import { boxElOf } from './item-size.js';
import { HALF, cellOf, closerAt, insideOwn, planItems, showsAt, tonesAt, wipeFor, zoomFor } from './item-passes.js';
import { placesOf } from './note-ink-effects.js';
import { parseCueProps } from './timeline-engine.js';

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
const PLAIN = Object.freeze(
  Object.fromEntries([...Object.keys(wipeFor([1])), 'transform', 'clipPath'].map((key) => [key, ''])),
);

/** Whether a picture is flipped to its side, and upside down. */
export function flippedOf(el) {
  const said = el.ownerDocument.defaultView?.getComputedStyle?.(el).scale ?? '';
  // One number is for both.
  const [x, y = x] = said.split(' ').map((n) => Number.parseFloat(n) < 0);
  return [x, y];
}

/** What to do with the box and the words of one item. */
function lookOf(el, plan, ms, { least, words }) {
  const shows = showsAt(plan, ms);
  const tones = tonesAt(plan, ms);
  const marks = [];
  let mask = shows && wipeFor(shows, least);
  if (words && (shows || tones)) {
    // The box itself is there as soon as one of its words is. Where words only get faint, they do that by themselves.
    if (least > 0 || shows?.some((n) => n > 0.01)) mask = null;
    for (const [i, range] of words.entries()) {
      const cell = cellOf(i, words.length);
      const step = Math.round((least + (1 - least) * (shows?.[cell] ?? 1)) * STEPS);
      if (step < STEPS) marks.push([`tk-tl-w${step}`, range]);
      const { tone, by } = tones?.[cell] ?? {};
      if (tone && tone !== 'own' && by >= HALF) marks.push([`tk-tl-${tone}`, range]);
    }
  }
  return { mask, marks };
}

/** The moves of groups, for the items in them. */
function planGroups(root, { cues, groups }) {
  const all = cues
    .map((cue) => ({ cue, ink: readInkEffect(parseCueProps(cue.props_json).ink) }))
    .filter(({ ink }) => ink?.kind === 'move' && groups?.has(ink.group));
  const spots = new Map(all.map(({ ink }) => [ink.group, groupBox(root, groups.get(ink.group), placesOf)]));
  const effects = all.flatMap(({ cue, ink }) => {
    const spot = spots.get(ink.group);
    const boxes = itemsOf(root, groups.get(ink.group)).flatMap((el) => {
      const at = placeIn(root, el);
      return at ? [[el, shifted(spot.box, middleOf([at.x, at.y, at.x + at.w, at.y + at.h]))]] : [];
    });
    const about = new Map(boxes);
    return about.size > 0 ? [{ ...ink, order: 'once', at: cue.at_ms, length: cue.duration_ms, strokes: [...about.keys()], about, holds: groups.get(ink.group).of.length }] : []; // prettier-ignore
  });
  const lengths = new Map(effects.flatMap(({ strokes }) => strokes.map((el) => [el, 1])));
  return effects.length > 0 ? planMoves(effects, lengths, new Map()) : null;
}

/** What a box has of its own, that a move of its group goes round. */
function ownOf(box) {
  const read = (name) => (box.dataset?.tl === undefined ? '' : (box.style.getPropertyValue?.(name) ?? ''));
  const [dx, dy] = read('--tl-move').split(' ').map((n) => Number.parseFloat(n) || 0); // prettier-ignore
  const size = Number.parseFloat(read('--tl-size'));
  return { dx, dy: dy ?? 0, size: Number.isFinite(size) ? size : 1, turn: Number.parseFloat(box.style.rotate) || 0 };
}

/**
 * Puts the effects on the page. `state` is kept from one time to the next. `runs` has the changes of each timeline that
 * plays, with its own time. What is hidden of the item `faintId` shows faintly, so that it can be found.
 */
export function showItems(root, state, { runs = [], isCalm = false, faintId = null } = {}) {
  state.shown ??= new Map();
  state.words ??= new WeakMap();
  const key = [isCalm, runs.length];
  if (
    !state.runs ||
    state.key?.some((n, i) => n !== key[i]) ||
    runs.some(({ cues, groups }, i) => state.runs[i].cues !== cues || state.runs[i].groups !== groups)
  ) {
    Object.assign(state, { key, runs: runs.map(({ cues, groups }) => ({ cues, groups })), words: new WeakMap() });
    state.plans = runs.map(({ cues, groups }) => {
      const itemsIn = (id) => (groups?.has(id) ? itemsOf(root, groups.get(id)).map((el) => el.dataset.nodeId) : []);
      return planItems(cues, { isCalm, itemsIn });
    });
    state.hasMoves = runs.map(({ cues, groups }) => groups?.size > 0 && planGroups(root, { cues, groups }) !== null);
  }
  const isNone = state.plans.every((one) => one.size === 0) && !state.hasMoves.some(Boolean);
  if (state.shown.size === 0 && names.size === 0 && isNone) return;
  const now = new Map();
  const marks = new Map();
  const add = (el, looks) => now.set(el, { ...now.get(el), ...looks });
  for (const [i, plans] of state.plans.entries()) {
    const { ms } = runs[i];
    // Places can change at any time, by a drag or a smaller window, so they are read each time.
    const moves = state.hasMoves[i] ? planGroups(root, runs[i]) : null;
    for (const el of new Set(moves?.flatMap(({ ids }) => ids))) {
      const move = moveAt(moves, el, ms, isCalm);
      const box = boxElOf(el);
      if (move) add(box, { transform: `matrix(${insideOwn(move, ownOf(box)).join(', ')})` });
    }
    for (const [id, plan] of plans) {
      const closer = closerAt(plan, ms);
      for (const el of itemsWith(root, id)) {
        const pictures = picturesIn(el);
        const isWords = pictures.length === 0 && !hasVideo(el) && !hasItems(el);
        const words = isWords ? wordsNow(state, el) : null;
        const look = lookOf(el, plan, ms, { least: id === faintId ? FAINT : 0, words });
        if (look.mask) add(boxElOf(el), look.mask);
        for (const one of closer ? pictures : []) add(one, zoomFor(closer, flippedOf(one)));
        for (const [name, range] of look.marks) {
          if (!marks.has(name)) marks.set(name, []);
          marks.get(name).push(range);
        }
      }
    }
  }
  for (const [el] of state.shown) if (!now.has(el)) put(el, PLAIN);
  for (const [el, looks] of now) put(el, { ...(state.shown.has(el) && PLAIN), ...looks });
  state.shown = now;
  markWords(root.ownerDocument?.defaultView, marks);
}
