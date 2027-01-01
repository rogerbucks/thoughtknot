// Everything on the note screen that is done on the items themselves, by mouse, touch or keyboard. The order matters,
// because each of these hears of a press before the next one does.

import { watchPresses } from './note-fields-data.js';
import { bindLanePress } from './note-new-button.js';
import { bindComments } from './note-screen-comments.js';
import { bindEscape } from './note-escape.js';
import { bindDragging } from './note-screen-drag.js';
import { bindEditing } from './note-screen-edit.js';
import { bindHighlights } from './note-screen-highlight-bar.js';
import { bindPickedInk } from './note-screen-ink-drag.js';
import { bindKeys, stopOf } from './note-screen-keys.js';
import { bindPicking, ITEM, stopPicking } from './note-screen-pick.js';
import { watchTyping } from './note-read-layouts.js';
import { createSlash } from './note-screen-slash.js';
import { openTextTable, pressTable } from './note-text-table.js';
import { bindToDos } from './note-screen-to-do.js';

const SECOND_PRESS_MS = 500;
/** What a press does something on by itself, and how far one can slip, in pixels, and still be a press. */
const PRESSABLE = 'a, button, summary, select, input, textarea, label, audio, video, [role="button"]';
const SLIP = 5;

/** The second press of a double press on a link lands on the page that the first one opened, and does nothing. */
function dropSecondPress({ ui, local }) {
  const drop = (ev) => {
    if (!(ev.detail > 1) || !(Date.now() - (local.openedAt ?? 0) < SECOND_PRESS_MS)) return;
    ev.stopPropagation();
    ev.preventDefault();
  };
  for (const name of ['mousedown', 'click', 'dblclick']) ui.stageBody.addEventListener?.(name, drop, true);
}

/**
 * The name of an item is typed in once the item is selected, so that the first press only selects it and Enter then opens
 * it. A double press opens it too, except in a name that was being typed, where it picks a word.
 */
function selectBeforeTyping({ doc, ui, local }) {
  let wasTyping = false;
  const on = (name, fn) => ui.treeHost.addEventListener?.(name, fn, true);
  const nameAt = ({ target }) => {
    const name = target.closest?.('.tk-container-title, .tk-element-title');
    return name?.contentEditable === 'plaintext-only' ? name : null;
  };
  on('mousedown', (ev) => {
    const name = nameAt(ev);
    if (!(ev.detail > 1)) wasTyping = Boolean(name) && doc.activeElement === name;
    const el = name?.closest(ITEM);
    if (!el || el.classList.contains('is-root') || el.classList.contains('is-group')) return;
    if (wasTyping || (local.selectedNodeId === el.dataset.nodeId && !(ev.detail > 1))) return;
    ev.preventDefault();
    stopOf(el).focus({ preventScroll: true });
  });
  on('dblclick', (ev) => wasTyping && nameAt(ev) && ev.stopPropagation());
}

/** A press on an empty place lets go of what is selected. One that ends a drag, or is on something to press, does not. */
function letGoOutside(ctx) {
  const { ui, local } = ctx;
  let from = null;
  ui.scroll.addEventListener?.('pointerdown', (ev) => (from = [ev.clientX, ev.clientY]), true);
  ui.scroll.addEventListener?.(
    'click',
    (ev) => {
      const el = ev.target?.closest?.(ITEM);
      if ((el && !el.classList.contains('is-root')) || ev.target?.closest?.(PRESSABLE)) return;
      // While a look is being copied, this press only ends that.
      if (local.painter || ev.shiftKey || ev.ctrlKey || ev.metaKey || ctx.inkController?.getState().drawMode) return;
      if (from && Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) > SLIP) return;
      if (local.picked) {
        ev.stopPropagation();
        stopPicking(ctx);
      } else if (local.selectedNodeId) ctx.selectItem(null);
    },
    true,
  );
}

export function bindWork(ctx) {
  // Before what is selected is let go of, because the + button is named again then.
  bindLanePress(ctx);
  letGoOutside(ctx);
  dropSecondPress(ctx);
  selectBeforeTyping(ctx);
  watchPresses(ctx);
  // First, so that letting go of a dragged item does not select anything.
  bindDragging(ctx);
  // Before editing, because a press on a highlight is for the highlight.
  bindPickedInk(ctx);
  bindComments(ctx);
  bindHighlights(ctx);
  bindEditing(ctx);
  watchTyping(ctx);
  // The list is made here, because what it offers can change words too.
  ctx.slashFor = (box, noteId) => createSlash(ctx, box, noteId);
  ctx.openTextTable = (place) => openTextTable(ctx, place);
  ctx.pressTable = (press) => pressTable(ctx, press);
  bindToDos(ctx);
  bindKeys(ctx);
  bindPicking(ctx);
  // Last, so that whatever is open inside the note ends first.
  bindEscape(ctx);
}
