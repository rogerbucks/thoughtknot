// Presses, drags and keys for a selected drawing on the note screen (#3382).

import { openTidy } from './note-tidy.js';
import { penOn } from './ink-line.js';
import { boxOf, growth, moved, rubMore, shapeAt, sized } from './drawn-lines.js';
import { mk } from './note-screen-menus.js';
import { drawingsIn, inkRows } from './note-screen-ink-bar.js';
import { drawingMagnets } from './note-align.js';
import { turnDrag, turnHandle, turnNow } from './note-turn.js';
import { areLettersOff } from './letter-keys.js';
import { orderKey, reorder } from './note-ink-order.js';
import { turnKey } from './note-turn-rows.js';
import { bindLoop, joinPicked, pickAlso } from './note-ink-join.js';
import { openToSplit } from './note-ink-split.js';
import { openFull } from './note-screen-ink-full.js';
import {
  backTo,
  draftNow,
  drawnAgain,
  letGoOfInk,
  linesIn,
  linesOn,
  pickInk,
  pickedLines,
  remove,
  saveLines,
  saveRubbed,
  settle,
  show,
} from './note-screen-ink-pick.js';
import { CONTROL } from './note-screen-pick.js';
import { isBehind } from './note-screen-undo.js';
import { offerSketch } from './note-sketch-edit.js';
import { wordsFor } from './words.js';

const say = wordsFor('inkDrag', {
  resized: 'Drawing resized.',
  turned: 'Drawing turned.',
  moved: 'Drawing moved.',
  partErased: 'Part of the drawing erased.',
  keys: 'Drawing. Arrow keys move it, plus and minus make it bigger or smaller, comma and full stop turn it, Delete deletes it, Enter opens its full view.',
  size: 'Drag to make it bigger or smaller',
});

/** How close to a line a press has to be, in pixels, with a mouse and with a finger. */
const REACH = { mouse: 6, touch: 12 };
const RUBS = 9;
const NUDGE = 6;
/** How long the arrow keys have to rest before the move is saved, so that several presses are one step. */
const REST_MS = 700;

const isForMoving = (ev) => /^(?:Arrow\w+|[+=,.<>-]|Shift)$/.test(ev.key) && !(ev.altKey || ev.ctrlKey || ev.metaKey);

function onKey(ctx, ev) {
  const { ink } = ctx.local;
  const isEnter = ev.key === 'Enter';
  if (!ink.picked || ink.isHeld || ev.altKey) return false;
  if ((ev.ctrlKey || ev.metaKey) && String(ev.key).toLowerCase() === 'g') {
    if (ev.shiftKey) void openToSplit(ctx, openFull);
    else void joinPicked(ctx);
    return true;
  }
  if ((ev.ctrlKey || ev.metaKey) && !isEnter) return false;
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key] ?? [];
  if (isEnter) return (void openFull(ctx), true);
  const by = { '+': 1.1, '=': 1.1, '-': 1 / 1.1 }[ev.key];
  const key = areLettersOff(ctx.doc) ? '' : ev.key;
  const way = orderKey(key);
  if (way) return (void reorder(ctx, way), true);
  const turn = turnKey(key);
  if (dx === undefined && !by && !turn) {
    if (ev.key !== 'Delete' && ev.key !== 'Backspace') return false;
    void remove(ctx);
    return true;
  }
  // The last move is still being saved. The page may not scroll instead.
  if (ink.isSaving) return true;
  const step = ev.shiftKey ? NUDGE * 4 : NUDGE;
  const lines = draftNow(ctx) ?? pickedLines(ctx);
  if (turn) show(ctx, turnNow(ctx, lines, turn));
  else show(ctx, by ? sized(lines, by) : moved(lines, dx * step, dy * step));
  clearTimeout(ink.resting);
  ink.resting = setTimeout(() => void settle(ctx), REST_MS);
  return true;
}

/** Nothing is saved, so the drawing shows where it was, and the screen gets what came in meanwhile. */
function letGoOfDraft(ctx) {
  const { ink } = ctx.local;
  if (!ink.draft && !ink.isOwed) return;
  ink.draft = null;
  ctx.renderStage();
}

/** Drags on the box, its corner and the handle that turns it. */
const penOnIt = ({ el }) => penOn(el);

function bindBox(ctx, box, corner, handle) {
  const { local } = ctx;
  const { ink } = local;
  let drag = null;
  box.addEventListener('pointerdown', (ev) => {
    if (ev.button || drag || ink.isSaving || ink.isRubbing || ink.isAdding) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ink.resting) return void settle(ctx);
    box.focus({ preventScroll: true });
    const at = { x: ev.clientX, y: ev.clientY, lines: pickedLines(ctx) };
    drag = { pen: ev.pointerId, ...at, drawing: ink.picked, isSize: corner.contains(ev.target) };
    drag.turn = handle.contains(ev.target)
      ? turnDrag(ctx, handle, at.lines, ev, { toLines: ({ clientX, clientY }) => [clientX, clientY] })
      : null;
    drag.magnets = drag.isSize || drag.turn ? null : drawingMagnets(ctx);
    ink.isHeld = true;
    box.setPointerCapture?.(ev.pointerId);
  });
  box.addEventListener('pointermove', (ev) => {
    if (!drag || drag.pen !== ev.pointerId || drag.drawing !== ink.picked) return;
    const [dx, dy] = [ev.clientX - drag.x, ev.clientY - drag.y];
    if (!ink.draft && Math.hypot(dx, dy) < 4) return;
    if (drag.turn) {
      const { lines, turning } = drag.turn.move(ev);
      ink.turning = turning;
      return void show(ctx, lines);
    }
    show(
      ctx,
      drag.isSize
        ? sized(drag.lines, growth(boxOf(drag.lines), dx, dy))
        : moved(drag.lines, ...drag.magnets.pull(dx, dy, ev)),
    );
  });
  const end = (isKept) => (ev) => {
    if (!drag || drag.pen !== ev.pointerId) return;
    const { isSize, drawing, magnets, turn } = drag;
    magnets?.stop();
    turn?.stop();
    ink.turning = null;
    drag = null;
    ink.isHeld = false;
    if (!ink.draft || !isKept || drawing !== ink.picked) return letGoOfDraft(ctx);
    void saveLines(ctx, draftNow(ctx), say(isSize ? 'resized' : turn ? 'turned' : 'moved'));
  };
  box.addEventListener('pointerup', end(true));
  box.addEventListener('pointercancel', end(false));
}

/** The eraser for the selected drawing. What goes shows at once, and is saved when the finger is up. */
function bindRub(ctx) {
  const { local, ui } = ctx;
  const { ink } = local;
  let rub = null;
  const on = (name, fn) => ui.stageBody.addEventListener?.(name, fn, true);
  // Only the new part of the way is looked at, so a long rub over many lines stays quick.
  const look = (path) => {
    if (!rubMore(rub.cuts, path, RUBS)) return;
    show(
      ctx,
      rub.cuts.flatMap(({ line, parts }) => (parts ? parts.map((points) => ({ ...line, points })) : [line])),
    );
  };
  on('pointerdown', (ev) => {
    if (!ink.isRubbing || ink.isSaving || rub || ev.button) return;
    ev.preventDefault();
    ev.stopPropagation();
    const at = [ev.clientX, ev.clientY];
    rub = {
      pen: ev.pointerId,
      at,
      drawing: ink.picked,
      cuts: pickedLines(ctx).map((line) => ({ line: { ...line, pen: penOn(line.el) }, parts: null })),
    };
    ink.isHeld = true;
    ui.stageBody.setPointerCapture?.(ev.pointerId);
    look([at]);
  });
  on('pointermove', (ev) => {
    if (!rub || rub.pen !== ev.pointerId || rub.drawing !== ink.picked) return;
    const [x, y] = rub.at;
    const n = Math.ceil(Math.hypot(ev.clientX - x, ev.clientY - y) / 6);
    // A quick move has few places in it, and nothing between them may be left.
    const part = (i) => [x + ((ev.clientX - x) * i) / n, y + ((ev.clientY - y) * i) / n];
    if (n === 0) return;
    look(Array.from({ length: n }, (_, i) => part(i + 1)));
    rub.at = part(n);
  });
  const end = (isKept) => (ev) => {
    if (!rub || rub.pen !== ev.pointerId) return;
    const { cuts, drawing } = rub;
    const changed = isKept && drawing === ink.picked ? cuts.filter(({ parts }) => parts) : [];
    rub = null;
    ink.isHeld = false;
    if (changed.length === 0) return letGoOfDraft(ctx);
    const lines = changed.map(({ line, parts }) => {
      return { id: line.id, rev: line.rev, parts: parts.map((points) => backTo(line, points)) };
    });
    const was = cuts.map(({ line }) => line.points);
    const left = cuts.flatMap(({ line, parts }) => parts ?? [line.points]);
    void saveRubbed(ctx, { lines, left, was, message: say('partErased') });
  };
  on('pointerup', end(true));
  on('pointercancel', end(false));
  // An item under the eraser is not dragged along.
  on('dragstart', (ev) => {
    if (!ink.isRubbing) return;
    ev.preventDefault();
    ev.stopPropagation();
  });
}

export function bindPickedInk(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  if (!ui.stageBody.addEventListener) return;
  // From the timeline, to the frames of a flip-book.
  ctx.openFrames = async (drawing) => {
    if (local.ink.picked !== drawing || local.ink.also.length > 0) await pickInk(ctx, drawing);
    await openFull(ctx);
    await local.ink.full?.startFrames();
  };
  // From the Style panel, to close a shape for its fill.
  ctx.closeInk = (line) => openTidy(ctx, openFull, { option: 'join', isWide: true, line });
  const box = mk(doc, 'div', 'tk-ink-box');
  Object.assign(box, { hidden: true, tabIndex: 0 });
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', say('keys'));
  const corner = mk(doc, 'span', 'tk-ink-corner');
  corner.title = say('size');
  const handle = turnHandle(doc);
  box.append(corner, handle);
  ui.stageBody.appendChild(box);
  ui.inkBox = box;
  ctx.drawings = {
    offer: () => offerSketch(ctx),
    rows: (body, node) => inkRows(ctx, body, node),
    in: (node) => drawingsIn(ctx, node),
    any: () => linesIn(ctx).length > 0,
    letGo: () => letGoOfInk(ctx),
    again: () => drawnAgain(ctx),
  };
  bindBox(ctx, box, corner, handle);
  bindRub(ctx);
  bindLoop(ctx);
  // Comes before a press on words, a highlight or an item.
  ui.stageBody.addEventListener(
    'click',
    (ev) => {
      const { ink } = local;
      const isMore = ev.shiftKey || ev.ctrlKey || ev.metaKey;
      const isAdded = ink.isAdding || (isMore && Boolean(ink.picked));
      const reach = ev.pointerType === 'touch' || ev.pointerType === 'pen' ? REACH.touch : REACH.mouse;
      if (ink.isRubbing || (box.contains(ev.target) && !isAdded)) {
        ev.stopPropagation();
        // The corner and the handle are for sizing and turning, and lie over the lines.
        const isOnLines = !ink.isRubbing && !corner.contains(ev.target) && !handle.contains(ev.target);
        if (isOnLines) ctx.pressLine?.(shapeAt(linesOn(ctx, ink.picked), [ev.clientX, ev.clientY], reach, penOnIt));
        return;
      }
      if (ink.isAdding && Date.now() - ink.looped < 400) return void ev.stopPropagation();
      const isPlain = (!isMore || isAdded) && !ev.target.closest?.(CONTROL);
      const isFree = !local.picked && !local.hl.placing && !local.editing && !String(doc.getSelection?.() ?? '');
      const canPick = ctx.userApi() && !ctx.inkController?.getState().drawMode;
      const found =
        isPlain && isFree && canPick ? shapeAt(linesOn(ctx), [ev.clientX, ev.clientY], reach, penOnIt) : null;
      if (found) {
        ev.preventDefault();
        ev.stopPropagation();
        if (isAdded) return void pickAlso(ctx, found.drawing);
        const copies = linesOn(ctx, found.drawing).filter(({ id }) => id === found.id);
        return void pickInk(
          ctx,
          found.drawing,
          Math.max(
            0,
            copies.findIndex(({ el }) => el === found.el),
          ),
        );
      }
      if (!ink.picked) return;
      // A press beside them while more are picked, or with Shift, keeps the ones that are.
      if (isAdded && isPlain) return void ev.stopPropagation();
      letGoOfInk(ctx);
      ctx.drawMarks();
    },
    true,
  );
  ui.stageBody.addEventListener(
    'dblclick',
    (ev) => {
      if (!local.ink.picked || local.ink.isRubbing) return;
      ev.preventDefault();
      ev.stopPropagation();
      void openFull(ctx);
    },
    true,
  );
  // Whatever comes after the arrow keys, such as Undo or opening another note, finds the move saved.
  const settleFirst = () => local.ink.resting && void settle(ctx);
  // A press in the side bar too.
  (ctx.side?.frame ?? hostEl).addEventListener?.('pointerdown', settleFirst, true);
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      const isElsewhere = !hostEl.getClientRects?.().length || isBehind(doc, hostEl) || ev.defaultPrevented;
      // Escape closes the panel that is open over it first.
      if (local.ink.full && ev.key === 'Escape' && ctx.screen?.panels.current()) return;
      if (local.ink.full) return void (isElsewhere || local.ink.full.onKey(ev));
      if (!isForMoving(ev)) settleFirst();
      const at = doc.activeElement;
      if (isElsewhere || ctx.screen?.panels.current() || (at !== box && at !== doc.body && at !== ui.scroll)) return;
      if (!onKey(ctx, ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
}
