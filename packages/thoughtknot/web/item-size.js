// How big an item is on a note (#3398): how far it goes across a grid, and whether it is as high as its contents, as
// high as its row, or as high as the user set. It is kept with the place of the item, so the same item can have another
// size in another note. What an older version of the app knows, `col_span`, is kept as close to it as it can be.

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
const opened = new Set();
const scrolled = new Map();
const unhidden = new Set();
let watcher = null;

const isHeight = (h) => Number.isFinite(h) && h > 0;
const within = (h) => min(HEIGHT.most, max(HEIGHT.least, round(h)));
const heightOf = (h, isRow = true) => (isHeight(h) ? within(h) : isRow && h === 'row' ? 'row' : null);
const nearest = (across) => max(1, round(across / PER_SPAN));
const overOf = (over) => (['scroll', 'zoom'].includes(over) ? over : null);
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
  const { across, height, over, narrow, mini } = look && typeof look === 'object' ? look : {};
  const span = max(1, Number(place?.col_span) || 1);
  // Something that knows quarters only, such as an older app, can have changed the width since.
  const isIts = partsOf(across) && (place.col_span === undefined || nearest(across) === span);
  return {
    across: isIts ? across : min(ACROSS, span * PER_SPAN),
    height: heightOf(height),
    over: overOf(over),
    mini: mini === true,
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
  // Showing only the title goes for every width.
  const { mini, ...size } = change;
  const next = {
    ...was,
    ...(isNarrow ? { narrow: { ...was.narrow, ...size } } : size),
    ...('mini' in change ? { mini } : {}),
  };
  const clean = (one) => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== null));
  if (next.narrow) next.narrow = clean(next.narrow);
  if (next.narrow && Object.keys(next.narrow).length === 0) delete next.narrow;
  const patch = { properties_json: { ...props, look: clean(next) } };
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

/** Makes what is inside as large as fits, but no larger than it is. */
function shrink(slot, item, room) {
  let [low, high] = [LEAST, 1];
  const fits = (zoom) => {
    item.style.zoom = String(zoom);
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
  b.textContent = isOpen ? 'Shrink to fit' : `${round(by * 100)}%`;
  b.setAttribute('aria-label', isOpen ? 'Shrink to fit' : `Shrunk to ${round(by * 100)}%. Show it full size`);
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

const roomOf = (slot) => slot.parentElement?.dataset.room;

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
  item.style.zoom = '';
  const isTooBig = slot.scrollHeight > slot.clientHeight + 1 || slot.scrollWidth > slot.clientWidth + 1;
  if (isTooBig && opened.has(kept.id)) zoomButton(slot, kept.id, 1);
  else if (isTooBig) zoomButton(slot, kept.id, shrink(slot, item, slot.clientHeight));
  fitted.set(slot, key());
}

const isLeftOut = (slot, tier) =>
  tier === 'narrow' &&
  looks.get(slot).look.narrow.hide &&
  !unhidden.has(slot.parentElement.parentElement.dataset.nodeId);

/** Says how many items are left out because there is little room, and shows them for now when pressed. */
function sayLeftOut(body, tier) {
  const frame = body.parentElement;
  const { nodeId } = frame.dataset;
  const slots = tier === 'narrow' ? [...body.children].filter((slot) => looks.get(slot)?.look.narrow.hide) : [];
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
  const many = slots.length === 1 ? '1 item' : `${slots.length} items`;
  b.textContent = unhidden.has(nodeId) ? `Hide ${many} again` : `${many} hidden on narrow screens. Show`;
}

/** Gives an item the size that is kept for it, as it shows with this much room. */
function apply(slot, tier, mode) {
  const { look, place } = looks.get(slot);
  const isGrid = mode === 'grid';
  // One that shows only its title is as high as that.
  const isShut = slot.classList.contains('is-mini') || itemOf(slot)?.classList.contains('is-folded');
  const height = isShut ? null : heightIn(look, tier);
  const px = isHeight(height) ? height : null;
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
  const item = itemOf(slot);
  if (item && !slot.classList.contains('holds-shape')) item.style.zoom = '';
}

/** Keeps the size with the box that an item is in, before what is in it is drawn. */
export function sizeSlot(slot, place) {
  looks.set(slot, { look: lookOf(place), place, id: place.id });
}

const modeOf = (body) => /layout-body-(\w+)/.exec(body.className)?.[1];
/** Sizes are for the layouts that put items one after the other. */
export const SIZED = Object.freeze(['flow', 'grid', 'columns']);

/**
 * Gives the items of notes their sizes. All are measured before any is changed, because measuring after each change
 * makes the browser lay out the whole page every time.
 */
export function sizeAll(bodies) {
  const all = bodies.filter((body) => SIZED.includes(modeOf(body)) && body.parentElement);
  for (const body of all) {
    rooms.set(body, { room: tierOf(body.parentElement, rooms.get(body)), width: body.clientWidth });
  }
  for (const body of all) sizeItems(body, rooms.get(body).room);
}

function sizeItems(body, tier) {
  const mode = modeOf(body);
  body.dataset.room = tier;
  for (const slot of body.children) if (looks.has(slot)) apply(slot, tier, mode);
  sayLeftOut(body, tier);
}

/** Shows an item in a size that is not saved, while the user is still choosing. */
export function trySize(slot, place) {
  sizeSlot(slot, place);
  sizeAll([slot.parentElement]);
  fitted.delete(slot);
  fill(slot);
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
      for (const { target } of seen) {
        const isBody = target.classList.contains('tk-container-body');
        if (isBody && tierOf(target.parentElement, rooms.get(target)) !== target.dataset.room) sizeAll([target]);
        const slot = isBody ? null : target.classList.contains('tk-slot') ? target : slotOf(target);
        if (slot) fill(slot);
      }
    });
  const bodies = [...(root.querySelectorAll?.('.tk-container-body') ?? [])];
  sizeAll(bodies);
  for (const body of bodies) {
    if (body.dataset.room) watcher?.observe(body);
    for (const slot of body.children) {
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
  const body = slotOf(el)?.parentElement;
  const mode = body && modeOf(body);
  return mode && SIZED.includes(mode) ? { body, mode, tier: body.dataset.room ?? tierOf(body.parentElement) } : null;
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
