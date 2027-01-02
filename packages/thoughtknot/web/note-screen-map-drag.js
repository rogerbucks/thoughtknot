// Dragging items on a map (#3398). They go anywhere, and magnets pull them gently into line with the others. A thin line
// shows what they lined up with. With Ctrl or Command held there are no magnets.

import { boxAt, freeSpots, pullTo } from './item-map.js';
import { isOnItsWay, leftOutOn, showAt, showBack, spotOf } from './item-place.js';
import { turnedAround } from './item-turn.js';
import { optionsOf } from './note-options.js';
import { showsOthers } from './note-views.js';
import { bodyOf, boxOn, idIn, isMap, keyOf, moveOnMap, movingOn } from './note-screen-map.js';
import { alongWith } from './note-screen-map-ink.js';
import { showWaiting } from './note-screen-hold.js';
import { linesAlong } from './note-screen-lines.js';
import { mk } from './note-screen-menus.js';
import { dropOn } from './note-screen-move.js';
import { canTakeItems } from './note-screen-used.js';
import { wordsFor } from './words.js';

const words = wordsFor('noteScreenMapDrag', {
  moveHere: 'Move here',
  moveHereAlso: 'Move here. {also}',
});

const ITEM = '[data-node-id]';
/** How near, in pixels on the screen, something has to be for the magnets to pull. */
export const NEAR = 6;
/** Where several items go that were not on a map before: each a little further than the last. */
const STAGGER = 28;
const { max, min, round } = Math;

/** After the next picture on the screen, or a little later in a window that is not seen. Saving takes longer than that. */
const painted = () =>
  new Promise((go) => {
    if (!globalThis.requestAnimationFrame) return void go();
    setTimeout(go, 50);
    requestAnimationFrame(() => setTimeout(go, 0));
  });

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
  const body = note && !showsOthers(ctx.local, note.id) && !turnedAround(found) && bodyOf(found);
  return body && (note.id === what.from || canTakeItems(ctx, note)) ? { note, body } : null;
}

/** What moves on the map: the items that are there already with what goes with them, or the ones that come to it. */
function startOf(ctx, what, { note, body }, el) {
  if (note.id !== what.from) {
    const boxes = what.nodes.map((_, i) => boxAt(i * STAGGER, i * STAGGER, 230, 110));
    const seen = [...body.children].map(spotOf).filter(Boolean);
    return { boxes, seen, others: [...seen, ...leftOutOn(body)], lead: boxes[0], moving: [] };
  }
  const found = movingOn(
    ctx,
    body,
    what.nodes.map((n) => n.id),
  );
  const lead = found.moving.find((slot) => slot.contains(el));
  // The magnets don't pull to what a filter leaves out, because nobody can see why.
  const seen = found.others.filter((box) => !box.isLeftOut);
  const isLate = found.moving.some(isOnItsWay);
  return lead
    ? { ...found, isOnItsWay: isLate, seen, boxes: found.moving.map(spotOf), lead: spotOf(lead), key: keyOf(lead) }
    : null;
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
  const { boxes, seen, others, lead } = known;
  const [w, h] = [lead.r - lead.l, lead.b - lead.t];
  const { zoom, at, box } = boxOn(body, drag.copy.place(drag.x, drag.y), w, h);
  const hasMagnets = !drag.isFree && optionsOf(ctx, note.id).magnets;
  const page = min(body.clientWidth, ctx.ui.scroll.clientWidth / zoom);
  const { box: to, lines } = hasMagnets ? pullTo(box, seen, { page, near: NEAR / zoom }) : { box, lines: [] };
  const [dx, dy] = [round(to.l - lead.l), round(to.t - lead.t)];
  const wanted = boxes.map((o) => ({ l: o.l + dx, t: o.t + dy, r: o.r + dx, b: o.b + dy }));
  /** The items go to where they were let go, and to what is there by then. */
  const spotsNow = (moving, rest) => {
    const now = moving.map(spotOf);
    const i = max(0, moving.map(keyOf).indexOf(known.key));
    const [x, y] = [lead.l + dx - now[i].l, lead.t + dy - now[i].t];
    // Nothing is ever put on top of something else.
    return freeSpots(
      now.map((o) => ({ l: o.l + x, t: o.t + y, r: o.r + x, b: o.b + y })),
      rest,
    );
  };
  const isSame = note.id === what.from;
  const also = alongWith(
    what.nodes.map((n) => n.id),
    known.moving.map(idIn),
  );
  // One that was still on its way from here to another place when it was picked up has to be saved here again.
  const stays = isSame && dx === 0 && dy === 0 && !known.isOnItsWay;
  const choice = isSame
    ? {
        say: words(also ? 'moveHereAlso' : 'moveHere', { also }),
        run: async () => {
          try {
            await painted();
            // The drop before this one can have been saved while this one was held, and then the items have other versions.
            showWaiting(ctx);
            await moveOnMap(ctx, what, spotsNow);
          } finally {
            showBack(known.moving);
            ctx.ui.itemBar.style.visibility = '';
            linesAlong(ctx, null);
          }
        },
        /** It is there at once, and not only when it is saved and read again. */
        show() {
          const to = spotsNow(known.moving, others);
          known.moving.forEach((slot, i) => showAt(slot, { l: round(to[i].l), t: round(to[i].t) }));
          // Its bar comes back when it has been placed.
          ctx.ui.itemBar.style.visibility = 'hidden';
          return new Map(known.moving.map((slot, i) => [idIn(slot), to[i]]));
        },
      }
    : dropOn(ctx, what, note, drag.alt, () => ({
        at: Object.fromEntries(
          freeSpots(wanted, others).map((o, i) => [what.nodes[i].id, { x: round(o.l), y: round(o.t) }]),
        ),
      }));
  if (!choice?.run) return null;
  const moved = isSame ? new Map(known.moving.map((slot, i) => [idIn(slot), wanted[i]])) : null;
  const shown = [at.left + (lead.l + dx) * zoom, at.top + (lead.t + dy) * zoom];
  return {
    // Back in its own place nothing is saved or drawn again, so nothing may be shown as on its way either.
    choice: stays ? { say: choice.say, run: () => {} } : choice,
    lines,
    at,
    shown,
    zoom,
    moved,
  };
}

/** Shows the lines of the magnets over a map, or takes them away. */
export function drawLines({ doc, hostEl }, drop, host = hostEl.getBoundingClientRect()) {
  let box = hostEl.querySelector('.tk-map-lines');
  if (!drop?.lines.length) return void box?.remove();
  if (!box) {
    box = mk(doc, 'div', 'tk-map-lines');
    box.setAttribute('aria-hidden', 'true');
    hostEl.append(box);
  }
  const { zoom, at = drop.body.getBoundingClientRect() } = drop;
  box.textContent = '';
  for (const { from, to, kind } of drop.lines) {
    const line = mk(doc, 'span', `is-${kind}${from[1] === to[1] ? ' is-flat' : ''}`);
    const [x, y] = [at.left - host.left + from[0] * zoom, at.top - host.top + from[1] * zoom];
    const [w, h] = [(to[0] - from[0]) * zoom, (to[1] - from[1]) * zoom];
    Object.assign(line.style, { left: `${x}px`, top: `${y}px`, width: `${max(1, w)}px`, height: `${max(1, h)}px` });
    box.append(line);
  }
}
