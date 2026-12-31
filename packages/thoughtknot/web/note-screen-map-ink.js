// Items that belong together because a drawing goes over all of them, such as a ring round two (#3398, #3436). They move
// together in the layout they were drawn on, and the drawing with them, unless the user lets the items move freely.

import { heldOf, itemsIn, shiftOf } from './ink-on-items.js';
import { placeFor } from './item-size.js';
import { onItems } from './kept-ink.js';
import { frameOf, picturesOf } from './note-screen-pictures.js';
import { linesOf } from './word-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenMapInk', {
  alongWith: {
    one: ', with the item under the same drawing',
    other: ', with the {count} items under the same drawing',
  },
});

/** The points of a line that is stored as a part of what it was drawn on, in pixels. */
const pointsOf = ({ points, size }, [dx, dy]) => points.map(([x, y]) => [x * size.width + dx, y * size.height + dy]);

/** The drawings over two items or more of a note, each with those items. */
function ringsOn({ local, ui }, frame, layout) {
  const pictures = picturesOf(local, frame.dataset.nodeId).filter(({ kept }) => {
    if (kept.as !== 'page' || kept.layout !== layout || kept.free) return false;
    // It shows only on the open note. One from before it remembered its items goes along on a map alone, because only
    // there it can be moved with them.
    return kept.on ? frame === frameOf(ui) : layout === 'spatial';
  });
  if (pictures.length === 0) return { items: [], rings: [] };
  const items = itemsIn(frame);
  const rings = pictures
    .map(({ id, kept }) => {
      if (kept.on) return { id, isBehind: false, on: heldOf(kept.on, items) };
      const by = shiftOf(frame, [], null, { start: kept.start });
      const on = onItems(
        linesOf(local.inkStrokes, id).map((line) => pointsOf(line, by)),
        items,
      );
      return { id, isBehind: true, on };
    })
    .filter(({ on }) => on.length > 1);
  return { items, rings };
}

/**
 * The items that go with these in a note, with their boxes, and the drawings that have to be moved with them. A drawing
 * that remembers its items goes along by itself. An item can be under two drawings, so what one adds is looked at again.
 */
export function keptTogether(ctx, frame, ids, layout) {
  const { items, rings } = ringsOn(ctx, frame, layout);
  const all = new Set(items.filter(({ id }) => ids.includes(id)));
  const drawings = new Set();
  for (let size = -1; size !== all.size;) {
    size = all.size;
    for (const { id, on, isBehind } of rings) {
      if (!on.some((one) => all.has(one))) continue;
      if (isBehind) drawings.add(id);
      for (const one of on) all.add(one);
    }
  }
  const slots = new Set([...all].map(({ slot }) => slot));
  // An item can be in the note twice, and only the one under the drawing goes along.
  const places = new Map([...all].map(({ id, slot }) => [id, placeFor(slot)]));
  return { ids: new Set([...ids, ...[...all].map(({ id }) => id)]), slots, places, drawings: [...drawings] };
}

/** The boxes on a map that make way together, because a drawing that remembers them goes over them. */
export const blocksOn = (ctx, frame) =>
  ringsOn(ctx, frame, 'spatial').rings.flatMap(({ isBehind, on }) => (isBehind ? [] : [on.map(({ slot }) => slot)]));

/** Says which other items go along, because a drawing goes over all of them. */
export function alongWith(ids, moving) {
  const extra = new Set(moving.filter((id) => !ids.includes(id))).size;
  return extra > 0 ? say('alongWith', { count: extra }) : '';
}

/** What to save to move a drawing by so many pixels. */
export function inkBody({ local }, drawing, [dx, dy]) {
  const rows = local.inkStrokes.filter((one) => one.ink_node_id === drawing && !one.deleted_at);
  const lines = rows.map(({ stroke_id: id, rev, path_json: raw, ref_w: w, ref_h: h }) => {
    const path = (typeof raw === 'string' ? JSON.parse(raw) : raw).map(([x, y, ...more]) => [
      x + dx / w,
      y + dy / h,
      ...more,
    ]);
    return { id, rev, path };
  });
  // A line that was added elsewhere since would stay behind, so then nothing is moved.
  return { drawing, whole: true, lines };
}
