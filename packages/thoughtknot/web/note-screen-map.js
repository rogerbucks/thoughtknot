// Moving items on a map (#3398): with the arrow keys and Alt, from the menu, and all of them when the space between them
// changes. A change also keeps every other item where it shows, so that nothing on a map moves by itself later. Each is
// one step of Undo. Dragging is in `note-screen-map-drag.js`.

import { boxAt, makeWay, spread, stepTo } from './item-map.js';
import { insetOf, leftOutOn, restOf, sizeInColumn, spotOf } from './item-place.js';
import { placeFor, sizePatch } from './item-size.js';
import { showsOthers } from './note-views.js';
import { takeAll } from './note-views-held.js';
import { optionsOf, setOptions, spaceRow } from './note-options.js';
import { alongWith, behindOn, inkBody, keptTogether, ringsOn } from './note-screen-map-ink.js';
import { menuHeading, menuRow, mk } from './note-screen-menus.js';
import { holdPlaces } from './note-screen-glide.js';
import { undoThis } from './note-screen-undo.js';
import { showUndoToast } from './uxin-capture-and-tabs.js';
import { itemCount, untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteScreenMap', {
  moved: 'Moved {what}.',
  left: 'Left',
  up: 'Up',
  down: 'Down',
  right: 'Right',
  noRoom_left: 'There is no room to move it left.',
  noRoom_up: 'There is no room to move it up.',
  noRoom_down: 'There is no room to move it down.',
  noRoom_right: 'There is no room to move it right.',
  moveMap: 'Move on the canvas',
  changedSpaceBetween: 'Changed the space between the items.',
  magnets: 'Magnets',
  lineItemsUp: 'line things up',
});

const SHOWN_MS = 10_000;
/** After this long without another one, a key is no longer held down. */
const HELD_MS = 600;
const ITEM = '[data-node-id]';
/** One step in pixels, from the menu and with a key. */
const STEP = Object.freeze({ menu: 40, key: 10 });
const { max, min, round } = Math;

export const isMap = (el) =>
  el.classList.contains('layout-spatial') && !el.classList.contains('is-folded') && !el.classList.contains('is-mirror');
export const bodyOf = (el) => [...el.children].find((one) => one.classList.contains('layout-body-spatial')) ?? null;
/** The boxes of the items on a map that have a place there. */
export const slotsOf = (body) => [...body.children].filter((slot) => spotOf(slot));
export const idIn = (slot) => placeFor(slot).child_id;

/** The map on the screen that a note is shown as, or null. */
export function mapFor({ ui, local }, id) {
  // What a view shows from another note is put in its place there.
  if (!local.nodes.some((n) => n.id === id) || showsOthers(local, id)) return null;
  const all = [...(ui.treeHost.querySelectorAll?.(ITEM) ?? [])];
  const el = all.find((one) => one.dataset.nodeId === id && isMap(one));
  return el ? bodyOf(el) : null;
}

/** Tells the places of a map apart, because an item can be in a note twice. One that has no place goes by its item. */
export const keyOf = (slot) => (placeFor(slot).rev ? placeFor(slot).id : idIn(slot));
/** What is stored of the place that a box shows. */
export const storedFor = ({ local }, slot) => local.placements.find((p) => p.id === placeFor(slot).id && !p.deleted_at);

/** A long note is drawn in several steps. A change waits until its items are there. */
async function whenDrawn({ local }) {
  for (let i = 0; i < 40 && local.renderer?._queue.length > 0; i += 1) await new Promise((go) => setTimeout(go, 25));
}

/**
 * The map as it is now. The change before this one, or one from another device, can have drawn it again since the user
 * pressed or let go, and where things were then is not to be saved over it.
 */
export async function mapNow(ctx, id) {
  await whenDrawn(ctx);
  const body = mapFor(ctx, id);
  if (!body) throw new Error('This note is no longer a canvas.');
  return body;
}

/**
 * What to save on a map: `own` has the changes by `keyOf`, and every other item is kept where it shows. The ones that
 * the user changed come last, in the order of `own`, because the last one names the step.
 */
export function changesOn(ctx, body, own) {
  const stored = new Map(ctx.local.placements.flatMap((p) => (p.deleted_at ? [] : [[p.id, p]])));
  const rows = slotsOf(body).flatMap((slot) => {
    const { id, rev, child_id: item } = placeFor(slot);
    const place = stored.get(id);
    const { l, t } = spotOf(slot);
    const isKept = place && place.x === l && place.y === t;
    const key = keyOf(slot);
    const inColumn = sizeInColumn(placeFor(slot));
    const size = Object.keys(inColumn).length > 0 ? sizePatch(place ?? {}, inColumn, false) : {};
    const patch = { ...(isKept ? {} : { x: round(l), y: round(t), ...size }), ...own.get(key) };
    if (Object.keys(patch).length === 0) return [];
    // With the version that is on the screen, so that a change since is not lost.
    // What an area lists has no place that is stored, so it has no version either.
    return [{ key, place: rev ? { id, rev, patch } : null, item: { item, patch } }];
  });
  const nth = [...own.keys()];
  rows.sort((a, b) => nth.indexOf(a.key) - nth.indexOf(b.key));
  return {
    in: body.parentElement.dataset.nodeId,
    last: nth.at(-1),
    places: rows.flatMap(({ place }) => (place ? [place] : [])),
    items: rows.flatMap(({ place, item }) => (place ? [] : [item])),
  };
}

/**
 * The drawings from before they remembered what they are on, moved as far as that goes, whether the user moves it or it
 * makes way for something that got larger. The others follow by themselves.
 */
function drawingsAlong(ctx, body, own) {
  // A note that the words of this one show is among them, and has no place on the canvas.
  const isMoving = (slot) => Boolean(spotOf(slot)) && (own.has(keyOf(slot)) || spotOf(slot) !== restOf(slot));
  return behindOn(ctx, body.parentElement, restOf, isMoving).flatMap(({ id, slots }) => {
    const by = ['l', 't'].map((way, n) => {
      // One that turns on the spot takes nothing along.
      const cornerOf = (box, at = box[way]) => round(at + insetOf(box)[n]);
      const to = (slot) => cornerOf(spotOf(slot), own.get(keyOf(slot))?.[n === 0 ? 'x' : 'y']);
      return min(...slots.map(to)) - min(...slots.map((slot) => cornerOf(restOf(slot))));
    });
    return by.some((n) => n !== 0) ? [inkBody(ctx, id, by)] : [];
  });
}

/** Saves changes of one map, inside `screen.run`, which makes it one step of Undo. All of it is saved, or nothing. */
export async function saveOnMap(ctx, body, own, { message, ...more }) {
  const { doc, hostEl } = ctx;
  const change = { ...changesOn(ctx, body, own), ...more, drawings: drawingsAlong(ctx, body, own) };
  try {
    if (change.places.length + change.items.length > 0) {
      await ctx.userApi()(`${ctx.coreBase()}/groups/size`, { method: 'POST', body: change });
    }
  } finally {
    // What is on the screen may be out of date, so the next try starts from what is there now.
    await ctx.loadStage({ moved: true });
  }
  await ctx.onChecked().catch(() => {});
  showUndoToast({ ...{ doc, hostEl, durationMs: SHOWN_MS, onUndo: undoThis(ctx) }, message });
}

/** Whether an item moves when these do, because a drawing over several keeps those together. */
function movesWith(ctx, body, ids, found) {
  const { slots: held } = keptTogether(ctx, body.parentElement, ids, 'spatial', found);
  return (slot) => held.has(slot) || ids.includes(idIn(slot));
}

/** The items that move when these do, and the boxes of all others. */
export function movingOn(ctx, body, ids) {
  const slots = slotsOf(body);
  const isMoving = movesWith(ctx, body, ids);
  const others = slots.filter((slot) => !isMoving(slot)).map(spotOf);
  return { moving: slots.filter(isMoving), others: [...others, ...leftOutOn(body)] };
}

/**
 * Moves items of a map together, with the drawings that hold them together. `toBoxes` says where they go, from where they
 * and the others are now, or null when there is no room.
 */
export async function moveOnMap(ctx, { nodes, from }, toBoxes) {
  const body = await mapNow(ctx, from);
  const ids = nodes.map((n) => n.id);
  const { moving, others } = movingOn(ctx, body, ids);
  const boxes = moving.length > 0 ? toBoxes(moving, others) : null;
  if (!boxes) return false;
  const spots = moving.map((slot, i) => [slot, { x: round(boxes[i].l), y: round(boxes[i].t) }]);
  // The first that was picked names the step.
  spots.sort(([a], [b]) => (idIn(a) === ids[0]) - (idIn(b) === ids[0]));
  const own = new Map(spots.map(([slot, spot]) => [keyOf(slot), spot]));
  const what = nodes.length === 1 ? `"${nodes[0].title || untitled()}"` : itemCount(nodes.length);
  await saveOnMap(ctx, body, own, {
    message: [say('moved', { what }), alongWith(ids, moving.map(idIn))].filter(Boolean).join(' '),
  });
  return true;
}

const WAYS = Object.freeze([
  ['left', -1, 0],
  ['up', 0, -1],
  ['down', 0, 1],
  ['right', 1, 0],
]);
export const KEYS = Object.freeze({ ArrowLeft: 'left', ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'right' });

/** One step further than `far` steps from where items are, in one direction. What is in the way is passed. */
function stepFrom(moving, others, [dx, dy], by, far) {
  const [x, y] = [dx * by * far, dy * by * far];
  const from = moving.map(spotOf).map(({ l, t, r, b }) => ({ l: l + x, t: t + y, r: r + x, b: b + y }));
  return stepTo(from, others, dx * by, dy * by);
}

const wayOf = (way) => WAYS.find(([key]) => key === way).slice(1);

/** Moves items one step, after as many at once as `farOf` says from where they are. Less than none is to stay. Presses that come quickly are done one after the other. */
export function nudge(ctx, readWhat, way, by = STEP.key, farOf = () => 0) {
  const { local } = ctx;
  const go = () =>
    ctx.screen.run(async () => {
      await whenDrawn(ctx);
      const what = readWhat();
      if (!what || !mapFor(ctx, what.from)) return;
      let isThere = false;
      const isDone = await moveOnMap(ctx, what, (moving, others) => {
        const far = farOf(moving);
        isThere = far < 0;
        if (isThere) return null;
        const boxes = stepFrom(moving, others, wayOf(way), by, far);
        if (boxes) holdPlaces(ctx);
        return boxes;
      });
      if (isThere) return;
      if (!isDone) return void ctx.setStatus?.(say(`noRoom_${way}`));
      const now = mapFor(ctx, what.from);
      const slot = now && slotsOf(now).find((one) => idIn(one) === what.nodes[0].id);
      slot?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
  local.arranging = (local.arranging ?? Promise.resolve()).then(go);
  return local.arranging;
}

/**
 * For a key that is held down: the items go along on the screen, and are saved once, when it is let go. A key that was let
 * go in another window tells nobody, so it also ends when no more comes.
 */
export function holdNudge(ctx, readWhat, way) {
  const { local } = ctx;
  const [dx, dy] = wayOf(way);
  if (local.holding?.way !== way) void local.holding?.end();
  const held = (local.holding ??= {
    ...{ way, goal: null, slots: new Set(), timer: null },
    /** How many steps it is from here to where they show. The save of the first press can have moved them since. */
    far([slot]) {
      const { goal } = held;
      if (!goal) return 0;
      const { l, t } = spotOf(slot);
      return round(((goal.l - l) * dx + (goal.t - t) * dy) / STEP.key);
    },
    end() {
      clearTimeout(held.timer);
      local.holding = null;
      for (const slot of held.slots) slot.style.translate = '';
      return held.goal && nudge(ctx, readWhat, way, STEP.key, (moving) => held.far(moving) - 1);
    },
  });
  clearTimeout(held.timer);
  held.timer = setTimeout(() => void held.end(), HELD_MS);
  const what = readWhat();
  const body = what && mapFor(ctx, what.from);
  if (!body) return;
  const ids = what.nodes.map((n) => n.id);
  const { moving, others } = movingOn(ctx, body, ids);
  const to = moving.length > 0 && stepFrom(moving, others, wayOf(way), STEP.key, held.far(moving));
  if (!to) return;
  [held.goal] = to;
  const by = [to[0].l - spotOf(moving[0]).l, to[0].t - spotOf(moving[0]).t];
  // The save of the first press can have drawn the canvas again.
  for (const slot of moving) {
    held.slots.add(slot);
    slot.style.translate = by.map((n) => `${n}px`).join(' ');
  }
}

/** The rows in the menu of an item on a map, or of several that are selected. */
export function mapRows(ctx, body, { target, nodes, places, from }) {
  const { doc } = ctx;
  const map = mapFor(ctx, from);
  if (!map || !slotsOf(map).some((slot) => nodes.some((n) => n.id === idIn(slot)))) return;
  const seg = mk(doc, 'div', 'tk-nm-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', say('moveMap'));
  for (const [way] of WAYS) {
    const run = () => nudge(ctx, () => ({ nodes, places, from }), way, STEP.menu);
    seg.appendChild(menuRow(doc, { key: `${target}-map-${way}`, label: say(way), run }));
  }
  body.append(menuHeading(doc, say('moveMap')), seg);
}

/** The items of a map, those that a drawing holds together as one. */
export function groupsOn(ctx, body) {
  const slots = slotsOf(body);
  const groups = [];
  const done = new Set();
  // Once for all of them. For each item again, a full canvas takes half a second (#3940).
  const found = ringsOn(ctx, body.parentElement, 'spatial');
  for (const slot of slots) {
    if (done.has(slot)) continue;
    const moving = slots.filter(movesWith(ctx, body, [idIn(slot)], found));
    for (const one of moving) done.add(one);
    groups.push({ slots: moving });
  }
  return groups;
}

/** Where items go when the space between them changes. Those under one drawing stay as they are to each other. */
function spreadGroups(groups, by, away) {
  const all = groups.map(({ slots }) => slots.map(spotOf));
  const around = all.map((boxes) => ({
    ...{ l: min(...boxes.map((o) => o.l)), t: min(...boxes.map((o) => o.t)) },
    ...{ r: max(...boxes.map((o) => o.r)), b: max(...boxes.map((o) => o.b)) },
  }));
  const wanted = spread(around, by);
  const order = groups.map((_, i) => i).sort((a, b) => wanted[a].t - wanted[b].t || wanted[a].l - wanted[b].l);
  const done = [...away];
  const out = [];
  for (const i of order) {
    const [dx, dy] = [wanted[i].l - around[i].l, wanted[i].t - around[i].t];
    // A drawing can go round an item that it does not hold, and then the two can come together.
    out[i] = makeWay(
      all[i].map((o) => ({ l: o.l + dx, t: o.t + dy, r: o.r + dx, b: o.b + dy })),
      done,
    );
    done.push(...out[i]);
  }
  return out;
}

/** Makes the space between all items of a map larger or smaller. The items keep their sizes. */
export function spaceMap(ctx, note, space) {
  if (!mapFor(ctx, note.id) || space === optionsOf(ctx, note.id).space) return null;
  return ctx.screen.run(async () => {
    const body = await mapNow(ctx, note.id);
    const groups = groupsOn(ctx, body);
    const boxes = spreadGroups(groups, space / optionsOf(ctx, note.id).space, leftOutOn(body));
    const own = new Map();
    groups.forEach((group, i) => {
      group.slots.forEach((slot, j) => own.set(keyOf(slot), { x: round(boxes[i][j].l), y: round(boxes[i][j].t) }));
    });
    holdPlaces(ctx);
    const options = spaceRow(ctx, note.id, space);
    takeAll(ctx);
    await saveOnMap(ctx, body, own, { message: say('changedSpaceBetween'), options });
  });
}

/** The switch for the magnets, in the menu of a note that is a map or that has drawings. */
export function magnetRow(ctx, body, { note, key }) {
  const hasInk = note.id === ctx.local.activeContainerId && ctx.drawings?.any();
  if (!(mapFor(ctx, note.id) || hasInk) || !ctx.userApi()) return;
  const { magnets } = optionsOf(ctx, note.id);
  const run = () => setOptions(ctx, note.id, () => ({ magnets: !magnets }));
  body.append(menuRow(ctx.doc, { key, label: say('magnets'), hint: say('lineItemsUp'), checked: magnets, run }));
}

/** Where an item of `w` by `h` is, when its top left corner is at a place on the screen. */
export function boxOn(body, [left, top], w, h) {
  const at = body.getBoundingClientRect();
  const zoom = at.width / body.offsetWidth || 1;
  return { zoom, at, box: boxAt((left - at.left) / zoom, (top - at.top) / zoom, w, h) };
}
