// The size of an item on a map (#3398). It has any width and height, and magnets for those as well. What is common to
// all layouts is in `note-screen-size.js`.

import { MAP, pullSize } from './item-map.js';
import { mapSizeOf, sizeInColumn, spotOf } from './item-place.js';
import { isSmall, lookOf, placeFor, sizePatch, slotOf, trySizes } from './item-size.js';
import { optionsOf } from './note-options.js';
import { NEAR, drawLines } from './note-screen-map-drag.js';
import { idIn, keyOf, mapNow, saveOnMap, slotsOf, storedFor } from './note-screen-map.js';
import { menuHeading, mk } from './note-screen-menus.js';

const WIDTHS = Object.freeze([
  [160, 'Narrow'],
  [MAP.width, 'Normal'],
  [340, 'Wide'],
  [480, 'Widest'],
]);
/** One step with the arrow keys. */
const STEP = 20;
const { max, min, round } = Math;
const within = (n, least) => round(max(least, min(n, MAP.most)));
const sizeOf = (place) => mapSizeOf(place, lookOf(place));

export function mapHint(place) {
  const { w, h } = sizeOf(place);
  const width = WIDTHS.find(([n]) => n === w)?.[1].toLowerCase() ?? `${round(w)} wide`;
  return `${width}, ${h === 'fit' ? 'fits its contents' : h ? `${round(h)} high` : 'short'}`;
}

/** The rows of the Size menu. `row` makes one, and `now` is how high the item shows. */
export function fillMapSizes(doc, body, { places, now, row, isShut }) {
  const sizes = places.map(sizeOf);
  const all = (test) => sizes.every(test);
  const widths = mk(doc, 'div', 'tk-nm-seg');
  for (const [w, label] of WIDTHS) widths.append(row(`w-${w}`, label, { w }, { checked: all((one) => one.w === w) }));
  const isFixed = all(({ h }) => Number.isFinite(h));
  const height = isFixed ? sizes[0].h : within(now, MAP.least);
  body.append(menuHeading(doc, 'Width'), widths);
  if (isShut) return false;
  body.append(
    menuHeading(doc, 'Height'),
    row('short', 'Short', { h: null, fit: null }, { hint: 'opens to read', checked: all(({ h }) => h === null) }),
    row('fit', 'Fit the contents', { h: null, fit: true }, { hint: 'always', checked: all(({ h }) => h === 'fit') }),
    row(
      'fixed',
      'Fixed',
      { h: height, fit: null },
      { hint: isFixed ? `${round(height)} high` : null, checked: isFixed },
    ),
  );
  return isFixed;
}

export function mapWords(isOne, { w, h, fit }) {
  const are = isOne ? 'is' : 'are';
  const name = WIDTHS.find(([n]) => n === w)?.[1].toLowerCase();
  return [
    w && !h && `${are} now ${name ?? `${w} wide`}`,
    w && h && `${are} now ${w} wide and ${h} high`,
    !w && h && `${are} now ${h} high`,
    fit && (isOne ? 'fits its contents' : 'fit their contents'),
    h === null && !fit && `${are} short`,
  ];
}

/** What a drag of the corner asks for, with the lines of the magnets. */
export function mapSizeAt(ctx, { it, from }, ev) {
  const slot = slotOf(it.el);
  const { l, t } = spotOf(slot);
  const { scale } = from;
  const want = {
    l,
    t,
    r: l + within((from.width + ev.clientX - from.x) / scale, MAP.narrow),
    b: t + within((from.height + ev.clientY - from.y) / scale, MAP.least),
  };
  const others = slotsOf(it.body)
    .filter((one) => one !== slot)
    .map(spotOf);
  const isPulled = !ev.ctrlKey && !ev.metaKey && optionsOf(ctx, it.what.from).magnets;
  const { box, lines } = isPulled ? pullSize(want, others, NEAR / scale) : { box: want, lines: [] };
  drawLines(ctx, { lines, body: it.body, zoom: scale });
  // One that is only made wider still fits its contents.
  const isHigher = Math.abs(ev.clientY - from.y) > NEAR && !isSmall(it.el);
  const isWider = Math.abs(ev.clientX - from.x) > NEAR;
  return { ...(isWider ? { w: round(box.r - l) } : {}), ...(isHigher ? { h: round(box.b - t), fit: null } : {}) };
}

/** One step wider, narrower, higher or lower. */
export function mapStep(place, key, height) {
  const { w } = sizeOf(place);
  const by = key === 'ArrowRight' || key === 'ArrowDown' ? STEP : -STEP;
  return key === 'ArrowLeft' || key === 'ArrowRight'
    ? { w: within(w + by, MAP.narrow) }
    : { h: within(height + by, MAP.least), fit: null };
}

/** Shows the new sizes, so that the others make way, and saves what that gives. */
export async function saveMapSize(ctx, what, change, message) {
  const body = await mapNow(ctx, what.from);
  const ids = what.nodes.map((n) => n.id);
  const own = new Map();
  const tried = slotsOf(body)
    .filter((slot) => ids.includes(idIn(slot)))
    .map((slot) => {
      // An item can be in the note twice, and each place keeps what is its own.
      const patch = sizePatch(storedFor(ctx, slot) ?? {}, { ...sizeInColumn(placeFor(slot)), ...change }, false);
      own.set(keyOf(slot), patch);
      return [slot, { ...placeFor(slot), ...patch }];
    });
  trySizes(tried);
  await saveOnMap(ctx, body, own, { message });
}
