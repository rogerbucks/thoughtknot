// Lining up items on a map (#3337, section 7), with the same choices as for drawings.

import { ALIGNS, alignBy, around } from './item-align.js';
import { makeWay, makeWayAcross } from './item-map.js';
import { spotOf } from './item-place.js';
import { alignRows, alignWords as say, messageFor } from './note-align-rows.js';
import { holdPlaces } from './note-screen-glide.js';
import { groupsOn, idIn, keyOf, mapFor, mapNow, saveOnMap } from './note-screen-map.js';
import { inkBody } from './note-screen-map-ink.js';

const { abs, max, min, round } = Math;
const has =
  (ids) =>
  ({ slots }) =>
    slots.some((slot) => ids.includes(idIn(slot)));

/** The choices in the menu of an item on a map, or of several that are selected. */
export function alignMapRows(ctx, body, { target, nodes, from }) {
  const map = mapFor(ctx, from);
  const ids = nodes.map((n) => n.id);
  const count = map ? groupsOn(ctx, map).filter(has(ids)).length : 0;
  if (count > 0)
    alignRows(ctx.doc, body, { key: `${target}-align`, count, run: (how) => void alignOnMap(ctx, from, ids, how) });
}

/**
 * Lines up items of a map with each other, or one alone with the page. Those that a drawing holds together go as one.
 * Nothing is put on top of something else, so what would be makes way: down, or to the right when it is in a row.
 */
export function alignOnMap(ctx, from, ids, how) {
  return ctx.screen.run(async () => {
    const body = await mapNow(ctx, from);
    const all = groupsOn(ctx, body);
    const its = all.filter(has(ids));
    const boxes = its.map(({ slots }) => slots.map(spotOf));
    const zoom = body.getBoundingClientRect().width / body.offsetWidth || 1;
    const page = { l: 0, t: 0, r: min(body.clientWidth, ctx.ui.scroll.clientWidth / zoom), b: body.clientHeight };
    const by = alignBy(boxes.map(around), how, page);
    if (by.every(([x, y]) => max(abs(x), abs(y)) < 0.5)) return void ctx.setStatus?.(say('already'));
    const isRow = ALIGNS.indexOf(how) > 2 || how === 'across';
    const done = all.filter((one) => !its.includes(one)).flatMap(({ slots }) => slots.map(spotOf));
    const own = new Map();
    const side = isRow ? 'l' : 't';
    const order = its.map((_, i) => i).sort((a, b) => around(boxes[a])[side] - around(boxes[b])[side]);
    const drawings = [];
    for (const i of order) {
      const [dx, dy] = by[i];
      const { l, t } = around(boxes[i]);
      const [x, y] = [max(dx, -l), max(dy, -t)];
      const wanted = boxes[i].map((o) => ({ l: o.l + x, t: o.t + y, r: o.r + x, b: o.b + y }));
      const now = (isRow ? makeWayAcross : makeWay)(wanted, done);
      done.push(...now);
      its[i].slots.forEach((slot, j) => own.set(keyOf(slot), { x: round(now[j].l), y: round(now[j].t) }));
      const moved = [round(now[0].l) - boxes[i][0].l, round(now[0].t) - boxes[i][0].t];
      drawings.push(...its[i].drawings.map((drawing) => inkBody(ctx, drawing, moved)));
    }
    holdPlaces(ctx);
    await saveOnMap(ctx, body, own, { message: messageFor(how), drawings });
  });
}
