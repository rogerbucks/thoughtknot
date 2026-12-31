// Effects on photos and words, worked out (#3402): a photo is wiped in or out and gone closer to, and words come one by
// one. They are the same passes as those on ink, with the box or the words cut into the same pieces. The rules are in
// docs/design/ink-effects.md, "Photos, text, video and sound". The same time always gives the same picture.

import { readInkEffect } from './ink-effect.js';
import { CELLS, phaseAt, planPasses, showingAt, styleAt } from './ink-passes.js';
import { parseCueProps } from './timeline-engine.js';

const ONE = 'item';
const NONE = 0.004;
/** Where a photo is gone closer to, from its start and its top. */
const TOWARDS = Object.freeze({
  middle: [0.5, 0.5],
  left: [0, 0.5],
  right: [1, 0.5],
  top: [0.5, 0],
  bottom: [0.5, 1],
});

/** The effects on items among the changes of a timeline, by the item: its passes, and where it goes closer. */
export function planItems(cues, { isCalm = false } = {}) {
  const all = cues
    .map((cue) => ({ cue, ink: readInkEffect(parseCueProps(cue.props_json).ink) }))
    .filter(({ ink }) => ink?.item)
    .map(({ cue, ink }) => ({ ...ink, target: cue.target_node_id, at: cue.at_ms, length: cue.duration_ms }));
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
      for (const n of by > NONE ? its : []) tones[n] = { tone: color ?? 'own', by };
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

/** A mask for a box that shows this much of each piece, from its left to its right. */
export function maskFor(shows, least = 0) {
  const much = shows.map((n) => round(least + (1 - least) * n));
  const stops = much.flatMap((n, i) => {
    const isEdge = n !== much[i - 1] || n !== much[i + 1];
    if (!isEdge) return [];
    const at = (cell) => `rgb(0 0 0 / ${n}) ${round((cell / CELLS) * 100)}%`;
    return [at(i), at(i + 1)];
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/** How a photo is made larger inside its own box: all but the part to see is cut off, and that part fills the box. */
export function zoomFor({ by, x, y }) {
  const off = (n) => `${round(n * (1 - 1 / by) * 100)}%`;
  return {
    scale: String(round(by)),
    transformOrigin: `${round(x * 100)}% ${round(y * 100)}%`,
    clipPath: `inset(${off(y)} ${off(1 - x)} ${off(1 - y)} ${off(x)})`,
  };
}

/** The piece that a word is in, when there are this many. */
export const cellOf = (nth, count) => Math.min(CELLS - 1, Math.floor(((nth + 0.5) / count) * CELLS));
