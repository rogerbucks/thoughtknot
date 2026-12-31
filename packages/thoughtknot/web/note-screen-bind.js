// Everything on the note screen that is done on the items themselves, by mouse, touch or keyboard. The order matters,
// because each of these hears of a press before the next one does.

import { watchPresses } from './note-fields-data.js';
import { bindComments } from './note-screen-comments.js';
import { bindEscape } from './note-escape.js';
import { bindDragging } from './note-screen-drag.js';
import { bindEditing } from './note-screen-edit.js';
import { bindHighlights } from './note-screen-highlight-bar.js';
import { bindPickedInk } from './note-screen-ink-drag.js';
import { bindKeys } from './note-screen-keys.js';
import { bindPicking } from './note-screen-pick.js';
import { createSlash } from './note-screen-slash.js';
import { openTextTable, pressTable } from './note-text-table.js';
import { bindToDos } from './note-screen-to-do.js';

const SECOND_PRESS_MS = 500;

/** The second press of a double press on a note's name lands on the page that the first one opened, and does nothing. */
function dropSecondPress({ ui, local }) {
  const drop = (ev) => {
    if (!(ev.detail > 1) || !(Date.now() - (local.openedAt ?? 0) < SECOND_PRESS_MS)) return;
    ev.stopPropagation();
    ev.preventDefault();
  };
  for (const name of ['mousedown', 'click', 'dblclick']) ui.stageBody.addEventListener?.(name, drop, true);
}

export function bindWork(ctx) {
  dropSecondPress(ctx);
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
