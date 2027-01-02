// After something only moved on a canvas, its items stay on the screen and go to their new places (#3942). Drawing them
// again would take longest of all. It is for a save that says it only moves things, and even then only when everything
// that was read is the same as what the items were drawn from, apart from where things are. Anything else draws all of it.

import { forgetCanvases } from './ink-on-items.js';
import { canvasOf } from './item-place.js';
import { isTrying, placeFor } from './item-size.js';
import { keptOf } from './kept-ink.js';
import { optionsOf } from './note-options.js';
import { isShown } from './note-screen-ink.js';
import { frameOf, shownAs } from './note-screen-pictures.js';

/** What a move changes of a place, of a line that is drawn, and of a drawing. */
const MOVES = Object.freeze({
  placements: ['x', 'y', 'rev', 'updated_at'],
  inkStrokes: 'min_x min_y max_x max_y path_json width ref_w ref_h rev updated_at'.split(' '),
  nodes: ['properties_json', 'fingerprint', 'rev', 'updated_at'],
});
const idOf = (row) => row.id ?? row.stroke_id;
const isThing = (one) => typeof one === 'object' && one !== null;

/** Whether two things that were read say the same. */
export function isSame(a, b) {
  if (Object.is(a, b)) return true;
  if (!isThing(a) || !isThing(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  if (a instanceof Map || b instanceof Map)
    return a instanceof Map && b instanceof Map && isSame([...a.entries()], [...b.entries()]);
  // What is still on its way can turn out to be anything.
  if (typeof a.then === 'function' || typeof b.then === 'function') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && isSame(a[key], b[key]));
}

/** The same for rows with only words and numbers. There can be thousands, and most are as they were (#3962). */
function isPlainSame(a, b) {
  let many = 0;
  for (const key in a) {
    if (a[key] !== b[key]) return false;
    many += 1;
  }
  for (const _key in b) many -= 1;
  return many === 0;
}

/** The rows that are another one now, as `[was, now]`. Null when more changed than `may` be changed by a move. */
function movedRows(was, now, may) {
  if (was === now) return [];
  if (!Array.isArray(was) || !Array.isArray(now) || was.length !== now.length) return null;
  const before = new Map(was.map((row) => [idOf(row), row]));
  const moved = [];
  for (const row of now) {
    const old = before.get(idOf(row));
    if (!old) return null;
    if (isPlainSame(old, row) || isSame(old, row)) continue;
    const keys = new Set([...Object.keys(old), ...Object.keys(row)]);
    if ([...keys].some((key) => !may.includes(key) && !isSame(old[key], row[key]))) return null;
    moved.push([old, row]);
  }
  return before.size === now.length ? moved : null;
}

const propsOf = ({ properties_json: raw }) => (typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw ?? {}));
/** A drawing that moved remembers other places of its items. What it is on, and how it keeps its shape, is the same. */
function isMovedInk([was, now]) {
  if (was.kind !== 'ink' || !keptOf(was) || !keptOf(now)) return false;
  const [a, b] = [was, now].map((row) => {
    const { kept, ...rest } = propsOf(row);
    const { on, start, ...shape } = kept;
    // On a canvas it can come over an item, or go away from all of them, and it is drawn in the same way.
    const isOnCanvas = kept.as === 'page' && kept.layout === 'spatial';
    return { ...rest, kept: shape, hasItems: isOnCanvas || Boolean(on), hasStart: Boolean(start) };
  });
  return isSame(a, b);
}

/** Remembers what the items are drawn from. `lists` are the names of what was read. */
export const beginDrawn = ({ local, coreBase }, lists, view) => ({
  ...view,
  base: coreBase(),
  read: Object.fromEntries(lists.map((name) => [name, local[name]])),
});

/** Once all of them are there. */
export function endDrawn(ctx, drawn) {
  const frame = frameOf(ctx.ui);
  const slots = [...(canvasOf(frame)?.children ?? [])];
  ctx.local.drawn = { ...drawn, frame, places: new Map(slots.map((slot) => [placeFor(slot)?.id, placeFor(slot)])) };
}

/**
 * What moved since the items were drawn, when nothing else changed: `places` and `lines` as `[was, now]`, and the
 * `pictures` that those lines are in. Null when they have to be drawn again. `all` is what was read now.
 */
export function onlyMoved(ctx, all) {
  const { local, ui } = ctx;
  const { drawn } = local;
  const canvas = drawn && canvasOf(drawn.frame);
  if (!canvas || drawn.frame !== frameOf(ui) || drawn.base !== ctx.coreBase() || ctx.show?.how) return null;
  // Something on it, such as a data table, reads itself again when it is drawn, and is in none of the lists.
  if (ctx.readsItself) return null;
  if (drawn.note !== local.activeContainerId || optionsOf(ctx, drawn.note).sort.length > 0) return null;
  const { placements, inkStrokes, nodes, ...others } = all;
  if (Object.keys(all).length !== Object.keys(drawn.read).length) return null;
  if (!Object.entries(others).every(([name, now]) => isSame(drawn.read[name], now))) return null;
  const [places, lines, inks] = Object.entries({ placements, inkStrokes, nodes }).map(([name, now]) =>
    movedRows(drawn.read[name], now, MOVES[name]),
  );
  if (!places || !lines || !inks?.every(isMovedInk)) return null;
  // After a save that failed, drawing all of it takes away what was only tried.
  if (places.length + lines.length + inks.length === 0) return null;
  // So does a size that was tried and never saved: then a box has another row than the one it was drawn with.
  const slots = [...canvas.children];
  if (isTrying(canvas) || !slots.every((slot) => placeFor(slot) === drawn.places.get(placeFor(slot)?.id))) return null;
  // Only one that had a place on this canvas keeps its size.
  const isHere = ([was, now]) =>
    drawn.places.get(now.id) === was && [was.x, was.y, now.x, now.y].every(Number.isFinite);
  if (!places.every(isHere)) return null;
  const drawings = new Set([...lines.map(([, row]) => row.ink_node_id), ...inks.map(([, row]) => row.id)]);
  // One that is shown in the words of an item as well is not drawn by its picture alone.
  if (drawings.size > 0 && drawn.frame.querySelector('.tk-embed-ink')) return null;
  const pictures = drawings.size > 0 && !isShown(local) ? null : shownAs(ctx, drawings, 'spatial');
  return pictures && { places, lines, inks, pictures };
}

/**
 * Gives what is on the screen its new places. Only for when they are drawn right after it: a box that is still drawn
 * where it was has to keep its old version, or the next save would put it back there without a word.
 *
 * The buttons in an item keep the row that they were drawn with, and save with its version. So that row takes over what
 * is new. The lists stay the same ones too, because an item that waits for an answer looks whether they are.
 */
export function takeMoved({ local }, { read }, { places, lines, inks }) {
  for (const [name, rows] of Object.entries({ placements: places, inkStrokes: lines, nodes: inks })) {
    const order = new Map(local[name].map((row, i) => [idOf(row), i]));
    for (const [was, now] of rows) for (const key of MOVES[name]) if (key in now) was[key] = now[key];
    if (rows.length > 0) read[name].sort((a, b) => order.get(idOf(a)) - order.get(idOf(b)));
  }
  Object.assign(local, read);
  forgetCanvases();
}
