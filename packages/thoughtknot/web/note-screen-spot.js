// Where a dragged item would go between others (#3398): which note, beside which of its items, and on which side of it.

import { isShownInWords } from './note-embed-line.js';
import { boxOf } from './item-size.js';
import { isGroup } from './note-screen-used.js';
import { isInOrder, itemsOf, putInOrder, spotFor, wouldMove } from './note-screen-order.js';
import { dropOn } from './note-screen-move.js';
import { isFromRight } from './note-way.js';
import { sortOf } from './note-options.js';
import { quoted } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenSpot', {
  moveAfter: 'Move after {item}',
  moveBefore: 'Move before {item}',
  thenAfter: '{what}, after {item}',
  thenBefore: '{what}, before {item}',
});

const ITEM = '[data-node-id]';
const { hypot, max, min } = Math;
const nodeOf = (local, el) => local.nodes.find((n) => n.id === el.dataset.nodeId && !n.deleted_at) || null;
const holderEl = (el) => el.parentElement?.closest(ITEM) ?? null;

/** Whether an item has others next to it, so that before and after are left and right. */
const isStack = ({ classList }) => classList.contains('layout-flow') || classList.contains('layout-document');
const isBeside = (frame, box, width) => !isStack(frame) && box.width < width * 0.9;

/** The body of a cycle whose items stand in a ring, where the order runs another way on each side of it. */
function isRing(frame) {
  const body = [...frame.children].find(({ classList }) => classList?.contains('is-ring'));
  const { room } = body?.dataset ?? {};
  return room === 'wide' || (room === 'middle' && !body.classList.contains('is-many'));
}

const middle = (box) => [box.left + box.width / 2, box.top + box.height / 2];

/**
 * Which side of an item a point is on. `isWide` is for left and right, `isEnd` for the right or the lower side, and
 * `isAfter` for whether that is where the next item is.
 */
function sideOf({ list, width }, frame, { el, box }, { x, y }) {
  const [atX, atY] = middle(box);
  if (list.length > 2 && isRing(frame)) {
    // From the one before it to the one after it is the way that the ring runs here.
    const i = list.findIndex((one) => one.el === el);
    const [fromX, fromY] = middle(list.at(i - 1).box);
    const [toX, toY] = middle(list[(i + 1) % list.length].box);
    const [alongX, alongY] = [toX - fromX, toY - fromY];
    const isWide = Math.abs(alongX) > Math.abs(alongY);
    const isEnd = isWide ? x > atX : y > atY;
    return { isWide, isEnd, isAfter: isEnd === (isWide ? alongX : alongY) > 0 };
  }
  const isWide = isBeside(frame, box, width);
  const isEnd = isWide ? x > atX : y > atY;
  // In a note that is read from the right, the next item is on the left.
  return { isWide, isEnd, isAfter: isWide ? isEnd !== isFromRight(frame) : isEnd };
}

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
  const all = measured(ctx, frame, kept);
  const box = all.list.find((one) => one.el === el)?.box;
  if (!box) return false;
  const [from, to, at] = sideOf(all, frame, { el, box }, { x, y }).isWide
    ? [box.left, box.right, x]
    : [box.top, box.bottom, y];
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
  const all = measured(ctx, frame, kept);
  const near = all.list.reduce((best, one) => {
    const far = farFrom(one.box, x, y);
    return best && best.far <= far ? best : { ...one, far };
  }, null);
  if (!near || ids.includes(near.el.dataset.nodeId)) return null;
  const { el, box } = near;
  const { isWide, isEnd, isAfter } = sideOf(all, frame, near, { x, y });
  const isSame = note.id === what.from;
  const spot = { [isAfter ? 'after' : 'before']: el.dataset.nodeId };
  if (isSame && !wouldMove(ctx, frame, ids, spot)) return null;
  const own = [...ui.treeHost.querySelectorAll(ITEM)].find(
    (one) => one.dataset.nodeId === what.from && !isShownInWords(one),
  );
  // Going into a note takes a moment's hold. Changing the order, a group, and going out do not.
  const isDeeper = !isSame && !isGroup(note) && !(own && frame.contains(own));
  return { frame, note, el, box, isWide, isEnd, isAfter, isSame, isDeeper, spot };
}

/** What letting go there does, in words, or null when it can't go there. */
export function dropAt(ctx, what, { frame, note, el, isAfter, isSame, spot }, alsoShow) {
  const item = quoted(nodeOf(ctx.local, el));
  if (isSame)
    return { say: say(isAfter ? 'moveAfter' : 'moveBefore', { item }), run: () => putInOrder(ctx, what, frame, spot) };
  // A sorted note keeps its own order, and an item that is in no note yet is added at the end.
  const isAdded = ctx.local.nodes.every((n) => n.id !== what.from);
  const hasNoSpot = isAdded || sortOf(ctx, note.id).length > 0;
  const choice = dropOn(ctx, what, note, alsoShow, hasNoSpot ? null : () => spotFor(ctx, frame, spot));
  if (!choice?.run || hasNoSpot) return choice;
  return { ...choice, say: say(isAfter ? 'thenAfter' : 'thenBefore', { what: choice.say, item }) };
}

/** Shows the line between two items. */
export function drawSpot({ hostEl }, line, spot) {
  line.hidden = !spot;
  if (!spot) return;
  const { box, isWide, isAfter, frame } = spot;
  const isEnd = spot.isEnd ?? (isWide ? isAfter !== isFromRight(frame) : isAfter);
  const at = hostEl.getBoundingClientRect();
  const px = (n) => `${Math.round(n)}px`;
  const place = isWide
    ? {
        left: px((isEnd ? box.right + 3 : box.left - 7) - at.left),
        top: px(box.top - at.top),
        height: px(box.height),
      }
    : {
        left: px(box.left - at.left),
        top: px((isEnd ? box.bottom + 2 : box.top - 6) - at.top),
        width: px(box.width),
      };
  Object.assign(line.style, { width: '4px', height: '4px', ...place });
}
