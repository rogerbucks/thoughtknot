// Requirements: container_layouts, storage_contract
// What is in front of what among drawings and their lines (#3401). The order that lines were drawn in never changes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isOver, readFronts, restack, stacked, withFronts } from '../web/ink-order.js';
import { drawInk } from '../web/note-embed-ink.js';
import { linesOn } from '../web/note-ink-effects.js';
import { pickInk } from '../web/note-screen-ink-pick.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const all = (...ids) => ids.map((id, i) => ({ id, place: i + 1 }));
const order = (was, made) =>
  was
    .map(({ id, place }) => ({ id, place: made?.get(id) ?? place }))
    .sort((a, b) => a.place - b.place)
    .map(({ id }) => id)
    .join('');
const newest = (last) => Math.floor(last) + 1;

test('forward and backward go past the next one that is overlapped, and past all that belongs to it', () => {
  const was = all('a', 'b', 'c', 'd');
  const over = (pairs) => (a, b) => pairs.includes([a, b].sort().join(''));
  const go = (its, way, more = {}) => order(was, restack(was, its, way, { newest, meets: () => true, ...more }));
  assert.equal(go(['a'], 'forward'), 'bacd');
  assert.equal(go(['a'], 'forward', { meets: over(['ac']) }), 'bcad', 'b is not there to be seen');
  assert.equal(go(['d'], 'backward', { meets: over(['ad']) }), 'dabc');
  assert.equal(restack(was, ['a'], 'forward', { newest, meets: () => false }), null);
  assert.equal(restack(was, ['d'], 'front', { newest }), null);
  assert.equal(restack(was, ['a'], 'back', { newest }), null);
  assert.equal(go(['a', 'c'], 'front'), 'bdac');
  assert.equal(go(['b', 'd'], 'back'), 'bdac');
  assert.equal(go(['a', 'b'], 'forward'), 'cabd', 'they stay together');
  // The hills are one part, so the sun goes behind both at once.
  const hills = { together: (id) => (id === 'b' || id === 'c' ? ['b', 'c'] : [id]) };
  assert.equal(go(['d'], 'backward', hills), 'adbc');
});

test('something new is on top of what was brought to the front, however often that is done', () => {
  let was = all('a', 'b', 'c');
  for (let i = 0; i < 200; i += 1) {
    const id = was.toSorted((a, b) => a.place - b.place)[0].id;
    const sorted = was.toSorted((a, b) => a.place - b.place);
    const made = restack(sorted, [id], 'front', { newest });
    was = sorted.map((one) => ({ ...one, place: made.get(one.id) ?? one.place }));
    const places = was.map(({ place }) => place);
    assert.equal(new Set(places).size, 3);
    assert.ok(Math.max(...places) < 4);
    assert.equal(was.toSorted((a, b) => a.place - b.place).at(-1).id, id);
  }
});

test('what can’t be read is as if nobody had moved it, and other things of a drawing stay', () => {
  assert.deepEqual(readFronts('{'), { front: null, fronts: new Map() });
  assert.deepEqual(readFronts({ front: '3', fronts: { a: 1.5, b: 'x' } }), { front: null, fronts: new Map([['a', 1.5]]) }); // prettier-ignore
  const now = withFronts({ pen: { grain: 'chalk' }, fronts: { a: 1, gone: 2 } }, ['a', 'b'], { front: 5, fronts: { b: 3, a: null } }); // prettier-ignore
  assert.deepEqual(now, { pen: { grain: 'chalk' }, front: 5, fronts: { b: 3 } });
  const drawings = [{ place: 2, lines: ['a', 'b'].map((id) => ({ id })) }, { place: 1, lines: [{ id: 'c' }] }]; // prettier-ignore
  assert.deepEqual(stacked(drawings).map(({ line, nth }) => [line.id, nth]), [['c', 2], ['a', 0], ['b', 1]]); // prettier-ignore
});

test('lines overlap when they cross or touch, and all of a filled shape counts', () => {
  const line = (points, pen = {}) => ({ points, width: 2, pen });
  const box = [[0, 0], [40, 0], [40, 40], [0, 40], [0, 0]]; // prettier-ignore
  const dot = line([[18, 18], [22, 22]]); // prettier-ignore
  assert.equal(isOver([line(box)], [dot]), false, 'inside an empty box nothing covers it');
  assert.equal(isOver([line(box, { fill: 'sky' })], [dot]), true);
  assert.equal(isOver([dot], [line([[18, 22], [22, 18]])]), true); // prettier-ignore
  assert.equal(isOver([dot], [line([[23, 23], [40, 23]])]), true, 'they are as thick as they are drawn'); // prettier-ignore
  assert.equal(isOver([dot], [line([[30, 30], [40, 23]])]), false); // prettier-ignore
});

const line = (y, more = {}) => ({
  ...{ path_json: [[0, y], [0.5, y], [1, y]], color: '#111111', width: 8, ref_w: 100, ref_h: 50 }, // prettier-ignore
  ...more,
});
/** Drawings that all overlap, on one item. `counts` says how many lines each has. */
async function open(t, counts) {
  const fx = await openRealScreen(t, 'jobs');
  const post = (at, body, by = 'a-device') => fx.api(`${HERE}${at}?by=${by}`, { method: 'POST', body });
  const ids = [];
  for (const n of counts) {
    const strokes = Array.from({ length: n }, (_, i) => line(0.3 + 0.05 * (ids.length + i)));
    ids.push((await post('/ink/annotate', { target_id: 'gate', strokes, kept: { as: 'card', w: 100 } })).ink_node.id);
    await rest(4);
  }
  await fx.ws.load();
  const seen = () =>
    fx
      .all()
      .filter((el) => el.dataset.drawing && el.getAttribute('points'))
      .map((el) => el.dataset);
  const lines = async (id) => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes;
  const undo = async () => {
    const by = fx.device;
    const { undo: step } = await fx.api(`${HERE}/steps?by=${by}`);
    await post('/steps/undo', { step: step.step }, by);
    await fx.ws.load();
    return step.label;
  };
  const drawn = () => seen().map(({ drawing }) => ids.indexOf(drawing));
  const key = (name) => fx.pressKey(name, { ctrlKey: false });
  return Object.assign(fx, { post, ids, seen, lines, undo, drawn, key });
}

test('a drawing goes behind another one with a key or a button, and Undo puts it back', async (t) => {
  const fx = await open(t, [1, 1, 1]);
  const ctx = fx.ws.inner();
  const said = [];
  ctx.setStatus = (words) => said.push(words);
  assert.deepEqual(fx.drawn(), [0, 1, 2]);
  await pickInk(ctx, fx.ids[2]);
  await fx.key('[');
  await rest();
  assert.deepEqual(fx.drawn(), [0, 2, 1]);
  await fx.key('{');
  await rest();
  assert.deepEqual(fx.drawn(), [2, 0, 1]);
  await fx.key('[');
  await rest();
  assert.deepEqual(said, ['Nothing behind it overlaps it.']);
  await fx.press('ink-align');
  await fx.press('order-front');
  await rest();
  assert.deepEqual(fx.drawn(), [0, 1, 2]);
  await fx.press('order-front');
  await rest();
  assert.equal(said.at(-1), 'It is in front already.');
  assert.match(await fx.undo(), /^Changed what is in front on "/);
  assert.deepEqual(fx.drawn(), [2, 0, 1]);
  // Something new is on top, and the lines and their versions are as they were.
  const { ink_node: more } = await fx.post('/ink/annotate', { target_id: 'gate', strokes: [line(0.4)], kept: { as: 'card', w: 100 } }); // prettier-ignore
  await fx.ws.load();
  assert.equal(fx.seen().at(-1).drawing, more.id);
});

test('one line goes behind another in the full view, and effects still play in the order they were drawn', async (t) => {
  const fx = await open(t, [3]);
  const ctx = fx.ws.inner();
  const [id] = fx.ids;
  const own = (await fx.lines(id)).map((one) => one.stroke_id);
  const nth = () => fx.seen().map((one) => own.indexOf(one.line));
  await pickInk(ctx, id);
  await fx.press('ink-full');
  ctx.local.ink.full.picks = [own[2]];
  fx.all().find((el) => el.classList.contains('tk-ink-paper')).focus(); // prettier-ignore
  await fx.key('{');
  await rest();
  assert.deepEqual(nth(), [2, 0, 1]);
  assert.deepEqual((await fx.lines(id)).map((one) => [one.stroke_id, one.seq]), own.map((one, i) => [one, i + 1])); // prettier-ignore
  const [played] = linesOn(ctx.ui.stageBody, id);
  assert.deepEqual(played.map((el) => own.indexOf(el.dataset.line)), [0, 1, 2]); // prettier-ignore
  // In the words of a note it shows the same way.
  const shown = drawInk(ctx, id, 'A drawing')
    .querySelectorAll('polyline')
    .map((el) => el.getAttribute('points'));
  assert.ok(Number(shown[0].split(',')[1].split(' ')[0]) > Number(shown[1].split(',')[1].split(' ')[0]));
  // What an effect takes as one is passed as one.
  const deltas_json = { v: 1, moments: [], parts: [{ id: 'hills', lines: own.slice(0, 2) }] };
  const view = { target_container_id: 'jobs', owner_id: 'app:timeline', persistence: 'saved', deltas_json };
  await fx.post('/view-overrides', view);
  await fx.ws.load();
  // Only while there is one: a part without an effect says nothing.
  await fx.key(']');
  await rest();
  assert.deepEqual(nth(), [0, 2, 1]);
  await fx.key('[');
  await rest();
  assert.deepEqual(nth(), [2, 0, 1]);
  // Or when it has a name.
  const { view_overrides: kept } = await fx.api('/api/core/research/view-overrides?owner_id=app:timeline');
  const named = { ...deltas_json, parts: [{ ...deltas_json.parts[0], name: 'The hills' }] };
  const change = (rev, now) => fx.api(`/api/core/research/view-overrides/${kept[0].id}`, { method: 'PATCH', body: { expected_rev: rev, patch: { deltas_json: now } } }); // prettier-ignore
  await change(kept[0].rev, named);
  await fx.ws.load();
  await fx.key(']');
  await rest();
  assert.deepEqual(nth(), [0, 1, 2]);
  await fx.key('[');
  await rest();
  assert.deepEqual(nth(), [2, 0, 1]);
  await change(kept[0].rev + 1, deltas_json);
  const { timeline } = await fx.post('/timelines', { container_id: 'jobs', name: 'Time' });
  const props_json = { ink: { v: 1, kind: 'on', part: 'hills' }, fx: { v: 1, id: 'fx-hills', name: 'draw' } };
  const cue = { track_id: timeline.id, target_node_id: id, at_ms: 0, duration_ms: 500, props_json };
  await fx.post('/timeline-cues', cue);
  await fx.ws.load();
  // With the keys of one sign turned off, this one does nothing.
  ctx.doc.documentElement = { dataset: { letterKeys: 'off' } };
  await fx.key(']');
  await rest();
  assert.deepEqual(nth(), [2, 0, 1]);
  delete ctx.doc.documentElement;
  await fx.key(']');
  await rest();
  assert.deepEqual(nth(), [0, 1, 2]);
});

test('a part that is split off stays where it was, and joined lines look as they did', async (t) => {
  const fx = await open(t, [2, 1]);
  const [one, two] = fx.ids;
  const send = (rows) => rows.map(({ stroke_id: id, rev }) => ({ id, rev }));
  const place = { from: 'gate', target_id: 'gate', anchor_space: 'element', on: null, kept: { as: 'card', w: 100 } };
  const rows = await fx.lines(one);
  const { drawing: part } = await fx.post('/ink/change', { drawing: one, split: true, lines: send(rows.slice(1)), place }); // prettier-ignore
  await fx.ws.load();
  assert.deepEqual(fx.seen().map(({ drawing }) => drawing), [one, part, two]); // prettier-ignore
  // The last one goes to the back, and is there in the joined drawing too.
  await pickInk(fx.ws.inner(), two);
  await fx.key('{');
  await rest();
  const was = fx.seen().map((el) => el.line);
  const lines = send((await Promise.all([one, part, two].map(fx.lines))).flat());
  await fx.post('/ink/change', { drawing: one, take: [part, two], lines, place });
  await fx.ws.load();
  assert.deepEqual(fx.seen().map((el) => el.line), was); // prettier-ignore
  const { front, fronts } = JSON.parse(fx.repo.getNode(one).properties_json);
  assert.deepEqual([front, Object.keys(fronts).length], [undefined, 3]);
  await fx.undo();
  assert.deepEqual(fx.seen().map((el) => el.line), was); // prettier-ignore
});

test('a place that is no number is refused, and pieces of a line stay where it was', async (t) => {
  const fx = await open(t, [2]);
  const [id] = fx.ids;
  const change = async (nth, how) => {
    const { stroke_id, rev } = (await fx.lines(id))[nth];
    return fx.post('/ink/change', { drawing: id, lines: [{ id: stroke_id, rev, ...how }] });
  };
  for (const front of ['1', 1e20, {}]) await assert.rejects(change(0, { front }), /front must be a number/);
  await change(1, { front: 0.5 });
  const [a, b] = await fx.lines(id);
  const { made } = await change(1, { parts: [[[0, 0], [0.2, 0]], [[0.6, 0], [1, 0]]] }); // prettier-ignore
  await fx.ws.load();
  assert.deepEqual(fx.seen().map((el) => el.line), [b.stroke_id, ...made[b.stroke_id], a.stroke_id]); // prettier-ignore
});
