// What items are put in order by (#3346), and the reading order of a canvas (#3528): from the top down, and along each
// row, until the user gives the items an order of their own.

import { compareNumbers } from './exact-decimals.js';
import { isNumberKind } from './field-values.js';
import { region } from './region.js';
import { keyFor } from './note-rules.js';
import { wayOf } from './note-screen-words-read.js';
import { wordsFor } from './words.js';

const say = wordsFor('note-sort', { place: 'Place on the canvas' });
/** The two directions of each kind of value, on a button and in the middle of a sentence. */
const sayWay = wordsFor('sortWays', {
  top: 'From the top',
  bottom: 'From the bottom',
  low: 'Low to high',
  high: 'High to low',
  january: 'January first',
  december: 'December first',
  earliest: 'Earliest first',
  latest: 'Latest first',
  yes: 'Yes first',
  no: 'No first',
  a: 'A to Z',
  z: 'Z to A',
});
const sayWayInside = wordsFor('sortWaysInside', {
  top: 'from the top',
  bottom: 'from the bottom',
  low: 'low to high',
  high: 'high to low',
  january: 'January first',
  december: 'December first',
  earliest: 'earliest first',
  latest: 'latest first',
  yes: 'yes first',
  no: 'no first',
  a: 'A to Z',
  z: 'Z to A',
});

/** To sort by where items are on a canvas. It is no field, because it goes with the place of an item. */
export const PLACE = Object.freeze({
  id: 'place',
  kind: 'place',
  get name() {
    return say('place');
  },
});

const isNumber = (n) => typeof n === 'number';
export const isPlaced = ({ x, y }) => isNumber(x) && isNumber(y);
/** How high an item counts that has no height of its own. */
const USUAL = 110;

/**
 * The place that each item has in the reading order. Items whose top is above the middle of the first one in a row are in
 * that row, so that two that are not quite level still read along. What was not put anywhere has none, and comes last.
 */
export function readingOrder(places, isTurned = region().direction === 'rtl') {
  const rest = places.filter(isPlaced).sort((a, b) => a.y - b.y || a.x - b.x);
  const order = new Map();
  while (rest.length > 0) {
    const [first] = rest;
    const middle = first.y + (first.h > 0 ? first.h : USUAL) / 2;
    const end = rest.findIndex(({ y }) => y >= middle);
    const row = rest.splice(0, Math.max(1, end < 0 ? rest.length : end));
    row.sort((a, b) => (isTurned ? b.x - a.x : a.x - b.x) || a.y - b.y);
    for (const place of row) order.set(place, order.size);
  }
  return order;
}

function waysOf(field, part) {
  if (field === PLACE) return ['top', 'bottom'];
  if (part === 'number' || isNumberKind(field.kind) || field.kind === 'choice') return ['low', 'high'];
  if (part === 'month') return ['january', 'december'];
  if (field.kind === 'date') return ['earliest', 'latest'];
  return field.kind === 'yesno' ? ['yes', 'no'] : ['a', 'z'];
}
/** What the two directions are called for a field, the usual one first. */
export const directions = (field, part = null) => waysOf(field, part).map((way) => sayWay(way));
/** The direction of a rule in the middle of a sentence. */
export const directionInside = ({ field, part, down }) => sayWayInside(waysOf(field, part)[down ? 1 : 0]);

export function compareKeys(a, b, isDown) {
  if (a.rank !== b.rank || a.rank === 2) return a.rank - b.rank;
  let by = a.value - b.value;
  if (a.isExact) by = compareNumbers(a.value, b.value);
  else if (a.isText) by = region().compare(a.value, b.value);
  return isDown ? -by : by;
}

/** A note is read the way its own name is, whatever language the app is in. */
const isFromRight = (title) => (/\p{L}/u.test(title ?? '') ? wayOf(title) === 'rtl' : region().direction === 'rtl');

/** Gives what a place is sorted by, for each rule. */
export function keysFor(rules, places, title = '') {
  const order = rules.some(({ field }) => field === PLACE) ? readingOrder(places, isFromRight(title)) : null;
  return (place, node) =>
    rules.map(({ field, part }) => {
      if (field === PLACE) return order.has(place) ? { rank: 0, value: order.get(place) } : { rank: 2 };
      return node ? keyFor(node, field, part) : { rank: 2 };
    });
}
