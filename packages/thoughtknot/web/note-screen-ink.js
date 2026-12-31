// What a drawing on the note screen is on, and saving it (#3382).

import { commitObjectInk } from './ink-anywhere.js';
import { canHoldItems } from './note-page.js';
import { allMarksOf } from './note-screen-highlights.js';
import { ITEM } from './note-screen-pick.js';
import { readWords } from './note-words.js';
import { boxesOf, canBeOnWords, drawWordInk, linesOf, wordsNear, wordsUnder } from './word-ink.js';

/** Drawings from before this was kept have no box, so they are round their words as they are round a square. */
const WHOLE = [0, 0, 1, 1];
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

const isAnnotating = (mark, edge) =>
  edge.kind === 'annotates' && edge.from_id === mark.drawing && edge.to_id === mark.node_id;

/**
 * The links of a screen, without those of a drawing to the note whose words it is on. It is drawn on the words there. A
 * drawing that is on another note too is still drawn over that one.
 */
export function looseLinks({ edges = [], marks = [] }) {
  const drawings = marks.filter((one) => one.drawing);
  return drawings.length > 0 ? edges.filter((edge) => !drawings.some((one) => isAnnotating(one, edge))) : edges;
}

const isShown = ({ inkVisibility: { globalVisible, containerVisible }, activeContainerId: id }) =>
  globalVisible !== false && containerVisible[id] !== false;

/** How many lines on words do not show now: all of them when drawings are off, and those on items in a table. */
export function hiddenWordInk(local, activeId, items, layoutMode) {
  const isOff = !isShown(local);
  const isTable = ['table', 'chart'].includes(layoutMode);
  const off = new Set([...(isOff ? [activeId] : []), ...(isOff || isTable ? items.map((p) => p.child_id) : [])]);
  const drawings = new Set(
    (local.marks ?? []).filter((one) => one.place && off.has(one.node_id)).map((one) => one.drawing),
  );
  return local.inkStrokes.filter((one) => !one.deleted_at && drawings.has(one.ink_node_id)).length;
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
  drawWordInk(doc, el, isShown(local) ? inkFor(local, its) : []);
}

/** The drawings that are on the words of one part, as they are now. */
export const inkIn = (local, id, part) =>
  allMarksOf(local, id)
    .filter(({ drawing, place, words }) => {
      if (!drawing || place?.part !== part) return false;
      return readWords(nodeOf(local, id), part).slice(place.start, place.end) === words;
    })
    .map(({ drawing, box, place }) => ({ drawing, box, ...place }));

/** Something that is not words, or not of this item, and that a ring can go round. */
const OTHER = '.tk-element-title, .tk-container-title, .tk-tab-strip, .tk-mm-fields, img, video, audio, iframe, canvas';

/**
 * What a stroke on the screen is on: the words of one part of one item, wherever it began. Null when it is not on words,
 * and then it goes on the item or the note that it began on.
 */
export function findWords(ctx, points) {
  const { doc, local, ui } = ctx;
  if (!doc.createRange || !canBeOnWords(points)) return null;
  const [xs, ys] = [0, 1].map((n) => points.map((at) => at[n]));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const isNear = (at) => at.left < right && at.right > left && at.top < bottom + 40 && at.bottom > top - 40;
  const found = [...ui.treeHost.querySelectorAll('[data-words]')].flatMap((el) => {
    const id = el.closest(ITEM)?.dataset.nodeId;
    const node = nodeOf(local, id);
    if (!isNear(el.getBoundingClientRect()) || !ctx.hasOwnWords(node)) return [];
    const { words: part } = el.dataset;
    const text = readWords(node, part);
    const on = wordsUnder(points, wordsNear(doc, el, text, isNear));
    return on ? [{ id, el, part, ...on, words: text.slice(on.start, on.end) }] : [];
  });
  if (found.length !== 1) return null;
  const item = found[0].el.closest(ITEM);
  const isIn = (el) => {
    const at = el.getBoundingClientRect();
    const [x, y] = [(at.left + at.right) / 2, (at.top + at.bottom) / 2];
    return at.width > 0 && x > left && x < right && y > top && y < bottom;
  };
  const others = [...ui.treeHost.querySelectorAll(`${ITEM}, ${OTHER}`)].filter(
    (el) => el !== item && !el.contains(item),
  );
  return others.some(isIn) ? null : found[0];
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
