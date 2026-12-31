// Several effects on ink that share one bar on a timeline (#3402). The rules are in docs/design/ink-effects.md. A bar is
// every change with the same `fx.id`. What is here says what to save, and never changes how anything plays by itself.

import { endOf, newId } from './note-timeline-data.js';

/** The effect that is made of one kind of change. */
export const NAME_OF = Object.freeze({ on: 'draw', off: 'rub', style: 'restyle', move: 'move', morph: 'morph' });
/** Bars this far apart or less can be joined, in milliseconds. */
const CLOSE = 300;
const LEAST = 100;
/** How much of a bar Draw on and Rub out take when they are put in it. */
const SHARE = 0.4;

/** Whether it is made of effects that can share a bar. */
export const isInk = (effect) =>
  effect.cues.every(({ props: { ink } }) => ink && (ink.item || Object.hasOwn(NAME_OF, ink.kind)));
/** What it is about: all the ink there, a part of it, or the photo or the words of the item. A group is a target. */
const partOf = ({ cues: [{ props }] }) => (props.ink.item ? true : (props.ink.part ?? null));
export const nameFor = ({ ink, fx }) => (ink.item ? fx?.name : NAME_OF[ink.kind]);
const isOnSame = (a, b) => isInk(b) && a.target === b.target && partOf(a) === partOf(b);
const apart = (a, b) => Math.max(0, a.at - b.end, b.at - a.end);
const change = (cue, patch) => ({ id: cue.id, expected_rev: cue.rev, patch });
const named = (cue, fx) => change(cue, { props_json: { ...cue.props, fx: { ...cue.props.fx, v: 1, ...fx } } });

/** The bars that this one can be joined with: those that it touches, or else the nearest one on the same ink. */
export function joinable(effects, effect) {
  if (!isInk(effect)) return [];
  const all = effects.filter((one) => one.id !== effect.id && isOnSame(effect, one));
  const near = all.filter((one) => apart(effect, one) <= CLOSE);
  if (near.length > 0 || all.length === 0) return near;
  return [all.reduce((best, one) => (apart(effect, one) < apart(effect, best) ? one : best))];
}

export const joinBars = (effect, other) => ({
  update: other.cues.map((cue) =>
    named(cue, { id: effect.id, name: cue.props.fx?.name ?? NAME_OF[cue.props.ink.kind] }),
  ),
});

/** Gives each effect in a bar a bar of its own, at the time it has. */
export const splitBar = (effect) => ({
  update: effect.cues.map((cue) => named(cue, { id: newId('fx'), name: nameFor(cue.props) })),
});

export const onlyThis = (effect, id) => ({
  delete: effect.cues.filter((cue) => cue.id !== id).map((cue) => ({ id: cue.id, expected_rev: cue.rev })),
});

/** The effects that are not in a bar yet. */
export const missingIn = (effect) =>
  effect.cues[0].props.ink.item
    ? []
    : Object.keys(NAME_OF).filter(
        (kind) =>
          (kind !== 'morph' || !effect.cues[0].props.ink.group) &&
          !effect.cues.some((cue) => cue.props.ink.kind === kind),
      );

/** When an effect that is put in a bar goes: Draw on first, Rub out last, and any other all along. */
export function placeIn({ at, end }, kind) {
  const all = Math.max(LEAST, Math.round(end - at));
  const some = Math.max(LEAST, Math.round(all * SHARE));
  if (kind === 'on') return { at_ms: at, duration_ms: some };
  return kind === 'off' ? { at_ms: at + all - some, duration_ms: some } : { at_ms: at, duration_ms: all };
}

/** Puts one more effect in a bar. `made` is that effect as it is made by itself. */
export function addTo(effect, made) {
  const { ink } = made.props_json;
  const part = partOf(effect);
  const fx = { v: 1, id: effect.id, name: NAME_OF[ink.kind] };
  const [{ target_node_id, props }] = effect.cues;
  const { group } = props.ink;
  const props_json = { ...made.props_json, ink: { ...ink, ...(part && { part }), ...(group && { group }) }, fx };
  return { create: [{ ...made, target_node_id, ...placeIn(effect, ink.kind), props_json }] };
}

/** Makes a bar longer or shorter, and every start and length in it in proportion. Null when nothing can get shorter. */
export function stretch(effect, by) {
  const long = effect.end - effect.at;
  const times = (long + by) / long;
  const next = effect.cues.map((cue) => ({
    cue,
    at_ms: effect.at + Math.round((cue.at_ms - effect.at) * times),
    duration_ms: Math.max(LEAST, Math.round(cue.duration_ms * times)),
  }));
  const isSame = next.every((one) => one.at_ms === one.cue.at_ms && one.duration_ms === one.cue.duration_ms);
  if (!(times > 0) || isSame) return null;
  return { update: next.map(({ cue, ...patch }) => change(cue, patch)) };
}

/** The coloured bands in a bar: which part of it each effect takes. */
export const bandsOf = (effect) =>
  effect.cues.map((cue) => {
    const long = effect.end - effect.at || 1;
    return { kind: cue.props.ink?.kind, from: (cue.at_ms - effect.at) / long, long: (endOf(cue) - cue.at_ms) / long };
  });
