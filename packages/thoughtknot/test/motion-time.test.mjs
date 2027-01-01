// A timeline that starts, stops or changes the speed of what moves by itself (#3402).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isInkEffect } from '../web/ink-effect.js';
import { timesAt } from '../web/group-clocks.js';
import { doesAt, motionIn, rateFor, showMotion } from '../web/note-motion-time.js';

const cue = (id, at, target, ink) => ({ id, at_ms: at, duration_ms: 300, target_node_id: target, props_json: { ink: { v: 1, kind: 'motion', ...ink } } }); // prettier-ignore

test('only what it can do is stored', () => {
  for (const more of [
    { does: 'start' },
    { does: 'slow', item: true },
    { does: 'stop', part: 'p' },
    { does: 'fast', group: 'g', clock: 'g' },
  ])
    assert.ok(isInkEffect({ v: 1, kind: 'motion', ...more }), JSON.stringify(more));
  for (const more of [
    {},
    { does: 'jump' },
    { does: 'start', repeat: 2 },
    { does: 'start', edge: 'sharp' },
    { does: 'stop', group: 'g', part: 'p' },
  ])
    assert.ok(!isInkEffect({ v: 1, kind: 'motion', ...more }), JSON.stringify(more));
  assert.ok(!isInkEffect({ v: 1, kind: 'on', does: 'start' }));
});

test('each thing does what the last change before that time says', () => {
  const parts = new Map([['p', { lines: ['l1'] }]]);
  const groups = new Map([['g', { of: ['box2', 'ink2'] }]]);
  const all = motionIn([
    cue('c', 2000, 'ink', { does: 'stop', part: 'p' }),
    cue('a', 1000, 'ink', { does: 'start' }),
    cue('b', 1500, 'box', { does: 'fast', item: true }),
    cue('d', 3000, 'note', { does: 'slow', group: 'g' }),
  ]);
  const at = (mover, ms) => doesAt(all, mover, { ms, parts, groups });
  const line = { item: 'box', drawing: 'ink', line: 'l1' };
  assert.deepEqual(
    [500, 1000, 1600, 2000].map((ms) => at({ ...line, item: null }, ms)),
    ['stop', 'start', 'start', 'stop'],
  );
  assert.equal(at({ ...line, item: null, line: 'l2' }, 2500), 'start', 'the other lines go on');
  assert.deepEqual(
    [1400, 1600].map((ms) => at({ item: 'box' }, ms)),
    [null, 'fast'],
    'until then it moves as always',
  );
  assert.deepEqual([{ item: 'box2' }, { item: null, drawing: 'ink2', line: 'x' }, { item: 'other' }].map((one) => at(one, 3000)), ['slow', 'slow', null]); // prettier-ignore
  // What is in a group with its own clock goes by that one.
  const own = motionIn([cue('e', 100, 'box', { does: 'stop', item: true, clock: 'g' })]);
  assert.equal(doesAt(own, { item: 'box' }, { ms: (clock) => (clock === 'g' ? 200 : 0) }), 'stop');
});

test('a speed is next to the one it has, and never more than three times in a second', () => {
  assert.deepEqual([rateFor('stop', 'fast', 1000), rateFor('start', 'slow', 1000), rateFor('fast', 'medium', 2000), rateFor('slow', 'fast', 1000)], [0, 1, 2, 0.25]); // prettier-ignore
  assert.equal(Math.round(500 / rateFor('fast', 'medium', 500)), 340);
  assert.equal(rateFor('fast', 'medium', 340), 1);
  assert.equal(
    Math.round(1350 / rateFor('fast', 'medium', 1350, 3)),
    1020,
    'each of the three takes of a wobble counts',
  );
});

test('what a group with its own time does counts once that has begun, and the latest change is the one that counts', () => {
  const groups = new Map();
  const clip = { id: 'g', how: 'follow', at: 1000, rate: 2, one: 1000, rounds: 1 };
  const inGroup = { clock: 'g', does: 'start', item: true };
  const all = motionIn([
    cue('a', 0, 'box', inGroup),
    cue('b', 400, 'box', { does: 'stop', item: true, clock: 'g' }),
    cue('c', 1100, 'box', { does: 'fast', item: true }),
  ]);
  const at = (ms, more) => doesAt(all, { item: 'box' }, { groups, ms: timesAt({ clips: [{ ...clip, ...more }] }, ms) });
  assert.deepEqual([0, 999, 1000, 1100, 1200, 5000].map((ms) => at(ms)), ['stop', 'stop', 'start', 'fast', 'stop', 'stop']); // prettier-ignore
  assert.deepEqual([0, 1100].map((ms) => at(ms, { how: 'press' })), [null, 'fast'], 'a click has not come yet'); // prettier-ignore
});

test('it is held, goes on, and is let go of when the timeline is gone', () => {
  const said = [];
  const el = {
    closest: (by) => (by === '[data-node-id]' ? el : null),
    classList: { contains: () => false },
    dataset: { nodeId: 'box' },
  };
  const one = {
    animationName: 'tk-box-pulse', playState: 'running', effect: { target: el, getComputedTiming: () => ({ duration: 2000 }) },
    pause: () => said.push('pause') && (one.playState = 'paused'),
    play: () => said.push('play') && (one.playState = 'running'),
    updatePlaybackRate: (rate) => said.push(rate),
  }; // prettier-ignore
  const root = { getAnimations: () => [one] };
  const state = {};
  const cues = [
    cue('a', 1000, 'box', { does: 'start', item: true }),
    cue('b', 2000, 'box', { does: 'fast', item: true }),
  ];
  const show = (ms) => (showMotion(root, state, ms === null ? [] : [{ cues, ms }]), said.splice(0));
  assert.deepEqual(
    [show(0), show(500), show(1000), show(2000), show(null), show(null)],
    [['pause'], [], [1, 'play'], [2], [1], []],
  );
});
