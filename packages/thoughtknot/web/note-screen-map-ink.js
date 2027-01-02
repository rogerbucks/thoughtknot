// Items that belong together because a drawing goes over all of them, such as a ring round two (#3398, #3436). They move
// together in the layout they were drawn on, and the drawing with them, unless the user lets the items move freely.

import { canvasIn, heldOf, itemsIn, shiftOf } from './ink-on-items.js';
import { canvasOf, spotOf } from './item-place.js';
import { placeFor } from './item-size.js';
import { onItems } from './ink-under.js';
import { frameOf, picturesOf } from './note-screen-pictures.js';
import { linesOf } from './word-ink.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenMapInk', {
  alongWith: {
    one: 'The item under the same drawing goes along.',
    other: 'The {count} items under the same drawing go along.',
  },
});

const shifted = new WeakMap();
/** The points of a line that is stored as a part of what it was drawn on, in pixels. They are the same for the same shift. */
function pointsOf({ points, size }, [dx, dy]) {
  const by = [dx, dy, size.width, size.height];
  const was = shifted.get(points);
  if (was && by.every((n, i) => n === was.by[i])) return was.all;
  const all = points.map(([x, y]) => [x * size.width + dx, y * size.height + dy]);
  shifted.set(points, { by, all });
  return all;
}

/**
 * The drawings over two items or more of a note, each with those items. For one that does not remember its items it looks
 * at every line, so who needs only those that do says `remembered`.
 */
export function ringsOn(ctx, frame, layout, { remembered = false } = {}) {
  const { edges, nodes, inkStrokes } = ctx.local;
  const canvas = layout === 'spatial' ? canvasIn(frame) : null;
  // Lists that were read again are others. Where a move changes rows in them, `takeMoved` lets go of all of this.
  const of = [edges, nodes, inkStrokes, frame === frameOf(ctx.ui)];
  const was = canvas?.found.get(remembered);
  if (was && of.every((one, i) => one === was.of[i])) return was.rings;
  const rings = findRings(ctx, frame, layout, remembered, canvas?.items);
  canvas?.found.set(remembered, { of, rings });
  return rings;
}

/** Works that out while nothing else happens, so that an item can be picked up at once. */
export function readyRings(ctx) {
  const wait = globalThis.requestIdleCallback ?? globalThis.window?.setTimeout;
  wait?.(() => {
    const frame = frameOf(ctx.ui);
    if (frame?.isConnected && canvasOf(frame)) ringsOn(ctx, frame, 'spatial');
  });
}

function findRings({ local, ui }, frame, layout, remembered, known) {
  const pictures = picturesOf(local, frame.dataset.nodeId).filter(({ kept }) => {
    if (kept.as !== 'page' || kept.layout !== layout || kept.free) return false;
    if (remembered && !kept.on) return false;
    // It shows only on the open note. One from before it remembered its items goes along on a map alone, because only
    // there it can be moved with them.
    return frame === frameOf(ui) && (Boolean(kept.on) || layout === 'spatial');
  });
  if (pictures.length === 0) return { items: [], rings: [] };
  const items = known ?? itemsIn(frame);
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
 * The items that go with these in a note, with their boxes, because a drawing goes over them. An item can be under two
 * drawings, so what one adds is looked at again. Who asks for many items of one note gives what `ringsOn` found (#3940).
 */
export function keptTogether(ctx, frame, ids, layout, { items, rings } = ringsOn(ctx, frame, layout)) {
  const all = new Set(items.filter(({ id }) => ids.includes(id)));
  for (let size = -1; size !== all.size;) {
    size = all.size;
    for (const { on } of rings) {
      if (!on.some((one) => all.has(one))) continue;
      for (const one of on) all.add(one);
    }
  }
  const slots = new Set([...all].map(({ slot }) => slot));
  // An item can be in the note twice, and only the one under the drawing goes along.
  const places = new Map([...all].map(({ id, slot }) => [id, placeFor(slot)]));
  return { ids: new Set([...ids, ...[...all].map(({ id }) => id)]), slots, places };
}

/**
 * The drawings that do not follow by themselves, each with the places of the items that it was over before something was
 * moved. `restOf` says where those were. One with none of those that are `isMoving` stays, and is left out.
 */
export function behindOn({ local, ui }, frame, restOf, isMoving) {
  const older = picturesOf(local, frame.dataset.nodeId).filter(
    ({ kept }) => kept.as === 'page' && kept.layout === 'spatial' && !kept.on && !kept.free,
  );
  // Inside another note the canvas starts at another height than they were drawn at, so what they are over is not known.
  if (older.length === 0 || frame !== frameOf(ui)) return [];
  const items = (canvasIn(frame)?.items ?? itemsIn(frame)).map((item) => {
    const [now, was] = [spotOf(item.slot), restOf(item.slot)];
    if (!now) return item;
    const [left, top] = [item.at.left + was.l - now.l, item.at.top + was.t - now.t];
    return { ...item, at: { left, top, right: left + was.r - was.l, bottom: top + was.b - was.t } };
  });
  // Most drawings are nowhere near what moves. A ring that is round others can seem to be on these, but never the reverse.
  const moving = items.filter(({ slot }) => isMoving(slot));
  return older.flatMap(({ id, kept }) => {
    const by = shiftOf(frame, [], null, { start: kept.start });
    const lines = linesOf(local.inkStrokes, id).map((line) => pointsOf(line, by));
    if (onItems(lines, moving).length === 0) return [];
    const slots = onItems(lines, items).flatMap(({ slot }) => (spotOf(slot) ? [slot] : []));
    return slots.length > 0 ? [{ id, slots }] : [];
  });
}

/** The boxes on a map that make way together, because a drawing that remembers them goes over them. */
export const blocksOn = (ctx, frame) =>
  ringsOn(ctx, frame, 'spatial', { remembered: true }).rings.map(({ on }) => on.map(({ slot }) => slot));

/** A sentence that says which other items go along, or none, because a drawing goes over all of them. */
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
