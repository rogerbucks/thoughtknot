// Requirements: container_layouts
// A group in another group on a timeline (#3402).
import assert from 'node:assert/strict';
import test from 'node:test';
import { canHaveClock, clockFor, clockOf, goInside, goOutside } from '../web/group-clocks.js';
import {
  groupOf,
  groupsRound,
  insideGroup,
  readGroups,
  takenApart,
  withMember,
  withoutMember,
} from '../web/ink-groups.js';
import { moveAt, planMoves } from '../web/ink-moves.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const newId = () => 'new';
const INNER = { id: 'bird', of: ['body', 'wing'] };
const OUTER = { id: 'scene', of: ['bird', 'tree'] };
const BOTH = [INNER, OUTER];
const ids = (list) => list.map((one) => one.id);

test('a group has all that is in the groups in it', () => {
  const groups = readGroups(BOTH);
  assert.deepEqual(
    [groups.get('scene').of, groups.get('scene').has],
    [
      ['body', 'wing', 'tree'],
      ['bird', 'tree'],
    ],
  );
  assert.deepEqual([groupOf(groups, 'wing').id, ids(groupsRound(groups, 'wing'))], ['bird', ['bird', 'scene']]);
  assert.deepEqual(insideGroup(groups, 'scene'), ['body', 'wing', 'tree', 'bird']);
  // One that holds itself can only come from somewhere else, and nothing hangs on it.
  const round = readGroups([
    { id: 'a', of: ['b', 'x'] },
    { id: 'b', of: ['a', 'y'] },
  ]);
  assert.deepEqual([round.get('a').of, ids(groupsRound(round, 'x')).length], [['y', 'x'], 2]);
});

test('a group goes in another one, and never in itself or in what it holds', () => {
  assert.deepEqual(withMember([INNER], { id: 'tree', add: 'bird', newId }), [
    INNER,
    { id: 'new', of: ['tree', 'bird'] },
  ]);
  assert.deepEqual(withMember([INNER], { id: 'bird', add: 'tree', newId }), [
    INNER,
    { id: 'new', of: ['bird', 'tree'] },
  ]);
  for (const [id, add] of [['wing', 'bird'], ['bird', 'bird'], ['wing', 'scene'], ['bird', 'scene'], ['scene', 'bird'], ['scene', 'wing']])
    assert.equal(withMember(BOTH, { id, add, newId }), null, `${add} with ${id}`); // prettier-ignore
  assert.equal(withMember([OUTER, INNER], { id: 'x', add: 'bird', newId }), null, 'it is in one group at most');
});

test('what was in a group that is taken apart stays in the group round it', () => {
  assert.deepEqual(takenApart(BOTH, 'bird', new Set()), [{ ...OUTER, of: ['body', 'wing', 'tree'] }]);
  assert.deepEqual(takenApart(BOTH, 'bird', new Set(['bird'])), [{ ...INNER, apart: true }, { ...OUTER, of: ['body', 'wing', 'tree'] }]); // prettier-ignore
  const apart = readGroups(takenApart(BOTH, 'scene', new Set(['scene'])));
  assert.deepEqual([apart.get('scene').of, ids(groupsRound(apart, 'wing'))], [['body', 'wing', 'tree'], ['bird']]);
  assert.deepEqual(
    withoutMember(BOTH, 'wing', new Set()),
    [{ ...OUTER, of: ['body', 'tree'] }],
    'a group of one is none',
  );
  assert.deepEqual(withoutMember(BOTH, 'bird', new Set()), [INNER]);
});

test('the larger one goes round what the smaller one did, whichever came first', () => {
  const box = [0, 0, 10, 10];
  const one = (group, holds, more) => ({ kind: 'move', at: 0, length: 100, strokes: ['l'], about: new Map([['l', box]]), group, holds, ...more }); // prettier-ignore
  const [turn, slide] = [one('scene', 3, { turn: 90 }), one('bird', 2, { dx: 20 })];
  for (const effects of [
    [turn, slide],
    [slide, turn],
  ]) {
    const at = moveAt(planMoves(effects, new Map([['l', 1]]), new Map([['l', box]])), 'l', 100);
    // Across becomes down, because all of it was turned.
    assert.deepEqual(at.map((n) => Math.round(n)), [0, 1, -1, 0, 10, 20]); // prettier-ignore
  }
});

test('one time of its own for a group and all that is in it', () => {
  const timed = (raw, id) => readGroups(raw.map((one) => (one.id === id ? { ...one, own: { how: 'loop', at: 0, rounds: 2 } } : one))); // prettier-ignore
  const outside = timed(BOTH, 'scene');
  assert.deepEqual([clockFor(outside, 'wing'), clockFor(outside, 'bird'), clockFor(outside, 'scene')], ['scene', 'scene', null]); // prettier-ignore
  assert.deepEqual(['bird', 'scene'].map((id) => canHaveClock(outside, id)), [false, true]); // prettier-ignore
  assert.deepEqual(['bird', 'scene'].map((id) => canHaveClock(timed(BOTH, 'bird'), id)), [true, false]); // prettier-ignore
  const cue = (id, at, target, ink) => ({ id, rev: 1, at_ms: at, duration_ms: 100, target_node_id: target, props_json: { ink: { v: 1, kind: 'move', ...ink } } }); // prettier-ignore
  const all = [
    cue('a', 500, 'note', { group: 'bird' }),
    cue('b', 700, 'wing', {}),
    cue('c', 900, 'note', { group: 'scene' }),
  ];
  const { from, update } = goInside({ all, groups: readGroups(BOTH) }, 'scene');
  assert.deepEqual([from, ids(update)], [500, ['a', 'b']], 'what is done to the group in it goes along');
  const inside = all.map((one) => ({ ...one, ...update.find(({ id }) => id === one.id)?.patch }));
  assert.deepEqual(inside.map((one) => clockOf(one)), ['scene', 'scene', null]); // prettier-ignore
  const back = goOutside({ all: inside, groups: timed(BOTH, 'scene') }, 'scene');
  assert.deepEqual(back.map(({ patch }) => patch.at_ms), [0, 200]); // prettier-ignore
});

test('in the panel a group goes in a group, and each of them can be chosen', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  for (const [i, id] of ['well', 'gate', 'pond'].entries()) {
    fx.repo.createNode({ id: `new-${id}`, role: 'element', kind: 'items', title: id, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: `new-${id}`, order_idx: 9 + i });
  }
  await fx.ws.load();
  await fx.press('add-timeline');
  await rest();
  const tl = fx.ws.inner().timeline;
  const press = async (key) => {
    await fx.press(key);
    await rest();
  };
  await fx.select('new-well');
  await press('tl-group');
  await press('tl-in-new-gate');
  const inner = tl.chosenItem().id;
  await press('tl-group-change');
  await press('tl-group');
  assert.equal(fx.byKey('tl-in-new-well'), undefined, 'what is in the group goes with it');
  await press('tl-in-new-pond');
  const outer = tl.chosenItem().id;
  assert.notEqual(outer, inner);
  assert.deepEqual(tl.data.groups.get(outer).has, [inner, 'new-pond']);
  await press('tl-fx-move');
  const moved = () => fx.all().filter((el) => /^matrix/.test(el.style?.transform ?? '')).length;
  tl.jump(tl.data.cues[0].duration_ms);
  assert.equal(moved(), 3);
  // A press on the page stands for all of it, and the panel has the ones in it.
  await fx.select('new-well');
  assert.equal(tl.chosenItem().id, outer);
  await press('tl-group-1');
  assert.equal(tl.chosenItem().id, inner);
  await press('tl-group-one');
  assert.equal(tl.chosenItem().id, 'new-well');
  // With a time of its own for the outer one, what goes in or out of the inner one changes its time too.
  const clocks = () => Object.fromEntries(tl.data.all.map((one) => [one.target_node_id, clockOf(one)]));
  await press('tl-fx-leave');
  const time = (own) => tl.change((now) => ({ set: { groups: now.deltas.groups.map((one) => (one.id === outer ? { ...one, own } : one)) }, cues: { update: own ? goInside(now, outer).update : [] } })); // prettier-ignore
  await time({ how: 'follow', at: 0 });
  await rest();
  assert.equal(clocks()['new-well'], outer);
  await fx.select('new-gate');
  await press('tl-group-1');
  if (!fx.byKey('tl-in-new-well')) await press('tl-group-change');
  await press('tl-in-new-well');
  assert.deepEqual([tl.data.groups.has(inner), clocks()['new-well']], [false, null]);
  await press('more-undo');
  assert.equal(clocks()['new-well'], outer);
  // Effects on a group that is taken apart stay on that time, and come back from it with the last of the timed one.
  await press('tl-group-1');
  await press('tl-fx-move');
  await press('tl-ungroup');
  const onInner = () => clockOf(tl.data.all.find((one) => one.props_json.includes(inner)));
  assert.equal(onInner(), outer);
  await fx.select('new-pond');
  await press('tl-group-all');
  for (const id of ['new-well', 'new-gate']) {
    if (!fx.byKey(`tl-in-${id}`)) await press('tl-group-change');
    await press(`tl-in-${id}`);
  }
  assert.deepEqual([tl.data.groups.get(outer).apart, onInner()], [true, null]);
  for (let i = 0; i < 4; i += 1) await press('more-undo');
  await time(undefined);
  await fx.select('new-well');
  await press('tl-group-1');
  await press('tl-ungroup');
  assert.deepEqual(tl.data.groups.get(outer).has, ['new-well', 'new-gate', 'new-pond']);
  assert.equal(tl.data.groups.has(inner), false);
});
