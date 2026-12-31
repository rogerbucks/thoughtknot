// Requirements: container_layouts
// Turning and flipping drawings (#3455): the sums, and what is stored of it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { middleOf, turned } from '../web/drawn-lines.js';
import { flipLines, turnBy, turnLines, turnOf } from '../web/ink-turn.js';
import { tidyAngle } from '../web/item-turn.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const line = (points, more = {}) => ({ drawing: 'a', points, width: 2, scale: 1, ...more });
const near = (one, two) => one.flat().forEach((n, i) => assert.ok(Math.abs(n - two.flat()[i]) < 1e-6, `${one} ${two}`));

test('an angle is from -180 to 180, and one that can’t be read is none', () => {
  assert.deepEqual([0, 190, -190, 360, 180, -180, 29.96, 46.9].map(tidyAngle), [0, -170, 170, 0, 180, 180, 30, 46.9]);
  const read = (properties_json) => turnOf({ properties_json });
  assert.deepEqual([read('{"turn":20}'), read('{"turn":"x"}'), read('no'), read(null), turnOf(null)], [20, 0, 0, 0, 0]);
});

test('lines turn round a middle that turning does not move, so they come back to where they were', () => {
  const hook = Array.from({ length: 400 }, (_, i) => [i < 300 ? 0 : i - 300, i < 300 ? i : 300]);
  let now = [line(hook)];
  for (let i = 0; i < 24; i += 1) now = turned(now, 15);
  near(now[0].points, hook);
  near([middleOf([line([[0, 0], [10, 0], [5, 1]])])], [[5, 0]]); // prettier-ignore
  near([middleOf([line([[3, 4], [3, 4]])])], [[3, 4]]); // prettier-ignore
});

test('a drag is pulled to a quarter turn, goes in steps with Shift, and freely with Ctrl', () => {
  const at = (degrees) => [100 * Math.cos((degrees * Math.PI) / 180), 100 * Math.sin((degrees * Math.PI) / 180)];
  const by = (to, start = 0, keys = {}) => Math.round(turnBy(start, [0, 0], at(0), at(to), keys));
  assert.deepEqual([by(87), by(80), by(87, 0, { ctrlKey: true }), by(80, 0, { shiftKey: true })], [90, 80, 87, 75]);
  assert.deepEqual([by(72, 20), by(-22, 20)], [70, -20], 'the pull is for the angle that it gets');
});

test('several turn as one, and each keeps an angle of its own', () => {
  const two = [line([[0, 0], [10, 0]]), line([[90, 0], [100, 0]], { drawing: 'b' })]; // prettier-ignore
  const was = ({ drawing }) => (drawing === 'a' ? 10 : 0);
  const now = turnLines(two, 90, was);
  near(now[0].points, [[50, -50], [50, -40]]); // prettier-ignore
  assert.deepEqual(now.map((one) => one.turn), [100, 90]); // prettier-ignore
  assert.equal('turn' in turnLines(two, 90, () => undefined)[0], false, 'a part of a drawing has none');
  const flat = flipLines(two, 'across', was);
  near(flat[0].points, [[100, 0], [90, 0]]); // prettier-ignore
  assert.equal(flat[0].turn, -10);
});

test('the angle is stored with the drawing, survives a move, and goes to a part that is split off', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const HERE = '/api/core/research';
  const post = (at, body) => fx.api(`${HERE}${at}?by=a-device`, { method: 'POST', body });
  const path = [[0, 0], [1, 0.5]]; // prettier-ignore
  const stroke = { path_json: path, color: '#111111', width: 2, ref_w: 100, ref_h: 50 };
  const kept = { as: 'card', w: 100 };
  const { ink_node: ink } = await post('/ink/annotate', { target_id: 'gate', strokes: [stroke, stroke], kept });
  const place = { from: 'gate', target_id: 'gate', anchor_space: 'element', on: null, kept };
  const rows = async (id) => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes;
  const turn = async (id = ink.id) => turnOf((await fx.api(`${HERE}/nodes/${id}`)).node);
  const change = async (more, lines) =>
    post('/ink/change', {
      drawing: ink.id,
      lines: (lines ?? (await rows(ink.id))).map(({ stroke_id: id, rev }) => ({ id, rev, path })),
      place: { ...place, ...more },
    });
  for (const wrong of ['30', 181, null]) await assert.rejects(change({ turn: wrong }), /turn must be/);
  await change({ turn: 30 });
  assert.equal(await turn(), 30);
  await change({});
  assert.equal(await turn(), 30);
  const [, part] = await rows(ink.id);
  const lines = [{ id: part.stroke_id, rev: part.rev }];
  const { drawing } = await post('/ink/change', { drawing: ink.id, split: true, lines, place });
  assert.deepEqual([await turn(), await turn(drawing)], [30, 30]);
  await change({ turn: 0 });
  assert.equal(await turn(), 0);
  const { undo } = await fx.api(`${HERE}/steps?by=a-device`);
  await post('/steps/undo', { step: undo.step });
  assert.equal(await turn(), 30);
});

test('the middle of any number of points is found at once', () => {
  // This many went round in their own order once, and took half a minute.
  const spiral = Array.from({ length: 3959 }, (_, i) => [i * Math.cos(i / 9), i * Math.sin(i / 9)]);
  const start = Date.now();
  middleOf([line(spiral)]);
  assert.ok(Date.now() - start < 2000);
});
