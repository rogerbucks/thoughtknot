// Requirements: container_layouts, storage_contract
// Merged shapes are saved in one step, and Undo brings back the first lines (#3495).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ringsOf } from '../web/ink-rings.js';
import { penOf } from '../web/ink-pens.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
/** A box on a card of 100 by 50, in parts of that. */
const box = (x, y, w, h, more = {}) => ({
  path_json: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(([a, b]) => [a / 100, b / 50]),
  ...{ color: '#111111', width: 2, ref_w: 100, ref_h: 50, ...more },
}); // prettier-ignore

async function open(t) {
  const fx = await openRealScreen(t, 'jobs');
  const post = (at, body) => fx.api(`${HERE}${at}?by=a-device`, { method: 'POST', body });
  const draw = async (strokes) =>
    (await post('/ink/annotate', { target_id: 'gate', strokes, kept: { as: 'card', w: 100 } })).ink_node.id;
  const lines = async (id) => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes;
  const node = async (id) => (await fx.api(`${HERE}/nodes/${id}`)).node;
  const drawings = () => fx.ws.inner().local.nodes.filter((one) => one.kind === 'ink' && !one.deleted_at).map((one) => one.id); // prettier-ignore
  const undo = async () => {
    const all = await fx.api(`${HERE}/steps?by=a-device`);
    await post('/steps/undo', { step: all.undo.step });
    return all.undo.label;
  };
  const pick = async (ids) => {
    const [first, ...also] = ids;
    await fx.ws.load();
    await rest();
    Object.assign(fx.ws.inner().local.ink, { picked: first, also, copy: 0 });
    fx.ws.inner().drawMarks();
    await rest();
  };
  return Object.assign(fx, { post, draw, lines, node, drawings, undo, pick });
}
const size = (points) => Math.abs(points.slice(1).reduce((sum, [x, y], i) => sum + points[i][0] * y - x * points[i][1], 0)) / 2; // prettier-ignore
const placesOf = (row) => JSON.parse(row.path_json).map(([x, y]) => [x * row.ref_w, y * row.ref_h]);

const made = (like, more) => ({ like, path: box(0, 0, 50, 25).path_json, ref_w: 100, ref_h: 50, ...more });

test('the server puts merged shapes in place of the first ones, in one step', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([box(0, 0, 20, 20, { pen: { fill: 'sky' } }), box(10, 10, 20, 20), box(60, 0, 20, 20)]);
  const was = await fx.lines(id);
  const [a, b] = was;
  const gone = [a, b].map(({ stroke_id, rev }) => ({ id: stroke_id, rev, parts: [] }));
  const body = { drawing: id, lines: gone, merge: [made(a.stroke_id)] };
  await fx.post('/ink/change', body);
  const now = await fx.lines(id);
  assert.deepEqual(now.map((one) => one.seq), [1, 3]); // prettier-ignore
  assert.equal(penOf((await fx.node(id)).properties_json, now[0].stroke_id).fill, 'sky', 'it looks like the first one');
  assert.match(await fx.undo(), /^Merged shapes on "/);
  assert.deepEqual((await fx.lines(id)).map((one) => [one.stroke_id, one.path_json]), was.map((one) => [one.stroke_id, one.path_json])); // prettier-ignore
  const [next] = await fx.lines(id);
  for (const merge of [[], [made('other')], [made(was[2].stroke_id)], [made(a.stroke_id, { path: [[0, 0]] })], [made(a.stroke_id, { place: {} })]]) {
    const again = (await fx.lines(id)).slice(0, 2).map(({ stroke_id, rev }) => ({ id: stroke_id, rev, parts: [] }));
    await assert.rejects(fx.post('/ink/change', { ...body, lines: again, merge }), /merge must|list of two/);
  } // prettier-ignore
  assert.equal((await fx.lines(id))[0].rev, next.rev, 'nothing of it is kept');
});

test('on the screen: a hole, pieces that are drawings of their own, and Undo', async (t) => {
  const fx = await open(t);
  const [one, two] = [await fx.draw([box(0, 0, 60, 40)]), await fx.draw([box(10, 10, 20, 20)])];
  await fx.pick([two, one]);
  await fx.press('ink-merge');
  await fx.press('merge-cut');
  await rest();
  const [line, ...more] = await fx.lines(one);
  assert.equal(more.length, 0);
  const { inside } = penOf((await fx.node(one)).properties_json, line.stroke_id);
  assert.equal(inside, 'holes');
  assert.equal(ringsOf(JSON.parse(line.path_json), { inside }).length, 2);
  assert.equal((await fx.lines(two)).length, 0);
  await fx.press('more-undo');
  await rest();
  assert.deepEqual([(await fx.lines(one)).length, (await fx.lines(two)).length], [1, 1]);
  const before = fx.drawings().length;
  await fx.pick([one, two]);
  await fx.press('ink-merge');
  await fx.press('merge-fragment');
  await rest();
  const all = await Promise.all(fx.drawings().map(fx.lines));
  const pieces = all.flat();
  assert.deepEqual(pieces.map((row) => Math.round(ringsOf(placesOf(row), { inside: 'holes' }).map(size).reduce((a, b) => a - b))).sort(), [2000, 400]); // prettier-ignore
  assert.ok(all.every((its) => its.length < 2), 'each is a drawing of its own'); // prettier-ignore
  await fx.press('more-undo');
  await rest();
  assert.deepEqual([(await fx.lines(one)).length, (await fx.lines(two)).length], [1, 1]);
  await fx.ws.load();
  assert.equal(fx.drawings().length, before);
});

test('one shape, and shapes that have nothing in common, change nothing', async (t) => {
  const fx = await open(t);
  const one = await fx.draw([box(0, 0, 20, 20)]);
  await fx.pick([one]);
  assert.equal(fx.byKey('ink-merge'), undefined);
  const two = await fx.draw([box(60, 0, 20, 20)]);
  await fx.pick([one, two]);
  await fx.press('ink-merge');
  await fx.press('merge-overlap');
  await rest();
  assert.match(fx.panel('merge'), /Nothing would be left/);
  assert.deepEqual([(await fx.lines(one)).length, (await fx.lines(two)).length], [1, 1]);
});
