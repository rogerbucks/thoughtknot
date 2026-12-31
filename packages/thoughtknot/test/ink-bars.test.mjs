// Requirements: container_layouts
// Several effects in one bar (#3402): joining and splitting change no time, and what is put in fits in the bar.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addTo,
  bandsOf,
  joinBars,
  joinable,
  missingIn,
  onlyThis,
  placeIn,
  splitBar,
  stretch,
} from '../web/ink-bars.js';
import { withFollowers } from '../web/ink-follow.js';
import { effectsIn } from '../web/note-timeline-data.js';
import { nameOfEffect } from '../web/note-timeline-fx.js';

const NAMES = { on: 'draw', off: 'rub', move: 'move' };
const cue = (id, at_ms, kind = 'on', { fx = id, part, target = 'x', follows } = {}) => ({
  ...{ id, at_ms, duration_ms: 1000, rev: 1, target_node_id: target },
  props_json: { fx: { v: 1, id: fx, name: NAMES[kind] }, ink: { v: 1, kind, ...(part && { part }), ...(follows && { follows }) } }, // prettier-ignore
});
/** The rows as they are after a change is saved. */
const after = (cues, change) => {
  const { update = [], delete: gone = [] } = withFollowers(cues, change, effectsIn);
  return cues
    .filter((one) => !gone.some(({ id }) => id === one.id))
    .map((one) => ({ ...one, ...update.find(({ id }) => id === one.id)?.patch }));
};
const times = (cues) => cues.map((one) => [one.id, one.at_ms, one.duration_ms]);

test('bars on the same ink that touch can be joined, or else the nearest one', () => {
  const cues = [cue('a', 0), cue('b', 1200), cue('c', 9000), cue('d', 500, 'on', { part: 'p' }), cue('e', 0, 'on', { target: 'y' })]; // prettier-ignore
  const all = effectsIn(cues);
  const its = (id) => joinable(all, all.find((one) => one.id === id)).map((one) => one.id); // prettier-ignore
  assert.deepEqual([its('a'), its('b'), its('c'), its('d'), its('e')], [['b'], ['a'], ['b'], [], []]);
});

test('joining and splitting change no time, also of what follows them', () => {
  const cues = [cue('a', 0), cue('b', 1000, 'move', { follows: { id: 'a', how: 'after' } }), cue('c', 1000, 'off', { follows: { id: 'a', how: 'after' } })]; // prettier-ignore
  const [a, b] = effectsIn(cues);
  const one = after(cues, joinBars(a, b));
  assert.deepEqual(times(one), times(cues));
  const bars = effectsIn(one);
  assert.deepEqual([bars.length, nameOfEffect(bars[0])], [2, 'Draw on + Move']);
  assert.equal(bars[0].cues[1].props.ink.follows, undefined, 'none follows one beside it');
  assert.deepEqual(bandsOf(bars[0]), [{ kind: 'on', from: 0, long: 0.5 }, { kind: 'move', from: 0.5, long: 0.5 }]); // prettier-ignore
  const apart = after(one, splitBar(bars[0]));
  assert.deepEqual(times(apart), times(cues));
  assert.deepEqual(effectsIn(apart).map(nameOfEffect), ['Draw on', 'Move', 'Rub out']);
  assert.deepEqual(after(one, onlyThis(bars[0], 'b')).map(({ id }) => id), ['b', 'c']); // prettier-ignore
});

test('an effect that is put in fits in the bar, and all of a bar can be made longer', () => {
  const [bar] = effectsIn([
    cue('a', 1000, 'move', { fx: 'f', part: 'p' }),
    cue('b', 2000, 'on', { fx: 'f', part: 'p' }),
  ]);
  assert.deepEqual(missingIn(bar), ['off', 'style', 'morph']);
  assert.deepEqual(['on', 'off', 'style'].map((kind) => Object.values(placeIn(bar, kind))), [[1000, 800], [2200, 800], [1000, 2000]]); // prettier-ignore
  const [made] = addTo(bar, {
    target_node_id: 'x',
    at_ms: 0,
    props_json: { ink: { v: 1, kind: 'off' }, fx: {} },
  }).create;
  assert.deepEqual([made.at_ms, made.props_json], [2200, { ink: { v: 1, kind: 'off', part: 'p' }, fx: { v: 1, id: 'f', name: 'rub' } }]); // prettier-ignore
  const its = (by) => stretch(bar, by)?.update.map(({ patch }) => [patch.at_ms, patch.duration_ms]);
  assert.deepEqual([its(1000), its(-1900)], [[[1000, 1500], [2500, 1500]], [[1000, 100], [1050, 100]]]); // prettier-ignore
  const short = [cue('a', 0, 'on', { fx: 'g' }), cue('b', 0, 'move', { fx: 'g' })].map((one) => ({ ...one, duration_ms: 100 })); // prettier-ignore
  assert.equal(stretch(effectsIn(short)[0], -50), null, 'nothing in it can be shorter');
});
