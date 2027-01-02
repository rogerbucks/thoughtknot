// Dragging an item by mouse, pen and touch. Between two others it changes the order, and a line shows where it goes
// (#3398). Held still over a note for a third of a second, it goes inside (#3369). A label says what letting go will do.
// On a map it goes anywhere (`note-screen-map-drag.js`).
// The menus do the same.

import { rowGrabbed } from './data-table-drag.js';
import { isFixed, isShownInWords, placeAround } from './note-embed-line.js';
import { spotOf } from './item-place.js';
import { boxOf, flipAs, slotOf } from './item-size.js';
import { turnOfBox } from './item-turn.js';
import { dayGrabbed } from './note-dates.js';
import { dropInLane, laneOf, laneUnder } from './note-group-drop.js';
import { holdPlaces } from './note-screen-glide.js';
import { free, hold, inTurn } from './note-screen-hold.js';
import { linesAlong } from './note-screen-lines.js';
import { drawLines, dropOnMap } from './note-screen-map-drag.js';
import { mk } from './note-screen-menus.js';
import { canMove, dropOn } from './note-screen-move.js';
import { canPick, CONTROL, holderOf, ITEM, placeOf } from './note-screen-pick.js';
import { drawSpot, dropAt, isAtEdge, spotUnder } from './note-screen-spot.js';
import { canTakeItems } from './note-screen-used.js';
import { isInLinks } from './note-links.js';
import { isOnHill } from './note-measures.js';
import { isInTree } from './note-tree.js';
import { isLive } from './live-search.js';
import { showsOthers } from './note-views.js';
import { itemCount, quoted, untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenDrag', {
  dragHint: 'Drag between items, or hold over a note',
  hold: 'Hold: {what}',
  elsewhere: 'To move it, open {note}',
  records: 'This list fills itself, so nothing is moved in it',
});

const HOLD_MS = 350;
const COPY_WIDTH = 340;
/** How far the pointer may slip before a press is a drag, or on a touch screen before it is a scroll. */
const SLIP = { mouse: 6, touch: 10 };
const EDGE = 48;
const STEP = 10;

/** What is dragged when this item is: all the selected ones if it is one of them, and otherwise the item alone. */
export function whatIsAt(ctx, el) {
  const { local } = ctx;
  // Its place is a line of the words, which moves with them.
  if (isShownInWords(el) || isFixed(el)) return null;
  const from = holderOf(el);
  const id = el.dataset.nodeId;
  const { picked } = local;
  const ids = picked?.holder === from && picked.ids.includes(id) ? picked.ids : [id];
  const nodes = ids.map((one) => local.nodes.find((n) => n.id === one)).filter(Boolean);
  const places = ids.map((one) => placeOf(local, from, one)).filter(Boolean);
  // An area lists some items that have no place in it. Those are moved one at a time.
  const isWhole = nodes.length === ids.length && (places.length === ids.length || ids.length === 1);
  return isWhole && canMove(ctx, nodes) ? { nodes, places, from, box: placeAround(el, from) } : null;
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
function copyOf(ctx, el, { x, y, byButton }) {
  const turn = turnOfBox(slotOf(el));
  const { left, top, width, height } = turn ? slotOf(el).getBoundingClientRect() : boxOf(el);
  const zoom = Number(ctx.ui.treeHost.style.zoom) || 1;
  const copy = el.cloneNode(true);
  flipAs(copy, el);
  for (const one of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of ['id', 'data-node-id', 'data-k', 'tabindex', 'autoplay', 'contenteditable']) {
      one.removeAttribute(name);
    }
  }
  const box = mk(ctx.doc, 'div', 'tk-drag-copy tk-tree-host');
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  // No wider than a card, so that it doesn't cover the place it is going to. On a map its edges have to show.
  const spot = slotOf(el) && spotOf(slotOf(el));
  const across = spot ? width : Math.min(width, COPY_WIDTH);
  Object.assign(box.style, { width: `${across / zoom}px`, zoom: String(zoom) });
  // It can be open for reading while the pointer is on it, and goes to the map as high as it is there.
  if (spot) Object.assign(box.style, { height: `${spot.b - spot.t}px`, overflow: 'hidden' });
  if (turn) {
    const { offsetWidth: w, offsetHeight: h } = slotOf(el);
    // What is scaled measures its own box in larger pixels.
    const px = (n) => `${n / (Number(copy.style.zoom) || 1)}px`;
    const inset = { left: px((spot.r - spot.l - w) / 2), top: px((spot.b - spot.t - h) / 2) };
    Object.assign(copy.style, { ...inset, position: 'absolute', width: px(w), height: px(h), margin: '0' });
    copy.style.rotate = `${turn}deg`;
  }
  box.append(copy);
  // From the Move button, which can be far from the item, it comes to the pointer.
  const by = byButton ? [24, 14] : [Math.min(x - left, across - 16), y - top];
  const start = [x - by[0], top];
  const go = ([toX, toY], at = ctx.hostEl.getBoundingClientRect()) => {
    box.style.transform = `translate(${(toX - at.left) / zoom}px, ${(toY - at.top) / zoom}px)`;
  };
  go(start);
  return { box, height, place: (toX, toY) => [toX - by[0], toY - by[1]], go };
}

/** Just inside the edge where an item starts. */
function startOf(el) {
  const { left, right } = el.getBoundingClientRect();
  return el.ownerDocument.defaultView?.getComputedStyle?.(el).direction === 'rtl' ? right - 1 : left + 1;
}

export function bindDragging(ctx) {
  const { doc, ui, hostEl } = ctx;
  let press = null;
  let drag = null;
  let swallow = false;

  /** An item of a canvas that is under the pointer, or in use, does not open for reading while another one is dragged. */
  const keepShut = (...els) => {
    for (const el of els) {
      const slot = el?.closest?.('.layout-body-spatial > .tk-slot');
      if (!slot || drag.shut.has(slot)) continue;
      slot.classList.add('stays-shut');
      drag.shut.add(slot);
    }
  };

  /** The press can have started to select words, and then the browser goes on with that. */
  const selectNothing = () => {
    const selection = doc.getSelection?.();
    if (selection && !selection.isCollapsed) selection.removeAllRanges();
  };

  /** What letting go does now: what is under the pointer after a hold, and otherwise the place between two items. */
  const chosen = () => {
    const { held, choice, spot, at, onMap } = drag;
    return held && choice?.run ? choice : spot && !spot.isDeeper ? at : (onMap?.choice ?? null);
  };

  /** Shows where the item would go, and what letting go does now. */
  const draw = () => {
    const { chip, label, hint, line, copy, held, target, choice, spot, at, onMap, x, y } = drag;
    const isReady = held && Boolean(choice?.run);
    // Measured before anything changes, or the browser has to lay out the page again at every step.
    const box = hostEl.getBoundingClientRect();
    for (const el of hostEl.querySelectorAll('.is-drop-into')) el.classList.remove('is-drop-into', 'is-ready');
    const now = chosen();
    const isOnMap = Boolean(now) && now === onMap?.choice;
    if (choice?.run && (isReady || !(at?.run || isOnMap)))
      target.el.classList.add('is-drop-into', ...(isReady ? ['is-ready'] : []));
    if (spot?.lit && now === at) spot.lit.classList.add('is-drop-into', 'is-ready');
    label.textContent =
      now?.say ??
      drag.refused ??
      (choice && !choice.run
        ? choice.say
        : choice
          ? say('hold', { what: choice.say })
          : (drag.what.hint ?? say('dragHint')));
    hint.textContent = now && !isReady && choice?.run ? say('hold', { what: choice.say }) : '';
    drawSpot(ctx, line, spot && !spot.lit && now && !isOnMap && (now === at || spot.isDeeper) ? spot : null);
    chip.classList.toggle('is-ready', Boolean(now?.run));
    drawLines(ctx, isOnMap ? onMap : null, box);
    linesAlong(ctx, isOnMap ? onMap.moved : null);
    drag.shown = isOnMap ? onMap.shown : copy?.place(x, y);
    copy?.go(drag.shown, box);
    const words = `${label.textContent}\n${hint.textContent}\n${Boolean(now?.run)}`;
    if (drag.size?.words !== words) drag.size = { words, w: chip.offsetWidth, h: chip.offsetHeight };
    chip.style.visibility = '';
    const { w, h } = drag.size;
    const left = Math.min(x - box.left + 14, box.width - w - 8);
    // Above a finger, which would hide it, and below a mouse pointer.
    const below = y - box.top + (drag.isTouch ? -h - 28 : 18);
    const top = Math.min(below, box.height - h - 8);
    Object.assign(chip.style, { left: `${Math.max(8, left)}px`, top: `${Math.max(8, top)}px` });
  };

  const aim = () => {
    drag.isStale = false;
    const under = doc.elementFromPoint?.(drag.x, drag.y);
    keepShut(under);
    // A row of a data table only goes to another lane or day of it.
    if (drag.what.aim) {
      const { spot = null, at = null } = drag.what.aim(under, drag) ?? {};
      Object.assign(drag, { spot: at?.run ? spot : null, at, refused: at && !at.run ? at.say : null });
      return void draw();
    }
    // What the open note shows from another one is moved there. Here it can only go to another lane, day or box.
    const isShown = showsOthers(ctx.local, drag.what.from);
    const isKept = isShown || isInTree(drag.what, under) || isInLinks(drag.what, under) || isOnHill(drag.what, under);
    const found = isKept ? null : noteUnder(ctx, drag.what, drag, under);
    const target = showsOthers(ctx.local, found?.note.id) ? null : found;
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
    const lane = laneUnder(ctx, drag.what, under, drag);
    const beside = lane || isShown ? null : spotUnder(ctx, drag.what, drag, under);
    const spot = lane ?? (showsOthers(ctx.local, beside?.note?.id) ? null : beside);
    const at = lane ? dropInLane(ctx, drag.what, lane, drag.alt) : spot && dropAt(ctx, drag.what, spot, drag.alt);
    const { dataFrom } = ctx.local;
    drag.refused = lane && at && !at.run ? at.say : isShown && !at ? (isLive(dataFrom.id) ? say('records') : say('elsewhere', { note: quoted(ctx.local.nodes.find((n) => n.id === dataFrom.id)) })) : null; // prettier-ignore
    // Held over a note that shows its items, it goes to the exact place in it.
    const isIn = at && spot.isDeeper && spot.note === target?.note;
    const choice = isIn ? at : target && dropOn(ctx, drag.what, target.note, drag.alt);
    const onMap = isShown ? null : drag.copy && dropOnMap(ctx, drag.what, drag, under);
    Object.assign(drag, { target, choice, spot: at?.run ? spot : null, at, onMap });
    draw();
  };

  /** Scrolls the note while the item is held near its top or bottom edge. */
  const scrollAtEdge = () => {
    if (!drag) return;
    selectNothing();
    const { top, bottom } = ui.scroll.getBoundingClientRect();
    const isUp = drag.y >= top && drag.y < top + EDGE;
    const by = isUp ? -STEP : drag.y > bottom - EDGE ? STEP : 0;
    const was = ui.scroll.scrollTop;
    if (by) ui.scroll.scrollTop = was + by;
    // A map can be wider than the screen.
    const { left, right } = ui.scroll.getBoundingClientRect();
    const wasLeft = ui.scroll.scrollLeft;
    const over = drag.onMap ? (drag.x < left + EDGE ? -STEP : drag.x > right - EDGE ? STEP : 0) : 0;
    if (over) ui.scroll.scrollLeft = wasLeft + over;
    if (ui.scroll.scrollTop !== was || ui.scroll.scrollLeft !== wasLeft || drag.isStale) aim();
    drag.frame = globalThis.requestAnimationFrame?.(scrollAtEdge);
  };

  const lift = () => {
    const { what, el, x, y, alt, id, isTouch, wasOn } = press;
    clearTimeout(press.timer);
    const copyAt = press;
    press = null;
    const box = hostEl.getBoundingClientRect();
    hold(ctx);
    // The press may have put the cursor in a title or started to select words.
    if (el.contains(doc.activeElement)) doc.activeElement.blur();
    doc.getSelection?.()?.removeAllRanges();
    const chip = mk(doc, 'div', 'tk-drag-chip');
    chip.setAttribute('aria-hidden', 'true');
    const name = what.nodes.length === 1 ? what.nodes[0].title || untitled() : itemCount(what.nodes.length);
    const label = mk(doc, 'span', 'tk-drag-say');
    const hint = mk(doc, 'span', 'tk-drag-hint');
    chip.append(mk(doc, 'span', 'tk-drag-name', name), label, hint);
    const line = mk(doc, 'div', 'tk-drop-line');
    line.hidden = true;
    const copy = el.cloneNode && el.tagName !== 'TR' ? copyOf(ctx, el, copyAt) : null;
    hostEl.append(...(copy ? [copy.box] : []), line, chip);
    const opens = ui.treeHost.querySelector('.is-empty') !== null;
    // Places that only show while something is dragged, such as empty days, leave it under the finger.
    const top = opens && el.getBoundingClientRect().top;
    hostEl.classList.add('is-dragging');
    if (opens) ui.scroll.scrollTop += el.getBoundingClientRect().top - top;
    const ids = new Set(what.nodes.map((n) => n.id));
    const lifted = what.aim
      ? [el]
      : [...ui.treeHost.querySelectorAll(ITEM)].filter(
          (one) => ids.has(one.dataset.nodeId) && holderOf(one) === what.from && !isShownInWords(one),
        );
    for (const one of lifted) one.classList.add('is-lifted');
    drag = {
      wasOn,
      what,
      el,
      id,
      isTouch,
      x,
      y,
      alt,
      chip,
      label,
      hint,
      line,
      copy,
      lifted,
      shut: new Set(),
      kept: {},
      maps: new Map(),
    };
    keepShut(el, doc.activeElement);
    hostEl.setPointerCapture?.(id);
    const frame = copy && globalThis.requestAnimationFrame;
    if (!frame) {
      aim();
      return scrollAtEdge();
    }
    // The copy shows in the hand first. To look what is under it waits until the page is laid out for that, because it
    // would make the browser do that twice, and a large canvas takes long (#3962).
    chip.style.visibility = 'hidden';
    drag.isStale = true;
    drag.shown = copy.place(x, y);
    copy.go(drag.shown, box);
    drag.frame = frame(() => (drag.frame = frame(scrollAtEdge)));
  };

  /** Ends the press or the drag, and does what letting go does now if it `isKept`. */
  const end = (isKept = false) => {
    clearTimeout(press?.timer);
    // The item can stay on the screen after this (#3942).
    const held = drag ?? press;
    if (held?.wasOn) held.el.draggable = true;
    press = null;
    if (!drag) return;
    const { timer, frame, chip, line, copy, lifted, shut, what, shown, onMap } = drag;
    const go = isKept ? chosen()?.run : null;
    const holdNow = () => {
      if (!go || !copy || what.aim) return;
      const [left, top] = shown;
      holdPlaces(ctx, new Map(what.nodes.map((n) => [n.id, { x: left, y: top }])));
    };
    // What moves on a canvas is at once where it goes, so nothing has to glide there.
    const show = go && go === onMap?.choice.run ? onMap.choice.show : null;
    if (show) ctx.local.glide = null;
    clearTimeout(timer);
    globalThis.cancelAnimationFrame?.(frame);
    drag = null;
    for (const el of [chip, line, copy?.box]) el?.remove();
    hostEl.querySelector('.tk-map-lines')?.remove();
    linesAlong(ctx, show ? show() : null);
    if (!show) holdNow();
    hostEl.classList.remove('is-dragging');
    for (const el of lifted) el.classList.remove('is-lifted');
    for (const el of shut) el.classList.remove('stays-shut');
    for (const el of hostEl.querySelectorAll('.is-drop-into')) el.classList.remove('is-drop-into', 'is-ready');
    // The browser still sends a press for the button or finger that was let go. It is not meant for what is there.
    swallow = true;
    setTimeout(() => (swallow = false), HOLD_MS);
    void free(ctx, go ? () => (what.aim ? go() : inTurn(ctx, () => ctx.screen.run(go))) : null);
  };

  const grab = (ev, { what, el, isTouch, byButton = null }) => {
    // The browser's own way of dragging would take over.
    const wasOn = el.draggable === true;
    el.draggable = false;
    press = { wasOn, what, el, isTouch, byButton, id: ev.pointerId, x: ev.clientX, y: ev.clientY, alt: ev.altKey };
    if (isTouch && !byButton) press.timer = setTimeout(lift, HOLD_MS);
  };

  const start = (ev) => {
    swallow = false;
    // A second finger means zooming.
    if (press || drag) return void end();
    // A pen scrolls a touch screen as a finger does, so it has to hold first too.
    const byButton = ev.target.closest('[data-k="item-move"]');
    const ofTable = byButton ? null : rowGrabbed(ev.target, ev.clientX);
    const isTouch = ev.pointerType !== 'mouse';
    if (ev.button || ev.shiftKey || ev.ctrlKey || ev.metaKey || !canPick(ctx)) return;
    if (!byButton && !ofTable && ev.target.closest(CONTROL)) return;
    if (ofTable) return void grab(ev, { ...ofTable, isTouch });
    // A title takes words without their looks, so it is another kind of editable.
    const editing = ev.target.closest('[contenteditable]:not([contenteditable="false"])');
    const el = byButton ? ui.treeHost.querySelector('.is-selected') : ev.target.closest(ITEM);
    // The open note's own words are for selecting, and so are words that are being edited.
    if (!el || !holderOf(el) || (editing && editing === doc.activeElement)) return;
    const what = whatIsAt(ctx, el);
    if (!what) return;
    what.lane = laneOf(what.from, el);
    // The button is not on a day, so then it is the first one of the item.
    what.day = dayGrabbed(what.from, el, byButton ? startOf(el) : ev.clientX);
    grab(ev, { what, el, isTouch, byButton });
  };

  const move = (ev) => {
    const at = { x: ev.clientX, y: ev.clientY, alt: ev.altKey, isFree: ev.ctrlKey || ev.metaKey };
    if (drag?.id === ev.pointerId) {
      Object.assign(drag, at);
      // A mouse can send many moves for each time the screen is drawn.
      if (!drag.frame) return void aim();
      drag.isStale = true;
      return;
    }
    if (press?.id !== ev.pointerId) return;
    const slipped = Math.hypot(at.x - press.x, at.y - press.y) > SLIP[press.isTouch ? 'touch' : 'mouse'];
    if (!slipped) return;
    if (press.isTouch && !press.byButton) return void end();
    Object.assign(press, at);
    lift();
  };

  const letGo = (ev) => {
    if ((drag || press)?.id !== ev.pointerId) return;
    if (drag?.isStale) aim();
    end(true);
  };

  const keys = (ev) => {
    if (!drag) return;
    const held = { Alt: 'alt', Control: 'isFree', Meta: 'isFree' }[ev.key];
    if (held) {
      drag[held] = ev.type === 'keydown';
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
  // The Move button in the bar of the selected item drags that item, by finger without holding first.
  on(hostEl, 'pointerdown', (ev) => ev.target?.closest?.('[data-k="item-move"]') && start(ev));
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
  on(
    doc,
    'selectstart',
    stopIf(() => Boolean(drag)),
  );
  on(ui.treeHost, 'contextmenu', stopIf(isTouched));
  on(
    hostEl,
    'click',
    stopIf(() => swallow),
  );
  on(ui.treeHost, 'touchmove', (ev) => drag && ev.cancelable && ev.preventDefault(), { passive: false });
}
