// Everything on the note screen that is done on the items themselves, by mouse, touch or keyboard. The order matters,
// because each of these hears of a press before the next one does.

import { watchPresses } from './note-fields-data.js';
import { bindComments } from './note-screen-comments.js';
import { bindEscape } from './note-escape.js';
import { bindDragging } from './note-screen-drag.js';
import { bindEditing } from './note-screen-edit.js';
import { bindHighlights } from './note-screen-highlight-bar.js';
import { bindPickedInk } from './note-screen-ink-drag.js';
import { bindKeys, stopOf } from './note-screen-keys.js';
import { bindPicking, ITEM } from './note-screen-pick.js';
import { createSlash } from './note-screen-slash.js';
import { openTextTable, pressTable } from './note-text-table.js';
import { bindToDos } from './note-screen-to-do.js';

const SECOND_PRESS_MS = 500;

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

export function bindWork(ctx) {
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
