// Requirements: container_layouts
// Groups of drawings and items on a timeline (#3402).
import assert from 'node:assert/strict';
import test from 'node:test';
import { addTo, missingIn } from '../web/ink-bars.js';
import { isInkEffect, readInkEffect } from '../web/ink-effect.js';
import { followLines, groupOf, readGroups, takenApart, withMember, withoutMember } from '../web/ink-groups.js';
import { moveAt, planMoves } from '../web/ink-moves.js';
import { insideOwn } from '../web/item-passes.js';
import { goalOf } from '../web/note-ink-move-box.js';
import { effectStops } from '../web/note-show-effects.js';
import { choose } from '../web/note-timeline-ink.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const newId = () => 'g2';
const NEW = { id: 'g', of: ['a', 'b'], more: 1 };

test('something is in one group at most, and a group of one is none', () => {
  assert.deepEqual(withMember(undefined, { id: 'a', add: 'b', newId }), [{ id: 'g2', of: ['a', 'b'] }]);
  assert.deepEqual(withMember([NEW], { id: 'b', add: 'c', newId }), [{ ...NEW, of: ['a', 'b', 'c'] }]);
  assert.equal(withMember([NEW], { id: 'c', add: 'a', newId }), null);
  assert.deepEqual(withoutMember([NEW], 'a', new Set()), []);
  assert.deepEqual(withoutMember([NEW], 'a', new Set(['g'])), [{ ...NEW, of: ['b'], apart: true }], 'its effects go off a'); // prettier-ignore
  assert.deepEqual(withoutMember([{ ...NEW, of: ['a', 'b', 'c'] }], 'a', new Set()), [{ ...NEW, of: ['b', 'c'] }]);
  const [apart] = takenApart([NEW], 'g', new Set(['g']));
  assert.deepEqual(apart, { ...NEW, apart: true }, 'its effects stay');
  assert.equal(groupOf(readGroups([apart]), 'a'), null);
  assert.deepEqual([...readGroups([NEW, null, { id: 1 }, 'x']).keys()], ['g']);
});

test('a drawing that is split or joined keeps its group', () => {
  assert.deepEqual(followLines([NEW], { from: 'a', to: 'new' })[0].of, ['a', 'b', 'new']);
  assert.deepEqual(followLines([NEW], { from: 'a', to: 'c', isGone: true })[0].of, ['c', 'b']);
  const two = [NEW, { id: 'h', of: ['c', 'd'] }];
  assert.deepEqual(followLines(two, { from: 'a', to: 'c', isGone: true }).map(({ of }) => of), [['b'], ['c', 'd']]); // prettier-ignore
  assert.equal(followLines([NEW], { from: 'x', to: 'y' }), null);
});

test('only what a group can do is stored', () => {
  const its = (more) => isInkEffect({ v: 1, group: 'g', ...more });
  for (const kind of ['on', 'off', 'style', 'move']) assert.ok(its({ kind }), kind);
  for (const more of [
    { kind: 'morph' },
    { kind: 'zoom' },
    { kind: 'on', part: 'p' },
    { kind: 'on', item: true },
    { kind: 'on', group: '' },
  ])
    // prettier-ignore
    assert.ok(!its(more), JSON.stringify(more));
});

test('an effect that is put in the bar of a group is about that group', () => {
  const props = { ink: { v: 1, kind: 'on', group: 'g' }, fx: { v: 1, id: 'f', name: 'draw' } };
  const bar = { id: 'f', at: 0, end: 1000, cues: [{ target_node_id: 'note', props }] };
  assert.deepEqual(missingIn(bar), ['off', 'style', 'move']);
  const made = { target_node_id: 'g', at_ms: 0, props_json: { ink: { v: 1, kind: 'move', dx: 5 }, fx: {} } };
  const [one] = addTo(bar, made).create;
  assert.deepEqual([one.target_node_id, one.props_json.ink.group], ['note', 'g']);
});

const placed = ([a, b, c, d, e, f], [x, y]) => [a * x + c * y + e, b * x + d * y + f].map((n) => Math.round(n * 100) / 100); // prettier-ignore

test('what is in different pictures goes round one middle', () => {
  // The same group, seen from a picture that begins 100 further to the right.
  const about = new Map([['one', [0, 0, 200, 100]], ['two', [-100, 0, 100, 100]]]); // prettier-ignore
  const effect = { kind: 'move', turn: 180, pace: 'steady', at: 0, length: 1000, strokes: ['one', 'two'], group: 'g', about }; // prettier-ignore
  const plan = planMoves([effect], new Map([['one', 1], ['two', 1]]), new Map()); // prettier-ignore
  assert.deepEqual(placed(moveAt(plan, 'one', 1000), [0, 0]), [200, 100]);
  assert.deepEqual(placed(moveAt(plan, 'two', 1000), [-100, 0]), [100, 100], 'the same place, from there');
});

test('a box with a turn, a size and a slide of its own goes the same way as the rest', () => {
  const move = [0, 1, -1, 0, 30, 40];
  const own = { dx: 10, dy: -5, turn: 30, size: 2 };
  const by = Math.PI / 6;
  const [c, s] = [2 * Math.cos(by), 2 * Math.sin(by)];
  const asOwn = (at) => placed([c, s, -s, c, 10, -5], at);
  // A browser does the transform first, and then what the box has of its own.
  const seen = asOwn(placed(insideOwn(move, own), [7, 3]));
  const wanted = placed(move, asOwn([7, 3]));
  seen.forEach((n, i) => assert.ok(Math.abs(n - wanted[i]) < 0.1, `${seen} ${wanted}`));
  assert.equal(insideOwn(move), move);
});

test('a drawing and an item are grouped in the panel, and a Move takes both', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const strokes = [{ color: '#ff0000', width: 2, coord_unit: 'norm', ref_w: 100, ref_h: 50, path_json: [[0, 0.2], [1, 0.2]] }]; // prettier-ignore
  await fx.api(`${HERE}/ink/annotate?by=another-one`, {
    method: 'POST',
    body: { target_id: 'diary', anchor_space: 'element', strokes, kept: { as: 'card', w: 100 } },
  });
  fx.repo.createNode({ id: 'well', role: 'element', kind: 'items', title: 'Well', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'well', order_idx: 9 });
  await fx.ws.load();
  await fx.press('add-timeline');
  await rest();
  const tl = fx.ws.inner().timeline;
  const other = 'well';
  await fx.select(other);
  await fx.press('tl-group');
  const drawing = fx.all().find((el) => el.dataset.k?.startsWith('tl-in-') && el.title === 'Drawing');
  await fx.press(drawing.dataset.k);
  await rest();
  const [group] = tl.data.groups.values();
  assert.deepEqual(group.of, [other, drawing.dataset.k.slice('tl-in-'.length)]);
  assert.equal(tl.chosenItem().id, group.id, 'the group is what is chosen now');
  await fx.press('tl-fx-move');
  await rest();
  const [cue] = (await fx.api(`${HERE}/timeline-cues?limit=5000`)).cues;
  assert.deepEqual([cue.target_node_id, JSON.parse(cue.props_json).ink.group], ['garden', group.id]);
  const moved = () => fx.all().filter((el) => /^matrix/.test(el.style?.transform ?? '')).length;
  const copies = () => fx.all().filter((el) => /^matrix/.test(el.getAttribute?.('transform') ?? '')).length;
  tl.jump(tl.data.cues[0].duration_ms);
  assert.deepEqual([moved(), copies()], [1, 1]);
  await fx.press('tl-group-one');
  assert.equal(tl.chosenItem().id, other);
  await fx.press('tl-group-all');
  await fx.press('tl-ungroup');
  await rest();
  assert.equal(tl.chosenItem().id, other);
  assert.equal(tl.data.cues.length, 1, 'its effect stays');
  assert.deepEqual([moved(), copies()], [1, 1], 'and plays');
  await fx.press('tl-close');
  await rest();
  assert.deepEqual([moved(), copies()], [0, 0]);
});

test('something that was chosen from the list stands for its group once it is in one', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.createNode({ id: 'well', role: 'element', kind: 'items', title: 'Well', topic: 'garden' });
  fx.repo.createPlacement({ parent_id: 'garden', child_id: 'well', order_idx: 9 });
  await fx.ws.load();
  await fx.press('add-timeline');
  await rest();
  const tl = fx.ws.inner().timeline;
  for (const isExact of [false, true]) {
    choose({ ...fx.ws.inner(), timeline: tl }, 'diary', { isExact });
    await rest();
    assert.equal(tl.chosenItem().id, 'diary');
    await fx.press('tl-group');
    await fx.press('tl-in-well');
    await rest();
    assert.equal(tl.chosenItem().isGroup, true, `chosen ${isExact ? 'by its row' : 'in the list'}`);
    await fx.press('tl-group-one');
    assert.equal(tl.chosenItem().id, 'diary');
    await fx.select('well');
    await fx.select('diary');
    assert.equal(tl.chosenItem().isGroup, true, 'only this ends with the next press on the page');
    if (!isExact) {
      await fx.press('tl-ungroup');
      await rest();
    }
  }
  // Without ink in it, the box on the page still shows where it goes, and so a way can be drawn.
  await fx.press('tl-fx-move');
  await rest();
  const [cue] = tl.data.cues;
  const ink = JSON.parse(cue.props_json).ink;
  const [stop] = effectStops(tl.data, 'effect');
  assert.equal(stop.near, 'diary', 'presenting goes to something in the group');
  const goal = goalOf(fx.ws.inner().ui.stageBody, tl, { cue, ink: readInkEffect(ink) });
  assert.equal(goal === null, false);
  assert.ok(Math.abs(goal.middle[0] - goal.from[0] - 120) < 0.1, 'as far as the Move goes');
});
