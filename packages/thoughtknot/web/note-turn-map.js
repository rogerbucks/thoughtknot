// Turning items on a canvas and flipping photos (#3455): the choices in the menu, the keys, and the handle under the
// selected item. Writing stays upright: when it is turned with others, only its place goes round. Each is one step of Undo.

import { turnBy } from './ink-turn.js';
import { highOf, restOf, sizeInColumn } from './item-place.js';
import { lookOf, placeFor, sizePatch, slotOf, stopTrying, trySizes } from './item-size.js';
import { flipped, onScreen, shiftFor, tidyAngle, turnOfBox, turnedStep } from './item-turn.js';
import { free, hold } from './note-screen-hold.js';
import { idIn, keyOf, mapFor, mapNow, saveOnMap, slotsOf, storedFor } from './note-screen-map.js';
import { isObject as canTurn } from './note-screen-map-scale.js';
import { mk } from './note-screen-menus.js';
import { elOf, placeNow, savePlaces } from './note-screen-size.js';
import { undoThis } from './note-screen-undo.js';
import { flipChoices, turnChoices, turnKey, turnWords as say } from './note-turn-rows.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';

const SHOWN_MS = 10_000;
/** How far under the item the handle is, and how far a press may slip, in pixels on the screen. */
const UNDER = 34;
const SLIP = 4;
const { max, min } = Math;

const nodeIn = ({ local }, slot) => local.nodes.find((n) => n.id === idIn(slot));
const slotsFor = (map, nodes) => slotsOf(map).filter((slot) => nodes.some((n) => n.id === idIn(slot)));
const photoIn = (el) => el?.querySelector?.('.tk-mm-image') ?? null;

/** What a turn makes of an item: its angle, and how far its place goes. `around` is what it goes round, `by` so much. */
function turnedTo(slot, from, to, by = 0, around = null) {
  const { l, t, r, b } = restOf(slot);
  const middle = [(l + r) / 2, (t + b) / 2];
  const was = { w: slot.offsetWidth, h: highOf(slot), turn: from };
  const goes = shiftFor(was, { ...was, turn: to });
  if (!around) return { turn: to, by: goes };
  const [x, y] = turnedStep([middle[0] - around[0], middle[1] - around[1]], by);
  return { turn: to, by: [goes[0] + around[0] + x - middle[0], goes[1] + around[1] + y - middle[1]] };
}

/** The middle of all of them. */
function middleOf(slots) {
  const all = slots.map(restOf);
  const half = (lo, hi) => (min(...all.map((box) => box[lo])) + max(...all.map((box) => box[hi]))) / 2;
  return [half('l', 'r'), half('t', 'b')];
}

/** Changes how items of a canvas stand. `changeOf` gives the change for each of the boxes. */
function standOnMap(ctx, { nodes, from }, message, changeOf) {
  return ctx.screen.run(async () => {
    const body = await mapNow(ctx, from);
    const slots = slotsFor(body, nodes);
    const own = new Map();
    const tried = slots.flatMap((slot) => {
      const change = changeOf(slot, slots);
      if (!change) return [];
      // One that was never placed gets a place with this, and keeps the size that the column gave it.
      const patch = sizePatch(storedFor(ctx, slot) ?? {}, { ...sizeInColumn(placeFor(slot)), ...change }, false);
      own.set(keyOf(slot), patch);
      return [[slot, { ...placeFor(slot), ...patch }, change.by]];
    });
    if (tried.length === 0) return;
    trySizes(tried);
    await saveOnMap(ctx, body, own, { message });
  });
}

/** Turns items by so much. Several turn as one, round the middle of them all. */
export const turnItems = (ctx, what, by) =>
  standOnMap(ctx, what, say('turned'), (slot, slots) => {
    const { turn } = lookOf(placeFor(slot));
    const isIts = canTurn(nodeIn(ctx, slot));
    if (!isIts && slots.length === 1) return null;
    return turnedTo(slot, turn, isIts ? tidyAngle(turn + by) : turn, by, slots.length > 1 ? middleOf(slots) : null);
  });

/** Gives each item this angle, round its own middle. `held` is one that shows as it will be already, and what it had. */
export const turnItemsTo = (ctx, what, to, held) =>
  standOnMap(ctx, what, say('turned'), (slot) => {
    const turn = held?.slot === slot ? held.was : lookOf(placeFor(slot)).turn;
    return canTurn(nodeIn(ctx, slot)) && turn !== tidyAngle(to) ? turnedTo(slot, turn, tidyAngle(to)) : null;
  });

/** Mirrors photos. What leaned to one side leans to the other one after that, as with a drawing. */
async function flipItems(ctx, what, way) {
  const flipIt = (place) => {
    const { flip, turn } = lookOf(place);
    return { flip: flipped(flip, way), ...(turn ? { turn: tidyAngle(-turn) } : {}) };
  };
  if (mapFor(ctx, what.from)) return standOnMap(ctx, what, say('flipped'), (slot) => flipIt(placeFor(slot)));
  const { doc, hostEl } = ctx;
  return ctx.screen.run(async () => {
    await savePlaces(ctx, { what, el: elOf(ctx, what) }, (place) => sizePatch(place, flipIt(place), false));
    showUndoToast({ ...{ doc, hostEl, durationMs: SHOWN_MS, onUndo: undoThis(ctx) }, message: say('flipped') });
  });
}

/** The choices in the menu of an item, or of several that are selected. */
function turnItemRows(ctx, body, { target, nodes, from }) {
  const what = { nodes, from };
  const map = mapFor(ctx, from);
  const its = map ? slotsFor(map, nodes).filter((slot) => canTurn(nodeIn(ctx, slot))) : [];
  const key = `${target}-turn`;
  if (its.length > 0) {
    const angles = new Set(its.map((slot) => lookOf(placeFor(slot)).turn));
    turnChoices(ctx.doc, body, {
      ...{ key, angle: angles.size === 1 ? [...angles][0] : undefined, isTurned: [...angles].some(Boolean) },
      turn: (by) => void turnItems(ctx, what, by),
      turnTo: (to) => void turnItemsTo(ctx, what, to),
    });
  }
  // A note with a photo in it is not one.
  const isPhoto = ({ id }) =>
    ctx.local.nodes.find((n) => n.id === id)?.kind === 'media' &&
    photoIn(elOf(ctx, { nodes: [{ id }], from })) &&
    placeNow(ctx, from, id).id;
  if (nodes.every(isPhoto))
    flipChoices(ctx.doc, body, { key: `${target}-flip`, flip: (way) => void flipItems(ctx, what, way) });
}

/** Turns what is selected with a key. False when the key is not one of these. Quick presses go one after the other. */
export function turnItemsWithKey(ctx, readWhat, ev) {
  if (ev.altKey || ev.ctrlKey || ev.metaKey || !turnKey(ev.key)) return false;
  const now = readWhat();
  const map = now && mapFor(ctx, now.from);
  if (!map) return false;
  const isMine = slotsFor(map, now.nodes).some((slot) => canTurn(nodeIn(ctx, slot)));
  const { local } = ctx;
  const go = () => {
    const what = readWhat();
    if (!isMine) return ctx.setStatus?.(say('writing'));
    return what && mapFor(ctx, what.from) ? turnItems(ctx, what, turnKey(ev.key)) : null;
  };
  local.arranging = (local.arranging ?? Promise.resolve()).then(go);
  return true;
}

/** Puts the handle under the selected item when that can turn, or hides it. `it` is what the corner is for. */
export function showTurner(ctx, it) {
  const { ui } = ctx;
  if (!ui.turner) return;
  const slot = it?.mode === 'spatial' ? slotOf(it.el) : null;
  ui.turner.hidden = !slot || !canTurn(nodeIn(ctx, slot));
  followTurner(ctx);
}

export function followTurner(ctx) {
  const { ui, hostEl, local } = ctx;
  if (!ui.turner || ui.turner.hidden || !local.sizing) return;
  const slot = slotOf(local.sizing.el);
  const [x, y] = onScreen(slot, [0, slot.offsetHeight / 2]);
  // Straight on from the middle of its lower side, whichever way that is now.
  const [dx, dy] = turnedStep([0, UNDER], turnOfBox(slot));
  const [host, view] = [hostEl, ui.scroll].map((el) => el.getBoundingClientRect());
  const at = [x + dx, y + dy];
  const isOut = at[1] < view.top || at[1] > view.bottom - 12 || at[0] < view.left + 12 || at[0] > view.right - 12;
  ui.turner.style.visibility = isOut && !local.turning ? 'hidden' : '';
  ui.turner.style.left = `${Math.round(at[0] - host.left - 22)}px`;
  ui.turner.style.top = `${Math.round(at[1] - host.top - 22)}px`;
}

/** The handle that turns the selected item. The menu and the keys do the same. */
export function bindTurner(ctx) {
  const { doc, ui, hostEl, local } = ctx;
  const el = mk(doc, 'span', 'tk-item-turn');
  Object.assign(el, { hidden: true, title: say('drag') });
  el.dataset.k = 'item-turn-handle';
  // It says nothing that the menu does not say.
  el.setAttribute('aria-hidden', 'true');
  ui.turner = el;
  // For the menu, which this module needs itself.
  ctx.turnRows = (...given) => turnItemRows(ctx, ...given);
  hostEl.append(el);
  let drag = null;
  const end = () => {
    const was = drag;
    drag = null;
    local.turning = false;
    delete el.dataset.now;
    return was;
  };
  const stop = () => {
    const { slot, place } = end();
    stopTrying(slot, place);
    followTurner(ctx);
    void free(ctx);
  };
  el.addEventListener('pointerdown', (ev) => {
    const it = !ev.button && !drag ? local.sizing : null;
    if (!it) return;
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const slot = slotOf(it.el);
    const place = placeFor(slot);
    hold(ctx);
    const from = [ev.clientX, ev.clientY];
    drag = {
      ...{ id: ev.pointerId, it, slot, place, from, middle: onScreen(slot, [0, 0]) },
      was: lookOf(place).turn,
      by: 0,
    };
    el.setPointerCapture?.(ev.pointerId);
  });
  el.addEventListener('pointermove', (ev) => {
    if (drag?.id !== ev.pointerId) return;
    const { slot, place, was, from, middle } = drag;
    // It was drawn again meanwhile.
    if (slot.isConnected === false) return void (end(), free(ctx));
    const to = [ev.clientX, ev.clientY];
    if (!local.turning && Math.hypot(to[0] - from[0], to[1] - from[1]) <= SLIP) return;
    local.turning = true;
    drag.by = turnBy(was, middle, from, to, ev);
    const turn = tidyAngle(was + drag.by);
    const change = turnedTo(slot, was, turn);
    trySizes([[slot, { ...place, ...sizePatch(place, change, false) }, change.by]]);
    el.dataset.now = `${Math.round(turn)}°`;
    ctx.followItem?.();
  });
  el.addEventListener('pointerup', (ev) => {
    if (drag?.id !== ev.pointerId) return;
    const isTurned = local.turning && drag.by !== 0;
    if (!isTurned) return void stop();
    const { it, slot, was, by } = end();
    void free(ctx, () => turnItemsTo(ctx, it.what, was + by, { slot, was }));
  });
  el.addEventListener('pointercancel', (ev) => drag?.id === ev.pointerId && stop());
  doc.addEventListener?.(
    'keydown',
    (ev) => {
      if (!drag || ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      stop();
    },
    true,
  );
}
