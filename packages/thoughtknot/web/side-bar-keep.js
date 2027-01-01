// What the side bar keeps on this device (#3851): how much it shows, its width, whether it is folded away, and which rows are
// open. The rows are ids only, and those of private notes are not kept at all.

import { SHOWS } from './side-bar-tree.js';

const KEPT = 'tk.side-bar';
/** The oldest choice goes when there are more. */
const MOST_ROWS = 500;
export const WIDTH = Object.freeze({ least: 200, start: 231, most: 900, step: 20 });

const storageOf = ({ doc }) => {
  try {
    return (doc.defaultView ?? globalThis).localStorage ?? null;
  } catch {
    return null;
  }
};

const inRange = (width) => Math.round(Math.min(WIDTH.most, Math.max(WIDTH.least, width)));

export function readKept(ctx) {
  let kept = {};
  try {
    kept = JSON.parse(storageOf(ctx)?.getItem(KEPT) || '{}') ?? {};
  } catch {
    // What can't be read is as if nothing was kept.
  }
  const pairs = Array.isArray(kept.open)
    ? kept.open.filter((one) => Array.isArray(one) && typeof one[0] === 'string')
    : [];
  return {
    show: SHOWS.includes(kept.show) ? kept.show : SHOWS[0],
    width: Number.isFinite(kept.width) ? inRange(kept.width) : WIDTH.start,
    isFolded: kept.isFolded === true,
    open: new Map(pairs.map(([id, isOpen]) => [id, isOpen === true])),
    openPrivate: new Map(),
  };
}

/** Which rows the user opened and closed, for the notes that are open now. */
export const openRows = (ctx) => (ctx.getZone() === 'private' ? ctx.side.openPrivate : ctx.side.open);

export function keepSide(ctx, patch = {}) {
  Object.assign(ctx.side, patch);
  ctx.side.width = inRange(ctx.side.width);
  const { show, width, isFolded, open } = ctx.side;
  try {
    storageOf(ctx)?.setItem(KEPT, JSON.stringify({ show, width, isFolded, open: [...open].slice(-MOST_ROWS) }));
  } catch {
    // It stays as it is until the window closes.
  }
}
