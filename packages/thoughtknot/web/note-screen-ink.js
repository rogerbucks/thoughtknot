// What a drawing on the note screen is on, and saving it (#3382).

import { wordsIn } from './drawn-words.js';
import { commitObjectInk } from './ink-anywhere.js';
import { canHoldItems } from './note-page.js';
import { allMarksOf } from './note-screen-highlights.js';
import { ITEM } from './note-screen-pick.js';
import { readWords } from './note-words.js';
import { boxesOf, drawWordInk, linesOf, wordsUnder } from './word-ink.js';

/** Drawings from before this was kept have no box, so they are round their words as they are round a square. */
const WHOLE = [0, 0, 1, 1];
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

/** The lines that are not on words. These are drawn over their whole item, as they always were. */
export function looseInk({ inkStrokes = [], marks = [] }) {
  const onWords = new Set(marks.map((one) => one.drawing).filter(Boolean));
  return onWords.size > 0 ? inkStrokes.filter((one) => !onWords.has(one.ink_node_id)) : inkStrokes;
}

/** The drawings on one part of a note, for `drawWordInk`. */
const inkFor = (local, its) =>
  its.map(({ drawing: id, start, end, box }) => ({
    ...{ id, start, end },
    box: box ?? WHOLE,
    lines: linesOf(local.inkStrokes, id),
  }));

/** Draws them on `el`. `its` have their place in the words of `el`. */
export function drawInkOn(ctx, el, its) {
  const { doc, local } = ctx;
  const { globalVisible, containerVisible } = local.inkVisibility;
  const isShown = globalVisible !== false && containerVisible[local.activeContainerId] !== false;
  drawWordInk(doc, el, isShown ? inkFor(local, its) : []);
}

/** The drawings that are on the words of one part, as they are now. */
export const inkIn = (local, id, part) =>
  allMarksOf(local, id)
    .filter(({ drawing, place, words }) => {
      if (!drawing || place?.part !== part) return false;
      return readWords(nodeOf(local, id), part).slice(place.start, place.end) === words;
    })
    .map(({ drawing, box, place }) => ({ drawing, box, ...place }));

/**
 * What a stroke on the screen is on: the words of one part of one item, wherever it began. Null when it is not on words,
 * and then it goes on the item or the note that it began on.
 */
export function findWords(ctx, points) {
  const { doc, local, ui } = ctx;
  if (!doc.createRange) return null;
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const isNear = (at) => at.left < right && at.right > left && at.top < bottom + 40 && at.bottom > top - 40;
  const found = [...ui.treeHost.querySelectorAll('[data-words]')].flatMap((el) => {
    const id = el.closest(ITEM)?.dataset.nodeId;
    const node = nodeOf(local, id);
    if (!isNear(el.getBoundingClientRect()) || !ctx.hasOwnWords(node)) return [];
    const { words: part } = el.dataset;
    const text = readWords(node, part);
    const words = wordsIn(el, text).flatMap(({ start, end }) =>
      boxesOf(doc, el, start, end)
        .filter(isNear)
        .map((at) => ({ start, end, at })),
    );
    const on = wordsUnder(points, words);
    return on ? [{ id, el, part, ...on, words: text.slice(on.start, on.end) }] : [];
  });
  return found.length === 1 ? found[0] : null;
}

/** Puts a stroke on the words that it is on. Null leaves it on what it began on. */
export function placeOnWords(ctx, points) {
  const found = findWords(ctx, points);
  if (!found) return null;
  const { local, ui, doc } = ctx;
  const { id, el, ...on } = found;
  const [at] = boxesOf(doc, el, on.start, on.end);
  const isOpen = id === local.activeContainerId;
  const rect = (isOpen ? ui.stageBody : el.closest(ITEM)).getBoundingClientRect();
  const box = [(at.left - rect.left) / rect.width, (at.top - rect.top) / rect.height];
  box.push(at.width / rect.width, at.height / rect.height);
  const anchorSpace = !isOpen ? 'element' : canHoldItems(nodeOf(local, id)) ? 'container' : 'element';
  return { target: { targetId: id, anchorSpace, rect }, on: { id: ctx.newStep(), ...on, box } };
}

/** Saves a stroke. If its words have changed in the meantime it is still kept, as a drawing on the item. */
export async function saveInk(ctx, { on, ...drawn }) {
  const save = (body) => commitObjectInk(ctx.api, ctx.coreBase(), body);
  try {
    await ctx.asStep(async () => {
      if (!on) return save(drawn);
      return save({ ...drawn, on }).catch((err) => {
        if (!(err.status >= 400 && err.status < 500)) throw err;
        return save(drawn);
      });
    });
    await ctx.loadStage();
  } catch (err) {
    ctx.setStatus(`The drawing was not saved: ${err.message}`);
  }
}
