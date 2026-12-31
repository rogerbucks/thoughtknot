// Presses, drags and keys for a selected drawing on the note screen (#3382).

import { boxOf, growth, lineAt, moved, rubMore, sized } from './drawn-lines.js';
import { mk } from './note-screen-menus.js';
import { drawingsIn, inkRows } from './note-screen-ink-bar.js';
import {
  draftNow,
  letGoOfInk,
  linesOn,
  pickInk,
  pickedLines,
  remove,
  save,
  saveLines,
  settle,
  show,
} from './note-screen-ink-pick.js';
import { CONTROL } from './note-screen-pick.js';
import { isBehind } from './note-screen-undo.js';

/** How close to a line a press has to be, in pixels, with a mouse and with a finger. */
const REACH = { mouse: 6, touch: 12 };
const RUBS = 9;
const NUDGE = 6;
/** How long the arrow keys have to rest before the move is saved, so that several presses are one step. */
const REST_MS = 700;

const isForMoving = (ev) => /^(?:Arrow\w+|[+=-]|Shift)$/.test(ev.key) && !(ev.altKey || ev.ctrlKey || ev.metaKey);

function onKey(ctx, ev) {
  const { ink } = ctx.local;
  if (!ink.picked || ink.isHeld || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key] ?? [];
  const by = { '+': 1.1, '=': 1.1, '-': 1 / 1.1 }[ev.key];
  if (dx === undefined && !by) {
    if (ev.key !== 'Delete' && ev.key !== 'Backspace') return false;
    clearTimeout(ink.resting);
    ink.resting = null;
    if (!ink.isSaving) void remove(ctx);
    return true;
  }
  // The last move is still being saved. The page may not scroll instead.
  if (ink.isSaving) return true;
  const step = ev.shiftKey ? NUDGE * 4 : NUDGE;
  const lines = draftNow(ctx) ?? pickedLines(ctx);
  show(ctx, by ? sized(lines, by) : moved(lines, dx * step, dy * step));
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

/** Drags on the box and its corner. */
function bindBox(ctx, box, corner) {
  const { local } = ctx;
  const { ink } = local;
  let drag = null;
  box.addEventListener('pointerdown', (ev) => {
    if (ev.button || drag || ink.isSaving || ink.isRubbing) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ink.resting) return void settle(ctx);
    box.focus({ preventScroll: true });
    const at = { x: ev.clientX, y: ev.clientY, lines: pickedLines(ctx) };
    drag = { pen: ev.pointerId, ...at, drawing: ink.picked, isSize: corner.contains(ev.target) };
    ink.isHeld = true;
    box.setPointerCapture?.(ev.pointerId);
  });
  box.addEventListener('pointermove', (ev) => {
    if (!drag || drag.pen !== ev.pointerId || drag.drawing !== ink.picked) return;
    const [dx, dy] = [ev.clientX - drag.x, ev.clientY - drag.y];
    if (!ink.draft && Math.hypot(dx, dy) < 4) return;
    show(ctx, drag.isSize ? sized(drag.lines, growth(boxOf(drag.lines), dx, dy)) : moved(drag.lines, dx, dy));
  });
  const end = (isKept) => (ev) => {
    if (!drag || drag.pen !== ev.pointerId) return;
    const { isSize, drawing } = drag;
    drag = null;
    ink.isHeld = false;
    if (!ink.draft || !isKept || drawing !== ink.picked) return letGoOfDraft(ctx);
    void saveLines(ctx, draftNow(ctx), isSize ? 'Drawing resized.' : 'Drawing moved.');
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
    rub = { pen: ev.pointerId, at, drawing: ink.picked, cuts: pickedLines(ctx).map((line) => ({ line, parts: null })) };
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
    void save(ctx, { drawing, lines }, 'Part of the drawing erased.');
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

/** Points on the screen in the measure that the line is stored in. Its own points stay just as they were. */
function backTo(line, points) {
  const { own: raw } = line;
  const own = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const index = new Map(line.points.map((at, i) => [at, i]));
  return points.map((at) => {
    if (index.has(at)) return own[index.get(at)];
    // A new end lies on the line between two of its own points.
    const i = line.points.findIndex((to, n) => n > 0 && isOn(at, line.points[n - 1], to));
    const [a, b] = [line.points[i - 1], line.points[i]];
    const part = Math.hypot(at[0] - a[0], at[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [0, 1].map((n) => own[i - 1][n] + (own[i][n] - own[i - 1][n]) * part);
  });
}
const isOn = (at, a, b) => {
  const [one, two, all] = [
    [at, a],
    [at, b],
    [a, b],
  ].map(([[ax, ay], [bx, by]]) => Math.hypot(ax - bx, ay - by));
  return one + two - all < 1e-6;
};

export function bindPickedInk(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  if (!ui.stageBody.addEventListener) return;
  const box = mk(doc, 'div', 'tk-ink-box');
  Object.assign(box, { hidden: true, tabIndex: 0 });
  box.setAttribute('role', 'group');
  box.setAttribute(
    'aria-label',
    'Drawing. Arrow keys move it, plus and minus make it bigger or smaller, Delete deletes it.',
  );
  const corner = mk(doc, 'span', 'tk-ink-corner');
  corner.title = 'Drag to make it bigger or smaller';
  box.append(corner);
  ui.stageBody.appendChild(box);
  ui.inkBox = box;
  ctx.drawings = {
    rows: (body, node) => inkRows(ctx, body, node),
    in: (node) => drawingsIn(ctx, node),
    letGo: () => letGoOfInk(ctx),
  };
  bindBox(ctx, box, corner);
  bindRub(ctx);
  // Comes before a press on words, a highlight or an item.
  ui.stageBody.addEventListener(
    'click',
    (ev) => {
      const { ink } = local;
      if (ink.isRubbing || box.contains(ev.target)) return void ev.stopPropagation();
      const isPlain = !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.target.closest?.(CONTROL);
      const isFree = !local.picked && !local.hl.placing && !local.editing && !String(doc.getSelection?.() ?? '');
      const canPick = ctx.userApi() && !ctx.inkController?.getState().drawMode;
      const reach = ev.pointerType === 'touch' || ev.pointerType === 'pen' ? REACH.touch : REACH.mouse;
      const found = isPlain && isFree && canPick ? lineAt(linesOn(ctx), [ev.clientX, ev.clientY], reach) : null;
      if (found) {
        ev.preventDefault();
        ev.stopPropagation();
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
      letGoOfInk(ctx);
      ctx.drawMarks();
    },
    true,
  );
  // Whatever comes after the arrow keys, such as Undo or opening another note, finds the move saved.
  const settleFirst = () => local.ink.resting && void settle(ctx);
  hostEl.addEventListener?.('pointerdown', settleFirst, true);
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (!isForMoving(ev)) settleFirst();
      const isElsewhere = !hostEl.getClientRects?.().length || isBehind(doc, hostEl) || ev.defaultPrevented;
      const at = doc.activeElement;
      if (isElsewhere || ctx.screen?.panels.current() || (at !== box && at !== doc.body && at !== ui.scroll)) return;
      if (!onKey(ctx, ev)) return;
      ev.preventDefault();
      ev.stopPropagation();
    },
    true,
  );
}
