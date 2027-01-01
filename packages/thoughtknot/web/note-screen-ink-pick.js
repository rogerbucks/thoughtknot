// A drawing that is selected on the note screen (#3382): press one of its lines, or choose it in the list. It can be
// moved, made bigger or smaller, get another colour, be rubbed out in part, or be deleted. Every change is one step of
// Undo. What it is dropped on is what it belongs to from then on, and that can be words.

import { boxOf, isBy, moved, readLines } from './drawn-lines.js';
import { turnedAround, upright } from './item-turn.js';
import { buildObjectAttachedInkPayload, normalizePointsToBounds } from './ink-anywhere.js';
import { showLine } from './ink-line.js';
import { keptOf } from './kept-ink.js';
import { placeOnWords, putOnWords } from './note-screen-ink.js';
import { anchorsWith, drawLines, frameOf, gone, keepOn, placePicture } from './note-screen-pictures.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { boxesOf, unstretch } from './word-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenInkPick', {
  lineAdded: 'Line added.',
  wordsDrawingNot: 'The words of this drawing are not on the screen, so the line was not added.',
  drawingTurned: 'Drawing turned.',
  drawingMoved: 'Drawing moved.',
  drawingsDeleted: 'Drawings deleted.',
  drawingDeleted: 'Drawing deleted.',
});

const SHOWN_MS = 10_000;
const AROUND = 8;

/** The pictures on the screen, without those in a text box, which move while the words are typed. */
const picturesOn = ({ ui }) =>
  [...(ui.stageBody.querySelectorAll?.('.tk-kept-ink, .tk-word-ink, .tk-ink-overlay') || [])].filter(
    (svg) => !svg.closest('.tk-edit-back'),
  );

/**
 * The lines on the screen with their places there, of all drawings or only of `its`. Each place is measured, so on a full
 * canvas all of them take long (#3940). `linesIn` is for who needs no places.
 */
export const linesOn = (ctx, its = null) => {
  const wanted = its && [its].flat();
  return readLines(picturesOn(ctx), wanted ? (el) => wanted.includes(el.dataset.drawing) : undefined);
};

/** The elements of all lines on the screen, and nothing measured. */
export const linesIn = (ctx) =>
  picturesOn(ctx).flatMap((svg) => [...svg.querySelectorAll('polyline')].filter((el) => el.dataset.drawing));

/** The drawings that are selected, first the one that was pressed first. */
export const pickedDrawings = (ink) => (ink.picked ? [ink.picked, ...ink.also] : []);

/**
 * The lines of the selected drawings as they are now, with what is stored of each. One on words that wrap is drawn again
 * for each line of words, and one on two notes for each note. Then it is the one that was pressed.
 */
export function pickedLines(ctx) {
  const { ink } = ctx.local;
  const its = pickedDrawings(ink);
  const all = Map.groupBy(linesOn(ctx, its), ({ id }) => id);
  return [...all].flatMap(([id, copies]) => {
    const row = rowOf(ctx.local, id);
    const line = (copies[0].drawing === ink.picked && copies[ink.copy]) || copies[0];
    const from = line.el.closest?.('[data-node-id]')?.dataset.nodeId ?? ctx.local.activeContainerId;
    // The lines on words are drawn again whenever those get another width, so what they are in is read now.
    const words = line.el.closest?.('[data-words]') ?? null;
    const svg = line.el.closest?.('svg');
    const nth = copies.filter(({ el }) => el.closest?.('svg') === svg).indexOf(line);
    return row ? [{ ...line, from, words, nth, rev: row.rev, own: row.path_json, copies: copies.length }] : [];
  });
}

export const rowOf = (local, id) => local.inkStrokes.find((one) => one.stroke_id === id && !one.deleted_at);
/** The link of a drawing to what it is on where it was picked. */
function linkOf(local, drawing, from) {
  const all = local.edges.filter((edge) => edge.from_id === drawing && edge.kind === 'annotates' && !edge.deleted_at);
  return all.find((edge) => edge.to_id === from) ?? all[0];
}

/**
 * Saves a change of the selected drawing. A failure draws the screen again as it is stored. Until the screen has what
 * was saved, the next change waits, or it would start from what was there before. `body` can be a list, for several
 * requests in one step, and one of those can be worked out from the answer to the one before it.
 */
export function save(ctx, body, message, at = '/ink/change') {
  const { doc, hostEl, local } = ctx;
  const { ink } = local;
  ink.isSaving = true;
  // Undo of a split goes back to the drawing it was split from. A part that is deleted does not.
  if ([body].flat().some(({ lines }) => lines?.every(({ parts }) => parts?.length === 0))) ink.cameFrom = null;
  // With the frames of a flip-book open, a change of the drawing is one of its first pose.
  const isPose = Boolean(ink.full?.book) && at === '/ink/change';
  // Several things about a line can be set one after the other.
  const stays = ['ink', 'neat', 'align'].includes(ctx.screen.panels?.current());
  const done = ctx.screen.run(
    async () => {
      try {
        let said;
        for (const one of [body].flat()) {
          const { to = at, ...asked } = typeof one === 'function' ? one(said) : one;
          const sent = isPose ? { ...asked, pose: true } : asked;
          said = await ctx.userApi()(`${ctx.coreBase()}${to}`, { method: 'POST', body: sent });
          // The part that was split off is the one to go on with. Undo brings back the drawing it came from.
          if (asked.split) Object.assign(ink, { picked: said.drawing, cameFrom: asked.drawing, copy: 0, last: null });
          if (asked.take) Object.assign(ink, { picked: said.drawing, also: [], copy: 0, last: null });
        }
      } finally {
        await ctx.loadStage({ moved: true });
        Object.assign(ink, { isSaving: false, draft: null });
        showAgain(ctx);
      }
      showUndoToast({ doc, hostEl, message, onUndo: undoThis(ctx), durationMs: SHOWN_MS });
    },
    { stays },
  );
  ink.saving = done;
  return done;
}

function showAgain(ctx) {
  for (const el of linesIn(ctx)) showLine(el, true);
  ctx.drawMarks();
}

/** Does the same to every line of the selected drawings, in one step. */
export const saveEach = (ctx, how, message) =>
  save(
    ctx,
    [...Map.groupBy(pickedLines(ctx), (line) => line.drawing)].map(([drawing, its]) => ({
      ...{ drawing, whole: true },
      lines: its.map(({ id, rev }) => ({ id, rev, ...how })),
    })),
    message,
  );

/** A ring on words that wrap stays on all of them when the part of it that was moved is still on some. */
function widen(local, { copies, drawing: its }, on) {
  const isSame = ({ drawing, node_id: id, place }) => drawing === its && id === on.id && place?.part === on.part;
  const was = copies > 1 ? (local.marks ?? []).find(isSame) : null;
  if (!was || was.place.start >= on.end || was.place.end <= on.start) return on;
  return { ...on, start: was.place.start, end: was.place.end, words: was.words };
}

/** The words that the selected drawing is on where it was picked, with the boxes that they have now. */
function wordsOf({ local, doc }, lines) {
  const { words: el, from, drawing: its } = lines[0];
  const isIt = ({ drawing, node_id: id, place }) => drawing === its && id === from && place?.part === el.dataset.words;
  const mark = el && (local.marks ?? []).find(isIt);
  if (!mark) return null;
  const boxes = boxesOf(doc, el, mark.place.start, mark.place.end);
  return boxes.length > 0 ? { mark, el, boxes } : null;
}

/** Several lines, or one in the full view, stay on the words they were on for as long as they are by them. */
function stayOnWords(ctx, lines) {
  const found = wordsOf(ctx, lines);
  const near = found ? lines.filter((line) => found.boxes.some((at) => isBy([line], at))) : [];
  if (near.length === 0) return null;
  const { mark, el } = found;
  const { part, start, end } = mark.place;
  const on = { id: mark.node_id, el, part, start, end, words: mark.words };
  // A long arrow does not say which line of words the ring is on.
  return putOnWords(
    ctx,
    on,
    near.flatMap((one) => one.points),
  );
}

/**
 * What lines are on when they are where they are now, for the server. A single ring or line can be on words. In the full
 * view, `frame` is what the drawing is on, and it stays on that.
 */
function placeFor(ctx, lines, frame) {
  const { local } = ctx;
  const { drawing, from: here } = lines[0] ?? {};
  const link = linkOf(local, drawing, here);
  if (!link) return null;
  const points = lines.flatMap((one) => one.points);
  const isOne = lines.length === 1;
  // On an item that is turned they go over it, as something new does.
  const canStay = frame || !(isOne || turnedAround(lines[0].words));
  const same = canStay ? stayOnWords(ctx, lines) : null;
  const words = same ?? (isOne ? placeOnWords(ctx, points, (on) => widen(local, lines[0], on)) : null);
  const isHere = words && (!frame || words.target.targetId === link.to_id);
  const found = isHere
    ? words
    : frame
      ? keepOn(
          ctx,
          frame,
          lines.map((one) => one.points),
        )
      : placePicture(
          ctx,
          points,
          lines.map((one) => one.points),
        );
  if (!found) return null;
  const { target, kept, on = null } = found;
  const from = link.to_id;
  const was = keptOf(local.nodes.find((node) => node.id === drawing));
  const isFree = Boolean(was?.free) && from === target.targetId && was.as === kept.as;
  const place = { from, target_id: target.targetId, anchor_space: target.anchorSpace, on };
  return { target, place: { ...place, kept: { ...kept, ...(isFree ? { free: true } : {}) } } };
}

/** What saves these lines of one drawing where they are now. Null when they are on nothing. */
export const bodyFor = (ctx, lines, frame = null) =>
  frame ? upright(frame, () => bodyOf(ctx, lines, frame)) : bodyOf(ctx, lines, frame);

function bodyOf(ctx, lines, frame) {
  const found = placeFor(ctx, lines, frame);
  if (!found) return null;
  const { rect, size } = found.target;
  // It keeps its thickness on the screen where things show smaller.
  const scale = rect.width / size.width;
  const wide = (line) => Math.min(200, (line.width * line.scale) / scale);
  // It is drawn in whole pixels, and is as high as part of one. A drawing would go up a little with every change.
  const high = size.height * scale;
  const { left, top, width } = rect;
  const at = { left, top, width, height: Math.abs(rect.height - high) < scale ? high : rect.height };
  const pathOf = (line) => normalizePointsToBounds(line.points, at, false);
  const changed = lines.map((line) => ({
    ...{ id: line.id, rev: line.rev, path: pathOf(line), width: wide(line), ref_w: size.width, ref_h: size.height },
    ...(line.first ? { first: line.first } : {}),
    ...(line.was ? { first_path: pathOf(line.was), first_width: wide(line.was) } : {}),
    ...(line.before ? { pose_path: pathOf(line.before) } : {}),
  }));
  const { drawing, turn } = lines[0];
  return { drawing, lines: changed, place: { ...found.place, ...(turn === undefined ? {} : { turn }) } };
}

/** Saves lines where they are now, of one drawing or of several. */
export function saveLines(ctx, lines, message, frame = null) {
  const { local } = ctx;
  const all = [...Map.groupBy(lines, (line) => line.drawing).values()].map((its) => bodyFor(ctx, its, frame));
  if (all.length === 0 || all.includes(null)) {
    local.ink.draft = null;
    ctx.renderStage();
    return null;
  }
  return save(ctx, all, message);
}

/**
 * Adds a line to the selected drawing. `line` is by its place on the screen, and `lines` are the ones there now. Null
 * when it could not be added. `more` is what is asked for after that, in the same step.
 */
export const addLine = (ctx, line, lines, frame, more = []) => {
  const body = upright(frame, () => bodyWith(ctx, line, lines, frame));
  return body && save(ctx, [body, ...more], say('lineAdded'), '/ink/annotate');
};

function bodyWith(ctx, line, lines, frame) {
  const { local } = ctx;
  const drawing = local.ink.picked;
  const link = linkOf(local, drawing, lines[0].from);
  const { left, top, width, height } = frame.getBoundingClientRect();
  const row = rowOf(local, lines[0].id);
  const isOn = (local.marks ?? []).some((one) => one.drawing === drawing && one.place && one.node_id === link.to_id);
  let points = line.points.map(([x, y]) => [(x - left) / width, (y - top) / height]);
  let size = { width: frame.offsetWidth, height: frame.offsetHeight };
  if (isOn) {
    const found = wordsOf(ctx, lines);
    if (!found) {
      ctx.setStatus(say('wordsDrawingNot'));
      return null;
    }
    size = { width: row.ref_w || 1, height: row.ref_h || 1 };
    points = unstretch(line.points, found.mark.box ?? [0, 0, 1, 1], size, found.boxes[lines[0].nth] ?? found.boxes[0]);
  } else if (!keptOf(local.nodes.find((node) => node.id === drawing))) {
    // From before a drawing kept its shape: it is stretched over what it is on.
    const at = lines[0].el.closest('svg').getBoundingClientRect();
    points = line.points.map(([x, y]) => [(x - at.left) / at.width, (y - at.top) / at.height]);
  }
  // It is stored by where the drawing was made, and shows where its items are now.
  const [dx, dy] = isOn ? [0, 0] : gone(ctx, drawing, frame);
  points = points.map(([x, y]) => [x - dx / size.width, y - dy / size.height]);
  const payload = buildObjectAttachedInkPayload({
    ...{ targetId: link.to_id, anchorSpace: link.anchor_space, points, size },
    ...{ rect: { left: 0, top: 0, width: 1, height: 1 }, color: line.color, width: line.width, pen: line.pen },
  });
  const was = lines.map((one) => one.points);
  const on = isOn ? null : anchorsWith(ctx, drawing, frame, { lines: [...was, line.points], was });
  const own = on?.length ? { kept: { ...keptOf(local.nodes.find((node) => node.id === drawing)), on } } : {};
  return { ...payload, ...own, ink_node_id: drawing };
}

/** Saves what is left after rubbing out. `left` are the lines that stay and `was` the ones there were, on the screen. */
export function saveRubbed(ctx, { lines, left, was, message }, frame = frameOf(ctx.ui)) {
  const drawing = ctx.local.ink.picked;
  const rubbed = lines.filter(({ parts }) => parts.length === 0).map(({ id }) => id);
  const on = left.length > 0 && anchorsWith(ctx, drawing, frame, { lines: left, was, rubbed });
  return save(ctx, { drawing, lines, ...(on ? { anchors: on } : {}) }, message);
}

/** Points on the screen in the measure that the line is stored in. Its own points stay just as they were. */
export function backTo(line, points) {
  const { own: raw } = line;
  const own = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const index = new Map(line.points.map((at, i) => [at, i]));
  return points.map((at) => {
    if (index.has(at)) return own[index.get(at)];
    // A new end lies on the line between two of its own points.
    const i = line.points.findIndex((to, n) => n > 0 && isOnWay(at, line.points[n - 1], to));
    const [a, b] = [line.points[i - 1], line.points[i]];
    const part = Math.hypot(at[0] - a[0], at[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [0, 1].map((n) => own[i - 1][n] + (own[i][n] - own[i - 1][n]) * part);
  });
}
const isOnWay = (at, a, b) => {
  const [one, two, all] = [
    [at, a],
    [at, b],
    [a, b],
  ].map(([[ax, ay], [bx, by]]) => Math.hypot(ax - bx, ay - by));
  return one + two - all < 1e-6;
};

function hidePicked(ctx) {
  const its = pickedDrawings(ctx.local.ink);
  for (const el of linesIn(ctx)) if (its.includes(el.dataset.drawing)) showLine(el, false);
}

/** Shows lines where they would go, in place of where they are. */
export function show(ctx, lines) {
  const { local, ui } = ctx;
  const at = ui.stageBody.getBoundingClientRect();
  Object.assign(local.ink, { draft: lines, draftAt: [at.left, at.top] });
  drawLines(ctx, lines);
  hidePicked(ctx);
  // Measured before anything was drawn, because after it the browser would lay out the whole note first.
  if (lines.length > 0) placeBox(ctx, lines, at);
  ui.markBar.style.visibility = 'hidden';
}

/** The lines that are shown but not saved, where they are now. The page may have been scrolled since. */
export function draftNow({ local: { ink }, ui }) {
  if (!ink.draft) return null;
  const { left, top } = ui.stageBody.getBoundingClientRect();
  return moved(ink.draft, left - ink.draftAt[0], top - ink.draftAt[1]);
}

/** A box that is turned by some degrees, round a place in it. */
export const turnedBox = (by, x, y) => ({
  transform: by ? `rotate(${by}deg)` : '',
  transformOrigin: by ? `${x.toFixed(1)}px ${y.toFixed(1)}px` : '',
});

function placeBox({ ui, local }, lines, at = ui.stageBody.getBoundingClientRect()) {
  // While it turns, the box turns along.
  const { at: whole, by = 0, middle = [0, 0] } = local.ink.turning ?? {};
  const { left, top, right, bottom } = whole ?? boxOf(lines);
  const px = (n) => `${n.toFixed(1)}px`;
  Object.assign(ui.inkBox.style, {
    left: px(left - at.left - AROUND),
    top: px(top - at.top - AROUND),
    width: px(right - left + AROUND * 2),
    height: px(bottom - top + AROUND * 2),
    ...turnedBox(by, middle[0] - left + AROUND, middle[1] - top + AROUND),
  });
}

/** The lines were drawn again somewhere else, because their items went there. So does what shows round them. */
export function drawnAgain(ctx) {
  const { ink } = ctx.local;
  if (!ink.picked) return;
  if (ink.draft) hidePicked(ctx);
  if (!ink.isHeld) ctx.drawMarks();
}

/** Nothing is selected. */
const NONE = Object.freeze({ picked: null, also: [], cameFrom: null, isRubbing: false, isAdding: false });

/** Lets go of the drawings that are gone. After Undo of a split, that is the part, and its drawing is there again. */
function findPicked(ctx) {
  const { ink } = ctx.local;
  const here = new Set(linesIn(ctx).map((el) => el.dataset.drawing));
  const [first = ink.cameFrom, ...also] = pickedDrawings(ink).filter((id) => here.has(id));
  if (first && here.has(first)) Object.assign(ink, { picked: first, also });
}

/** Draws the box round the selected drawing. False when it is not on the screen, and then nothing is selected. */
export function drawPickedInk(ctx) {
  const { local, ui } = ctx;
  const { ink } = local;
  // A long note is drawn in several steps, and the drawing may not be there yet. This runs again at the end.
  if (ink.isSaving || local.renderer?._queue.length > 0) {
    if (!ink.picked) ui.inkBox.hidden = true;
    return Boolean(ink.picked);
  }
  const isDrawing = ctx.inkController?.getState().drawMode;
  const canPick = ink.picked && ctx.userApi() && !isDrawing && !local.editing;
  if (canPick) findPicked(ctx);
  const lines = canPick ? pickedLines(ctx) : [];
  if (!ink.draft) drawLines(ctx, []);
  const is = lines.length > 0;
  if (!is && ink.picked) {
    clearTimeout(ink.resting);
    Object.assign(ink, { ...NONE, draft: null, resting: null });
    drawLines(ctx, []);
  }
  if (ui.inkBox) ui.inkBox.hidden = !is;
  ui.stageBody.classList?.toggle('is-rubbing', is && (ink.isRubbing || ink.isAdding));
  // The screen was drawn again before the arrow keys rested.
  if (is && ink.draft && !ink.isHeld) show(ctx, draftNow(ctx));
  else if (is) placeBox(ctx, ink.draft ?? lines);
  if (ink.full) ink.full.refresh();
  else ctx.inkStyleAgain?.();
  return is;
}

export function letGoOfInk(ctx) {
  const { ink } = ctx.local;
  if (ink.resting) void settle(ctx);
  // A drag that is let go of leaves the lines where they were.
  if (ink.draft && !ink.isSaving) for (const el of linesIn(ctx)) showLine(el, true);
  Object.assign(ink, { ...NONE, ...(ink.isSaving ? {} : { draft: null }) });
}

/** Selects a drawing. `copy` says which one of it was pressed, when it shows more than once. */
export async function pickInk(ctx, drawing, copy = 0) {
  const { local, ui } = ctx;
  if (local.ink.resting) void settle(ctx);
  if (local.ink.isSaving) await local.ink.saving;
  Object.assign(local.hl, { picked: null, chosen: null, placing: null, isSizing: false });
  if (local.selectedNodeId) ctx.selectItem(null);
  Object.assign(local.ink, { ...NONE, picked: drawing, copy, draft: null });
  ctx.drawMarks();
  if (!ui.inkBox.hidden) ui.inkBox.focus({ preventScroll: true });
}

/** Saves what the arrow keys did, when they rest. */
export function settle(ctx) {
  const { ink } = ctx.local;
  clearTimeout(ink.resting);
  ink.resting = null;
  const isTurn = ink.draft?.some((line) => line.turn !== undefined);
  return ink.draft ? saveLines(ctx, draftNow(ctx), isTurn ? say('drawingTurned') : say('drawingMoved')) : null;
}

/** Does something with the selected drawing once the last change of it is saved. */
export async function whenSaved(ctx, run) {
  const { ink } = ctx.local;
  if (ink.resting) void settle(ctx);
  if (ink.isSaving) await ink.saving;
  if (ink.picked && !ink.isSaving) await run();
}

export const remove = (ctx) =>
  whenSaved(ctx, () =>
    saveEach(ctx, { parts: [] }, ctx.local.ink.also.length > 0 ? say('drawingsDeleted') : say('drawingDeleted')),
  );
