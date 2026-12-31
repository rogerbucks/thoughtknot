// Requirements: container_layouts, storage_contract
// Moving a drawing: within an item, on and off words, and to another note (#3382).
import assert from 'node:assert/strict';
import test from 'node:test';
import { keptOf } from '../web/kept-ink.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const TEXT = 'Turn the soil. Water it twice.';
const KEPT = { as: 'card', w: 400 };
const post = (fx, at, body) => fx.api(`${HERE}${at}?${by}`, { method: 'POST', body });
const words = (text) => {
  const start = TEXT.indexOf(text);
  return { id: `ring-${text}-000`, part: 'note', start, end: start + text.length, words: text, box: [0, 0, 0.1, 0.1] };
};
const PATH = [
  [0.1, 0.1],
  [0.2, 0.3],
];
const LATER = [
  [0.5, 0.5],
  [0.6, 0.7],
];

async function draw(t, more = {}) {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  fx.repo.createNode(
    { id: 'other', role: 'element', kind: 'note', title: 'Other', topic: 'default', content_json: { note: TEXT } },
    { actorKind: 'human' },
  );
  const stroke = { path_json: PATH, color: '#111111', width: 2, ref_w: 400, ref_h: 200 };
  const drawn = await post(fx, '/ink/annotate', {
    ...{ target_id: 'diary', anchor_space: 'element', strokes: [stroke], kept: KEPT },
    ...more,
  });
  const drawing = drawn.ink_node.id;
  const lineNow = async () => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${drawing}`)).ink_strokes[0];
  const move = async (place, how = { path: LATER, ref_w: 300, ref_h: 100 }) => {
    const { stroke_id: id, rev } = await lineNow();
    const to = { from: 'diary', target_id: 'diary', anchor_space: 'element', kept: KEPT, ...place };
    return post(fx, '/ink/change', { drawing, lines: [{ id, rev, ...how }], place: to });
  };
  const on = async () => {
    const all = await Promise.all(['diary', 'other'].map((id) => fx.api(`${HERE}/ink/for-target/${id}`)));
    return all.map((one) => one.edges.length);
  };
  const ring = async () => (await fx.api(`${HERE}/marks`)).drawings.map((one) => [one.node_id, one.words]);
  return Object.assign(fx, { drawing, lineNow, move, on, ring });
}

async function step(fx, kind) {
  const next = await fx.api(`${HERE}/steps?${by}`);
  const out = await post(fx, `/steps/${kind}`, { step: next[kind].step });
  assert.equal(out.status, 'done', JSON.stringify(out));
  return next[kind].label;
}
const seen = ({ path_json: path, ref_w: w, ref_h: h, max_x: right }) => [JSON.parse(path), w, h, right];

test('a drawing put on another note is on that one, and Undo and Redo take it there and back', async (t) => {
  const fx = await draw(t);
  await fx.move({ target_id: 'other', kept: { as: 'card', w: 300 } });
  assert.deepEqual([await fx.on(), keptOf(fx.repo.getNode(fx.drawing)).w], [[0, 1], 300]);
  assert.deepEqual(seen(await fx.lineNow()), [LATER, 300, 100, 0.6]);
  assert.equal(await step(fx, 'undo'), 'Moved a drawing on "Other"');
  assert.deepEqual([await fx.on(), keptOf(fx.repo.getNode(fx.drawing)).w], [[1, 0], 400]);
  assert.deepEqual(seen(await fx.lineNow()), [PATH, 400, 200, 0.2]);
  await step(fx, 'redo');
  assert.deepEqual(
    [await fx.on(), seen(await fx.lineNow())],
    [
      [0, 1],
      [LATER, 300, 100, 0.6],
    ],
  );
});

test('a ring goes from one word to another, to no words, and to words of another note', async (t) => {
  const fx = await draw(t, { on: words('soil') });
  assert.deepEqual(await fx.ring(), [['diary', 'soil']]);
  await fx.move({ on: words('twice') });
  assert.deepEqual(await fx.ring(), [['diary', 'twice']]);
  await step(fx, 'undo');
  assert.deepEqual(await fx.ring(), [['diary', 'soil']]);
  await fx.move({ on: null });
  assert.deepEqual([await fx.ring(), await fx.on()], [[], [1, 0]]);
  await step(fx, 'undo');
  await fx.move({ on: words('Water'), target_id: 'other' });
  assert.deepEqual([await fx.ring(), await fx.on()], [[['other', 'Water']], [0, 1]]);
  await step(fx, 'undo');
  assert.deepEqual([await fx.ring(), await fx.on()], [[['diary', 'soil']], [1, 0]]);
});

test('a move is all or nothing, and one that is out of date is refused', async (t) => {
  const fx = await draw(t, { on: words('soil') });
  const before = [seen(await fx.lineNow()), await fx.ring(), await fx.on()];
  const wrong = { ...words('soil'), words: 'sand' };
  await assert.rejects(fx.move({ target_id: 'other', on: wrong }), { code: 'conflict' });
  await assert.rejects(fx.move({ from: 'other' }), { code: 'conflict' });
  await assert.rejects(fx.move({ target_id: 'nowhere' }), { code: 'not_found' });
  await assert.rejects(fx.move({ target_id: fx.drawing }), { code: 'not_found' });
  await assert.rejects(fx.move({ anchor_space: 'wall' }), { code: 'schema' });
  await assert.rejects(fx.move({ kept: { as: 'card' } }), { code: 'schema' });
  await assert.rejects(fx.move({}, { path: LATER, ref_w: 0, ref_h: 9 }), { code: 'schema' });
  assert.deepEqual([seen(await fx.lineNow()), await fx.ring(), await fx.on()], before);
});

test('a drawing that is on a second note as well stays there', async (t) => {
  const fx = await draw(t);
  const edge = { from_id: fx.drawing, to_id: 'other', kind: 'annotates', anchor_space: 'element' };
  fx.repo.createEdge(edge, { actorKind: 'human' });
  await fx.move({ target_id: 'other' });
  assert.deepEqual(await fx.on(), [0, 1]);
});

test('what can change shape still can after a move', async (t) => {
  const fx = await draw(t);
  await fx.move({ kept: { ...KEPT, free: true } });
  assert.equal(keptOf(fx.repo.getNode(fx.drawing)).free, true);
});

test('an older move can’t be undone while a later one is there, and in order they can', async (t) => {
  const fx = await draw(t);
  await fx.move({ target_id: 'other' });
  const first = (await fx.api(`${HERE}/steps?${by}`)).undo.step;
  await fx.move({ from: 'other', target_id: 'diary' });
  const out = await post(fx, '/steps/undo', { step: first, pick: 'earlier' });
  assert.notEqual(out.status, 'done');
  assert.deepEqual(await fx.on(), [1, 0]);
  await step(fx, 'undo');
  assert.deepEqual(await fx.on(), [0, 1]);
  await step(fx, 'undo');
  assert.deepEqual(await fx.on(), [1, 0]);
  await step(fx, 'redo');
  await step(fx, 'redo');
  assert.deepEqual(await fx.on(), [1, 0]);
});

test('a drawing is only moved or deleted with all of its lines', async (t) => {
  const fx = await draw(t);
  const more = { path_json: PATH, color: '#111111', width: 2, ref_w: 400, ref_h: 200 };
  const body = { target_id: 'diary', anchor_space: 'element', ink_node_id: fx.drawing, strokes: [more] };
  await post(fx, '/ink/annotate', body);
  await assert.rejects(fx.move({}), /changed since/);
  const { stroke_id: id, rev } = await fx.lineNow();
  const gone = { drawing: fx.drawing, lines: [{ id, rev, parts: [] }] };
  await assert.rejects(post(fx, '/ink/change', { ...gone, whole: true }), /changed since/);
  await post(fx, '/ink/change', gone);
  assert.notEqual((await fx.lineNow()).stroke_id, id);
});

test('lines are read a part at a time', async (t) => {
  const fx = await draw(t);
  const read = async (more) => (await fx.api(`${HERE}/ink-strokes?limit=1${more}`)).ink_strokes.length;
  assert.deepEqual([await read(''), await read('&offset=1'), await read('&offset=no')], [1, 0, 1]);
});

test('one that is on words of one note, and moved on another, stays on its words', async (t) => {
  const fx = await draw(t, { on: words('soil'), kept: undefined });
  fx.repo.createEdge(
    { from_id: fx.drawing, to_id: 'other', kind: 'annotates', anchor_space: 'element' },
    { actorKind: 'human' },
  );
  await fx.move({ from: 'other', target_id: 'other' });
  assert.deepEqual(await fx.ring(), [['diary', 'soil']]);
});
