// Requirements: container_layouts, storage_contract
// Drawings on the words of a note, and changing their lines without losing which line is which (#3382).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { keyBetween, lineOf } from '../src/core-repo-drawings.mjs';
import { purgeRecord } from '../src/core-revisions.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const TEXT = 'Turn the soil. Water the soil twice.';
const post = (fx, at, body, more = '') => fx.api(`${HERE}${at}?${by}${more}`, { method: 'POST', body });
const line = (n) => ({
  seq: n,
  path_json: [0, 1, 2, 3, 4, 5].map((i) => [i / 10, n / 10]),
  color: '#111111',
  width: 2,
});
const on = (words, from = 0) => {
  const start = TEXT.indexOf(words, from);
  return { id: 'ring-00001', part: 'note', start, end: start + words.length, words };
};
const rev = (fx) => fx.repo.getNode('diary').rev;
const lines = async (fx) => (await fx.api(`${HERE}/ink/for-target/diary`)).strokes;
const read = async (fx) => fx.api(`${HERE}/marks`);
/** What has to stay: which lines, in what order, and which way each one was drawn. */
const shape = (all) => all.map((one) => [one.stroke_id, one.seq, JSON.parse(one.path_json).map(([x]) => x)]);

async function draw(t, more = {}) {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: { note: TEXT } });
  const drawn = await post(fx, '/ink/annotate', { target_id: 'diary', strokes: [line(1), line(2), line(3)], ...more });
  const drawing = drawn.ink_node.id;
  const change = async (which, how, step = '') => {
    const { stroke_id: id, rev: seen } = (await lines(fx))[which];
    return post(fx, '/ink/change', { drawing, lines: [{ id, rev: seen, ...how }] }, step);
  };
  return Object.assign(fx, { drawn, drawing, change });
}

async function step(fx, kind) {
  const next = await fx.api(`${HERE}/steps?${by}`);
  await post(fx, `/steps/${kind}`, { step: next[kind].step });
  return next[kind].label;
}

test('a ring knows its words, is one step with its lines, and is not a highlight', async (t) => {
  const fx = await draw(t, { on: on('soil', 14) });
  const { marks, drawings } = await read(fx);
  assert.deepEqual(marks, []);
  assert.deepEqual([drawings.length, drawings[0].drawing, drawings[0].words], [1, fx.drawing, 'soil']);
  assert.deepEqual(drawings[0].place, { part: 'note', start: 25, end: 29 });
  assert.equal(await step(fx, 'undo'), 'Drew on "diary"');
  assert.deepEqual([(await read(fx)).drawings, await lines(fx)], [[], []]);
  await step(fx, 'redo');
  assert.deepEqual(
    (await read(fx)).drawings.map((one) => one.words),
    ['soil'],
  );
});

test('a ring moves in the same save as new words, and goes when its words go', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  const [ring] = (await read(fx)).drawings;
  const content_json = { note: `Now: ${TEXT}` };
  const change = [{ id: ring.id, seen: ring.seen, part: 'note', start: 14, end: 18, words: 'soil' }];
  const out = await post(fx, '/marks', { node_id: 'diary', expected_rev: rev(fx), content_json, change });
  assert.deepEqual([out.drawings[0].place.start, out.drawings[0].drawing], [14, fx.drawing]);
  const before = shape(await lines(fx));
  const [{ id, seen }] = out.drawings;
  const gone = { content_json: { note: 'Nothing.' }, remove: [{ id, seen }] };
  await post(fx, '/marks', { node_id: 'diary', expected_rev: rev(fx), ...gone });
  assert.deepEqual([(await read(fx)).drawings, await lines(fx)], [[], []]);
  await step(fx, 'undo');
  assert.deepEqual(shape(await lines(fx)), before);
  assert.equal((await read(fx)).drawings[0].place.start, 14);
});

test('a ring is found again by its words, and an assistant is not told words that are gone', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  fx.repo.updateNode('diary', rev(fx), { content_json: { note: `First. ${TEXT}` } });
  assert.equal((await read(fx)).drawings[0].place.start, 16);
  fx.repo.updateNode('diary', rev(fx), { content_json: { note: 'Other words.' } });
  assert.equal((await read(fx)).drawings[0].place, null);
  // It hears that the drawing is on words, so that it is not taken for a picture, but not on which.
  const bare = { id: 'ring-00001', node_id: 'diary', drawing: fx.drawing, place: null };
  assert.deepEqual((await fx.assistant(`${HERE}/marks`)).drawings, [bare]);
});

test('a drawing can only be on words of its own note, and on one place', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  const add = (more) =>
    post(fx, '/marks', {
      node_id: 'diary',
      expected_rev: rev(fx),
      add: [{ ...on('Water'), id: 'ring-00002', ...more }],
    });
  await assert.rejects(add({ drawing: fx.drawing }), /already/);
  await assert.rejects(add({ drawing: 'seeds' }), /not on the note/);
  const strokes = [line(1)];
  const wrong = { target_id: 'diary', strokes, on: { ...on('soil'), id: 'ring-00003', words: 'sand' } };
  const count = () => fx.db.db.prepare("SELECT COUNT(*) AS n FROM nodes WHERE kind = 'ink'").get().n;
  const before = count();
  await assert.rejects(post(fx, '/ink/annotate', wrong));
  assert.equal(count(), before, 'nothing of it is kept');
});

test('moving, resizing and recolouring keep every id, the order and the direction', async (t) => {
  const fx = await draw(t);
  const before = shape(await lines(fx));
  const all = await lines(fx);
  const moved = all.map((one) => ({
    id: one.stroke_id,
    rev: one.rev,
    path: JSON.parse(one.path_json).map(([x, y]) => [x * 2 + 0.1, y * 2]),
  }));
  await post(fx, '/ink/change', { drawing: fx.drawing, lines: moved });
  await fx.change(1, { color: '#aa0000', width: 5 });
  const now = await lines(fx);
  assert.deepEqual(
    now.map((one) => [one.stroke_id, one.seq]),
    before.map(([id, seq]) => [id, seq]),
  );
  assert.ok(now.every((one) => JSON.parse(one.path_json).every(([x], i, path) => i === 0 || x > path[i - 1][0])));
  assert.deepEqual([now[0].min_x, now[0].max_x, now[1].color, now[1].width], [0.1, 1.1, '#aa0000', 5]);
  assert.equal(await step(fx, 'undo'), 'Changed a drawing on "diary"');
  await step(fx, 'undo');
  assert.deepEqual(shape(await lines(fx)), before);
});

test('rubbing out the middle leaves parts in the place of the line, however often', async (t) => {
  const fx = await draw(t);
  const before = shape(await lines(fx));
  const at = (from, to) => [from, to].map((x) => [x, 0.2]);
  await fx.change(1, { parts: [at(0, 0.2), at(0.6, 0.9)] });
  await fx.change(1, { parts: [at(0, 0.05), at(0.1, 0.2)] });
  await fx.change(3, { parts: [at(0.6, 0.7), at(0.75, 0.8), at(0.85, 0.9)] });
  const now = await lines(fx);
  assert.deepEqual(
    now.map((one) => JSON.parse(one.path_json)[0][0]),
    [0, 0, 0.1, 0.6, 0.75, 0.85, 0],
  );
  assert.deepEqual(
    now.map((one) => one.seq),
    [1, 2, 2, 2, 2, 2, 3],
    'nothing is renumbered',
  );
  assert.deepEqual([now[1].stroke_id, now[6].stroke_id], [before[1][0], before[2][0]], 'the first part is the line');
  assert.ok(now.slice(1, 6).every((one) => lineOf(one.stroke_id) === before[1][0]));
  for (let i = 0; i < 3; i += 1) assert.equal(await step(fx, 'undo'), 'Rubbed out ink on "diary"');
  assert.deepEqual(shape(await lines(fx)), before);
  // The ids of the parts that were undone are taken, so new ones are made.
  await fx.change(1, { parts: [at(0, 0.3), at(0.5, 0.9)] });
  assert.equal((await lines(fx)).length, 4);
});

test('Undo and redo of a cut bring back the same parts', async (t) => {
  const fx = await draw(t);
  await fx.change(0, {
    parts: [
      [
        [0, 0],
        [0.1, 0],
      ],
      [
        [0.4, 0],
        [0.5, 0],
      ],
    ],
  });
  const cut = shape(await lines(fx));
  await step(fx, 'undo');
  await step(fx, 'redo');
  assert.deepEqual(shape(await lines(fx)), cut);
  await fx.change(0, { parts: [] });
  assert.equal((await lines(fx)).length, 3);
});

test('rubbing out one end is said as such, and undone', async (t) => {
  const fx = await draw(t);
  const before = shape(await lines(fx));
  await fx.change(1, {
    parts: [
      [
        [0, 0.2],
        [0.3, 0.2],
      ],
    ],
  });
  assert.equal((await lines(fx)).length, 3);
  assert.equal(await step(fx, 'undo'), 'Rubbed out ink on "diary"');
  assert.deepEqual(shape(await lines(fx)), before);
});

test('a line that was cut again since is not made whole under its newer parts', async (t) => {
  const fx = await draw(t);
  const at = (from, to) => [from, to].map((x) => [x, 0.2]);
  await fx.change(1, { parts: [at(0, 0.2), at(0.3, 0.5)] });
  const { step: first } = (await fx.api(`${HERE}/steps?${by}`)).undo;
  await fx.change(2, { parts: [at(0.3, 0.35), at(0.45, 0.5)] });
  const cut = shape(await lines(fx));
  const out = await post(fx, '/steps/undo', { step: first });
  assert.deepEqual([out.status, shape(await lines(fx))], ['stuck', cut]);
  assert.match(JSON.stringify(out), /cut again since/);
  await step(fx, 'undo');
  await step(fx, 'undo');
  assert.equal((await lines(fx)).length, 3);
});

test('a line that was cut after a move, or after a cut that was done again, is not made whole either', async (t) => {
  const at = (from, to, y = 0.2) => [from, to].map((x) => [x, y]);
  const nextStep = async (fx) => (await fx.api(`${HERE}/steps?${by}`)).undo.step;
  const moved = await draw(t);
  await moved.change(1, { path: at(0, 0.5, 0.9) });
  const first = await nextStep(moved);
  await moved.change(1, { parts: [at(0, 0.1, 0.9), at(0.4, 0.5, 0.9)] });
  assert.equal((await post(moved, '/steps/undo', { step: first })).status, 'stuck');
  const again = await draw(t);
  await again.change(1, { parts: [at(0, 0.2), at(0.3, 0.5)] });
  await step(again, 'undo');
  await step(again, 'redo');
  const cut = await nextStep(again);
  await again.change(2, { parts: [at(0.3, 0.35), at(0.45, 0.5)] });
  assert.equal((await post(again, '/steps/undo', { step: cut })).status, 'stuck');
  for (let n = 0; n < 2; n += 1) await step(again, 'undo');
  assert.equal((await lines(again)).length, 3);
});

test('a cut can be undone after its parts were moved, removed and brought back', async (t) => {
  const at = (from, to, y = 0.2) => [from, to].map((x) => [x, y]);
  const cut = async () => {
    const fx = await draw(t);
    await fx.change(1, { parts: [at(0, 0.2), at(0.3, 0.5)] });
    return fx;
  };
  const all = async (fx, how) =>
    post(fx, '/ink/change', {
      drawing: fx.drawing,
      lines: (await lines(fx)).map(({ stroke_id: id, rev: seen }, i) => ({ id, rev: seen, ...how(i) })),
    });
  const move = (i) => ({ path: at(0, 0.2, 0.5 + i / 10) });
  const shapes = async (fx, kinds) => {
    for (const kind of kinds) assert.ok(await step(fx, kind));
    return (await lines(fx)).map((one) => JSON.parse(one.path_json)[0]);
  };
  const removed = await cut();
  await all(removed, () => ({ parts: [] }));
  assert.equal((await shapes(removed, ['undo', 'undo'])).length, 3);
  const moved = await cut();
  await all(moved, move);
  await all(moved, () => ({ parts: [] }));
  assert.equal((await shapes(moved, ['undo', 'undo', 'undo'])).length, 3);
  const again = await cut();
  await all(again, move);
  const there = await shapes(again, []);
  assert.deepEqual(await shapes(again, ['undo', 'undo', 'redo', 'redo']), there);
  // The other part was cut since, which has nothing to do with this one.
  const other = await cut();
  await other.change(2, { path: at(0.3, 0.5, 0.9) });
  const { step: first } = (await other.api(`${HERE}/steps?${by}`)).undo;
  await other.change(1, { parts: [at(0, 0.05), at(0.1, 0.2)] });
  assert.equal((await post(other, '/steps/undo', { step: first })).status, 'done');
});

test('making a line smaller is not called rubbing out, and leaving its middle is', async (t) => {
  const fx = await draw(t);
  await fx.change(0, { path: [0, 1, 2, 3, 4, 5].map((i) => [i / 20, 0.1]) });
  assert.equal(await step(fx, 'undo'), 'Changed a drawing on "diary"');
  await fx.change(0, { parts: [[1, 2, 3, 4].map((i) => [i / 10, 0.1])] });
  assert.equal(await step(fx, 'undo'), 'Rubbed out ink on "diary"');
});

test('lines that are added to a drawing come after the ones it has', async (t) => {
  const fx = await draw(t);
  const { seq: _, ...more } = line(9);
  await post(fx, '/ink/annotate', { target_id: 'diary', ink_node_id: fx.drawing, strokes: [more, more] });
  assert.deepEqual(
    (await lines(fx)).map((one) => one.seq),
    [1, 2, 3, 4, 5],
  );
});

test('a drawing keeps the box that its words had, whatever words it is moved to', async (t) => {
  const box = [0.1, 0.2, 0.3, 0.05];
  const fx = await draw(t, { on: { ...on('soil'), box } });
  const [ring] = (await read(fx)).drawings;
  assert.deepEqual(ring.box, box);
  const change = [{ id: ring.id, seen: ring.seen, part: 'note', start: 15, end: 20, words: 'Water' }];
  const out = await post(fx, '/marks', { node_id: 'diary', expected_rev: rev(fx), change });
  assert.deepEqual([out.drawings[0].words, out.drawings[0].box], ['Water', box]);
  const bad = {
    target_id: 'diary',
    strokes: [line(1)],
    on: { ...on('soil', 14), id: 'ring-00002', box: [0, 0, 0, 1] },
  };
  await assert.rejects(post(fx, '/ink/annotate', bad), /box must be/);
});

test('undoing an older move asks one question, and the line reaches as far as its points', async (t) => {
  const fx = await draw(t);
  await fx.change(0, {
    path: [
      [0.1, 0.1],
      [0.6, 0.1],
    ],
  });
  const { step: first } = (await fx.api(`${HERE}/steps?${by}`)).undo;
  await fx.change(0, {
    path: [
      [0.1, 0.5],
      [0.6, 0.5],
    ],
  });
  const asked = await post(fx, '/steps/undo', { step: first });
  assert.deepEqual([asked.status, asked.parts?.length], ['changed', 1], JSON.stringify(asked));
  await post(fx, '/steps/undo', { step: first, pick: 'earlier', seen: asked.seen });
  const [{ path_json: path, min_x, min_y, max_x, max_y }] = await lines(fx);
  assert.deepEqual([JSON.parse(path).length, min_x, min_y, max_x, max_y], [6, 0, 0.1, 0.5, 0.1]);
});

test('a drawing is never called a highlight', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  const [{ id, seen }] = (await read(fx)).drawings;
  const { place: _, ...to } = { ...on('Water'), id, seen };
  await post(fx, '/marks', { node_id: 'diary', expected_rev: rev(fx), change: [to] });
  assert.equal(await step(fx, 'undo'), 'Moved a drawing on "diary"');
  assert.equal((await read(fx)).drawings[0].words, 'soil');
});

test('a drawing that is on two notes only leaves the one whose words went', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  await post(fx, '/edges', { from_id: fx.drawing, to_id: 'seeds', kind: 'annotates', anchor_space: 'element' });
  const [{ id, seen }] = (await read(fx)).drawings;
  await post(fx, '/marks', { node_id: 'diary', expected_rev: rev(fx), remove: [{ id, seen }] });
  const count = async (at) => (await fx.api(`${HERE}/ink/for-target/${at}`)).strokes.length;
  assert.deepEqual([await count('diary'), await count('seeds')], [0, 3]);
  await step(fx, 'undo');
  assert.deepEqual([await count('diary'), await count('seeds'), (await read(fx)).drawings.length], [3, 3, 1]);
  // One that lies in another note is there too.
  fx.db.db.prepare("UPDATE edges SET deleted_at = 'now' WHERE to_id = 'seeds'").run();
  fx.repo.createPlacement({ parent_id: 'jobs', child_id: fx.drawing, order_idx: 9 });
  const [{ seen: now }] = (await read(fx)).drawings;
  await post(fx, '/marks', { node_id: 'diary', expected_rev: rev(fx), remove: [{ id, seen: now }] });
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) AS n FROM ink_strokes WHERE deleted_at IS NULL').get().n, 3);
});

test('a drawing that was rubbed out can be drawn on other words, and is on one place only', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  const all = (await lines(fx)).map((one) => ({ id: one.stroke_id, rev: one.rev, parts: [] }));
  await post(fx, '/ink/change', { drawing: fx.drawing, lines: all });
  const { step: first } = (await fx.api(`${HERE}/steps?${by}`)).undo;
  const again = { target_id: 'diary', ink_node_id: fx.drawing, strokes: [line(1)] };
  await post(fx, '/ink/annotate', { ...again, on: { ...on('Water'), id: 'ring-00009' } });
  assert.equal((await post(fx, '/steps/undo', { step: first })).status, 'stuck');
  assert.deepEqual(
    (await read(fx)).drawings.map((one) => one.words),
    ['Water'],
  );
});

test('emptying the bin takes the words of a drawing too', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  fx.repo.softDeleteNode(fx.drawing, { actorKind: 'human' });
  assert.deepEqual((await read(fx)).drawings, []);
  purgeRecord(fx.db, { tableName: 'nodes', recordId: fx.drawing, actorKind: 'human', now: new Date().toISOString() });
  assert.equal(fx.db.db.prepare('SELECT COUNT(*) AS n FROM spans').get().n, 0);
  assert.equal(fx.db.db.prepare("SELECT COUNT(*) AS n FROM revisions WHERE table_name = 'spans'").get().n, 0);
});

test('a backup holds the same lines, in the same order and direction', async (t) => {
  const fx = await draw(t, { on: on('soil') });
  await fx.change(1, {
    parts: [
      [
        [0, 0.2],
        [0.2, 0.2],
      ],
      [
        [0.4, 0.2],
        [0.5, 0.2],
      ],
    ],
  });
  const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tk-drawings-')), 'copy.sqlite');
  t.after(() => fs.rmSync(path.dirname(copy), { recursive: true, force: true }));
  fx.db.db.prepare('VACUUM INTO ?').run(copy);
  fx.db.db.prepare("ATTACH DATABASE ? AS 'copy'").run(copy);
  const kept = fx.db.db.prepare('SELECT * FROM copy.ink_strokes ORDER BY seq, stroke_id').all();
  assert.deepEqual(shape(kept), shape(await lines(fx)));
  fx.db.db.prepare('DETACH DATABASE copy').run();
});

test('a change to an old copy, by an assistant or with a wrong line changes nothing', async (t) => {
  const fx = await draw(t);
  const before = await lines(fx);
  const [a, b] = before.map((one) => ({ id: one.stroke_id, rev: one.rev }));
  const send = (body) => ({ drawing: fx.drawing, lines: body });
  for (const body of [
    send([
      { ...a, color: '#aa0000' },
      { ...b, rev: 9, color: '#aa0000' },
    ]),
    send([
      { ...a, color: '#aa0000' },
      { ...b, path: [[0, 0]] },
    ]),
    send([{ ...a, color: 'red' }]),
    send([
      {
        ...a,
        path: [
          [0, 0],
          [1, 'x'],
        ],
      },
    ]),
    send([{ ...a, width: 0 }]),
    send([a, a]),
    send([]),
    { drawing: 'diary', lines: [a] },
  ]) {
    await assert.rejects(post(fx, '/ink/change', body));
  }
  await assert.rejects(
    fx.assistant(`${HERE}/ink/change`, { method: 'POST', body: send([{ ...a, width: 4 }]) }),
    /human/,
  );
  assert.deepEqual(await lines(fx), before);
});

test('a key goes between any two others, and never twice the same', () => {
  let keys = ['', ''];
  for (let i = 0; i < 600; i += 1) {
    const at = i % 3 === 0 ? 0 : (i * 7919) % (keys.length - 1);
    const key = keyBetween(keys[at], keys[at + 1]);
    assert.ok(key > keys[at] && (keys[at + 1] === '' || key < keys[at + 1]), `${keys[at]} ${key} ${keys[at + 1]}`);
    keys = [...keys.slice(0, at + 1), key, ...keys.slice(at + 1)];
  }
  assert.ok(keys.every((key) => key.length < 200));
});
