// The size of an item on a map (#3398). It has any width and height, and magnets for those as well. What is common to
// all layouts is in `note-screen-size.js`.

import { MAP, pullSize } from './item-map.js';
import { highOf, mapSizeOf, sizeInColumn, spotOf } from './item-place.js';
import { isSmall, lookOf, placeFor, sizePatch, slotOf, trySizes } from './item-size.js';
import { shiftFor, turnOfBox, turnedStep } from './item-turn.js';
import { optionsOf } from './note-options.js';
import { NEAR, drawLines } from './note-screen-map-drag.js';
import { idIn, keyOf, mapNow, saveOnMap, slotsOf, storedFor } from './note-screen-map.js';
import { fillScales, growAt, growsWhole, scaleWords, sizedFor } from './note-screen-map-scale.js';
import { menuHeading, mk } from './note-screen-menus.js';
import { wordsFor } from './words.js';

const say = wordsFor('mapSize', {
  narrow: 'Narrow',
  normal: 'Normal',
  wide: 'Wide',
  widest: 'Widest',
  'small-narrow': 'narrow',
  'small-normal': 'normal',
  'small-wide': 'wide',
  'small-widest': 'widest',
  'small-short': 'short',
  'now-narrow': { one: 'is now narrow', other: 'are now narrow' },
  'now-normal': { one: 'is now normal', other: 'are now normal' },
  'now-wide': { one: 'is now wide', other: 'are now wide' },
  'now-widest': { one: 'is now widest', other: 'are now widest' },
  nowAcross: { one: 'is now {width} wide', other: 'are now {width} wide' },
  nowBoth: { one: 'is now {width} wide and {height} high', other: 'are now {width} wide and {height} high' },
  nowHigh: { one: 'is now {height} high', other: 'are now {height} high' },
  nowShort: { one: 'is short', other: 'are short' },
  fits: { one: 'fits its contents', other: 'fit their contents' },
  across: '{width} wide',
  high: '{height} high',
  width: 'Width',
  height: 'Height',
  short: 'Short',
  opens: 'opens to read',
  fit: 'Fit the contents',
  always: 'always',
  fixed: 'Fixed',
});

/** Each with the name of its words. */
const WIDTHS = Object.freeze([
  [160, 'narrow'],
  [MAP.width, 'normal'],
  [340, 'wide'],
  [480, 'widest'],
]);
/** One step with the arrow keys. */
const STEP = 20;
const { max, min, round } = Math;
const within = (n, least) => round(max(least, min(n, MAP.most)));
/** The least width in which what is in an item can still be read. One that is made small as a whole needs less. */
const narrow = (place) => MAP.narrow * min(1, lookOf(place).scale);
const sizeOf = (place) => mapSizeOf(place, lookOf(place));

export function mapHint(place) {
  const { w, h } = sizeOf(place);
  const name = WIDTHS.find(([n]) => n === w)?.[1];
  const width = name ? say(`small-${name}`) : say('across', { width: round(w) });
  const height = h === 'fit' ? say('fits', { count: 1 }) : h ? say('high', { height: round(h) }) : say('small-short');
  return `${width}, ${height}`;
}

/** The rows of the Size menu. `row` makes one, and `now` is how high the item shows. */
export function fillMapSizes(doc, body, { places, nodes, now, row, isShut }) {
  const sizes = places.map(sizeOf);
  const all = (test) => sizes.every(test);
  const widths = mk(doc, 'div', 'tk-nm-seg');
  for (const [w, name] of WIDTHS)
    widths.append(row(`w-${w}`, say(name), { w }, { checked: all((one) => one.w === w) }));
  const isFixed = all(({ h }) => Number.isFinite(h));
  const height = isFixed ? sizes[0].h : within(now, MAP.least);
  body.append(menuHeading(doc, say('width')), widths);
  fillScales(doc, body, { places, nodes, row });
  if (isShut) return false;
  body.append(
    menuHeading(doc, say('height')),
    row('short', say('short'), { h: null, fit: null }, { hint: say('opens'), checked: all(({ h }) => h === null) }),
    row('fit', say('fit'), { h: null, fit: true }, { hint: say('always'), checked: all(({ h }) => h === 'fit') }),
    row(
      'fixed',
      say('fixed'),
      { h: height, fit: null },
      { hint: isFixed ? say('high', { height: round(height) }) : null, checked: isFixed },
    ),
  );
  return isFixed;
}

/** What was done to `count` items, for the message. */
export function mapWords(count, { w, h, fit, ...how }) {
  if ('scale' in how || 'grows' in how) return scaleWords(count === 1, how);
  const name = WIDTHS.find(([n]) => n === w)?.[1];
  const values = { count, width: w, height: h };
  return [
    w && !h && say(name ? `now-${name}` : 'nowAcross', values),
    w && h && say('nowBoth', values),
    !w && h && say('nowHigh', values),
    fit && say('fits', values),
    h === null && !fit && say('nowShort', values),
  ];
}

/** The same for an item that is turned: along its own sides, and the corner across from this one stays. */
function turnedSizeAt({ it, from, place }, ev) {
  const { scale, width, height } = from;
  const turn = turnOfBox(slotOf(it.el));
  const [x, y] = turnedStep([ev.clientX - from.x, ev.clientY - from.y], -turn);
  const was = { w: width / scale, h: height / scale, turn };
  const change = {
    ...(Math.abs(x) > NEAR ? { w: within(was.w + x / scale, narrow(place)) } : {}),
    ...(Math.abs(y) > NEAR && !isSmall(it.el) ? { h: within(was.h + y / scale, MAP.least), fit: null } : {}),
  };
  if (Object.keys(change).length === 0) return change;
  return { ...change, by: shiftFor(was, { ...was, ...change }, [-1, -1]) };
}

/** What a drag of the corner asks for, with the lines of the magnets. */
export function mapSizeAt(ctx, { it, from, look, place }, ev) {
  const slot = slotOf(it.el);
  if (growsWhole(it.what.nodes[0], look)) return growAt({ from, place }, ev, NEAR);
  if (turnOfBox(slot)) return turnedSizeAt({ it, from, place }, ev);
  const { l, t } = spotOf(slot);
  const { scale } = from;
  const want = {
    l,
    t,
    r: l + within((from.width + ev.clientX - from.x) / scale, narrow(place)),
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
  const ratio = (w + by) / w;
  return key === 'ArrowLeft' || key === 'ArrowRight'
    ? { ratio, w: within(w + by, narrow(place)) }
    : { ratio, h: within(height + by, MAP.least), fit: null };
}

/** What was asked for, with how large the items show now. They only go as far as they can still be pressed and seen. */
function reached({ ratio: _ratio, ...change }, all) {
  if (!all.some(({ isScaled }) => isScaled)) return change;
  const [scale, ...others] = new Set(all.map(({ look, isScaled }) => isScaled && look.scale));
  return { scale: others.length > 0 ? null : scale };
}

/** Shows the new sizes, so that the others make way, and saves what that gives. `describe` gives the message. */
export async function saveMapSize(ctx, what, change, describe) {
  const body = await mapNow(ctx, what.from);
  const ids = what.nodes.map((n) => n.id);
  const own = new Map();
  const all = [];
  const sizeNow = (slot) => ({ w: slot.offsetWidth, h: highOf(slot), turn: turnOfBox(slot) });
  const before = new Map(slotsOf(body).map((slot) => [slot, sizeNow(slot)]));
  const tried = slotsOf(body)
    .filter((slot) => ids.includes(idIn(slot)))
    .map((slot) => {
      // An item can be in the note twice, and each place keeps what is its own.
      const node = what.nodes.find((one) => one.id === idIn(slot));
      const its = sizedFor(node, placeFor(slot), change);
      const patch = sizePatch(storedFor(ctx, slot) ?? {}, { ...sizeInColumn(placeFor(slot)), ...its }, false);
      own.set(keyOf(slot), patch);
      all.push({ look: lookOf({ ...placeFor(slot), ...patch }), isScaled: 'scale' in its });
      return [slot, { ...placeFor(slot), ...patch }, change.by];
    });
  trySizes(tried);
  // Now it shows how large they became. Of one that is turned the first corner stays, as with a drag.
  const goes = (slot) => shiftFor(before.get(slot), sizeNow(slot), [-1, -1]);
  const again = tried.map(([slot, place, by]) => [slot, place, by ?? (turnOfBox(slot) ? goes(slot) : undefined)]);
  if (again.some(([, , by], i) => by !== tried[i][2])) trySizes(again);
  await saveOnMap(ctx, body, own, { message: describe(reached(change, all)) });
}
