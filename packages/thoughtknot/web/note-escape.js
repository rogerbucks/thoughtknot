// Escape ends one thing at a time, from the inside out. In the Antigravity app the note screen is a dialog, and the browser
// closes that with Escape unless something inside it takes the key.

import { stopDrawing } from './note-pen-off.js';
import { isBehind } from './note-screen-undo.js';
import { focusItem } from './note-screen-keys.js';
import { isAway, isDrawing } from './note-show-keys.js';
import { openTimeline } from './note-timeline.js';

/** What is left once menus, selected items and boxes to type in have had their turn. */
function endInnermost(ctx) {
  const { ink } = ctx.local;
  // A line that went wrong goes first, and the pen stays for the next one.
  if (ctx.inkController?.dropStroke()) return true;
  if (isDrawing(ctx) || ink.isRubbing || ink.isAdding) return (stopDrawing(ctx), true);
  // After a panel such as Style or Move, the focus is on the bar of the item and not on the item.
  const { selectedNodeId: id, activeContainerId } = ctx.local;
  // A press on the background selects the open note itself, which doesn't show.
  if (id && id !== activeContainerId) {
    focusItem(ctx, id);
    return (ctx.selectItem(null), true);
  }
  if (!ctx.local.timelineOpen || !ctx.timeline?.data) return false;
  // From the timeline of a group, back to that of the note first.
  if (ctx.timeline.open) return (ctx.timeline.toMain(), true);
  void openTimeline(ctx, false);
  return true;
}

/** Bound on the document and not first, so that whatever is nearer to the user has heard of the key already. */
export function bindEscape(ctx) {
  const { doc, hostEl } = ctx;
  doc.addEventListener?.('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing) return;
    if (ctx.show.isOn() || isAway(hostEl) || isBehind(doc, hostEl) || !endInnermost(ctx)) return;
    ev.preventDefault();
    ev.stopPropagation();
  });
}
