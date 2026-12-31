// Presses, keys and saving in the full view of a drawing (#3382).

import { boxOf, growth, moved, rubMore, shapeAt, sized, stretched } from './drawn-lines.js';
import { gripAt, pulled } from './ink-frames.js';
import { addToFrame, apart, dressFrame, isFirstGone, isLater, noteOf, saveFrame } from './note-ink-frame-lines.js';
import { hasJoints, poser, pressJoint } from './note-ink-joints.js';
import { nearestOn, withBends } from './ink-joints.js';
import { deleteFrame, stopPreview } from './note-ink-frames.js';
import { dropLoop, loopRubbed, splitPicked, splitter } from './note-ink-split.js';
import { inColour } from './ink-pens.js';
import { magnetsFor } from './note-align.js';
import { angleOf, turnDrag, turnNow } from './note-turn.js';
import { areLettersOff } from './letter-keys.js';
import { orderKey, reorder } from './note-ink-order.js';
import { upright } from './item-turn.js';
import { turnKey } from './note-turn-rows.js';
import { AROUND, draw, picked, placeOf, zoomBy, zoomTo } from './note-screen-ink-full-view.js';
import { addLine, backTo, save, saveLines, saveRubbed } from './note-screen-ink-pick.js';
import { wordsFor } from './words.js';

const say = wordsFor('inkFullWork', {
  resized: 'Drawing resized.',
  turned: 'Drawing turned.',
  moved: 'Drawing moved.',
  partErased: 'Part of the drawing erased.',
  colour: 'It is {colour} now.',
  thickness: 'Thickness changed.',
  deleted: 'Drawing deleted.',
  partDeleted: 'Part deleted.',
  linesDeleted: 'Lines deleted.',
  lineDeleted: 'Line deleted.',
  lineAdded: 'Line added.',
  posed: 'Pose changed.',
  oneStays: 'The first frame needs a line, so nothing was taken away.',
});

/** How close to a line a press has to be, and how wide the eraser is, in pixels on the screen. */
const REACH = { mouse: 7, touch: 14 };
const RUBS = 9;
const REST_MS = 700;

/** Lines by their places on the note, where they are saved from. */
export function onNote(f, lines) {
  const { left, top, width } = upright(f.frame, () => f.frame.getBoundingClientRect());
  const by = width / f.size.width || 1;
  const to = ([x, y]) => [x * by + left, y * by + top];
  const put = (line) => ({ ...line, points: line.points.map(to), scale: by });
  // Of a pose, where the lines were is said too. The later frames stay where they are by that.
  const beforeOf = ({ id, points }) => {
    const was = f.book && f.first.find((one) => one.id === id);
    // A straight line that bends got a point there.
    return was && was.points.length !== points.length
      ? { ...was, points: withBends(f.book.joints, id, was.points) }
      : was;
  };
  return lines.map((line) => {
    const before = beforeOf(line);
    return {
      ...put(line),
      ...(line.was ? { was: put(line.was) } : {}),
      ...(before ? { before: put(before), turn: undefined } : {}),
    };
  });
}

/** Puts changed lines in place of the ones that were there. */
export function swap(f, all, changed) {
  const now = new Map(changed.map((line) => [line.id, line]));
  f.lines = all.map((line) => now.get(line.id) ?? line);
  draw(f);
}

export function commit(f, message) {
  clearTimeout(f.resting);
  Object.assign(f, { resting: null, isMoved: false, tidy: null });
  // A part with a loop round it is split off by what is done with it.
  if (f.loop) return splitPicked(f, onNote, message);
  if (isLater(f)) return saveFrame(f, message);
  return saveLines(f.ctx, onNote(f, f.lines), message, f.frame);
}

/** Shows changed lines and saves them, as one step. */
export function put(f, lines, message) {
  swap(f, f.lines, lines);
  return commit(f, message);
}

/** Saves what the arrow keys or Tidy did, before anything else happens. */
export function flush(f) {
  if (f.isMoved) return commit(f, f.tidy?.message ?? say(f.isMoved === true ? 'moved' : f.isMoved));
  f.tidy = null;
  return f.ctx.local.ink.saving;
}

const isBusy = (f) => f.ctx.local.ink.isSaving;
const each = (f, how) => picked(f).map(({ id, rev }) => ({ id, rev, ...how }));

/** Saves what is left of the lines on the paper. */
function rubbed(f, { left, was, ...more }) {
  if (isFirstGone(f, left)) {
    f.ctx.setStatus(say('oneStays'));
    return void swap(f, was, []);
  }
  if (isLater(f)) {
    f.lines = apart(left);
    return saveFrame(f, more.message);
  }
  f.loop = null;
  const [now, before] = [left, was].map((all) => onNote(f, all).map((line) => line.points));
  return saveRubbed(f.ctx, { ...more, left: now, was: before }, f.frame);
}

/** Saves what is not saved yet, and splits off a part with a loop round it, so that the next change is of that part. */
export async function ready(f) {
  await flush(f);
  if (f.loop) await splitPicked(f, onNote);
}

/** Changes the look of what is selected. */
async function dress(f, how, message) {
  await ready(f);
  if (isBusy(f)) return;
  if (isLater(f)) return void (await dressFrame(f, picked(f).map(({ id }) => id), how, message)); // prettier-ignore
  const { picked: drawing } = f.ctx.local.ink;
  const lines = each(f, how);
  await save(f.ctx, { drawing, lines, whole: f.picks.length === 0 && !f.book }, message);
}
/** Gives what is selected another pen. `how` has only what changes. */
export const restyle = (f, how, message) => dress(f, how, message);
export const recolor = (f, name, color) => dress(f, inColour(color), say('colour', { colour: name }));
export const thicken = (f, width) => dress(f, { width }, say('thickness'));
export async function erase(f) {
  if (f.book && f.picks.length === 0) return deleteFrame(f);
  if (f.picks.length === 0) return dress(f, { parts: [] }, say('deleted'));
  await flush(f);
  if (isBusy(f)) return null;
  const message = say(f.loop ? 'partDeleted' : f.picks.length > 1 ? 'linesDeleted' : 'lineDeleted');
  if (f.loop) return rubbed(f, { ...loopRubbed(f), message });
  const left = f.lines.filter(({ id }) => !f.picks.includes(id));
  return rubbed(f, { lines: each(f, { parts: [] }), left, was: f.lines, message });
}

/** What was filled in as an exact number. */
export async function change(f, key, value) {
  await flush(f);
  const its = picked(f);
  const { left, top, right, bottom } = boxOf(its);
  const isSize = ['width', 'height', 'thick'].includes(key);
  if (isBusy(f) || !Number.isFinite(value) || (isSize && value <= 0)) return void draw(f);
  if (key === 'thick') return void (await thicken(f, Math.min(200, Math.max(0.5, value))));
  const next = {
    left: () => moved(its, value - left, 0),
    top: () => moved(its, 0, value - top),
    width: () => stretched(its, value / (right - left), 1),
    height: () => stretched(its, 1, value / (bottom - top)),
    turn: () => turnNow(f.ctx, its, value - angleOf(f, its), f),
  }[key]();
  swap(f, f.lines, next);
  await commit(f, say({ turn: 'turned', left: 'moved', top: 'moved' }[key] ?? 'resized'));
}

/** A drag of the paper itself, and a press on it that lets go of one line. */
function pan(f, ev, press = null) {
  const { scrollLeft, scrollTop } = f.paper;
  let far = 0;
  return {
    move(at) {
      const [dx, dy] = [at.clientX - ev.clientX, at.clientY - ev.clientY];
      far = Math.max(far, Math.hypot(dx, dy));
      Object.assign(f.paper, { scrollLeft: scrollLeft - dx, scrollTop: scrollTop - dy });
    },
    end(isKept) {
      if (!isKept || far > 4) return;
      if (press) return void press();
      if (f.picks.length === 0) return;
      dropLoop(f);
      f.picks = [];
      draw(f);
      f.tools();
    },
  };
}

/** Moves or resizes what is selected. A press on a line that does not move selects that line. */
function drag(f, ev, { line = null, isSize = false }) {
  const was = f.picks;
  const isMore = ev.shiftKey || ev.ctrlKey || ev.metaKey;
  if (line && was.length > 0 && !was.includes(line.id) && !isMore) {
    dropLoop(f);
    f.picks = [line.of ?? line.id];
  }
  const all = f.lines;
  const its = picked(f);
  let far = 0;
  // The page starts where the room round it ends.
  const [x, y, width] = [-f.round, -f.round, f.size.width + f.round * 2];
  const others = all.filter((one) => !its.includes(one)).map((one) => [one]);
  // With the frames open, an end of a line can be pulled along.
  const isPull = f.book && line && f.picks.length < 2;
  const spot = placeOf(f, ev.clientX, ev.clientY);
  const grip = isPull ? gripAt(line.points, spot) : 'all';
  // With Shift, a line stretches as if it had no joints.
  const pose = isPull && !ev.shiftKey && hasJoints(f, line) ? poser(f, line, nearestOn(line.points, spot).at) : null;
  const magnets =
    isSize || pose || grip !== 'all'
      ? null
      : magnetsFor(f.ctx, its, others, { body: f.sheet, zoom: f.zoom, x, y, width });
  return {
    isEdit: true,
    move(at) {
      const [dx, dy] = [(at.clientX - ev.clientX) / f.zoom, (at.clientY - ev.clientY) / f.zoom];
      far = Math.max(far, Math.hypot(dx, dy) * f.zoom);
      if (far < 4) return;
      if (pose) return void swap(f, all, pose([dx, dy]));
      if (grip !== 'all') return void swap(f, all, [{ ...line, points: pulled(line.points, grip, [dx, dy]) }]);
      swap(f, all, isSize ? sized(its, growth(boxOf(its), dx, dy)) : moved(its, ...magnets.pull(dx, dy, at)));
    },
    end(isKept) {
      magnets?.stop();
      if (isKept && far >= 4)
        return void commit(f, say(isSize ? 'resized' : grip === 'all' && !pose ? 'moved' : 'posed'));
      if (!isKept) f.picks = f.loop || !was.some((id) => !all.some((one) => one.id === id)) ? was : [];
      else if (line && all.length > 1 && !f.loop) {
        const others = was.filter((id) => id !== line.id);
        const isOut = was.includes(line.id);
        if (isMore) f.picks = isOut ? others : [...others, line.id];
        else f.picks = isOut && others.length === 0 ? [] : [line.id];
      }
      swap(f, all, []);
      f.tools();
    },
  };
}

/** Turns what is selected, with the handle under its box. */
function turn(f, ev) {
  const all = f.lines;
  const toLines = (at) => placeOf(f, at.clientX, at.clientY);
  const job = turnDrag(f.ctx, f.handle, picked(f), ev, { f, toLines });
  let isTurned = false;
  return {
    isEdit: true,
    move(at) {
      if (!isTurned && Math.hypot(at.clientX - ev.clientX, at.clientY - ev.clientY) < 4) return;
      isTurned = true;
      const { lines, turning } = job.move(at);
      f.turning = turning;
      swap(f, all, lines);
    },
    end(isKept) {
      job.stop();
      f.turning = null;
      if (isKept && isTurned) {
        draw(f);
        return void commit(f, say('turned'));
      }
      swap(f, all, []);
    },
  };
}

function pen(f, ev) {
  const from = placeOf(f, ev.clientX, ev.clientY);
  f.live = { ...f.pen, points: [from] };
  return {
    isEdit: true,
    move(at) {
      const to = placeOf(f, at.clientX, at.clientY);
      f.live.points = at.shiftKey ? [from, to] : [...f.live.points, to];
      draw(f);
    },
    end(isKept) {
      const { live, lines } = f;
      const { left, top, right, bottom } = boxOf([live]);
      if (!isKept || live.points.length < 2 || Math.hypot(right - left, bottom - top) * f.zoom < 2) {
        f.live = null;
        return void draw(f);
      }
      if (isLater(f)) return void addToFrame(f, live, say('lineAdded'));
      const [line] = onNote(f, [live]);
      // A line that is drawn in frame 1 is one of the flip-book.
      const its = f.book && { to: '/ink/frames', do: 'grow', note: noteOf(f), part: f.book.part };
      const grow = ({ ink_node: { id: drawing }, stroke_ids: ids }) => ({ ...its, drawing, lines: ids });
      if (addLine(f.ctx, line, onNote(f, lines), f.frame, its ? [grow] : [])) return;
      f.live = null;
      draw(f);
    },
  };
}

function rub(f, ev) {
  const cuts = picked(f).map((line) => ({ line, parts: null }));
  const all = f.lines;
  let at = placeOf(f, ev.clientX, ev.clientY);
  const look = (path) => {
    if (!rubMore(cuts, path, RUBS / f.zoom)) return;
    const left = new Map(cuts.filter(({ parts }) => parts).map(({ line, parts }) => [line.id, parts]));
    f.lines = all.flatMap((line) => left.get(line.id)?.map((points) => ({ ...line, points })) ?? [line]);
    draw(f);
  };
  look([at]);
  return {
    isEdit: true,
    move(to) {
      const [x, y] = placeOf(f, to.clientX, to.clientY);
      const n = Math.ceil((Math.hypot(x - at[0], y - at[1]) * f.zoom) / 6);
      if (n === 0) return;
      look(Array.from({ length: n }, (_, i) => [0, 1].map((k) => at[k] + (([x, y][k] - at[k]) * (i + 1)) / n)));
      at = [x, y];
    },
    end(isKept) {
      const changed = isKept ? cuts.filter(({ parts }) => parts) : [];
      if (changed.length === 0) return void swap(f, all, []);
      const lines = changed.map(({ line, parts }) => {
        return { id: line.id, rev: line.rev, parts: isLater(f) ? parts : parts.map((points) => backTo(line, points)) };
      });
      void rubbed(f, { lines, left: f.lines, was: all, message: say('partErased') });
    },
  };
}

/** Two fingers zoom and move the paper. */
function pinch(f, fingers) {
  const now = () => {
    const [[ax, ay], [bx, by]] = [...fingers.values()];
    return { at: [(ax + bx) / 2, (ay + by) / 2], far: Math.max(1, Math.hypot(ax - bx, ay - by)) };
  };
  const from = now();
  const [zoom, spot] = [f.zoom, placeOf(f, ...from.at)];
  return {
    move() {
      const { at, far } = now();
      zoomTo(f, (zoom * far) / from.far, at, spot);
    },
    end() {},
  };
}

function startOf(f, ev) {
  if (f.mode === 'pen') return pen(f, ev);
  if (f.mode === 'rub') return rub(f, ev);
  if (f.mode === 'split') {
    return splitter(f, ev, { onNote, reach: ev.pointerType === 'mouse' ? REACH.mouse : REACH.touch });
  }
  if (f.mode === 'joints') {
    return pan(f, ev, () => pressJoint(f, placeOf(f, ev.clientX, ev.clientY), ev.pointerType));
  }
  if (f.handle.contains(ev.target)) return turn(f, ev);
  if (f.corner.contains(ev.target)) return drag(f, ev, { isSize: true });
  const at = placeOf(f, ev.clientX, ev.clientY);
  const line = shapeAt(
    f.lines,
    at,
    (ev.pointerType === 'mouse' ? REACH.mouse : REACH.touch) / f.zoom,
    (one) => one.pen,
  );
  const its = picked(f);
  const { left, top, right, bottom } = boxOf(its);
  const by = AROUND / f.zoom;
  const isIn = at[0] > left - by && at[0] < right + by && at[1] > top - by && at[1] < bottom + by;
  return line || isIn ? drag(f, ev, { line }) : pan(f, ev);
}

/** Presses, the wheel and the keys. */
export function bindPaper(f) {
  const { paper, ctx } = f;
  const { ink } = ctx.local;
  const fingers = new Map();
  let job = null;
  const finish = (isKept) => {
    const done = job;
    job = null;
    ink.isHeld = false;
    done?.end(isKept);
    // What came in meanwhile, unless it comes with what is being saved now.
    if (ink.isOwed && !isBusy(f)) ctx.renderStage();
  };
  paper.addEventListener('pointerdown', (ev) => {
    if (ev.button || fingers.size > 1) return;
    stopPreview(f);
    ev.preventDefault();
    paper.focus({ preventScroll: true });
    fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    paper.setPointerCapture?.(ev.pointerId);
    if (fingers.size === 2) {
      finish(false);
      job = pinch(f, fingers);
      return;
    }
    if (f.isMoved) return void flush(f);
    if (isBusy(f)) return;
    job = startOf(f, ev);
    ink.isHeld = Boolean(job.isEdit);
  });
  paper.addEventListener('pointermove', (ev) => {
    if (!fingers.has(ev.pointerId)) return;
    fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    job?.move(ev);
  });
  const up = (isKept) => (ev) => {
    if (fingers.delete(ev.pointerId)) finish(isKept);
  };
  paper.addEventListener('pointerup', up(true));
  paper.addEventListener('pointercancel', up(false));
  paper.addEventListener(
    'wheel',
    (ev) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      zoomTo(f, f.zoom * Math.exp(-Math.max(-60, Math.min(60, ev.deltaY)) / 150), [ev.clientX, ev.clientY]);
    },
    { passive: false },
  );
  f.stopDrag = () => {
    fingers.clear();
    finish(false);
  };
  f.onKey = (ev) => onKey(f, ev);
}

/** Tab stays in the view. */
function keepIn(f, ev) {
  const { activeElement: now } = f.ctx.doc;
  const isStop = (el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0;
  // The panel for the look of a line is open over it, and comes last.
  const holders = [f.root, ...[...f.ctx.hostEl.querySelectorAll('.tk-nm')].filter((one) => !one.hidden)];
  const all = holders.flatMap((one) => [...one.querySelectorAll('button, input, [tabindex]')]).filter(isStop);
  const isOut = !holders.some((one) => one.contains(now));
  if (!isOut && now !== (ev.shiftKey ? all[0] : all.at(-1))) return false;
  (ev.shiftKey ? all.at(-1) : all[0])?.focus();
  return true;
}

/** Says whether the key was for this view. */
function press(f, ev) {
  const { doc, local } = f.ctx;
  if (ev.key === 'Tab') return keepIn(f, ev);
  if (ev.isComposing || ev.altKey) return false;
  if (f.playing) stopPreview(f);
  if (ev.ctrlKey || ev.metaKey) {
    // With nothing picked yet, it is the tool to pick a part with.
    if (ev.shiftKey && String(ev.key).toLowerCase() === 'g') {
      if (f.book) return true;
      if (!splitPicked(f, onNote) && !isBusy(f)) f.mode = 'split';
      return (void f.tools(), true);
    }
    // Undo takes back the move that is on the screen.
    void flush(f);
    return false;
  }
  if (ev.key === 'Escape') {
    if (local.ink.isHeld) return (void f.stopDrag(), true);
    // Leaving a number saves it. The next press goes back.
    if (f.numbers.contains(doc.activeElement)) return (void f.paper.focus({ preventScroll: true }), true);
    if (f.loop) dropLoop(f);
    else if (f.picks.length > 0) f.picks = [];
    else if (f.mode !== 'select') f.mode = 'select';
    else return (void f.close(), true);
    draw(f);
    f.tools();
    return true;
  }
  if (doc.activeElement !== f.paper || local.ink.isHeld) return false;
  const zoom = { '+': 'in', '=': 'in', '-': 'out' }[ev.key];
  if (zoom) return (void zoomBy(f, zoom), true);
  if (ev.key === 'Delete' || ev.key === 'Backspace') return (void erase(f), true);
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key] ?? [];
  // The screen under this view has shortcuts of one letter, and what they open could not be seen.
  const key = areLettersOff(doc) ? '' : ev.key;
  const way = f.book ? null : orderKey(key);
  if (way) return (void reorder(f.ctx, way), true);
  const by = turnKey(key);
  if (dx === undefined && !by) return ev.key.length === 1;
  if (isBusy(f)) return true;
  // A move is a change of its own, or it would count as a part of the tidying.
  if (f.tidy) return (void Promise.resolve(flush(f)).then(() => press(f, ev)), true);
  const far = ev.shiftKey ? 10 : 1;
  const grip = f.book && f.picks.length === 1 ? f.book.grip : 'all';
  const goes = [dx * far, dy * far];
  const pull = () => picked(f).map((line) => ({ ...line, points: pulled(line.points, grip, goes) }));
  const [one] = picked(f);
  // A limb with joints bends, and takes along what is pinned to it.
  const isBent = f.book && f.picks.length === 1 && hasJoints(f, one);
  const pose = () => poser(f, one, { start: 0, end: 1 }[grip] ?? grip)(goes);
  const go = () => (isBent ? pose() : grip === 'all' ? moved(picked(f), ...goes) : pull());
  swap(f, f.lines, by ? turnNow(f.ctx, picked(f), by, f) : go());
  f.isMoved = by ? 'turned' : grip === 'all' ? true : 'posed';
  clearTimeout(f.resting);
  f.resting = setTimeout(() => void flush(f), REST_MS);
  return true;
}

function onKey(f, ev) {
  if (!press(f, ev)) return;
  ev.preventDefault();
  ev.stopImmediatePropagation();
}
