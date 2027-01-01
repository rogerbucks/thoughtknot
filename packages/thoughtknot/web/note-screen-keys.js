// Moving between the items of a note with the keyboard (#3374). The items are one stop for Tab, which goes to the
// selected one, or else the first. Left and Right go through every item in reading order, and Up and Down to the one
// above or below. Enter opens the item, and F2 changes its words. Alt with Up or Down moves it,
// and on a map Alt with any of the arrows.

import { isOnlyRow, isTitlesOnly, toggleInAll } from './all-notes.js';
import { lineAt } from './note-embed-line.js';
import { isSmall } from './item-size.js';
import { whatIsAt } from './note-screen-drag.js';
import { KEYS, holdNudge, mapFor, nudge } from './note-screen-map.js';
import { moveBy } from './note-screen-order.js';
import { holderOf, ITEM } from './note-screen-pick.js';
import { sizeBy } from './note-screen-size.js';
import { turnItemsWithKey } from './note-turn-map.js';
import { areLettersOff } from './letter-keys.js';
import { turnKey } from './note-turn-rows.js';
import { isBehind } from './note-screen-undo.js';
import { isGroup } from './note-screen-used.js';
import { keyIn } from './note-way.js';

const INNER = 'a, button, summary, select, input, textarea, audio, video, [contenteditable]';
const STEPS = Object.freeze({ ArrowRight: 1, ArrowLeft: -1 });

// The rows of a table keep the Tab stops of their cells.
const itemsIn = (ctx) =>
  [...(ctx.ui.treeHost.querySelectorAll?.(ITEM) || [])].filter(
    (el) => !el.classList.contains('is-root') && el.tagName !== 'TR',
  );

/** Not there for the keyboard: filtered out, or in a note that is folded in. */
const isHidden = (el) => el.getClientRects?.().length === 0;

/** What takes the focus for an item. A group is reached by its heading, as it has no frame of its own. */
export const stopOf = (el) => (el.classList.contains('is-group') && el.querySelector('.tk-container-title')) || el;

/** A map in a note, and an item that shows only its name, has no words to change here. */
export const isShut = (el) => ['tk-map-preview', 'tk-mini'].some((name) => el.classList.contains(name)) || isSmall(el);

const isAt = (at, el) => at?.id === el.dataset.nodeId && at.holder === holderOf(el) && at.line === lineAt(el);

/** The item that Tab comes to already, when it still is the one that it should. */
const stopNow = ({ local }, all) => {
  const now = all.find((el) => stopOf(el).tabIndex === 0);
  // A move hides nothing, and to measure that would make the browser lay out the page again.
  const isRight = now && [null, undefined, now.dataset.nodeId].includes(local.selectedNodeId);
  return isRight && isAt(local.stop, now) ? now : null;
};

/**
 * Makes the items one stop for Tab, after they are drawn, and puts the focus back on the one that had it. After they
 * only moved they are the same ones in the same order (#3962).
 */
export function arrangeStops(ctx, { onlyMoved = false } = {}) {
  const all = itemsIn(ctx);
  const now = (onlyMoved && stopNow(ctx, all)) || chooseStop(ctx, all);
  // Buttons in an item, such as those of comments, can be new ones also when it only moved.
  for (const el of all) {
    stopOf(el).tabIndex = el === now ? 0 : -1;
    for (const inner of el.querySelectorAll(INNER)) {
      if (inner.closest(ITEM) === el && inner !== stopOf(el)) inner.tabIndex = el === now ? 0 : -1;
    }
  }
  const { doc, local } = ctx;
  const { stop } = local;
  if (!now || !stop?.isFocused || !isAt(stop, now)) return;
  // Around this screen the focus is on nothing the user chose, such as the window it is shown in.
  const at = doc.activeElement;
  if (at && at !== doc.body && at !== ctx.ui.scroll && ctx.hostEl.contains?.(at)) return;
  stopOf(now).focus({ preventScroll: true });
}

function chooseStop({ local }, all) {
  const seen = all.filter((el) => !isHidden(el));
  const chosen = seen.filter((el) => el.dataset.nodeId === local.selectedNodeId);
  const now =
    chosen.find((el) => el.contains?.(local.pressed)) ||
    chosen.find((el) => isAt(local.stop, el)) ||
    chosen.find((el) => lineAt(el) === local.selectedLine) ||
    chosen[0] ||
    seen.find((el) => isAt(local.stop, el)) ||
    // What was here is gone, so it is the one in its place.
    seen[Math.min(local.stopAt?.note === local.activeContainerId ? local.stopAt.index : 0, seen.length - 1)];
  if (now) local.stopAt = { note: local.activeContainerId, index: seen.indexOf(now) };
  return now;
}

/** Puts the focus on the item that Tab comes to. In a table that is the cell. */
export function focusStop(ctx) {
  const now = itemsIn(ctx).find((el) => stopOf(el).tabIndex === 0);
  (now ? stopOf(now) : ctx.ui.treeHost.querySelector?.('td[tabindex="0"]') || ctx.ui.scroll)?.focus?.({
    preventScroll: true,
  });
}

/** Puts the focus on an item, so that the arrow keys go on from there. */
export function focusItem(ctx, id) {
  const el = itemsIn(ctx).find((one) => one.dataset.nodeId === id && !isHidden(one));
  if (el) stopOf(el).focus({ preventScroll: true });
}

/** The nearest item above or below, by where they are on the page. */
function beside(all, from, isDown) {
  const a = from.getBoundingClientRect();
  const middle = a.left + a.width / 2;
  let best = null;
  for (const el of all) {
    const b = el.getBoundingClientRect();
    // An item inside this one, or around it, is neither above nor below.
    if (el === from || el.contains(from) || from.contains(el) || b.height === 0) continue;
    const gap = isDown ? b.top - (a.top + a.height) : a.top - (b.top + b.height);
    if (gap < -1) continue;
    const aside = Math.max(0, b.left - middle, middle - (b.left + b.width));
    // Where one sits in another, both are as near, and the outer one comes first.
    const far = gap + aside * 2;
    if (!best || far < best.far - 1) best = { el, far };
  }
  return best?.el || null;
}

function nextItem(all, from, key) {
  if (key === 'Home') return all[0];
  if (key === 'End') return all.at(-1);
  const by = STEPS[keyIn(key, from.parentElement)];
  if (by) return all[all.indexOf(from) + by] || null;
  return beside(all, from, key === 'ArrowDown');
}

export function bindKeys(ctx) {
  const { doc, local, ui, hostEl } = ctx;
  let isTab = false;

  /** Selects an item. The heading of a group stays a heading until Enter, or the arrows would move in its words. */
  const choose = (el) => {
    const { nodeId: id } = el.dataset;
    const wasHere = isAt(local.stop, el);
    local.stop = { id, holder: holderOf(el), line: lineAt(el), isFocused: true };
    if (local.picked) return void arrangeStops(ctx);
    const node = local.nodes.find((n) => n.id === id);
    const next = isGroup(node) || !node ? null : id;
    // The same note can be shown in the words and be an item as well.
    if (local.selectedNodeId === next && (wasHere || next === null)) return void arrangeStops(ctx);
    local.pressed = el;
    ctx.selectItem?.(next);
  };

  const onEnter = (ev, el) => {
    const { nodeId: id } = el.dataset;
    const isOpen = ev.ctrlKey || ev.metaKey;
    if (local.picked && !isOpen) return false;
    const node = local.nodes.find((n) => n.id === id);
    // It is a row of the list, and no note.
    if (isOnlyRow(id)) {
      const path = el.dataset.placementPath;
      if (isTitlesOnly(local)) toggleInAll(local, path);
      else if (!local.collapsedIds.delete(path)) local.collapsedIds.add(path);
      ctx.renderStage();
      return true;
    }
    // Its heading is changed where it is.
    if (isGroup(node) && !isOpen) return false;
    if (ctx.inkController?.getState().drawMode) return true;
    if (ev.key === 'Enter') ctx.openNote(id);
    else if (!isShut(el) && ctx.canEditWords(node)) void ctx.editWords(id, { el });
    return true;
  };

  const on = (at, name, fn) => at.addEventListener?.(name, fn, true);
  on(doc, 'keydown', (ev) => {
    isTab = ev.key === 'Tab';
    if (isTab) setTimeout(() => (isTab = false), 0);
  });
  on(doc, 'pointerdown', () => (isTab = false));
  on(doc, 'keydown', (ev) => {
    const way = { ArrowUp: 'earlier', ArrowDown: 'later' }[ev.key];
    const isSize = ev.shiftKey && ev.key.startsWith('Arrow');
    const onMap = KEYS[ev.key];
    const isTurn = !ev.altKey && !areLettersOff(doc) && turnKey(ev.key);
    if (!isTurn && (!(ev.shiftKey ? isSize : onMap) || !ev.altKey)) return;
    if (ev.ctrlKey || ev.metaKey || ev.defaultPrevented || ev.isComposing) return;
    if (!hostEl.getClientRects?.().length || isBehind(doc, hostEl) || ctx.screen?.panels.current()) return;
    const at = doc.activeElement;
    const el = ui.treeHost.contains(at) ? at.closest(ITEM) : null;
    const isItem = el && at === stopOf(el) && !at.isContentEditable && !el.classList.contains('is-root');
    // After a press with the mouse, the item is selected and nothing has the focus. Its bar is about the same item.
    if (!isItem && at && at !== doc.body && at !== ui.scroll && !ui.itemBar.contains(at)) return;
    const from = isItem && !local.picked ? { id: el.dataset.nodeId, holder: holderOf(el), line: lineAt(el) } : null;
    const find = () =>
      from ? itemsIn(ctx).find((one) => isAt(from, one)) : ui.treeHost.querySelector('.is-picked, .is-selected');
    const what = () => {
      const now = find();
      return now && now.tagName !== 'TR' ? whatIsAt(ctx, now) : null;
    };
    if (isTurn) return void (turnItemsWithKey(ctx, what, ev) && ev.preventDefault());
    const now = what();
    const isOnMap = now && mapFor(ctx, now.from);
    if (!now || !(isSize || way || isOnMap)) return;
    ev.preventDefault();
    void (isSize
      ? sizeBy(ctx, what, ev.key)
      : isOnMap
        ? (ev.repeat ? holdNudge : nudge)(ctx, what, onMap)
        : moveBy(ctx, what, way));
  });
  on(doc, 'keyup', (ev) => {
    if (ev.key === 'Alt' || KEYS[ev.key]) void local.holding?.end();
  });
  on(doc, 'focusin', (ev) => {
    const el = ui.treeHost.contains(ev.target) ? ev.target.closest(ITEM) : null;
    if (!el || el.classList.contains('is-root')) {
      if (local.stop) local.stop.isFocused = false;
      return;
    }
    local.stop = { id: el.dataset.nodeId, holder: holderOf(el), line: lineAt(el), isFocused: ev.target === stopOf(el) };
    if (isTab && ev.target === stopOf(el)) choose(el);
  });
  on(ui.treeHost, 'keydown', (ev) => {
    const el = ev.target.closest?.(ITEM);
    if (!el || el.classList.contains('is-root') || el.tagName === 'TR' || ev.target !== stopOf(el)) return;
    if (ev.target.isContentEditable || ev.altKey || ev.shiftKey || ev.isComposing) return;
    const take = () => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    if (ev.key === 'Enter' || (ev.key === 'F2' && !ev.ctrlKey && !ev.metaKey)) {
      if (onEnter(ev, el)) take();
      return;
    }
    if (ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'Escape' && local.selectedNodeId && !ctx.screen?.panels.current()) {
      take();
      local.stop = { id: el.dataset.nodeId, holder: holderOf(el), line: lineAt(el), isFocused: true };
      return void ctx.selectItem?.(null);
    }
    if (!/^(?:Arrow(?:Up|Down|Left|Right)|Home|End)$/.test(ev.key)) return;
    take();
    const all = itemsIn(ctx).filter((one) => one === el || !isHidden(one));
    const next = nextItem(all, el, ev.key);
    if (!next) return;
    choose(next);
    // Selecting draws nothing again, so the item is still the one that was found.
    stopOf(next).focus({ preventScroll: true });
    next.scrollIntoView?.({ block: 'nearest' });
  });
}
