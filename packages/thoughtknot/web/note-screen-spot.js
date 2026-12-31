// Where a dragged item would go between others (#3398): which note, beside which of its items, and on which side of it.

import { isShownInWords } from './note-embed-line.js';
import { boxOf } from './item-size.js';
import { isGroup } from './note-screen-used.js';
import { isInOrder, itemsOf, putInOrder, spotFor, wouldMove } from './note-screen-order.js';
import { dropOn } from './note-screen-move.js';
import { isFromRight } from './note-way.js';
import { sortOf } from './note-options.js';

const ITEM = '[data-node-id]';
const { hypot, max, min } = Math;
const named = (node) => `"${node?.title || 'Untitled'}"`;
const nodeOf = (local, el) => local.nodes.find((n) => n.id === el.dataset.nodeId && !n.deleted_at) || null;
const holderEl = (el) => el.parentElement?.closest(ITEM) ?? null;

/** Whether an item has others next to it, so that before and after are left and right. */
const isStack = ({ classList }) => classList.contains('layout-flow') || classList.contains('layout-document');
const isBeside = (frame, box, width) => !isStack(frame) && box.width < width * 0.9;

/** The items of a note with where they are. Measured once, for as long as the note is not scrolled. */
function measured({ ui }, frame, kept) {
  const at = `${ui.scroll.scrollTop},${ui.scroll.scrollLeft}`;
  if (kept.at !== at) Object.assign(kept, { at, frames: new Map() });
  if (!kept.frames.has(frame)) {
    const list = itemsOf(frame).map((el) => ({ el, box: boxOf(el) }));
    kept.frames.set(frame, { list, width: frame.getBoundingClientRect().width });
  }
  return kept.frames.get(frame);
}

/**
 * Whether a press is at the edge of an item, where it is for beside it. The middle is for inside it.
 */
export function isAtEdge(ctx, el, { x, y, kept }) {
  const frame = holderEl(el);
  if (!frame || !isInOrder(frame)) return false;
  const { list, width } = measured(ctx, frame, kept);
  const box = list.find((one) => one.el === el)?.box;
  if (!box) return false;
  const [from, to, at] = isBeside(frame, box, width) ? [box.left, box.right, x] : [box.top, box.bottom, y];
  const edge = min(26, (to - from) / 4);
  return at < from + edge || at > to - edge;
}

const farFrom = (box, x, y) => hypot(max(box.left - x, 0, x - box.right), max(box.top - y, 0, y - box.bottom));

/** The place between two items under the pointer, or null. */
export function spotUnder(ctx, what, at, under) {
  const { local, ui } = ctx;
  const { x, y, kept } = at;
  if (!ui.treeHost.contains(under)) return null;
  let frame = under.closest(ITEM);
  // The edge of a note is for beside it, and so is all of an item that shows nothing inside.
  while (frame && (!isInOrder(frame) || isAtEdge(ctx, frame, at))) {
    // Put down where its own note has no order to change, such as in the same lane, an item stays. It does not go out.
    if (frame.dataset.nodeId === what.from && !isAtEdge(ctx, frame, at)) return null;
    frame = holderEl(frame);
  }
  const note = frame && nodeOf(local, frame);
  if (!note) return null;
  const ids = what.nodes.map((n) => n.id);
  for (let el = frame; el; el = holderEl(el)) if (ids.includes(el.dataset.nodeId)) return null;
  const { list, width } = measured(ctx, frame, kept);
  const near = list.reduce((best, one) => {
    const far = farFrom(one.box, x, y);
    return best && best.far <= far ? best : { ...one, far };
  }, null);
  if (!near || ids.includes(near.el.dataset.nodeId)) return null;
  const { el, box } = near;
  const isWide = isBeside(frame, box, width);
  // In a note that is read from the right, the next item is on the left.
  const isRight = x > box.left + box.width / 2;
  const isAfter = isWide ? isRight !== isFromRight(frame) : y > box.top + box.height / 2;
  const isSame = note.id === what.from;
  const spot = { [isAfter ? 'after' : 'before']: el.dataset.nodeId };
  if (isSame && !wouldMove(ctx, frame, ids, spot)) return null;
  const own = [...ui.treeHost.querySelectorAll(ITEM)].find(
    (one) => one.dataset.nodeId === what.from && !isShownInWords(one),
  );
  // Going into a note takes a moment's hold. Changing the order, a group, and going out do not.
  const isDeeper = !isSame && !isGroup(note) && !(own && frame.contains(own));
  return { frame, note, el, box, isWide, isAfter, isSame, isDeeper, spot };
}

/** What letting go there does, in words, or null when it can't go there. */
export function dropAt(ctx, what, { frame, note, el, isAfter, isSame, spot }, alsoShow) {
  const beside = `${isAfter ? 'after' : 'before'} ${named(nodeOf(ctx.local, el))}`;
  if (isSame) return { say: `Move ${beside}`, run: () => putInOrder(ctx, what, frame, spot) };
  // A sorted note keeps its own order, and an item that is in no note yet is added at the end.
  const isAdded = ctx.local.nodes.every((n) => n.id !== what.from);
  const hasNoSpot = isAdded || sortOf(ctx, note.id).length > 0;
  const choice = dropOn(ctx, what, note, alsoShow, hasNoSpot ? null : () => spotFor(ctx, frame, spot));
  return choice?.run && !hasNoSpot ? { ...choice, say: `${choice.say}, ${beside}` } : choice;
}

/** Shows the line between two items. */
export function drawSpot({ hostEl }, line, spot) {
  line.hidden = !spot;
  if (!spot) return;
  const { box, isWide, isAfter, frame } = spot;
  const isRight = isAfter !== isFromRight(frame);
  const at = hostEl.getBoundingClientRect();
  const px = (n) => `${Math.round(n)}px`;
  const place = isWide
    ? {
        left: px((isRight ? box.right + 3 : box.left - 7) - at.left),
        top: px(box.top - at.top),
        height: px(box.height),
      }
    : {
        left: px(box.left - at.left),
        top: px((isAfter ? box.bottom + 2 : box.top - 6) - at.top),
        width: px(box.width),
      };
  Object.assign(line.style, { width: '4px', height: '4px', ...place });
}
