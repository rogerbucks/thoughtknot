// Effects on photos and words, worked out (#3402): a photo is wiped in or out and gone closer to, and words come one by
// one. They are the same passes as those on ink, with the box or the words cut into the same pieces. The rules are in
// docs/design/ink-effects.md, "Photos, text, video and sound". The same time always gives the same picture.

import { readInkEffect } from './ink-effect.js';
import { CELLS, MOTION, phaseAt, planPasses, showingAt, styleAt } from './ink-passes.js';
import { parseCueProps } from './timeline-engine.js';

const ONE = 'item';
const NONE = 0.004;
/** From when a word has its new colour. */
export const HALF = 0.5;
/** How far a drawing on a box can go over its sides, in pixels, and still be wiped with it. */
const OVER = 600;
const AS_IT_IS = [1, 0, 0, 1, 0, 0];
/** Where a photo is gone closer to, from its start and its top. */
const TOWARDS = Object.freeze({
  middle: [0.5, 0.5],
  left: [0, 0.5],
  right: [1, 0.5],
  top: [0.5, 0],
  bottom: [0.5, 1],
});

/**
 * The effects on items among the changes of a timeline, by the item: its passes, and where it goes closer. `itemsIn` gives
 * the ids of the items of a group. All of them come, go and change with the whole time of its effect.
 */
export function planItems(cues, { isCalm = false, itemsIn = () => [] } = {}) {
  const all = cues
    .map((cue) => ({ cue, ink: readInkEffect(parseCueProps(cue.props_json).ink) }))
    .filter(({ ink }) => ink && ink.kind !== MOTION)
    .filter(({ ink }) => ink.item || (ink.group && ink.kind !== 'move'))
    .flatMap(({ cue, ink }) =>
      (ink.group ? itemsIn(ink.group) : [cue.target_node_id]).map((target) => ({
        ...ink,
        target,
        at: cue.at_ms,
        length: cue.duration_ms,
      })),
    );
  const plans = new Map();
  for (const [target, its] of Map.groupBy(all, (one) => one.target)) {
    const passes = its.filter(({ kind }) => kind !== 'zoom').map((one) => ({ ...one, strokes: [ONE], order: 'once' }));
    plans.set(target, {
      isCalm,
      passes: passes.length > 0 ? planPasses(passes, new Map([[ONE, 1]]), { isCalm }) : null,
      hasStyle: passes.some(({ kind }) => kind === 'style'),
      zooms: its.filter(({ kind }) => kind === 'zoom').sort((a, b) => a.at - b.at),
    });
  }
  return plans;
}

/** How much each piece of an item shows at a time, or null when all of it does. */
export function showsAt({ passes }, ms) {
  const shows = passes ? showingAt(passes, ONE, ms) : [];
  return shows.some((n) => n < 1 - NONE) ? shows : null;
}

/** How far each piece has its new colour, and which one that is: `[{ tone, by }]`, or null when none has. */
export function tonesAt({ passes, hasStyle }, ms) {
  if (!hasStyle) return null;
  // The colour is only a name here, so each one is worked out by itself: how strong it is over the words' own.
  const styles = passes.passes.get(ONE).filter(({ effect }) => effect.kind === 'style');
  const tones = Array.from({ length: CELLS }, () => ({ tone: 'own', by: 0 }));
  for (const pass of styles) {
    const { color } = pass.effect;
    const only = { isCalm: passes.isCalm, passes: new Map([[ONE, [{ ...pass, effect: { ...pass.effect, color: [1] } }]]]) }; // prettier-ignore
    styleAt(only, ONE, ms, [0]).forEach(({ color: [by] }, i, looks) => {
      // One look stands for all of them when they are the same.
      const its = looks.length === 1 ? tones.map((_, n) => n) : [i];
      // A new colour takes the place of the one before it halfway.
      for (const n of by >= HALF || styles[0] === pass ? its : []) tones[n] = { tone: color ?? 'own', by };
    });
  }
  return tones.some(({ tone, by }) => tone !== 'own' && by > NONE) ? tones : null;
}

/** How much closer a photo is at a time, and towards where. Null when it is as always. */
export function closerAt({ zooms, isCalm }, ms) {
  let [by, x, y] = [1, 0.5, 0.5];
  for (const one of zooms) {
    const far = phaseAt(one, ms, isCalm);
    const [toX, toY] = TOWARDS[one.towards ?? 'middle'];
    [by, x, y] = [by + (one.near - by) * far, x + (toX - x) * far, y + (toY - y) * far];
  }
  return by > 1 + NONE ? { by, x, y } : null;
}

const round = (n) => Number(n.toFixed(3));

/** A mask for a box that shows this much of each piece, from its left to its right, and past its sides as at those. */
export function maskFor(shows, least = 0) {
  const much = shows.map((n) => round(least + (1 - least) * n));
  const stops = much.flatMap((n, i) => {
    const at = (cell) => `rgb(0 0 0 / ${n}) calc(${OVER}px + (100% - ${OVER * 2}px) * ${round(cell / CELLS)})`;
    return [...(n !== much[i - 1] ? [at(i)] : []), ...(n !== much[i + 1] ? [at(i + 1)] : [])];
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/** The mask of a box with all it takes. It is wider than the box, so that what goes over the box is there too. */
export const wipeFor = (shows, least = 0) => ({
  maskImage: maskFor(shows, least),
  maskSize: `calc(100% + ${OVER * 2}px) 100%`,
  maskPosition: `${-OVER}px`,
  maskRepeat: 'repeat-y',
  maskOrigin: 'border-box',
  maskClip: 'no-clip',
});

/**
 * How a photo is made larger inside its own box: all but the part to see is cut off, and that part fills the box. One that is
 * flipped is so outside of this, so the side to go to is the other one there.
 */
export function zoomFor({ by, x: toX, y: toY }, [isFlipped, isUpsideDown] = []) {
  const [x, y] = [isFlipped ? 1 - toX : toX, isUpsideDown ? 1 - toY : toY];
  const off = (n) => `${round(n * (1 - 1 / by) * 100)}%`;
  return {
    transform: `translate(${[x, y].map((n) => `${round((1 - by) * (n - 0.5) * 100) + 0}%`).join(', ')}) scale(${round(by)})`,
    clipPath: `inset(${off(y)} ${off(1 - x)} ${off(1 - y)} ${off(x)})`,
  };
}

/** The piece that a word is in, when there are this many. */
export const cellOf = (nth, count) => Math.min(CELLS - 1, Math.floor(((nth + 0.5) / count) * CELLS));

/** One matrix after another, `b` being the first. */
const after = ([a, b, c, d, e, f], [g, h, i, j, k, l]) => [
  ...[a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j],
  ...[a * k + c * l + e, b * k + d * l + f],
];

/**
 * A move of a group for a box that has a slide, a turn and a size of its own. A browser puts a `transform` inside those, and
 * the group has to go round all of them, so it is worked out the other way round. Both are about the middle of the box.
 */
export function insideOwn(move, { dx = 0, dy = 0, turn = 0, size = 1 } = {}) {
  if (dx === 0 && dy === 0 && turn === 0 && size === 1) return move;
  const by = (turn * Math.PI) / 180;
  const [s, c] = [Math.sin(by), Math.cos(by)];
  const own = after([1, 0, 0, 1, dx, dy], [c * size, s * size, -s * size, c * size, 0, 0]);
  const back = after([c / size, -s / size, s / size, c / size, 0, 0], [1, 0, 0, 1, -dx, -dy]);
  return size > 0 ? after(back, after(move, own)).map((n) => Number(n.toFixed(4)) + 0) : AS_IT_IS;
}
