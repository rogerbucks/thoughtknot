// Dragging an item by mouse, pen and touch. Between two others it changes the order, and a line shows where it goes
// (#3398). Held still over a note for a third of a second, it goes inside (#3369). A label says what letting go will do.
// The menus do the same.

import { boxOf } from './item-size.js';
import { dropInLane, laneOf, laneUnder } from './note-group-drop.js';
import { holdPlaces } from './note-screen-glide.js';
import { mk } from './note-screen-menus.js';
import { canMove, dropOn } from './note-screen-move.js';
import { canPick, CONTROL, holderOf, ITEM, placeOf } from './note-screen-pick.js';
import { drawSpot, dropAt, isAtEdge, spotUnder } from './note-screen-spot.js';
import { canTakeItems } from './note-screen-used.js';

const HOLD_MS = 350;
const COPY_WIDTH = 340;
/** How far the pointer may slip before a press is a drag, or on a touch screen before it is a scroll. */
const SLIP = { mouse: 6, touch: 10 };
const EDGE = 48;
const STEP = 10;
const HINT = 'Drag between items, or hold over a note';

/** What is dragged when this item is: all the selected ones if it is one of them, and otherwise the item alone. */
export function whatIsAt(ctx, el) {
  const { local } = ctx;
  const from = holderOf(el);
  const id = el.dataset.nodeId;
  const { picked } = local;
  const ids = picked?.holder === from && picked.ids.includes(id) ? picked.ids : [id];
  const nodes = ids.map((one) => local.nodes.find((n) => n.id === one)).filter(Boolean);
  const places = ids.map((one) => placeOf(local, from, one)).filter(Boolean);
  // An area lists some items that have no place in it. Those are moved one at a time.
  const isWhole = nodes.length === ids.length && (places.length === ids.length || ids.length === 1);
  return isWhole && canMove(ctx, nodes) ? { nodes, places, from } : null;
}

/**
 * The note under the pointer, or else the one that holds what is under it. The bar at the top stands for the open note,
 * which may show no free space of its own to let go on.
 */
function noteUnder(ctx, what, at, under) {
  const { local, ui } = ctx;
  const isBar = ui.toolbar.contains(under);
  if (!under || (!isBar && !ui.treeHost.contains(under))) return null;
  const open = local.nodes.find((n) => n.id === local.activeContainerId);
  if (isBar) return what.from !== open?.id && canTakeItems(ctx, open) ? { el: ui.toolbar, note: open } : null;
  for (let el = under.closest(ITEM); el; el = el.parentElement?.closest(ITEM)) {
    const { nodeId } = el.dataset;
    if (nodeId === what.from || what.nodes.some((n) => n.id === nodeId)) return null;
    const note = local.nodes.find((n) => n.id === nodeId);
    if (canTakeItems(ctx, note) && !isAtEdge(ctx, el, at)) return { el, note };
  }
  return null;
}

/** The item itself follows the pointer, without what tells the page which one it is. */
function copyOf(ctx, el, x, y) {
  const { left, top, width, height } = boxOf(el);
  const zoom = Number(ctx.ui.treeHost.style.zoom) || 1;
  const copy = el.cloneNode(true);
  for (const one of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of ['id', 'data-node-id', 'data-k', 'tabindex', 'autoplay', 'contenteditable']) {
      one.removeAttribute(name);
    }
  }
  const box = mk(ctx.doc, 'div', 'tk-drag-copy tk-tree-host');
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  // No wider than a card, so that it doesn't cover the place it is going to.
  const across = Math.min(width, COPY_WIDTH);
  Object.assign(box.style, { width: `${across / zoom}px`, zoom: String(zoom) });
  box.append(copy);
  const by = [Math.min(x - left, across - 16), y - top];
  const start = [x - by[0], top];
  const go = ([toX, toY]) => {
    const at = ctx.hostEl.getBoundingClientRect();
    box.style.transform = `translate(${(toX - at.left) / zoom}px, ${(toY - at.top) / zoom}px)`;
  };
  go(start);
  return { box, height, place: (toX, toY) => [toX - by[0], toY - by[1]], go };
}

export function bindDragging(ctx) {
  const { doc, ui, hostEl } = ctx;
  let press = null;
  let drag = null;
  let swallow = false;

  /** What letting go does now: what is under the pointer after a hold, and otherwise the place between two items. */
  const chosen = () => {
    const { held, choice, spot, at } = drag;
    return held && choice?.run ? choice : spot && !spot.isDeeper ? at : null;
  };

  /** Shows where the item would go, and what letting go does now. */
  const draw = () => {
    const { chip, label, hint, line, copy, held, target, choice, spot, at, x, y } = drag;
    const isReady = held && Boolean(choice?.run);
    for (const el of hostEl.querySelectorAll('.is-drop-into')) el.classList.remove('is-drop-into', 'is-ready');
    if (choice?.run && (isReady || !at?.run)) target.el.classList.add('is-drop-into', ...(isReady ? ['is-ready'] : []));
    const now = chosen();
    label.textContent =
      now?.say ?? drag.refused ?? (choice && !choice.run ? choice.say : choice ? `Hold: ${choice.say}` : HINT);
    hint.textContent = now && !isReady && choice?.run ? `Hold: ${choice.say}` : '';
    drawSpot(ctx, line, spot && now && (now === at || spot.isDeeper) ? spot : null);
    chip.classList.toggle('is-ready', Boolean(now?.run));
    copy?.go(copy.place(x, y));
    const box = hostEl.getBoundingClientRect();
    const left = Math.min(x - box.left + 14, box.width - chip.offsetWidth - 8);
    // Above a finger, which would hide it, and below a mouse pointer.
    const below = y - box.top + (drag.isTouch ? -chip.offsetHeight - 28 : 18);
    const top = Math.min(below, box.height - chip.offsetHeight - 8);
    Object.assign(chip.style, { left: `${Math.max(8, left)}px`, top: `${Math.max(8, top)}px` });
  };

  const aim = () => {
    const under = doc.elementFromPoint?.(drag.x, drag.y);
    const target = noteUnder(ctx, drag.what, drag, under);
    if (target?.note.id !== drag.target?.note.id) {
      clearTimeout(drag.timer);
      drag.held = false;
      if (target) {
        drag.timer = setTimeout(() => {
          drag.held = true;
          draw();
        }, HOLD_MS);
      }
    }
    const lane = laneUnder(ctx, drag.what, under);
    const spot = lane ?? spotUnder(ctx, drag.what, drag, under);
    const at = lane ? dropInLane(ctx, drag.what, lane, drag.alt) : spot && dropAt(ctx, drag.what, spot, drag.alt);
    drag.refused = lane && at && !at.run ? at.say : null;
    // Held over a note that shows its items, it goes to the exact place in it.
    const isIn = at && spot.isDeeper && spot.note === target?.note;
    const choice = isIn ? at : target && dropOn(ctx, drag.what, target.note, drag.alt);
    Object.assign(drag, { target, choice, spot: at?.run ? spot : null, at });
    draw();
  };

  /** Scrolls the note while the item is held near its top or bottom edge. */
  const scrollAtEdge = () => {
    if (!drag) return;
    const { top, bottom } = ui.scroll.getBoundingClientRect();
    const isUp = drag.y >= top && drag.y < top + EDGE;
    const by = isUp ? -STEP : drag.y > bottom - EDGE ? STEP : 0;
    const was = ui.scroll.scrollTop;
    if (by) ui.scroll.scrollTop = was + by;
    if (ui.scroll.scrollTop !== was) aim();
    drag.frame = globalThis.requestAnimationFrame?.(scrollAtEdge);
  };

  const lift = () => {
    const { what, el, x, y, alt, id, isTouch } = press;
    clearTimeout(press.timer);
    press = null;
    // The press may have put the cursor in a title or started to select words.
    if (el.contains(doc.activeElement)) doc.activeElement.blur();
    doc.getSelection?.()?.removeAllRanges();
    const chip = mk(doc, 'div', 'tk-drag-chip');
    chip.setAttribute('aria-hidden', 'true');
    const name = what.nodes.length === 1 ? what.nodes[0].title || 'Untitled' : `${what.nodes.length} items`;
    const label = mk(doc, 'span', 'tk-drag-say');
    const hint = mk(doc, 'span', 'tk-drag-hint');
    chip.append(mk(doc, 'span', 'tk-drag-name', name), label, hint);
    const line = mk(doc, 'div', 'tk-drop-line');
    line.hidden = true;
    const copy = el.cloneNode && el.tagName !== 'TR' ? copyOf(ctx, el, x, y) : null;
    hostEl.append(...(copy ? [copy.box] : []), line, chip);
    hostEl.classList.add('is-dragging');
    const ids = new Set(what.nodes.map((n) => n.id));
    const lifted = [...ui.treeHost.querySelectorAll(ITEM)].filter(
      (one) => ids.has(one.dataset.nodeId) && holderOf(one) === what.from,
    );
    for (const one of lifted) one.classList.add('is-lifted');
    drag = { what, id, isTouch, x, y, alt, chip, label, hint, line, copy, lifted, kept: {} };
    hostEl.setPointerCapture?.(id);
    aim();
    scrollAtEdge();
  };

  /** Ends the press or the drag, and gives back what letting go would have done. */
  const end = (isKept = false) => {
    clearTimeout(press?.timer);
    press = null;
    if (!drag) return null;
    const { timer, frame, chip, line, copy, lifted, what, x, y } = drag;
    const go = isKept ? chosen()?.run : null;
    clearTimeout(timer);
    globalThis.cancelAnimationFrame?.(frame);
    drag = null;
    for (const el of [chip, line, copy?.box]) el?.remove();
    if (go && copy) {
      const [left, top] = copy.place(x, y);
      holdPlaces(ctx, new Map(what.nodes.map((n) => [n.id, { x: left, y: top }])));
    }
    hostEl.classList.remove('is-dragging');
    for (const el of lifted) el.classList.remove('is-lifted');
    for (const el of hostEl.querySelectorAll('.is-drop-into')) el.classList.remove('is-drop-into', 'is-ready');
    // The browser still sends a press for the button or finger that was let go. It is not meant for what is there.
    swallow = true;
    setTimeout(() => (swallow = false), HOLD_MS);
    return go;
  };

  const start = (ev) => {
    swallow = false;
    // A second finger means zooming.
    if (press || drag) return void end();
    // A pen scrolls a touch screen as a finger does, so it has to hold first too.
    const isTouch = ev.pointerType !== 'mouse';
    if (ev.button || ev.shiftKey || ev.ctrlKey || ev.metaKey || !canPick(ctx) || ev.target.closest(CONTROL)) return;
    const editing = ev.target.closest('[contenteditable="true"]');
    const el = ev.target.closest(ITEM);
    // The open note's own words are for selecting, and so are words that are being edited.
    if (!el || !holderOf(el) || (editing && editing === doc.activeElement)) return;
    const what = whatIsAt(ctx, el);
    if (!what) return;
    what.lane = laneOf(what.from, el);
    // The browser's own way of dragging would take over.
    el.draggable = false;
    press = { what, el, isTouch, id: ev.pointerId, x: ev.clientX, y: ev.clientY, alt: ev.altKey };
    if (isTouch) press.timer = setTimeout(lift, HOLD_MS);
  };

  const move = (ev) => {
    const at = { x: ev.clientX, y: ev.clientY, alt: ev.altKey };
    if (drag?.id === ev.pointerId) {
      Object.assign(drag, at);
      return void aim();
    }
    if (press?.id !== ev.pointerId) return;
    const slipped = Math.hypot(at.x - press.x, at.y - press.y) > SLIP[press.isTouch ? 'touch' : 'mouse'];
    if (!slipped) return;
    if (press.isTouch) return void end();
    Object.assign(press, at);
    lift();
  };

  const letGo = (ev) => {
    if ((drag || press)?.id !== ev.pointerId) return;
    const go = end(true);
    if (go) ctx.screen.run(go);
  };

  const keys = (ev) => {
    if (!drag) return;
    if (ev.key === 'Alt') {
      drag.alt = ev.type === 'keydown';
      aim();
    }
    // Nothing else may act on a key while an item is in the hand, such as Escape closing the screen.
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (ev.key === 'Escape' && ev.type === 'keydown') end();
  };

  const stopIf = (test) => (ev) => {
    if (!test()) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  };
  const isTouched = () => Boolean((press || drag)?.isTouch);
  const on = (at, name, fn, options = true) => at.addEventListener?.(name, fn, options);
  on(ui.treeHost, 'pointerdown', start);
  on(doc, 'pointermove', move);
  on(doc, 'pointerup', letGo);
  on(doc, 'pointercancel', (ev) => (drag || press)?.id === ev.pointerId && end());
  on(doc, 'keydown', keys);
  on(doc, 'keyup', keys);
  // Leaving the window hides where it was let go. Losing the focus inside it is no reason to stop.
  on(doc.defaultView || {}, 'blur', () => end(), false);
  on(
    ui.treeHost,
    'dragstart',
    stopIf(() => Boolean(press || drag)),
  );
  on(ui.treeHost, 'contextmenu', stopIf(isTouched));
  on(
    hostEl,
    'click',
    stopIf(() => swallow),
  );
  on(ui.treeHost, 'touchmove', (ev) => drag && ev.cancelable && ev.preventDefault(), { passive: false });
}
