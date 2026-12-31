// Dragging items on a map (#3398). They go anywhere, and magnets pull them gently into line with the others. A thin line
// shows what they lined up with. With Ctrl or Command held there are no magnets.

import { boxAt, freeSpot, makeWay, pullTo } from './item-map.js';
import { spotOf } from './item-place.js';
import { optionsOf } from './note-options.js';
import { bodyOf, boxOn, idIn, isMap, keyOf, moveOnMap, movingOn } from './note-screen-map.js';
import { alongWith } from './note-screen-map-ink.js';
import { mk } from './note-screen-menus.js';
import { dropOn } from './note-screen-move.js';
import { canTakeItems } from './note-screen-used.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteScreenMapDrag', {
  moveHere: 'Move here{alongWith}',
});

const ITEM = '[data-node-id]';
/** How near, in pixels on the screen, something has to be for the magnets to pull. */
export const NEAR = 6;
/** Where several items go that were not on a map before: each a little further than the last. */
const STAGGER = 28;
const { max, min, round } = Math;

/** The map under the pointer that an item can be put on. What is under it can be one of the items there. */
function mapUnder(ctx, what, under) {
  const { scroll, treeHost } = ctx.ui;
  if (!under || !scroll.contains(under)) return null;
  const ids = what.nodes.map((n) => n.id);
  let found = null;
  // The free space under and beside the open note is a part of its map.
  const first = treeHost.contains(under) ? under.closest(ITEM) : null;
  for (let el = first ?? treeHost.querySelector(`.is-root${ITEM}`); el; el = el.parentElement?.closest(ITEM)) {
    const { nodeId } = el.dataset;
    if (!found && isMap(el)) found = el;
    // Inside the note that it comes from, only the order can change.
    else if (!found && nodeId === what.from) return null;
    // An item can't go inside itself.
    else if (found && ids.includes(nodeId)) return null;
  }
  const note = found && ctx.local.nodes.find((n) => n.id === found.dataset.nodeId);
  const body = note && bodyOf(found);
  return body && (note.id === what.from || canTakeItems(ctx, note)) ? { note, body } : null;
}

/** What moves on the map: the items that are there already with what goes with them, or the ones that come to it. */
function startOf(ctx, what, { note, body }, el) {
  if (note.id !== what.from) {
    const boxes = what.nodes.map((_, i) => boxAt(i * STAGGER, i * STAGGER, 230, 110));
    const others = [...body.children].map(spotOf).filter(Boolean);
    return { boxes, others, lead: boxes[0], moving: [], drawings: [] };
  }
  const found = movingOn(
    ctx,
    body,
    what.nodes.map((n) => n.id),
  );
  const lead = found.moving.find((slot) => slot.contains(el));
  return lead ? { ...found, boxes: found.moving.map(spotOf), lead: spotOf(lead), key: keyOf(lead) } : null;
}

/** What letting go on a map does, with the lines to show and where the item would be on the screen. */
export function dropOnMap(ctx, what, drag, under) {
  const found = mapUnder(ctx, what, under);
  if (!found) return null;
  const { note, body } = found;
  // The items stay as they are for as long as they are dragged.
  const known = drag.maps.get(body) ?? startOf(ctx, what, found, drag.el);
  if (!known) return null;
  drag.maps.set(body, known);
  const { boxes, others, lead } = known;
  const [w, h] = [lead.r - lead.l, lead.b - lead.t];
  const { zoom, at, box } = boxOn(body, drag.copy.place(drag.x, drag.y), w, h);
  const [left, top] = [min(...boxes.map((o) => o.l)), min(...boxes.map((o) => o.t))];
  /** No part of what moves can go over the left or the top of the map. */
  const inside = (one) => boxAt(max(one.l, lead.l - left), max(one.t, lead.t - top), w, h);
  const hasMagnets = !drag.isFree && optionsOf(ctx, note.id).magnets;
  const page = min(body.clientWidth, ctx.ui.scroll.clientWidth / zoom);
  const pulled = hasMagnets
    ? pullTo(inside(box), others, { page, near: NEAR / zoom })
    : { box: inside(box), lines: [] };
  const lines = inside(pulled.box).l === pulled.box.l && inside(pulled.box).t === pulled.box.t ? pulled.lines : [];
  const to = inside(pulled.box);
  const [dx, dy] = [round(to.l - lead.l), round(to.t - lead.t)];
  const wanted = boxes.map((o) => ({ l: o.l + dx, t: o.t + dy, r: o.r + dx, b: o.b + dy }));
  // Nothing is ever put on top of something else.
  const clear = (all, rest) => (all.length === 1 ? [freeSpot(all[0], rest)] : makeWay(all, rest));
  /** The items go to where they were let go, and to what is there by then. */
  const spotsNow = (moving, rest) => {
    const now = moving.map(spotOf);
    const i = max(0, moving.map(keyOf).indexOf(known.key));
    const x = max(lead.l + dx - now[i].l, -min(...now.map((o) => o.l)));
    const y = max(lead.t + dy - now[i].t, -min(...now.map((o) => o.t)));
    return clear(
      now.map((o) => ({ l: o.l + x, t: o.t + y, r: o.r + x, b: o.b + y })),
      rest,
    );
  };
  const isSame = note.id === what.from;
  const choice = isSame
    ? {
        say: words('moveHere', {
          alongWith: alongWith(
            what.nodes.map((n) => n.id),
            known.moving.map(idIn),
          ),
        }),
        run: () => moveOnMap(ctx, what, spotsNow),
      }
    : dropOn(ctx, what, note, drag.alt, () => ({
        at: Object.fromEntries(
          clear(wanted, others).map((o, i) => [what.nodes[i].id, { x: round(o.l), y: round(o.t) }]),
        ),
      }));
  if (!choice?.run) return null;
  const shown = [at.left + (lead.l + dx) * zoom, at.top + (lead.t + dy) * zoom];
  return { choice: isSame && dx === 0 && dy === 0 ? { ...choice, run: () => {} } : choice, lines, body, shown, zoom };
}

/** Shows the lines of the magnets over a map, or takes them away. */
export function drawLines({ doc, hostEl }, drop) {
  let box = hostEl.querySelector('.tk-map-lines');
  if (!drop?.lines.length) return void box?.remove();
  if (!box) {
    box = mk(doc, 'div', 'tk-map-lines');
    box.setAttribute('aria-hidden', 'true');
    hostEl.append(box);
  }
  const [host, at] = [hostEl, drop.body].map((el) => el.getBoundingClientRect());
  const { zoom } = drop;
  box.textContent = '';
  for (const { from, to, kind } of drop.lines) {
    const line = mk(doc, 'span', `is-${kind}${from[1] === to[1] ? ' is-flat' : ''}`);
    const [x, y] = [at.left - host.left + from[0] * zoom, at.top - host.top + from[1] * zoom];
    const [w, h] = [(to[0] - from[0]) * zoom, (to[1] - from[1]) * zoom];
    Object.assign(line.style, { left: `${x}px`, top: `${y}px`, width: `${max(1, w)}px`, height: `${max(1, h)}px` });
    box.append(line);
  }
}
