// Scaling everything in an item of a canvas together (#3455). The corner of an item either rearranges what is in it, as
// in a window, or scales it all, as with a picture. How large it shows is kept with its place, beside its size, so 100%
// brings back the size from before.

import { MAP } from './item-map.js';
import { mapSizeOf } from './item-place.js';
import { SCALE, lookOf } from './item-size.js';
import { shiftFor, turnedStep } from './item-turn.js';
import { canHoldItems } from './note-page.js';
import { menuHeading, mk } from './note-screen-menus.js';
import { region } from './region.js';
import { wordsFor } from './words.js';

const { hypot, max, min, round } = Math;
const say = wordsFor('map-scale', {
  corner: 'Dragging the corner',
  wraps: 'Rearranges',
  all: 'Scales it all',
  scale: 'Scale it all',
  shows: 'shows at {part}%',
  show: 'show at {part}%',
  each: 'have another size now',
  cornerScales: 'scales from its corner',
  cornersScale: 'scale from their corners',
  cornerWraps: 'rearranges from its corner',
  cornersWrap: 'rearrange from their corners',
});
const STEPS = Object.freeze([0.5, 0.75, 1, 1.5, 2]);
/** The least width and height, which can still be pressed. */
const SMALL = 44;
const tenths = (n) => round(n * 10) / 10;

/** Notes, photos and videos can be turned and scaled as a whole. Writing on a canvas wraps and stays upright. */
export const isObject = (node) => Boolean(node) && (canHoldItems(node) || node.kind === 'media');

/** Whether the corner scales all of an item. A picture starts that way. */
export const growsWhole = (node, { grows }) => isObject(node) && (grows ?? node.kind === 'media');

/** The change that makes an item and everything in it so many times as large, as far as that goes. */
export function scaledBy(place, by) {
  const look = lookOf(place);
  const { w, h } = mapSizeOf(place, look);
  const least = max(SCALE.least / look.scale, SMALL / w, Number.isFinite(h) ? SMALL / h : 0);
  const most = min(SCALE.most / look.scale, MAP.most / w, Number.isFinite(h) ? MAP.most / h : Infinity);
  const ratio = min(max(by, min(least, 1)), max(most, 1));
  const scale = round(look.scale * ratio * 1000) / 1000;
  const to = scale === 1 ? round : tenths;
  return { scale, w: to(w * ratio), ...(Number.isFinite(h) ? { h: to(h * ratio) } : {}) };
}

/**
 * A change as it is for one of several items. `ratio` is for those that scale as a whole, each from its own size, and the
 * rest of the change for the others. Writing is never scaled.
 */
export function sizedFor(node, place, { ratio, ...change }) {
  const look = lookOf(place);
  if (ratio && growsWhole(node, look)) return scaledBy(place, ratio);
  if (!('scale' in change)) return change;
  if (!isObject(node)) return {};
  return 'w' in change ? change : { ...change, ...scaledBy(place, change.scale / look.scale) };
}

/** What a drag of the corner asks for: as far as the pointer went along the diagonal. `near` is what is not a drag yet. */
export function growAt({ from, place }, ev, near) {
  const { turn } = lookOf(place);
  const [w, h] = [from.width / from.scale, from.height / from.scale];
  const [x, y] = turnedStep([(ev.clientX - from.x) / from.scale, (ev.clientY - from.y) / from.scale], -turn);
  const along = (x * w + y * h) / hypot(w, h);
  if (Math.abs(along) * from.scale <= near) return {};
  const change = scaledBy(place, 1 + along / hypot(w, h));
  const ratio = change.w / mapSizeOf(place, lookOf(place)).w;
  const by = turn ? shiftFor({ w, h, turn }, { w: w * ratio, h: h * ratio, turn }, [-1, -1]) : null;
  return { ...change, ...(by ? { by } : {}) };
}

/** The choices in the Size menu. `row` makes one. */
export function fillScales(doc, body, { places, nodes, row }) {
  if (!nodes.every(isObject)) return;
  const looks = places.map(lookOf);
  const seg = (label, rows) => {
    const el = mk(doc, 'div', 'tk-nm-seg is-widths');
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', label);
    el.append(...rows);
    body.append(menuHeading(doc, label), el);
  };
  seg(
    say('scale'),
    STEPS.map(
      (to) =>
      row(`scale-${to * 100}`, region().number(to, { style: 'percent' }), { scale: to }, { checked: looks.every(({ scale }) => scale === to) }), // prettier-ignore
    ),
  );
  const does = (grows) => looks.every((look, i) => growsWhole(nodes[i], look) === grows);
  seg(say('corner'), [
    row('corner-wraps', say('wraps'), { grows: false }, { checked: does(false) }),
    row('corner-scales', say('all'), { grows: true }, { checked: does(true) }),
  ]);
}

/** What was done, for the message. */
export function scaleWords(isOne, { scale, grows }) {
  // Null is for several that do not show at the same size.
  if (scale === null) return [say('each')];
  const [one, many] = scale
    ? ['shows', 'show']
    : grows
      ? ['cornerScales', 'cornersScale']
      : ['cornerWraps', 'cornersWrap'];
  return [say(isOne ? one : many, { part: round((scale || 1) * 100) })];
}
