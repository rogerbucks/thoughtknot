// How big an item is on a note (#3398): how far it goes across a grid, and whether it is as high as its contents, as
// high as its row, or as high as the user set. It is kept with the place of the item, so the same item can have another
// size in another note. What an older version of the app knows, `col_span`, is kept as close to it as it can be.

import { bodyOf, slotsOf } from './note-lanes.js';
import { goOnInColumn, mapSizeOf, placeOnMap, restOf, sizeOnMap, spotOf, standIn } from './item-place.js';
import { angleIn, flipIn, turnBox } from './item-turn.js';
import { itemCount } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('itemSize', {
  shrinkFit: 'Shrink to fit',
  shrunkShowFull: 'Shrunk to {part}%. Show it full size',
  hideAgain: 'Hide {many} again',
  hiddenNarrowScreens: '{many} hidden on narrow screens. Show',
});

/** A grid has twelve parts across. That makes a quarter, a third, a half and two thirds. */
export const ACROSS = 12;
const PER_SPAN = 3;
export const HEIGHT = Object.freeze({ least: 60, most: 4000 });
/** From what width a note is narrow or middling, in its own pixels. A note inside another goes by its own width. */
const NARROW = 560;
const MIDDLE = 900;
/** A little more room than before is not enough to go back up, or a scroll bar that comes and goes would keep changing it. */
const SLACK = 24;
/** The least that shrinking to fit makes of an item. Below that nobody can read it, so it scrolls as well. */
const LEAST = 0.3;
const { max, min, round } = Math;

const looks = new WeakMap();
const fitted = new WeakMap();
const rooms = new WeakMap();
const scaled = new WeakSet();
const opened = new Set();
const scrolled = new Map();
const unhidden = new Set();
let watcher = null;

const isHeight = (h) => Number.isFinite(h) && h > 0;
const within = (h) => min(HEIGHT.most, max(HEIGHT.least, round(h)));
const heightOf = (h, isRow = true) => (isHeight(h) ? within(h) : isRow && h === 'row' ? 'row' : null);
const nearest = (across) => max(1, round(across / PER_SPAN));
const overOf = (over) => (['scroll', 'zoom'].includes(over) ? over : null);
/** How large everything in an item shows on a canvas, from a quarter to eight times. */
export const SCALE = Object.freeze({ least: 0.25, most: 8 });
const scaleIn = (n) => (Number.isFinite(n) && n >= SCALE.least && n <= SCALE.most ? n : 1);
const partsOf = (n) => (Number.isInteger(n) && n >= 1 && n <= ACROSS ? n : null);

const parse = (raw) => {
  try {
    return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
  } catch {
    return {};
  }
};

/** The size of a place, without anything that can't be read. `across` is null for one that keeps its older size. */
export function lookOf(place) {
  const { look } = parse(place?.properties_json);
  const { across, height, over, narrow, mini, fit, turn, flip, scale, grows } =
    look && typeof look === 'object' ? look : {};
  const span = max(1, Number(place?.col_span) || 1);
  // Something that knows quarters only, such as an older app, can have changed the width since.
  const isIts = partsOf(across) && (place.col_span === undefined || nearest(across) === span);
  return {
    across: isIts ? across : min(ACROSS, span * PER_SPAN),
    height: heightOf(height),
    over: overOf(over),
    mini: mini === true,
    fit: fit === true,
    turn: angleIn(turn),
    flip: flipIn(flip),
    scale: scaleIn(scale),
    grows: typeof grows === 'boolean' ? grows : null,
    narrow: {
      across: partsOf(narrow?.across),
      height: heightOf(narrow?.height, false),
      over: overOf(narrow?.over),
      hide: narrow?.hide === true,
    },
  };
}

/** What to save for a change of size. Whatever else is kept with the place stays. */
export function sizePatch(place, change, isNarrow) {
  const props = parse(place.properties_json);
  const was = props.look && typeof props.look === 'object' ? props.look : {};
  // Showing only the title goes for every width, and so do the sizes on a map and which way it stands. `by` is where it
  // goes with that, which is kept beside the size.
  const { mini, fit, w, h, turn, flip, scale, grows, by: _by, ...size } = change;
  const own = { mini, fit, turn: turn || null, flip, scale: scale === 1 ? null : scale, grows };
  const always = Object.entries(own).filter(([key]) => key in change);
  const next = {
    ...was,
    ...(isNarrow ? { narrow: { ...was.narrow, ...size } } : size),
    ...Object.fromEntries(always),
  };
  const clean = (one) => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== null));
  if (next.narrow) next.narrow = clean(next.narrow);
  if (next.narrow && Object.keys(next.narrow).length === 0) delete next.narrow;
  const patch = { ...('w' in change ? { w } : {}), ...('h' in change ? { h } : {}) };
  if (Object.keys(size).length > 0 || always.length > 0) {
    patch.properties_json = { ...props, look: clean(next) };
  }
  // The app before this one has quarters only, and shows the nearest.
  if (!isNarrow && change.across) patch.col_span = nearest(change.across);
  // A height of its own takes the place of the older way, which was to go over two rows.
  if (!isNarrow && 'height' in change && (place.row_span ?? 1) !== 1) patch.row_span = 1;
  return patch;
}

/** How far across an item goes. A note with less room has fewer beside each other, and the narrow size is its own. */
export function acrossIn(look, tier) {
  if (tier === 'narrow') return look.narrow.across ?? ACROSS;
  if (tier === 'middle') return look.across <= ACROSS / 2 ? ACROSS / 2 : look.across > 9 ? ACROSS : look.across;
  return look.across;
}

export const heightIn = (look, tier) => (tier === 'narrow' ? look.narrow.height : look.height);

export const slotOf = (el) => (el?.parentElement?.classList?.contains('tk-slot') ? el.parentElement : null);
const itemOf = (slot) => [...slot.children].find((el) => el.dataset?.nodeId) ?? null;
const isFixed = (slot) => Boolean(slot?.classList.contains('has-height'));

/** What draws the box of an item: its place, on a map and where it has a height of its own, and otherwise the item. */
export function boxElOf(el) {
  const slot = slotOf(el);
  return isFixed(slot) || slot?.parentElement?.classList?.contains('layout-body-spatial') ? slot : el;
}

/** Where an item shows. One with a height of its own shows only as much as fits. */
export const boxOf = (el) => (isFixed(slotOf(el)) ? slotOf(el) : el).getBoundingClientRect();

/**
 * How much room a note has. A drawing on it that was made before sizes came keeps the columns it was drawn over: one on
 * a phone, and otherwise four. `was` is the width and room it had until now.
 */
export function tierOf(frame, was = null) {
  const old = frame.closest?.('.had-columns');
  if (old) return old.classList.contains('is-one-wide') ? 'narrow' : 'wide';
  const width = [...frame.children].find((el) => el.classList.contains('tk-container-body'))?.clientWidth;
  if (!width) return 'wide';
  const roomFor = (n) => (n >= MIDDLE ? 'wide' : n >= NARROW ? 'middle' : 'narrow');
  const isLittleMore = was && width > was.width && width - was.width <= SLACK;
  return isLittleMore && roomFor(width - SLACK) === was.room ? was.room : roomFor(width);
}

/** Whether too much inside shrinks. A map or a chart is one picture, and so it does unless the user wants it to scroll. */
export function shrinks(el, look, tier) {
  const isPicture = ['spatial', 'chart'].some((mode) => el?.classList.contains(`layout-${mode}`));
  const over = (tier === 'narrow' && look.narrow.over) || look.over;
  return over ? over === 'zoom' : isPicture;
}

/** Shows what is inside `by` times as large as it is there, which on a canvas can be scaled as well. */
function zoomTo(slot, item, by = 1) {
  const { look } = looks.get(slot) ?? {};
  const zoom = by * (look && isMapBody(slot.parentElement) ? look.scale : 1);
  item.style.zoom = zoom === 1 ? '' : String(zoom);
}

/** Makes what is inside as large as fits, but no larger than it is. */
function shrink(slot, item, room) {
  let [low, high] = [LEAST, 1];
  const fits = (zoom) => {
    zoomTo(slot, item, zoom);
    return slot.scrollHeight <= room + 1 && slot.scrollWidth <= slot.clientWidth + 1;
  };
  if (!fits(1)) {
    for (let i = 0; i < 7; i += 1) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
    fits(low);
  }
  return low === LEAST && high === 1 ? 1 : low;
}

function zoomButton(slot, id, by) {
  const isOpen = opened.has(id);
  const b = slot.ownerDocument.createElement('button');
  b.type = 'button';
  b.className = 'tk-fit-zoom';
  b.dataset.k = `fit-zoom-${id}`;
  b.textContent = isOpen ? say('shrinkFit') : `${round(by * 100)}%`;
  b.setAttribute('aria-label', isOpen ? say('shrinkFit') : say('shrunkShowFull', { part: round(by * 100) }));
  b.onclick = (ev) => {
    ev.stopPropagation();
    if (isOpen) opened.delete(id);
    else opened.add(id);
    fitted.delete(slot);
    fill(slot);
    slot.querySelector('.tk-fit-zoom')?.focus();
  };
  slot.append(b);
}

const roomOf = (slot) => bodyOf(slot)?.dataset.room;

/** Fits what is inside an item that has a height of its own, when that or the item has changed. */
function fill(slot) {
  const item = itemOf(slot);
  const kept = looks.get(slot);
  if (!item || !kept || !isFixed(slot) || !shrinks(item, kept.look, roomOf(slot))) return;
  // What a drawing on it was made on keeps its own size.
  if (slot.classList.contains('holds-shape')) return;
  const key = () => `${slot.clientWidth} ${slot.clientHeight} ${item.offsetHeight} ${item.offsetWidth}`;
  if (fitted.get(slot) === key()) return;
  slot.querySelector('.tk-fit-zoom')?.remove();
  zoomTo(slot, item);
  const isTooBig = slot.scrollHeight > slot.clientHeight + 1 || slot.scrollWidth > slot.clientWidth + 1;
  if (isTooBig && opened.has(kept.id)) zoomButton(slot, kept.id, 1);
  else if (isTooBig) zoomButton(slot, kept.id, shrink(slot, item, slot.clientHeight));
  fitted.set(slot, key());
}

const isLeftOut = (slot, tier) =>
  tier === 'narrow' && looks.get(slot).look.narrow.hide && !unhidden.has(bodyOf(slot).parentElement.dataset.nodeId);

/** Says how many items are left out because there is little room, and shows them for now when pressed. */
function sayLeftOut(body, tier) {
  const frame = body.parentElement;
  const { nodeId } = frame.dataset;
  const slots = tier === 'narrow' ? slotsOf(body).filter((slot) => looks.get(slot)?.look.narrow.hide) : [];
  let b = [...frame.children].find((el) => el.classList.contains('tk-left-out'));
  if (slots.length === 0) return void b?.remove();
  if (!b) {
    b = (frame.ownerDocument ?? globalThis.document).createElement('button');
    b.type = 'button';
    b.className = 'tk-left-out';
    b.dataset.k = `left-out-${nodeId}`;
    b.onclick = (ev) => {
      ev.stopPropagation();
      if (!unhidden.delete(nodeId)) unhidden.add(nodeId);
      sizeAll([body]);
    };
    frame.append(b);
  }
  const many = itemCount(slots.length);
  b.textContent = unhidden.has(nodeId) ? say('hideAgain', { many }) : say('hiddenNarrowScreens', { many });
}

/** Whether an item shows only its title, so that its height says nothing. */
export const isSmall = (item, slot = slotOf(item)) =>
  Boolean(slot?.classList.contains('is-mini') || item?.classList.contains('is-folded'));

/** Gives an item the size that is kept for it, as it shows with this much room. */
function apply(slot, tier, mode) {
  const { look, place } = looks.get(slot);
  const isGrid = mode === 'grid';
  const isMap = mode === 'spatial';
  // Turning is for a canvas, and everything else shows it upright.
  turnBox(slot, isMap ? look.turn : 0);
  // One that shows only its title is as high as that.
  const isShut = isSmall(itemOf(slot), slot);
  const height = isShut || isMap ? null : heightIn(look, tier);
  const item = itemOf(slot);
  if (isMap && item && (look.scale !== 1 || scaled.delete(item))) {
    if (!slot.classList.contains('holds-shape')) zoomTo(slot, item);
    fitted.delete(slot);
    if (look.scale !== 1) scaled.add(item);
  }
  const px = isMap ? sizeOnMap(slot, mapSizeOf(place, look), isShut, look.scale) : isHeight(height) ? height : null;
  const set = (name, value) => slot.style.setProperty?.(name, value);
  if (isGrid) {
    set('--tk-across', String(acrossIn(look, tier)));
    set('--tk-down', String(tier === 'narrow' ? 1 : max(1, Number(place.row_span) || 1)));
  }
  slot.classList.toggle('is-left-out', isLeftOut(slot, tier));
  slot.classList.toggle('is-row-high', isGrid && height === 'row');
  slot.classList.toggle('has-height', px !== null);
  if (px !== null) return void set('--tk-height', `${px}px`);
  // It can have been shrunk to fit a height that it no longer has.
  if (!fitted.delete(slot)) return;
  slot.querySelector('.tk-fit-zoom')?.remove();
  if (item && !slot.classList.contains('holds-shape')) zoomTo(slot, item);
}

/** The place of the item that a box is for. */
export const placeFor = (slot) => looks.get(slot)?.place ?? null;

/** Mirrors the photo of an item, or not. `el` is its box, or a copy of the item that is in no box. */
export function wearFlip(el, look) {
  for (const way of ['x', 'y']) el.classList.toggle(`is-flip-${way}`, Boolean(look?.flip?.includes(way)));
}
/** The same for a copy of an item, which is shown without its box. */
export const flipAs = (copy, item) => wearFlip(copy, looks.get(slotOf(item))?.look);

/** Keeps the size with the box that an item is in, before what is in it is drawn. A photo is mirrored in every layout. */
export function sizeSlot(slot, place) {
  const look = lookOf(place);
  looks.set(slot, { look, place, id: place.id });
  wearFlip(slot, look);
}

const modeOf = (body) => /layout-body-(\w+)/.exec(body.className)?.[1];
/** Sizes are for the layouts that put items one after the other, and for a map. */
export const SIZED = Object.freeze(['flow', 'document', 'grid', 'columns', 'board', 'boxes', 'main', 'spatial']);
/** These start with only the title of each item, and the arrow opens one. */
export const FOLDED = Object.freeze(['fold', 'checklist', 'matrix', 'pyramid', 'cycle', 'fishbone', 'overlap']);
/** These set the size of every item, and put them in another way where there is less room. */
const ROOMY = ['steps', 'matrix', 'pyramid', 'cycle', 'fishbone', 'overlap', 'bydate'];
const isMapBody = (body) => modeOf(body) === 'spatial';

/**
 * Gives the items of notes their sizes. All are measured before any is changed, because measuring after each change
 * makes the browser lay out the whole page every time.
 */
export function sizeAll(bodies) {
  const all = bodies.filter((body) => [...SIZED, ...ROOMY].includes(modeOf(body)) && body.parentElement);
  for (const body of all) {
    // A map is the same on every screen, and scrolls where there is little room.
    if (isMapBody(body)) rooms.set(body, { room: 'wide' });
    else rooms.set(body, { room: tierOf(body.parentElement, rooms.get(body)), width: body.clientWidth });
  }
  // How wide the column of a map is gets measured too, where an item was not put anywhere yet.
  for (const body of all.filter(isMapBody)) for (const slot of slotsOf(body)) standIn(placeFor(slot), body);
  for (const body of all) sizeItems(body, rooms.get(body).room);
  for (const body of all.filter(isMapBody)) placeItems(body);
}

/** Sizes one item of a canvas again after a drawing came on it or went away. */
export function sizeAgain(slot) {
  slot.querySelector('.tk-fit-zoom')?.remove();
  fitted.delete(slot);
  apply(slot, roomOf(slot), 'spatial');
  fill(slot);
}

/** Those that are being changed keep their place on a map, and the others make way. */
const trying = new WeakMap();
/** Whether sizes that are not saved show on this canvas, or did until it was last drawn. */
export const isTrying = (body) => trying.has(body);

function placeItems(body, onlyMoved = false) {
  const slots = [...body.children].filter((slot) => looks.has(slot));
  placeOnMap(body, slots, placeFor, { first: trying.get(body), onlyMoved });
}

/** Puts the items of a canvas in their places after some moved. Where they `onlyMoved` each keeps its size (#3962). */
export const placeAgain = (canvas, onlyMoved) => placeItems(canvas, onlyMoved);

function sizeItems(body, tier) {
  const mode = modeOf(body);
  body.dataset.room = tier;
  if (!SIZED.includes(mode)) return;
  for (const slot of slotsOf(body)) if (looks.has(slot)) apply(slot, tier, mode);
  sayLeftOut(body, tier);
}

/**
 * Shows items of one note in sizes that are not saved, while the user is still choosing. On a map they stay where they
 * show, which can be lower than where they are kept, or go as far from there as the third of each says.
 */
export function trySizes(list) {
  const body = bodyOf(list[0]?.[0]);
  if (!body) return;
  const at = list.map(([slot, , by]) => {
    if (!isMapBody(body)) return null;
    const { l, t } = by ? restOf(slot) : spotOf(slot);
    return { l: l + (by?.[0] ?? 0), t: t + (by?.[1] ?? 0) };
  });
  list.forEach(([slot, place], i) => {
    const next = at[i] ? { ...place, x: at[i].l, y: at[i].t } : place;
    goOnInColumn(placeFor(slot), next);
    sizeSlot(slot, next);
  });
  trying.set(
    body,
    list.map(([slot]) => slot),
  );
  sizeNow(list);
}

/** Shows an item as it is kept again. */
export function stopTrying(slot, place) {
  sizeSlot(slot, place);
  trying.delete(bodyOf(slot));
  sizeNow([[slot]]);
}

function sizeNow(list) {
  sizeAll([bodyOf(list[0][0])]);
  for (const [slot] of list) {
    fitted.delete(slot);
    fill(slot);
  }
}

/** An item that scrolls stays where the user scrolled it to when the note is drawn again. */
function keepScroll(slot) {
  const { id } = looks.get(slot) ?? {};
  if (!id || slot.onscroll) return;
  if (scrolled.has(id)) slot.scrollTop = scrolled.get(id);
  slot.onscroll = () => scrolled.set(id, slot.scrollTop);
}

/** Keeps every item on the screen at its size, also when the window or what is inside it changes. */
export function keepSizes(root) {
  watcher ??=
    globalThis.ResizeObserver &&
    new ResizeObserver((seen) => {
      const maps = new Set();
      for (const { target } of seen) {
        // Drawn again meanwhile.
        if (!target.isConnected) continue;
        const isBody = target.classList.contains('tk-container-body');
        const isMap = isBody && isMapBody(target);
        if (isBody && !isMap && tierOf(target.parentElement, rooms.get(target)) !== target.dataset.room)
          sizeAll([target]);
        const slot = isBody ? null : target.classList.contains('tk-slot') ? target : slotOf(target);
        if (slot) fill(slot);
        // What is in an item of a map has loaded or grown, so the ones below it may have to make way.
        if (slot && isMapBody(slot.parentElement)) maps.add(slot.parentElement);
      }
      for (const body of maps) if (body.isConnected) placeItems(body);
    });
  const bodies = [...(root.querySelectorAll?.('.tk-container-body') ?? [])];
  sizeAll(bodies);
  for (const body of bodies) {
    if (body.dataset.room) watcher?.observe(body);
    for (const slot of slotsOf(body)) {
      if (isMapBody(body) && slot.firstElementChild) watcher?.observe(slot.firstElementChild);
      if (!isFixed(slot)) continue;
      fill(slot);
      keepScroll(slot);
      const item = itemOf(slot);
      if (item && shrinks(item, looks.get(slot).look, body.dataset.room))
        for (const el of [slot, item]) watcher?.observe(el);
    }
  }
}

/** The room that the note around an item has, and its layout. Null where the layout sets every size. */
export function roomAround(el) {
  const body = bodyOf(slotOf(el));
  const mode = body && modeOf(body);
  return SIZED.includes(mode) ? { body, mode, tier: body.dataset.room ?? tierOf(body.parentElement) } : null;
}

/** The height that an item has without one of its own. It is measured without it, because the item fills its box. */
export function naturalHeight(el) {
  const slot = slotOf(el);
  const own = slot ? ['has-height', 'is-row-high'].filter((name) => slot.classList.contains(name)) : [];
  if (own.length === 0) return el.offsetHeight || 0;
  const { zoom } = el.style;
  const { scrollTop } = slot;
  slot.classList.remove(...own);
  if (!slot.classList.contains('holds-shape')) el.style.zoom = '';
  const height = el.offsetHeight || 0;
  el.style.zoom = zoom ?? '';
  slot.classList.add(...own);
  slot.scrollTop = scrollTop;
  return height;
}
