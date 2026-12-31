// Requirements: container_layouts, storage_contract
// Splitting a drawing and joining several (#3337). No line is ever merged, and Undo takes each back as one step.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFirsts } from '../web/ink-first.js';
import { penOf } from '../web/ink-pens.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const line = (y, more = {}) => ({
  ...{ path_json: [0, 0.25, 0.5, 0.75, 1].map((x) => [x, y]), color: '#111111', width: 4, ref_w: 100, ref_h: 50 },
  ...more,
});
const pathOf = (y) => line(y).path_json;

async function open(t) {
  const fx = await openRealScreen(t, 'jobs');
  const post = (at, body, by = 'a-device') => fx.api(`${HERE}${at}?by=${by}`, { method: 'POST', body });
  const draw = async (strokes, target_id = 'gate') =>
    (await post('/ink/annotate', { target_id, strokes, kept: { as: 'card', w: 100 } })).ink_node.id;
  const lines = async (id) => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes;
  const node = async (id) => (await fx.api(`${HERE}/nodes/${id}`)).node;
  const send = (rows, path) => rows.map(({ stroke_id: id, rev }) => ({ id, rev, ...(path ? { path } : {}) }));
  const place = { from: 'gate', target_id: 'gate', anchor_space: 'element', on: null, kept: { as: 'card', w: 100 } };
  const change = (body, by) => post('/ink/change', body, by);
  const undo = async (kind = 'undo') => {
    const all = await fx.api(`${HERE}/steps?by=a-device`);
    await post(`/steps/${kind}`, { step: all[kind].step });
    return all[kind].label;
  };
  const firsts = async (id) =>
    readFirsts((await fx.api(`${HERE}/view-overrides?owner_id=app:drawing&target_container_id=${id}`)).view_overrides);
  return Object.assign(fx, { post, draw, lines, node, send, place, change, undo, firsts });
}
const told = (rows) => rows.map((one) => [one.stroke_id, one.seq, one.path_json]);

test('a part that is split off keeps its ids, order, pen and first version, and Undo puts it back', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1), line(0.2, { pen: { grain: 'chalk' } }), line(0.3)]);
  const rows = await fx.lines(id);
  await fx.change({ drawing: id, lines: [{ ...fx.send([rows[1]], pathOf(0.25))[0], first: 'keep' }] });
  const was = await fx.lines(id);
  const out = await fx.change({ drawing: id, split: true, lines: fx.send(was.slice(1)), place: fx.place });
  assert.notEqual(out.drawing, id);
  assert.deepEqual(told(await fx.lines(id)), told(was.slice(0, 1)));
  assert.deepEqual(told(await fx.lines(out.drawing)), told(was.slice(1)));
  const part = await fx.node(out.drawing);
  assert.deepEqual([part.kind, penOf(part.properties_json, was[1].stroke_id).grain], ['ink', 'chalk']);
  assert.deepEqual([(await fx.firsts(id)).size, (await fx.firsts(out.drawing)).size], [0, 1]);
  assert.match(await fx.undo(), /^Split a drawing on "/);
  assert.deepEqual(told(await fx.lines(id)), told(was));
  assert.equal((await fx.firsts(id)).size, 1);
  assert.equal((await fx.lines(out.drawing)).length, 0);
  await fx.undo('redo');
  assert.deepEqual(told(await fx.lines(out.drawing)), told(was.slice(1)));
});

test('joining puts the lines after each other in one drawing, and Undo takes them apart', async (t) => {
  const fx = await open(t);
  const one = await fx.draw([line(0.1), line(0.2)]);
  const two = await fx.draw([line(0.3, { pen: { grain: 'pencil' } }), line(0.4)]);
  const [a, b] = [await fx.lines(one), await fx.lines(two)];
  // One of them is cut, and its parts stay next to each other.
  const { made } = await fx.change({
    drawing: two,
    lines: [{ ...fx.send(b)[0], parts: [pathOf(0.3).slice(0, 2), pathOf(0.3).slice(3)] }],
  });
  const cut = await fx.lines(two);
  assert.deepEqual(made, { [b[0].stroke_id]: [cut[1].stroke_id] });
  await fx.change({ drawing: one, take: [two], lines: fx.send([...a, ...cut]), place: fx.place });
  const all = await fx.lines(one);
  assert.deepEqual(
    all.map((row) => [row.stroke_id, row.seq]),
    [...a, ...cut].map((row, i) => [row.stroke_id, [1, 2, 3, 3, 4][i]]),
  );
  assert.equal(penOf((await fx.node(one)).properties_json, cut[1].stroke_id).grain, 'pencil');
  assert.equal((await fx.lines(two)).length, 0);
  assert.match(await fx.undo(), /^Joined drawings on "/);
  assert.deepEqual([told(await fx.lines(one)), told(await fx.lines(two))], [told(a), told(cut)]);
});

test('what was changed since, what is not there and what is asked wrongly changes nothing', async (t) => {
  const fx = await open(t);
  const [one, two] = [await fx.draw([line(0.1), line(0.2)]), await fx.draw([line(0.3)])];
  const [a, b] = [await fx.lines(one), await fx.lines(two)];
  const all = fx.send([...a, ...b]);
  const { place } = fx;
  const wrong = [
    { drawing: one, split: true, lines: fx.send(a), place },
    { drawing: one, split: true, lines: fx.send(a.slice(1)) },
    { drawing: one, split: true, lines: [{ ...all[0], rev: 9 }], place },
    { drawing: one, split: true, lines: fx.send(b), place },
    { drawing: one, take: [one], lines: all, place },
    { drawing: one, take: ['nowhere'], lines: all, place },
    { drawing: one, take: [two], lines: fx.send(a), place },
    { drawing: one, take: [two], lines: all.map((row) => ({ ...row, rev: 9 })), place },
  ];
  for (const body of wrong) await assert.rejects(fx.change(body), JSON.stringify(body));
  assert.deepEqual([told(await fx.lines(one)), told(await fx.lines(two))], [told(a), told(b)]);
});

test('effects go along with their lines, and the part has those of the whole drawing too', async (t) => {
  const fx = await open(t);
  const [one, two] = [await fx.draw([line(0.1), line(0.2)]), await fx.draw([line(0.3)])];
  const rows = await fx.lines(one);
  const { timeline: track } = await fx.post('/timelines', { container_id: 'jobs', name: 'Time' });
  const cue = (target_node_id, target_stroke_id, id) => ({
    ...{ track_id: track.id, target_node_id, target_stroke_id, at_ms: 100 },
    props_json: { opacity: 0.5, fx: { v: 1, id, name: 'fade' } },
  });
  await fx.post('/timeline-cues', cue(one, rows[1].stroke_id, 'fx-line'));
  const whole = cue(one, null, 'fx-whole');
  whole.props_json.ink = { v: 1, kind: 'on', follows: { id: 'another', how: 'after' } };
  await fx.post('/timeline-cues', whole);
  const out = await fx.change({ drawing: one, split: true, lines: fx.send(rows.slice(1)), place: fx.place });
  const cues = async () => (await fx.api(`${HERE}/timeline-cues?track_id=${track.id}`)).cues;
  const on = (await cues()).map((row) => [row.target_node_id === out.drawing, row.target_stroke_id]);
  assert.deepEqual(
    on.sort(),
    [
      [false, null],
      [true, null],
      [true, rows[1].stroke_id],
    ].sort(),
  );
  assert.equal(new Set((await cues()).map((row) => JSON.parse(row.props_json).fx.id)).size, 3);
  const inks = (await cues()).map((row) => [row.target_node_id === out.drawing, JSON.parse(row.props_json).ink]);
  assert.deepEqual(inks.filter(([isCopy, ink]) => ink && isCopy), [[true, { v: 1, kind: 'on' }]], 'a copy follows nothing'); // prettier-ignore
  const all = fx.send([...(await fx.lines(two)), ...(await fx.lines(one))]);
  // Whichever of them takes the other in, or the effect would be on lines it was not made for.
  for (const [drawing, other] of [
    [two, one],
    [one, two],
  ]) {
    const both = { drawing, take: [other], lines: all, place: fx.place };
    await assert.rejects(fx.change(both), /effects on the timeline/);
  }
  await fx.undo();
  assert.deepEqual(
    (await cues()).map((row) => row.target_node_id),
    [one, one],
  );
});

test('a line that was cut can’t get back what was cut again in another drawing', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1)]);
  const [row] = await fx.lines(id);
  const inTwo = (one, y) => ({ ...fx.send([one])[0], parts: [pathOf(y).slice(0, 2), pathOf(y).slice(3)] });
  await fx.change({ drawing: id, lines: [inTwo(row, 0.1)] });
  const { undo: cut } = await fx.api(`${HERE}/steps?by=a-device`);
  const [, part] = await fx.lines(id);
  const other = await fx.change({ drawing: id, split: true, lines: fx.send([part]), place: fx.place }, 'another');
  const [there] = await fx.lines(other.drawing);
  await fx.change({ drawing: other.drawing, lines: [inTwo(there, 0.2)] }, 'another');
  const was = [told(await fx.lines(id)), told(await fx.lines(other.drawing))];
  assert.deepEqual([was[0].length, was[1].length], [1, 2]);
  const said = await fx.post('/steps/undo', { step: cut.step });
  assert.deepEqual([said.status, /cut again/.test(said.why)], ['stuck', true], JSON.stringify(said));
  assert.deepEqual([told(await fx.lines(id)), told(await fx.lines(other.drawing))], was);
});

test('a part of a drawing keeps its effects when lines are cut, split off and joined', async (t) => {
  const fx = await open(t);
  const [one, two] = [await fx.draw([line(0.1), line(0.2), line(0.3)]), await fx.draw([line(0.4)])];
  const rows = await fx.lines(one);
  const ids = rows.map((row) => row.stroke_id);
  const { timeline: track } = await fx.post('/timelines', { container_id: 'jobs', name: 'Time' });
  const parts = [
    { id: 'last', lines: [ids[2]] },
    { id: 'mixed', lines: [ids[1], ids[0]] },
    { id: 'first', lines: [ids[0]] },
  ];
  const view = { target_container_id: 'jobs', owner_id: 'app:timeline', persistence: 'saved' };
  await fx.post('/view-overrides', { ...view, deltas_json: { v: 1, moments: [], parts, newer: 1 } });
  for (const { id: part } of parts) {
    const props_json = { ink: { v: 1, kind: 'on', part }, fx: { v: 1, id: `fx-${part}`, name: 'draw' } };
    await fx.post('/timeline-cues', {
      track_id: track.id,
      target_node_id: one,
      at_ms: 0,
      duration_ms: 500,
      props_json,
    });
  }
  const kept = async () =>
    JSON.parse((await fx.api(`${HERE}/view-overrides?owner_id=app:timeline`)).view_overrides[0].deltas_json);
  const cues = async () => {
    const all = (await fx.api(`${HERE}/timeline-cues?track_id=${track.id}`)).cues;
    return all.map((cue) => [JSON.parse(cue.props_json).ink.part, cue.target_node_id]).sort();
  };
  // The new piece of a line is in the same parts, right after it.
  const cutUp = { ...fx.send([rows[1]])[0], parts: [pathOf(0.2).slice(0, 2), pathOf(0.2).slice(3)] };
  const { made } = await fx.change({ drawing: one, lines: [cutUp] });
  const [piece] = made[ids[1]];
  assert.deepEqual((await kept()).parts.map((part) => part.lines), [[ids[2]], [ids[1], piece, ids[0]], [ids[0]]]); // prettier-ignore
  assert.equal((await kept()).newer, 1);
  assert.match(await fx.undo(), /ubbed out/);
  assert.deepEqual((await kept()).parts, parts);
  // One line goes: its own effect goes along, the mixed one is on both, and the first stays.
  const now = await fx.lines(one);
  const out = await fx.change({ drawing: one, split: true, lines: fx.send(now.slice(1)), place: fx.place });
  assert.deepEqual(await cues(), [['first', one], ['last', out.drawing], ['mixed', one], ['mixed', out.drawing]].sort()); // prettier-ignore
  // Joined again, the mixed one is there once, as before.
  const apart = fx.send([...(await fx.lines(one)), ...(await fx.lines(out.drawing))]);
  await fx.change({ drawing: one, take: [out.drawing], lines: apart, place: fx.place });
  assert.deepEqual(await cues(), [['first', one], ['last', one], ['mixed', one]]); // prettier-ignore
  await fx.undo();
  assert.equal((await cues()).length, 4);
  await fx.undo();
  assert.deepEqual(await cues(), [['first', one], ['last', one], ['mixed', one]]); // prettier-ignore
  // Another drawing takes them in, and the effects still know their lines.
  const all = fx.send([...(await fx.lines(two)), ...(await fx.lines(one))]);
  await fx.change({ drawing: two, take: [one], lines: all, place: fx.place });
  assert.deepEqual(await cues(), [['first', two], ['last', two], ['mixed', two]]); // prettier-ignore
});

test('what is split off joins the group on the timeline, and a joined drawing gives up its place there', async (t) => {
  const fx = await open(t);
  const [one, two] = [await fx.draw([line(0.1), line(0.2)]), await fx.draw([line(0.4)])];
  const view = { target_container_id: 'jobs', owner_id: 'app:timeline', persistence: 'saved' };
  const groups = [{ id: 'g', of: [one, 'photo'], name: 'Bird' }];
  await fx.post('/view-overrides', { ...view, deltas_json: { v: 1, moments: [], groups } });
  const now = async () =>
    JSON.parse((await fx.api(`${HERE}/view-overrides?owner_id=app:timeline`)).view_overrides[0].deltas_json).groups;
  const lines = await fx.lines(one);
  const out = await fx.change({ drawing: one, split: true, lines: fx.send(lines.slice(1)), place: fx.place });
  assert.deepEqual(await now(), [{ ...groups[0], of: [one, 'photo', out.drawing] }]);
  await fx.undo();
  assert.deepEqual(await now(), groups);
  const all = fx.send([...(await fx.lines(two)), ...(await fx.lines(one))]);
  await fx.change({ drawing: two, take: [one], lines: all, place: fx.place });
  assert.deepEqual(await now(), [{ ...groups[0], of: [two, 'photo'] }]);
});
