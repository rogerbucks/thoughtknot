// Where the items of a map are on the screen (#3398). What is stored is where the user put them. When one has grown, or a
// new one has no place yet, those that would be under another make way downwards, and are kept there with the next change.

import { MAP, boxAt, isSettled, settle } from './item-map.js';
import { roundOf, turnOfBox } from './item-turn.js';

/** An item that has no height of its own is this high at most, and opens for reading when it is pointed at. */
export const SHORT = 110;
const PAD = 40;
/** How wide writing is that was not put anywhere yet, where there is room. */
const PAGE = 640;
/** Between two of those. */
const BETWEEN = 16;
/** So much over the start still shows, in the room that is around every note. */
const EDGE = 8;
const { max, min, round } = Math;

const starts = new WeakMap();
const boxes = new WeakMap();
const blocks = new WeakMap();
const followers = new WeakMap();
const insets = new WeakMap();
const spots = new WeakMap();
const reaches = new WeakMap();
const led = new WeakMap();
const rooms = new WeakMap();
const columned = new WeakMap();
const rested = new WeakMap();
const versions = new WeakMap();
/** The items of a canvas and their boxes, where none of them had to make way when they were last placed. */
const calm = new WeakMap();
const shown = new Set();
/** Where items go that were let go, by the ids of their places, until that is saved. */
const goals = new Map();
const tried = new WeakSet();
/** How large each place on a canvas was when it last showed, by its id: the item itself, and the box round it. */
const sizes = new Map();
/** The places of each note that a filter leaves out, by the id of the note. */
const leftOut = new Map();
const widths = new WeakMap();
const scales = new WeakMap();
/** How large everything in an item of a canvas shows. */
export const scaleOn = (slot) =>
  slot.parentElement?.classList.contains('layout-body-spatial') ? (scales.get(slot) ?? 1) : 1;
const isNumber = (n) => typeof n === 'number';

/** Where an item of a map shows, in the map's own pixels. For one that is turned it is the box round it. */
export const spotOf = (slot) => boxes.get(slot) ?? null;

/** Where the corner of an item is in the box round it, which is another place only for one that is turned. */
export const insetOf = (box) => insets.get(box) ?? [0, 0];

/** Where it showed before others had to make way for one that is being changed now. */
export const restOf = (slot) => rested.get(slot) ?? spotOf(slot);

const hasPlace = ({ x, y }) => isNumber(x) && isNumber(y);

/**
 * An item that was not put anywhere yet stands in a column as wide as a page (#3528), all of it in sight. Where a drawing
 * from before that is on the canvas, items keep the places that it was drawn over.
 */
export function standIn(place, body) {
  if (tried.has(place)) return;
  if (!place || hasPlace(place) || body.parentElement?.classList.contains('had-places'))
    return void columned.delete(place);
  columned.set(place, widths.get(body.parentElement) ?? pageIn(body));
}

function pageIn(body) {
  const room = body.closest?.('.tk-note-scroll')?.clientWidth;
  return room ? max(MAP.width, min(PAGE, room - 2 * PAD)) : PAGE;
}

/** Keeps the column as wide as it was when something was drawn over it. Null lets it go by the room that there is. */
export const holdColumn = (note, width) => void (width ? widths.set(note, width) : widths.delete(note));

/** How wide the column of a canvas is now. */
export const columnOf = (body) => widths.get(body.parentElement) ?? pageIn(body);

/** An item of the column that is shown in another size, before that is saved, keeps what the column gave it. */
export function goOnInColumn(from, to) {
  if (!columned.has(from)) return;
  columned.set(to, columned.get(from));
  tried.add(to);
}

/** What the size of such an item is, to keep it once it gets a place. Nothing for all others. */
export const sizeInColumn = (place) =>
  columned.has(place)
    ? { ...(place.w > 0 ? {} : { w: columned.get(place) }), ...(place.h > 0 ? {} : { fit: true }) }
    : {};

/** How wide and high an item of a map is. The height is null for a short one, and `fit` for all of its contents. */
export const mapSizeOf = (place, look) => ({
  w: place?.w > 0 ? place.w : (columned.get(place) ?? MAP.width),
  h: look.fit || (columned.has(place) && !(place.h > 0)) ? 'fit' : place?.h > 0 ? place.h : null,
});

/** Gives an item of a map its size. It gets its place once all of them have one. */
export function sizeOnMap(slot, { w, h }, isShut, scale = 1) {
  const px = !isShut && isNumber(h) ? h : null;
  slot.style.width = `${w}px`;
  slot.style.setProperty?.('--tk-slot-h', `${px ?? SHORT * scale}px`);
  scales.set(slot, scale);
  slot.classList.toggle('is-fit', h === 'fit' || isShut);
  return px;
}

/** Says which items of a map make way together: lists of their boxes. An item can be in two, and then all of those do. */
export function holdBlocks(note, lists) {
  const all = new Map();
  lists.forEach((list, i) => {
    const same = new Set(list.map((slot) => all.get(slot)).filter((n) => n !== undefined));
    for (const [slot, n] of all) if (same.has(n)) all.set(slot, i);
    for (const slot of list) all.set(slot, i);
  });
  blocks.set(note, all);
}

/** Says which places of a note a filter leaves out. On a canvas nothing goes where they are, or they would clash later. */
export const holdLeftOut = (id, places) => void (places.length > 0 ? leftOut.set(id, places) : leftOut.delete(id));

/** The boxes of the items that are on this canvas, and that a filter leaves out. */
export const leftOutOn = (body) =>
  (leftOut.get(body.parentElement?.dataset?.nodeId) ?? []).filter(hasPlace).map((place) => {
    const [w, h] = sizes.get(place.id)?.round ?? [place.w > 0 ? place.w : MAP.width, place.h > 0 ? place.h : SHORT];
    return { ...boxAt(place.x, place.y, w, h), isLeftOut: true };
  });

/**
 * Runs `measure` with the note at 100%. In a smaller one words wrap in another way and edges are thicker, so items would
 * seem to be higher, and those below would make way for that.
 */
function atFullSize(body, measure) {
  const host = body.closest?.('.tk-tree-host');
  const scroll = body.closest?.('.tk-note-scroll');
  const { zoom, width } = host?.style ?? {};
  if (!zoom) return measure();
  const [left, top] = [scroll?.scrollLeft, scroll?.scrollTop];
  Object.assign(host.style, { zoom: '', width: '' });
  try {
    return measure();
  } finally {
    Object.assign(host.style, { zoom, width });
    if (scroll) Object.assign(scroll, { scrollLeft: left, scrollTop: top });
  }
}

/** Shows an item of a map somewhere else than in its place (#3962). */
export function showAt(slot, { l, t }) {
  const { l: wasL, t: wasT } = spotOf(slot);
  slot.style.translate = `${l - wasL}px ${t - wasT}px`;
  shown.add(slot);
}

/** Whether it shows where it was let go, and has not got its place there yet. */
export const isOnItsWay = (slot) => shown.has(slot);

export function showBack(slots) {
  for (const slot of slots) if (shown.delete(slot)) slot.style.translate = '';
}

/**
 * Shows items where they were let go until that is saved, also where the note is drawn again for another one meanwhile.
 * `places` has the id of each item's place, its box on the screen and where it goes. Gives what ends it.
 */
export function showGoing(places) {
  const mine = places.map(({ id, slot, to }) => {
    const goal = { slot, to, isOver: false };
    goals.set(id, goal);
    showAt(slot, to);
    return [id, goal];
  });
  return ({ isOwed = false } = {}) => {
    for (const [id, goal] of mine) {
      // It was let go somewhere else since.
      if (goals.get(id) !== goal) continue;
      goal.isOver = true;
      // While the screen waits to show what was saved, its old place would be the wrong one.
      if (isOwed) continue;
      goals.delete(id);
      showBack([goal.slot]);
    }
  };
}

/** Those that are on their way, in the boxes that they have now. */
function goOn(slots, placeOf) {
  if (goals.size === 0) return;
  for (const slot of slots) {
    const { id } = placeOf(slot);
    const goal = goals.get(id);
    if (!goal) continue;
    if (goal.isOver) goals.delete(id);
    else {
      if (goal.slot !== slot) showBack([goal.slot]);
      goal.slot = slot;
      showAt(slot, goal.to);
    }
  }
}

/** Goes up each time the items of a map get their places, so what was worked out from those is known to be old. */
export const versionOf = (body) => versions.get(body) ?? 0;

/** Runs each time the items of this note got their places on a map. There is one for each `name`. */
export function whenPlaced(note, run, name = 'ink') {
  if (!followers.has(note)) followers.set(note, new Map());
  followers.get(note).set(name, run);
}

/** How high an item of a map is. One that is pointed at is open for reading, which is not its height. */
export function highOf(slot) {
  const own = slot.offsetHeight || 0;
  if (slot.classList.contains('has-height') || slot.classList.contains('is-fit')) return own;
  return min(slot.firstElementChild?.offsetHeight || own, SHORT) * scaleOn(slot);
}

/** How large each item is, as it was when they were last placed. Null when that is not known of all of them. */
function sizesKept(slots, placeOf) {
  const all = slots.map((slot) => boxes.has(slot) && sizes.get(placeOf(slot).id)?.own);
  return all.every(Boolean) ? all : null;
}

/**
 * Puts every item in its place. All are measured before any is moved. `first` are being changed, and stay. Where they
 * `onlyMoved` they are as large as they were, and measuring would make the browser lay out the page for it.
 */
export function placeOnMap(body, slots, placeOf, { first = [], onlyMoved = false } = {}) {
  const block = blocks.get(body.parentElement);
  const highs =
    (onlyMoved && sizesKept(slots, placeOf)) ||
    atFullSize(body, () => slots.map((slot) => [slot.offsetWidth || MAP.width, highOf(slot)]));
  const all = slots.map((slot, i) => {
    const { id, x, y } = placeOf(slot);
    if (!starts.has(slot))
      starts.set(
        slot,
        [slot.style.left, slot.style.top].map((at) => parseFloat(at) || 0),
      );
    const [left, top] = starts.get(slot);
    // One that the focus hides has no height, and it still keeps its place.
    const own = highs[i][1] > 0 ? highs[i] : (sizes.get(id)?.own ?? highs[i]);
    const size = turnOfBox(slot) ? roundOf(...own, turnOfBox(slot)) : own;
    if (id && size[1] > 0) sizes.set(id, { own, round: size });
    const box = boxAt(isNumber(x) ? x : left, isNumber(y) ? y : top, ...size);
    const isPlaced = isNumber(x) && isNumber(y);
    return {
      ...box,
      inset: own.map((n, i) => (size[i] - n) / 2),
      isPlaced,
      inColumn: columned.has(placeOf(slot)),
      isFirst: first.includes(slot),
      block: block?.get(slot),
    };
  });
  // Those that have a place keep it. How high the left out ones are is not always known, so they push nothing away.
  let top = max(0, ...[...all.filter((box) => box.isPlaced), ...leftOutOn(body)].map(({ b }) => b)) + PAD;
  all.forEach((box, i) => {
    if (!box.inColumn || box.isPlaced) return;
    // While another one is being changed, the column does not close up or start somewhere else.
    const was = first.length > 0 ? rested.get(slots[i]) : null;
    Object.assign(box, boxAt(was?.l ?? PAD, was?.t ?? top, box.r - box.l, box.b - box.t));
    top = max(top, box.b + BETWEEN);
  });
  const was = calm.get(body);
  const isCalm = was?.slots.every((slot, i) => slot === slots[i]) && isSettled(all, was.all);
  const at = isCalm ? all.map(({ l, t, r, b }) => ({ l, t, r, b })) : settle(all);
  const stays = at.every(({ l, t }, i) => l === all[i].l && t === all[i].t);
  calm.set(body, stays ? { slots, all } : null);
  showBack(slots);
  slots.forEach((slot, i) => {
    const box = boxes.get(slot);
    // Those that stay are left alone, so that the browser has less to lay out.
    if (isCalm && box && !turnOfBox(slot) && ['l', 't', 'r', 'b'].every((side) => box[side] === at[i][side]))
      at[i] = box;
    else {
      boxes.set(slot, at[i]);
      slot.style.left = `${at[i].l + all[i].inset[0]}px`;
      slot.style.top = `${at[i].t + all[i].inset[1]}px`;
    }
    insets.set(at[i], all[i].inset);
    if (first.length === 0) rested.set(slot, at[i]);
  });
  goOn(slots, placeOf);
  spots.set(body, at);
  versions.set(body, versionOf(body) + 1);
  makeRoom(body);
  for (const run of followers.get(body.parentElement)?.values() ?? []) run();
}

/**
 * The items are placed freely, so they give the note no size of their own. There is no edge: what is left of the start or
 * above it moves the canvas along, with some room around it. Gives how far it moved.
 */
function makeRoom(body) {
  const note = body.parentElement;
  const all = [...(spots.get(body) ?? []), ...(reaches.get(note) ?? []), ...(led.get(note) ?? [])];
  const before = (way) => {
    const least = min(0, ...all.map((box) => box[way]));
    return least < -EDGE ? round(PAD - least) : 0;
  };
  const [left, top] = [before('l'), before('t')];
  const [wasLeft, wasTop] = rooms.get(body) ?? [0, 0];
  rooms.set(body, [left, top]);
  // Not with margins, because those can go into the one of what is above it.
  body.style.left = left ? `${left}px` : '';
  body.style.top = top ? `${top}px` : '';
  note.style.minWidth = `${max(0, ...all.map((box) => box.r)) + PAD + left}px`;
  body.style.minHeight = `${max(360, ...all.map((box) => box.b + PAD)) + top}px`;
  return [left - wasLeft, top - wasTop];
}

/** The canvas that a note shows as, or null. */
export const canvasOf = (note) =>
  [...(note?.children ?? [])].find((one) => one.classList?.contains('layout-body-spatial')) ?? null;

/**
 * Whether the canvas can get smaller when these items move. It can when one of them goes the furthest, or a line does,
 * which can go along with them, and when there is room before the start.
 */
export function canShrink(body, moving) {
  if (roomBefore(body).some((room) => room > 0)) return true;
  const note = body.parentElement;
  const stays = [...body.children].filter((slot) => boxes.has(slot) && !moving.includes(slot)).map(spotOf);
  const all = [...(spots.get(body) ?? []), ...(reaches.get(note) ?? []), ...(led.get(note) ?? [])];
  return ['r', 'b'].some((way) => max(0, ...all.map((box) => box[way])) > max(0, ...stays.map((box) => box[way])));
}

/** How far the start of a canvas is moved to the right and down, for what is left of it or above it. */
export const roomBefore = (body) => rooms.get(body) ?? [0, 0];

/** Says how far the drawings on a canvas go, in its own pixels. True when it had to move for them. */
export function reachOnMap(body, list) {
  reaches.set(body.parentElement, list);
  return makeRoom(body).some((by) => by !== 0);
}

/** Says how far the lines on a canvas go. True when it had to move for them, and then the drawings follow. */
export function linesOnMap(body, list) {
  const note = body.parentElement;
  // The note was drawn again in the meantime.
  if (!note) return false;
  led.set(note, list);
  const isMoved = makeRoom(body).some((by) => by !== 0);
  if (isMoved) followers.get(note)?.get('ink')?.();
  return isMoved;
}
