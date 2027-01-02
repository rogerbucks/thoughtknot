// The order of the items in a note (#3398): earlier, later, first and last, from the menu, with Alt and the up or down
// key, and by letting go of a drag between two items. A note that is sorted stops being sorted and keeps the order that
// was on the screen. Each is one step of Undo.

import { isShownInWords } from './note-embed-line.js';
import { saveOptions, sortOf, sortedBy } from './note-options.js';
import { canHaveViews, showsOthers } from './note-views.js';
import { isMap } from './note-screen-map.js';
import { alongWith, keptTogether } from './note-screen-map-ink.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { holdPlaces } from './note-screen-glide.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { itemCount, untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenOrder', {
  notSorted: 'The note is no longer sorted.',
  moved: 'Moved {what} to {at} of {count}.',
  read: '{what} is now read {at} of {count}.',
  first: 'First',
  main: 'Make it the main item',
  earlier: 'Earlier',
  later: 'Later',
  last: 'Last',
  order: 'Order',
  reading: 'Reading order',
});

const SHOWN_MS = 10_000;
const ITEM = '[data-node-id]';
/** The layouts that show their items one after the other. */
const IN_ORDER = [
  'flow',
  'document',
  'grid',
  'columns',
  'table',
  'main',
  'gallery',
  'overview',
  'fold',
  'checklist',
  'steps',
  'pyramid',
  'cycle',
];

export const placeIn = (local, holder, id) =>
  local.placements.find((p) => !p.deleted_at && p.parent_id === holder && p.child_id === id);

/** Whether this is a note on the screen that shows its items in their order. */
export const isInOrder = (el) =>
  IN_ORDER.some((mode) => el.classList.contains(`layout-${mode}`)) &&
  !el.classList.contains('is-folded') &&
  !el.classList.contains('is-mirror') &&
  // Under headings, the field that groups them says where they go.
  ![...el.querySelectorAll('.tk-g-head, .tk-g-row')].some((one) => one.closest(ITEM) === el);

/** The elements of the items that a note on the screen shows, without what is inside those. */
export const itemsOf = (el) =>
  [...el.querySelectorAll(ITEM)].filter(
    (one) => one.parentElement?.closest(ITEM) === el && !isShownInWords(one) && one.getClientRects?.().length !== 0,
  );

/** The ids of all items that a note shows, also of those that show as a link because they are elsewhere on the screen. */
const shownIn = (ctx, el) => {
  const ids = [...el.querySelectorAll(`${ITEM}, [data-chip-for]`)]
    .filter(
      (one) => one.parentElement?.closest(ITEM) === el && !isShownInWords(one) && one.getClientRects?.().length !== 0,
    )
    .map((one) => one.dataset.nodeId ?? one.dataset.chipFor);
  const { order } = (hasDoneLast(el) && ctx.local.itemsIn.get(el.dataset.nodeId)) || {};
  return order ? ids.sort((a, b) => order.indexOf(a) - order.indexOf(b)) : ids;
};

/** A checklist shows what is done last, whatever its order is. */
const hasDoneLast = (el) => el.classList.contains('layout-checklist');
const doneIn = (el) =>
  new Set(
    itemsOf(el).flatMap((one) => (one.closest('.tk-slot')?.classList.contains('is-done') ? [one.dataset.nodeId] : [])),
  );

/** The items that these can go before or after. In a checklist an item stays with those that are done, or with the others. */
function besideIn(ctx, frame, moved) {
  const shown = shownIn(ctx, frame);
  if (!hasDoneLast(frame)) return shown;
  const done = doneIn(frame);
  return shown.filter((id) => moved.includes(id) || done.has(id) === done.has(moved[0]));
}

/** A spot beside an item of the other kind is the nearest one among its own: the last of the open, or the first done. */
function ownSpot(ctx, frame, moved, spot) {
  const beside = besideIn(ctx, frame, moved);
  if (beside.includes(spot.after ?? spot.before)) return spot;
  const rest = beside.filter((id) => !moved.includes(id));
  if (!hasDoneLast(frame) || rest.length === 0) return spot;
  return doneIn(frame).has(moved[0]) ? { before: rest[0] } : { after: rest.at(-1) };
}

/** The note on the screen. The list of items that are in no area is not a note, so it has no order to change. */
const frameOf = ({ ui, local }, id) =>
  (local.nodes.some((n) => n.id === id) &&
    !showsOthers(local, id) &&
    [...(ui.treeHost.querySelectorAll?.(ITEM) || [])].find(
      (el) => el.dataset.nodeId === id && (isInOrder(el) || isMap(el)),
    )) ||
  null;

/**
 * The order that items would have, or null when they are there already. With `colOf`, going to another column is a
 * change too, also where the order stays the same.
 */
function orderWith(shown, moved, { after = null, before = null }, colOf = () => 0) {
  const own = shown.filter((id) => moved.includes(id));
  const rest = shown.filter((id) => !moved.includes(id));
  const at = rest.indexOf(after ?? before) + (after ? 1 : 0);
  if (own.length === 0 || !rest.includes(after ?? before)) return null;
  const next = rest.toSpliced(at, 0, ...own);
  const isThere = own.every((id) => colOf(id) === colOf(after ?? before)) && next.every((id, i) => id === shown[i]);
  return isThere ? null : next;
}

/** Which column an item is in, where a note shows columns. */
const colsOf = ({ local }, frame) =>
  frame.classList.contains('layout-columns') ? (id) => placeIn(local, frame.dataset.nodeId, id)?.col ?? 0 : undefined;

const layoutOf = (frame) => IN_ORDER.find((mode) => frame.classList.contains(`layout-${mode}`));

/**
 * These items with the ones that a drawing holds together with them. In columns, each column keeps its own. Where they
 * go to one of those, as `spot` says, only they move, because that changes the order under the drawing.
 */
function movingIn(ctx, frame, ids, spot = {}) {
  // On a canvas the reading order says nothing about where things are.
  if (isMap(frame)) return ids;
  const layout = layoutOf(frame);
  const col = colsOf(ctx, frame) ?? (() => 0);
  const cols = ids.map(col);
  const { ids: all } = keptTogether(ctx, frame, ids, layout);
  const more = [...all].filter((id) => !ids.includes(id) && cols.includes(col(id)));
  return more.includes(spot.after ?? spot.before) ? ids : [...ids, ...more];
}

/** Whether letting go there would change anything. */
export function wouldMove(ctx, frame, ids, spot) {
  const moved = movingIn(ctx, frame, ids, spot);
  return orderWith(besideIn(ctx, frame, moved), moved, ownSpot(ctx, frame, moved, spot), colsOf(ctx, frame)) !== null;
}

/**
 * Says to the server where in a note something goes. What an area lists by itself has no place yet, and gets one when
 * something is put after it.
 */
export function spotFor(ctx, frame, wanted, moved = []) {
  const { local } = ctx;
  const { after = null, before = null } = moved.length > 0 ? ownSpot(ctx, frame, moved, wanted) : wanted;
  const { nodeId: holder } = frame.dataset;
  const to = (id) => {
    const place = placeIn(local, holder, id);
    return place ? { id: place.id } : { item: id };
  };
  const shown = shownIn(ctx, frame);
  const last = Math.max(...[after ?? before, ...moved].map((id) => shown.indexOf(id)));
  const isSorted = sortOf(ctx, holder).length > 0;
  const isLoose = shown.slice(0, last + 1).some((id) => !placeIn(local, holder, id));
  const order = isSorted ? shown : isLoose ? shown.slice(0, last + 1) : null;
  return {
    ...(after ? { after: to(after) } : { before: to(before) }),
    ...(order ? { order: order.map(to) } : {}),
    columns: frame.classList.contains('layout-columns'),
  };
}

/** The order to save so that items that an area only lists get the place they show in. Null when another order shows. */
export function orderFor(ctx, frame, ids) {
  const isOther = sortOf(ctx, frame.dataset.nodeId).length > 0 || !isInOrder(frame);
  return isOther ? null : (spotFor(ctx, frame, { after: ids[0] }, ids).order ?? null);
}

/** Changes the order of items in the note they are in. `kept` is what else changes with their places in the same step. */
export async function putInOrder(ctx, { nodes, places: picked, from, kept }, frame, spot) {
  const { doc, hostEl, local } = ctx;
  const own = nodes.map((n) => n.id);
  const ids = movingIn(ctx, frame, own, spot);
  const held = ids.length > own.length ? keptTogether(ctx, frame, own, layoutOf(frame)).places : null;
  const more = ids
    .slice(own.length)
    .flatMap((id) => (held.get(id)?.rev ? held.get(id) : (placeIn(local, from, id) ?? [])));
  const places = [...picked, ...more];
  const next = orderWith(besideIn(ctx, frame, ids), ids, ownSpot(ctx, frame, ids, spot), colsOf(ctx, frame));
  if (!next) return;
  // What is done comes after all that is not.
  const [isDone, count] = [hasDoneLast(frame) && doneIn(frame).has(own[0]), shownIn(ctx, frame).length];
  const above = isDone ? count - next.length : 0;
  const placed = new Set(places.map((p) => p.child_id));
  const body = {
    in: from,
    places: places.map(({ id, rev }) => ({ id, rev })),
    items: ids.filter((id) => !placed.has(id)),
    last: own[0],
    ...spotFor(ctx, frame, spot, ids),
    ...(kept?.length > 0 ? { kept } : {}),
  };
  const isSorted = sortOf(ctx, from).length > 0;
  // The order is the note's own, and to end the sort is a change of the view that is open. Elsewhere both are kept at once.
  const isInView = from === local.activeContainerId && canHaveViews(ctx, from);
  if (isSorted && !isInView) body.sorted = sortedBy(ctx, from);
  holdPlaces(ctx);
  try {
    await ctx.userApi()(`${ctx.coreBase()}/groups/order`, { method: 'POST', body });
  } catch (err) {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage();
    throw err;
  }
  await (isSorted && isInView ? saveOptions(ctx, from, () => ({ sort: [] })) : ctx.loadStage());
  await ctx.onChecked().catch(() => {});
  const at = next.indexOf(nodes.length === 1 ? own[0] : next.find((id) => own.includes(id))) + 1 + above;
  const what = nodes.length === 1 ? `"${nodes[0].title || untitled()}"` : itemCount(nodes.length);
  const sorted = isSorted ? say('notSorted') : '';
  showUndoToast({
    ...{ doc, hostEl, durationMs: SHOWN_MS, onUndo: undoThis(ctx) },
    message: isMap(frame)
      ? say('read', { what, at, count })
      : [say('moved', { what, at, count }), alongWith(own, ids), sorted].filter(Boolean).join(' '),
  });
}

/** Where `way` takes the items: `first`, `earlier`, `later` or `last`. Null when they are there. */
function spotOf(ctx, frame, moved, way) {
  const shown = besideIn(ctx, frame, moved);
  const rest = shown.filter((id) => !moved.includes(id));
  const at = shown.findIndex((id) => moved.includes(id));
  const end = shown.findLastIndex((id) => moved.includes(id));
  if (at < 0 || rest.length === 0) return null;
  const spot = {
    first: { before: rest[0] },
    earlier: { before: shown[at - 1] ?? rest[0] },
    later: { after: shown[end + 1] ?? rest.at(-1) },
    last: { after: rest.at(-1) },
  }[way];
  return orderWith(shown, moved, spot) ? spot : null;
}

/** The same, with what a drawing holds together: first their order under it, and at the end of that all of them. */
function stepOf(ctx, frame, ids, way) {
  const all = movingIn(ctx, frame, ids);
  const alone = spotOf(ctx, frame, ids, way);
  const isInside = alone && all.includes(alone.after ?? alone.before) && (way === 'earlier' || way === 'later');
  return isInside ? alone : (spotOf(ctx, frame, all, way) ?? alone);
}

/** A long note is drawn in several steps. A press waits until its items are there. */
export async function whenDrawn({ local }) {
  for (let i = 0; i < 40 && local.renderer?._queue.length > 0; i += 1) await new Promise((go) => setTimeout(go, 25));
}

/** Moves items one step, or all the way. Presses that come quickly are done one after the other. */
export function moveBy(ctx, readWhat, way) {
  const { local } = ctx;
  const go = () =>
    ctx.screen.run(async () => {
      await whenDrawn(ctx);
      const what = readWhat();
      const frame = what && frameOf(ctx, what.from);
      const ids = what?.nodes.map((n) => n.id);
      const spot = frame && stepOf(ctx, frame, ids, way);
      if (!spot) return;
      await putInOrder(ctx, what, frame, spot);
      const now = frameOf(ctx, what.from);
      const el = now && itemsOf(now).find((one) => one.dataset.nodeId === what.nodes[0].id);
      el?.scrollIntoView?.({ block: 'nearest' });
    });
  local.arranging = (local.arranging ?? Promise.resolve()).then(go);
  return local.arranging;
}

const WAYS = Object.freeze(['first', 'earlier', 'later', 'last']);

/** The rows in the menu of an item, or of several that are selected. */
export function orderRows(ctx, body, { target, nodes, places, from }) {
  const { doc } = ctx;
  const frame = frameOf(ctx, from);
  const ids = nodes.map((n) => n.id);
  if (!frame || itemsOf(frame).length < 2 || itemsOf(frame).every((el) => !ids.includes(el.dataset.nodeId))) return;
  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('order'));
  const isMain = frame.classList.contains('layout-main');
  for (const way of WAYS) {
    const label = say(isMain && way === 'first' ? 'main' : way);
    const isThere = !stepOf(ctx, frame, ids, way);
    const run = () => moveBy(ctx, () => ({ nodes, places, from }), way);
    seg.appendChild(menuRow(doc, { key: `${target}-order-${way}`, label, disabled: isThere, run }));
  }
  body.append(menuHeading(doc, isMap(frame) ? say('reading') : say('order')), seg);
}
