// What a drawing on the note screen is on, and saving it (#3382).

import { bindInkSurfacePointers, commitObjectInk, createGlobalInkController } from './ink-anywhere.js';
import { turnedAround } from './item-turn.js';
import { keptOf } from './kept-ink.js';
import { canHoldItems } from './note-page.js';
import { allMarksOf } from './note-screen-highlights.js';
import { isHolding } from './note-screen-hold.js';
import { ITEM } from './note-screen-pick.js';
import { placeOfDrawing } from './ink-order.js';
import { drawnAs } from './ink-tidy.js';
import {
  drawLive,
  drawPictures,
  frameOf,
  goesOnWith,
  hiddenPictureInk,
  keepOn,
  letChange,
  picturesOf,
  placePicture,
  redrawLive,
  remember,
} from './note-screen-pictures.js';
import { readWords } from './note-words.js';
import { isScreen } from './app-screens.js';
import { isAllAreas } from './research-scope.js';
import { isOnlyRow } from './all-notes.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { boxesOf, canBeOnWords, drawWordInk, linesOf, wordsNear, wordsUnder } from './word-ink.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenInk', {
  keepsShape: '"{title}" keeps its shape for this drawing.',
  letChangeShape: 'Let it change shape',
  linesYouDrew: { one: 'the line you drew', other: '{count} lines you drew' },
  openNoteArea: 'Open a note or a topic to draw. All research can not hold drawings.',
  openNoteList: 'Open a note or a topic to draw. This list can not hold drawings.',
  openNoteScreen: 'Make your own copy to draw here. This screen can not hold drawings.',
});

/** Drawings from before this was kept have no box, so they are round their words as they are round a square. */
const WHOLE = [0, 0, 1, 1];
const nodeOf = (local, id) => local.nodes.find((n) => n.id === id && !n.deleted_at) || null;

const isAnnotating = (mark, edge) =>
  edge.kind === 'annotates' && edge.from_id === mark.drawing && edge.to_id === mark.node_id;

/**
 * The links of a screen, without those of a drawing to the note whose words it is on. It is drawn on the words there. A
 * drawing that is on another note too is still drawn over that one. A picture is drawn in place too, but one from before
 * that is still drawn over the whole note.
 */
export function looseLinks({ edges = [], marks = [], nodes = [] }) {
  const drawings = marks.filter((one) => one.drawing);
  const pictures = new Set(nodes.filter((node) => node.kind === 'ink' && keptOf(node)).map((node) => node.id));
  if (drawings.length + pictures.size === 0) return edges;
  const isPicture = (edge) => edge.kind === 'annotates' && pictures.has(edge.from_id);
  return edges.filter((edge) => !isPicture(edge) && !drawings.some((one) => isAnnotating(one, edge)));
}

/** Whether the drawings of the open note are on, for all notes and for this one. */
export const isShown = ({ inkVisibility: { globalVisible, containerVisible }, activeContainerId: id }) =>
  globalVisible !== false && containerVisible[id] !== false;

/** How many lines do not show now: all of them when drawings are off, and those on items in a table. */
export function hiddenInk(local, activeId, items, layoutMode) {
  const isOff = !isShown(local);
  const isTable = ['table', 'chart'].includes(layoutMode);
  const off = new Set([...(isOff ? [activeId] : []), ...(isOff || isTable ? items.map((p) => p.child_id) : [])]);
  const drawings = new Set(
    (local.marks ?? []).filter((one) => one.place && off.has(one.node_id)).map((one) => one.drawing),
  );
  const onWords = local.inkStrokes.filter((one) => !one.deleted_at && drawings.has(one.ink_node_id)).length;
  return onWords + hiddenPictureInk(local, activeId, items, { isOff, isTable, layoutMode });
}

/** Draws the pictures, when the items are all there. */
export function drawAllPictures(ctx, layoutMode) {
  if (isShown(ctx.local)) ctx.drawings?.offer();
  drawPictures(ctx, layoutMode, isShown(ctx.local));
}

const placeOf = (local, id) => {
  const link = local.edges.find((edge) => edge.from_id === id && edge.kind === 'annotates' && !edge.deleted_at);
  return placeOfDrawing(nodeOf(local, id)?.properties_json, link?.created_at);
};

/** The drawings on one part of a note, for `drawWordInk`. */
const inkFor = (local, its) =>
  its.map(({ drawing: id, start, end, box }) => ({
    ...{ id, start, end, place: placeOf(local, id) },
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
    if (!isNear(el.getBoundingClientRect()) || !ctx.hasOwnWords(node) || turnedAround(el)) return [];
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

/** Puts a stroke on the words that it is on, or on what `widen` makes of them. Null when it is on none. */
export function placeOnWords(ctx, points, widen = (on) => on) {
  const found = findWords(ctx, points);
  return found ? putOnWords(ctx, widen(found), points) : null;
}

/** Keeps a stroke by these words, which are a part of the text of `el`. */
export function putOnWords(ctx, { id, el, ...on }, points) {
  const { local, ui, doc } = ctx;
  // One long word can be on two lines, and then the stroke is by one of its parts.
  const y = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  const far = (one) => Math.abs(one.top + one.height / 2 - y);
  const [at] = boxesOf(doc, el, on.start, on.end).sort((a, b) => far(a) - far(b));
  const frame = id === local.activeContainerId ? frameOf(ui) : el.closest(ITEM);
  // If its words turn out to have changed, it is kept as a picture on the same item.
  const { target, kept } = keepOn(ctx, frame);
  const { rect } = target;
  const box = [(at.left - rect.left) / rect.width, (at.top - rect.top) / rect.height];
  box.push(at.width / rect.width, at.height / rect.height);
  return { target, kept, on: { id: ctx.newStep(), ...on, box } };
}

/**
 * What a stroke belongs to: the picture that was drawn just before it, the words that it is on, or else the item or the
 * note that it is a picture on.
 */
export function placeStroke(ctx, points) {
  const more = goesOnWith(ctx, points, ctx.local.ink.began);
  if (more) {
    const { rect, size, last, kept } = more;
    return { target: { targetId: last.target, anchorSpace: last.anchorSpace, rect, size }, kept, last };
  }
  return placeOnWords(ctx, points) ?? placePicture(ctx, points);
}

/** Shows a stroke while it is drawn, and remembers when it began. */
export function followStroke(ctx, points, pen) {
  if (points?.length === 1) Object.assign(ctx.local.ink, { began: Date.now(), isDown: true });
  drawLive(ctx, points, pen);
  if (points) return;
  ctx.local.ink.isDown = false;
  void showSaved(ctx);
}

/** Draws the screen again with what was saved, once the pen is up and nothing is still being saved. */
async function showSaved(ctx) {
  const { ink } = ctx.local;
  if (ink.isDown || ink.waiting > 0) return;
  if (ink.unseen.length === 0) return void (ink.isOwed && ctx.renderStage());
  const lines = ink.unseen.splice(0);
  await ctx.loadStage();
  // The next stroke began while this was read, so these stay until that one ends.
  if (ink.isDown) ink.unseen.push(...lines);
  else lines.forEach((one) => one?.remove());
}

/** Nothing moves under the pen: a change of the screen waits until the stroke ends, or a drag, or a title is typed. */
export function waitsForPen(ctx) {
  const { ink } = ctx.local;
  ink.isOwed = ink.isDown || ink.isHeld || Boolean(ink.full?.isMoved) || isHolding(ctx);
  return ink.isOwed;
}

/** Every line there is. The server gives a part of them at a time. */
export async function readInk(ctx) {
  const all = [];
  for (let most = 1000; ; most = 5000) {
    const from = all.length > 0 ? `&offset=${all.length}` : '';
    const { ink_strokes: some = [] } = await ctx.api(`${ctx.coreBase()}/ink-strokes?limit=${most}${from}`);
    all.push(...some);
    if (some.length < most) return all;
  }
}

/** Saves one stroke, and gives the id of the drawing that it is in. */
async function save(ctx, base, { on, kept, last, ...drawn }) {
  const post = (body) => commitObjectInk(ctx.api, base, body);
  const isRefused = (err) => err.status >= 400 && err.status < 500;
  const orElse = (body) => (err) => {
    if (!isRefused(err)) throw err;
    return post(body);
  };
  const alone = { ...drawn, ...(kept ? { kept } : {}) };
  // The picture it goes on with may be gone by now, and then it is one of its own.
  const into = await last?.save;
  const first = into ? { ...alone, ink_node_id: into } : on ? { ...drawn, on } : null;
  const done = first ? await post(first).catch(orElse(alone)) : await post(alone);
  return done.ink_node.id;
}

/** Says once that something keeps its shape from now on. */
function tellKept(ctx, target, wasFixed) {
  const { doc, hostEl, local } = ctx;
  const its = picturesOf(local, target).filter(({ kept }) => kept.as === 'card' && !kept.free);
  if (wasFixed || its.length === 0) return;
  const message = say('keepsShape', { title: nodeOf(local, target)?.title || untitled() });
  const more = [{ label: say('letChangeShape'), run: () => letChange(ctx, its) }];
  showUndoToast({ doc, hostEl, message, more: ctx.userApi() ? more : [] });
}

/**
 * Lines that could not be saved stay where they were drawn, until they are saved or the user lets go of them. Each one
 * has its `stroke`, its `line` on the screen, the `note` it was drawn on, and `saved`, by which the next line knows it.
 */
function keepUnsaved(ctx, one, key, why) {
  const { local } = ctx;
  const lines = [...(local.unsaved.get(key)?.lines ?? []), one];
  one.line?.classList?.add('is-unsaved');
  const each = (run) => lines.filter(({ line }) => line).forEach(run);
  const again = () => {
    // A second press, before the first is done, has nothing left to save.
    if (local.unsaved.get(key)?.lines !== lines) return null;
    local.unsaved.delete(key);
    each(({ line }) => line.classList?.remove('is-unsaved'));
    ctx.renderStage();
    // Lines that were one drawing are one again.
    const now = new Map();
    return Promise.all(
      lines.map(({ stroke, line, note, saved }) => {
        const { last } = stroke;
        const next = last ? { ...stroke, last: { ...last, save: now.get(last.save) ?? last.save } } : stroke;
        const done = saveInk(ctx, next, { line, note });
        now.set(saved, local.ink.queue);
        return done;
      }),
    );
  };
  local.unsaved.set(key, {
    ...{ lines, step: 'lines', why, what: say('linesYouDrew', { count: lines.length }) },
    again,
    // They have a place only on the note that they were drawn on, and private ones never show in research.
    show: (isHere) =>
      each(({ line, note }) => (line.style.display = isHere && local.activeContainerId === note ? '' : 'none')),
    drop: () => each(({ line }) => line.remove()),
  });
  local.ink.isOwed = true;
}

/**
 * Saves a stroke, after those before it. The screen is only drawn again when the pen is up, so that nothing moves under
 * a stroke.
 */
export function saveInk(ctx, stroke, { line = ctx.local.ink.live, note = ctx.local.activeContainerId } = {}) {
  const { local } = ctx;
  // Private and research are separate, also when the user goes to the other one before this is saved.
  const base = ctx.coreBase();
  const { ink } = local;
  ink.isDown = false;
  const { target_id: target, anchor_space: anchorSpace, kept, on, last } = stroke;
  const wasFixed = picturesOf(local, target).some(({ kept }) => kept.as === 'card' && !kept.free);
  ink.waiting += 1;
  ink.queue = ink.queue.then(async () => {
    try {
      const id = await ctx.asStep(() => save(ctx, base, stroke));
      ink.unseen.push(line);
      return id;
    } catch (err) {
      keepUnsaved(ctx, { stroke, line, note, saved }, `${base}/lines`, err.message);
      return null;
    } finally {
      ink.waiting -= 1;
    }
  });
  const saved = ink.queue;
  if (on) ink.last = null;
  else {
    const [{ path_json: points, ref_w: width, ref_h: height }] = stroke.strokes;
    remember(ctx, { target, anchorSpace, kept, size: { width, height }, points, box: last?.box, save: saved });
  }
  // The id of the drawing, once it is on the screen.
  ink.newest = saved.then(async (id) => {
    await showSaved(ctx);
    if (!on) tellKept(ctx, target, wasFixed);
    return id;
  });
  return ink.newest;
}

/** The pen: what a stroke is drawn on, and what happens when it ends. */
export function bindInk(ctx) {
  const { local, ui } = ctx;
  ctx.hiddenInk = (...where) => hiddenInk(local, ...where);
  ctx.inkController = createGlobalInkController({
    onCommitStroke: (p) => saveInk(ctx, p),
    finishStroke: (points, way) => {
      const made = drawnAs(way, points);
      if (made !== points) redrawLive(ctx, made);
      return made;
    },
    placeStroke: (points) => placeStroke(ctx, points),
    onDraft: (points, pen) => followStroke(ctx, points, pen),
  });
  bindInkSurfacePointers({
    surfaceEl: ui.stageBody,
    inkController: ctx.inkController,
    getContainerId: () => local.activeContainerId || local.rootNodeId,
    // A plain note has no layout that could move its words, so a drawing on it always shows.
    getSpace: () => (canHoldItems(local.nodes.find((n) => n.id === local.activeContainerId)) ? 'container' : 'element'),
    // All research is not a stored record, so ink needs a card, a page or an area to belong to.
    canStart: (ev) => {
      const id = ev.target?.closest?.('[data-node-id]')?.dataset?.nodeId || local.activeContainerId;
      const refusals = { openNoteArea: isAllAreas, openNoteScreen: isScreen, openNoteList: isOnlyRow };
      const why = Object.keys(refusals).find((key) => refusals[key](id));
      if (why) ctx.setStatus(say(why));
      return !why;
    },
  });
}
