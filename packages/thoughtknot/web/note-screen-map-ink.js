// Drawings on a map (#3398). One that goes over several items, such as a ring round two of them, says that they belong
// together. So they move together, and the drawing with them, unless the user lets the items move freely.

import { spotOf } from './item-place.js';
import { placeFor } from './item-size.js';
import { onItems } from './kept-ink.js';
import { picturesOf } from './note-screen-pictures.js';
import { linesOf } from './word-ink.js';

/** The points of a line that is stored as a part of what it was drawn on, in pixels. */
const pointsOf = ({ points, size }) => points.map(([x, y]) => [x * size.width, y * size.height]);

/**
 * The items that go with these, and the drawings that hold them. An item can be under two drawings, so what one adds is
 * looked at again.
 */
export function keptTogether({ local }, body, slots, ids) {
  const frame = body.parentElement;
  const all = new Set(ids);
  const drawings = new Set();
  // The map can start lower than the note it is in, under its title.
  const [inner, outer] = [body, frame].map((el) => el.getBoundingClientRect());
  const zoom = inner.width / body.offsetWidth || 1;
  const [left, top] = [(inner.left - outer.left) / zoom, (inner.top - outer.top) / zoom];
  const items = slots.map((slot) => {
    const { l, t, r, b } = spotOf(slot);
    return { id: placeFor(slot).child_id, at: { left: l + left, right: r + left, top: t + top, bottom: b + top } };
  });
  const over = picturesOf(local, frame.dataset.nodeId)
    .filter(({ kept }) => kept.as === 'page' && kept.layout === 'spatial' && !kept.free)
    .map(({ id }) => ({ id, on: onItems(linesOf(local.inkStrokes, id).map(pointsOf), items).map((item) => item.id) }))
    .filter(({ on }) => on.length > 1);
  for (let size = -1; size !== all.size;) {
    size = all.size;
    for (const { id, on } of over) {
      if (!on.some((one) => all.has(one))) continue;
      drawings.add(id);
      for (const one of on) all.add(one);
    }
  }
  return { ids: all, drawings: [...drawings] };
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
