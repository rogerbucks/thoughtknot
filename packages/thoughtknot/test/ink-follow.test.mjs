// Requirements: container_layouts
// One effect after another (#3402): which ones go along when something on a timeline changes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { canFollow, follows, withFollowers } from '../web/ink-follow.js';
import { isInkEffect } from '../web/ink-effect.js';
import { effectsIn } from '../web/note-timeline-data.js';

const cue = (id, at_ms, follows = null, fx = id) => ({
  ...{ id, at_ms, duration_ms: 1000, rev: 1, target_node_id: 'x' },
  props_json: JSON.stringify({ fx: { id: fx, name: 'on' }, ink: { v: 1, kind: 'on', ...(follows && { follows }) } }),
});
const by = (how, id) => ({ id, how });
const move = (id, patch) => ({ update: [{ id, expected_rev: 1, patch }] });
const saved = (cues, change) =>
  Object.fromEntries((withFollowers(cues, change, effectsIn).update ?? []).map(({ id, patch }) => [id, patch]));

test('effects go along with what they follow, however long the row and in whatever order', () => {
  const cues = [cue('c', 2000, by('after', 'b')), cue('a', 0), cue('b', 1000, by('after', 'a')), cue('d', 0, by('with', 'a'))]; // prettier-ignore
  assert.deepEqual(saved(cues, move('a', { at_ms: 500 })), { a: { at_ms: 500 }, b: { at_ms: 1500 }, c: { at_ms: 2500 }, d: { at_ms: 500 } }); // prettier-ignore
  assert.deepEqual(saved(cues, move('a', { duration_ms: 3000 })), { a: { duration_ms: 3000 }, b: { at_ms: 3000 }, c: { at_ms: 4000 } }); // prettier-ignore
});

test('all of an effect goes along, and none starts before the timeline', () => {
  const cues = [cue('a', 3000), cue('b1', 500, null, 'b'), cue('b2', 3000, by('with', 'a'), 'b')];
  assert.deepEqual(saved(cues, move('a', { at_ms: 4000 })), { a: { at_ms: 4000 }, b1: { at_ms: 1500 }, b2: { at_ms: 4000 } }); // prettier-ignore
  assert.deepEqual(saved(cues, move('a', { at_ms: 0 })), { a: { at_ms: 0 }, b1: { at_ms: 0 }, b2: { at_ms: 2500 } });
});

test('an effect of two parts starts where the other one ends, whichever part was first to follow', () => {
  const cues = [cue('a', 10_000), cue('b1', 20_000, null, 'b'), cue('b2', 21_800, by('with', 'a'), 'b')];
  const [a, b] = effectsIn(cues);
  const next = saved(cues, { update: follows(b, a, 'after') });
  assert.deepEqual([next.b1.at_ms, next.b2.at_ms], [11_000, 12_800]);
  assert.deepEqual(
    [next.b1, next.b2].map((one) => one.props_json.ink.follows),
    [by('after', 'a'), undefined],
  );
  const none = saved(cues, { update: follows(b, null) });
  assert.ok([none.b1, none.b2].every(({ at_ms, props_json: { ink } }) => at_ms === undefined && !('follows' in ink)));
});

test('it follows all of an effect, whichever part of that is the last one by then', () => {
  const cues = [cue('a1', 0, null, 'a'), cue('a2', 0, null, 'a'), cue('b', 1000, by('after', 'a1'))];
  const { b } = saved(cues, move('a2', { duration_ms: 3000 }));
  assert.deepEqual([b.at_ms, b.props_json.ink.follows], [3000, by('after', 'a2')]);
  const left = saved([cue('a1', 0, null, 'a'), { ...cue('a2', 0, null, 'a'), duration_ms: 500 }, cue('b', 1000, by('after', 'a1'))], { delete: [{ id: 'a1', expected_rev: 1 }] }); // prettier-ignore
  assert.deepEqual([left.b.at_ms, left.b.props_json.ink.follows], [500, by('after', 'a2')]);
});

test('one that is moved by hand, a copy, and one whose leader is gone follow nothing', () => {
  const cues = [cue('a', 0), cue('b', 1000, by('after', 'a'))];
  const { b } = saved(cues, move('b', { at_ms: 1700 }));
  assert.deepEqual([b.at_ms, b.props_json.ink], [1700, { v: 1, kind: 'on' }]);
  const copy = { ...cue('', 5000, by('after', 'a')), id: undefined };
  const { create } = withFollowers(cues, { create: [copy] }, effectsIn);
  assert.equal(create[0].props_json.ink.follows, undefined);
  assert.deepEqual(saved(cues, { delete: [{ id: 'a', expected_rev: 1 }] }), {});
});

test('none can follow itself, and a circle that is stored moves nothing', () => {
  const chain = effectsIn([
    cue('a', 0),
    cue('b', 1000, by('after', 'a')),
    cue('c', 2000, by('after', 'b')),
    cue('d', 0),
  ]);
  const names = (id) => canFollow(chain, chain.find((one) => one.id === id)).map((one) => one.id); // prettier-ignore
  assert.deepEqual([names('a'), names('b').sort(), names('c').sort()], [['d'], ['a', 'd'], ['a', 'b', 'd']]);
  const circle = [cue('a', 0, by('after', 'b')), cue('b', 1000, by('after', 'a')), cue('c', 0, by('after', 'b'))];
  assert.deepEqual(saved(circle, move('b', { duration_ms: 2000 })).a, undefined);
  for (const follows of [
    { id: 'a' },
    { id: '', how: 'with' },
    { id: 'a', how: 'before' },
    { id: 'a', how: 'with', x: 1 },
  ])
    assert.equal(isInkEffect({ v: 1, kind: 'on', follows }), false);
  assert.equal(isInkEffect({ v: 1, kind: 'move', path: [[0, 0], [null, '5']] }), false); // prettier-ignore
});
