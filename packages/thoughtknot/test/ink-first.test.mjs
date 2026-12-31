// Requirements: container_layouts, storage_contract
// The first version of a tidied line is kept, and comes back (#3400).
import assert from 'node:assert/strict';
import test from 'node:test';
import { purgeRecord } from '../src/core-revisions.mjs';
import { firstNow, placer, pointsOf, readFirsts } from '../web/ink-first.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const ROUGH = [[0, 0.1], [0.3, 0.16], [0.5, 0.1], [0.8, 0.2], [1, 0.12]]; // prettier-ignore
const NEAT = [0, 0.3, 0.5, 0.8, 1].map((x) => [x, 0.14]);
const line = (path) => ({ path_json: path, color: '#111111', width: 4, ref_w: 100, ref_h: 50 });

async function open(t) {
  const fx = await openRealScreen(t, 'jobs');
  const post = (at, body, by = 'a-device') => fx.api(`${HERE}${at}?by=${by}`, { method: 'POST', body });
  const { ink_node: ink } = await post('/ink/annotate', { target_id: 'gate', strokes: [line(ROUGH), line(ROUGH)] });
  const lines = async () => (await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`)).ink_strokes;
  const change = async (which, how) => {
    const { stroke_id: id, rev } = (await lines())[which];
    return post('/ink/change', { drawing: ink.id, lines: [{ id, rev, ...how }] });
  };
  const rows = async () =>
    (await fx.api(`${HERE}/view-overrides?owner_id=app:drawing&target_container_id=${ink.id}`)).view_overrides;
  const firsts = async () => readFirsts(await rows());
  const now = async (which = 0) => {
    const row = (await lines())[which];
    const kept = (await firsts()).get(row.stroke_id);
    return kept && firstNow(kept, { points: pointsOf(row), width: row.width });
  };
  const undo = async () => {
    const { undo: step } = await fx.api(`${HERE}/steps?by=a-device`);
    await post('/steps/undo', { step: step.step });
    return step.label;
  };
  return Object.assign(fx, { ink, post, lines, change, rows, firsts, now, undo });
}
const px = (path, dx = 0, dy = 0) => path.map(([x, y]) => [x * 100 + dx, y * 50 + dy]);
const near = (a, b) => a.flat().forEach((n, i) => assert.ok(Math.abs(n - b.flat()[i]) < 0.001, `${n} ${b.flat()[i]}`));

test('tidying keeps the first version, one step at a time, and Undo takes both back', async (t) => {
  const fx = await open(t);
  await fx.change(0, { path: NEAT, first: 'keep' });
  assert.deepEqual((await fx.now()).points, px(ROUGH));
  assert.equal(await fx.now(1), undefined);
  await fx.change(0, { path: NEAT.map(([x]) => [x, 0.2]), width: 2, first: 'keep' });
  const again = await fx.now();
  near(again.points, px(ROUGH));
  assert.equal(again.width, 4);
  assert.match(await fx.undo(), /^Tidied a drawing on/);
  assert.match(await fx.undo(), /^Tidied a drawing on/);
  assert.deepEqual([await fx.rows(), (await fx.lines())[0].path_json], [[], JSON.stringify(ROUGH)]);
});

test('after another option and a move, the first drawing is where the line is now', async (t) => {
  const fx = await open(t);
  await fx.change(0, { path: NEAT, first: 'keep' });
  await fx.change(0, { path: NEAT.map(([x, y]) => [x + 0.4, y]) });
  near((await fx.now()).points, px(ROUGH, 40));
  const bent = NEAT.map(([x, y], i) => [x + 0.4, y + i * 0.01]);
  await fx.change(0, { path: bent, first: 'keep' });
  near((await fx.now()).points, px(ROUGH, 40));
  const { points } = await fx.now();
  await fx.change(0, { path: points.map(([x, y]) => [x / 100, y / 50]), first: 'back' });
  assert.equal((await fx.firsts()).size, 0);
  assert.match(await fx.undo(), /^Brought back the first drawing on/);
  assert.equal((await fx.firsts()).size, 1);
});

test('rubbing out part of it lets go of the first version, and Undo brings that back too', async (t) => {
  const fx = await open(t);
  await fx.change(0, { path: NEAT, first: 'keep' });
  await fx.change(0, { parts: [NEAT.slice(0, 2), NEAT.slice(3)] });
  assert.equal((await fx.firsts()).size, 0);
  assert.match(await fx.undo(), /^Rubbed out ink on/);
  assert.deepEqual((await fx.now()).points, px(ROUGH));
});

test('only a path can be tidied, and the first versions are in no list of views and no search', async (t) => {
  const fx = await open(t);
  await assert.rejects(fx.change(0, { width: 3, first: 'keep' }), /first must be/);
  await assert.rejects(fx.change(0, { path: NEAT, first: 'yes' }), /first must be/);
  await fx.change(0, { path: NEAT, first: 'keep' });
  const all = (await fx.api(`${HERE}/view-overrides`)).view_overrides;
  assert.ok(all.every((row) => row.owner_id !== 'app:drawing'));
  assert.doesNotMatch(fx.repo.getNode(fx.ink.id).properties_json ?? '', /tidied|first/);
});

test('a tidied drawing that comes back from the bin has its first versions', async (t) => {
  const fx = await open(t);
  await fx.change(0, { path: NEAT, first: 'keep' });
  fx.repo.softDeleteNode(fx.ink.id, { actorKind: 'human' });
  await fx.post('/bin/put-back', { id: fx.ink.id });
  assert.deepEqual((await fx.now()).points, px(ROUGH));
});

test('emptying the bin takes the first versions too', async (t) => {
  const fx = await open(t);
  await fx.change(0, { path: NEAT, first: 'keep' });
  fx.repo.softDeleteNode(fx.ink.id, { actorKind: 'human' });
  purgeRecord(fx.db, { tableName: 'nodes', recordId: fx.ink.id, actorKind: 'human', now: new Date().toISOString() });
  assert.equal(fx.db.db.prepare("SELECT count(*) AS n FROM view_overrides WHERE owner_id = 'app:drawing'").get().n, 0);
});

test('a turn, another size and a stretch are done to the first version as well', () => {
  const was = [[0, 0], [10, 0], [10, 20], [0, 25]]; // prettier-ignore
  const turn = ([x, y]) => [5 - y * 2, x * 2 + 7];
  const stretch = ([x, y]) => [x * 3, y + 1];
  for (const by of [turn, stretch]) near([placer(was, was.map(by))([4, 9])], [by([4, 9])]);
  const flat = [[0, 0], [10, 0], [20, 0]]; // prettier-ignore
  near([placer(flat, flat.map(turn))([4, 3])], [turn([4, 3])]);
  assert.deepEqual(placer([[1, 1], [1, 1]], [[4, 4], [4, 4]])([2, 1]), [5, 4]); // prettier-ignore
  assert.equal(readFirsts([{ name: 'a', deltas_json: '{"first":1}' }, { name: 'b', deltas_json: '{' }]).size, 0); // prettier-ignore
});

test('a line that the pen made neat as it was drawn keeps how it was drawn, in the same step', async (t) => {
  const fx = await open(t);
  const neat = { ...line(NEAT), first_path: ROUGH };
  await fx.post('/ink/annotate', { target_id: 'gate', ink_node_id: fx.ink.id, strokes: [neat] });
  assert.deepEqual((await fx.now(2)).points, px(ROUGH));
  assert.match(await fx.undo(), /^Drew on/);
  assert.deepEqual([(await fx.lines()).length, await fx.rows()], [2, []]);
  const short = { ...line(NEAT), first_path: ROUGH.slice(1) };
  await assert.rejects(fx.post('/ink/annotate', { target_id: 'gate', strokes: [short] }), /as many points/);
});

test('a line that is tidied while the note is narrower, or its item has moved, comes back where it was then', async (t) => {
  const fx = await open(t);
  const to = (path) => path.map(([x, y]) => [x + 0.2, y]);
  const size = { ref_w: 60, ref_h: 80 };
  const how = { path: to(NEAT), width: 2.4, ...size, first: 'keep', first_path: to(ROUGH), first_width: 2.4 };
  await fx.change(0, how);
  const there = to(ROUGH).map(([x, y]) => [x * 60, y * 80]);
  near((await fx.now()).points, there);
  assert.equal((await fx.now()).width, 2.4);
  // The next option keeps that one, also when the note is wide again.
  const wide = { ref_w: 120, ref_h: 160, width: 4.8 };
  await fx.change(0, {
    ...how,
    ...wide,
    path: to(NEAT.map(([x]) => [x, 0.2])),
    first_path: to(NEAT),
    first_width: 4.8,
  });
  near(
    (await fx.now()).points,
    there.map(([x, y]) => [x * 2, y * 2]),
  );
  assert.ok(Math.abs((await fx.now()).width - 4.8) < 1e-9);
  for (const wrong of [{ first_path: ROUGH.slice(1) }, { first_width: 0 }, { path: undefined, first: undefined }]) {
    await assert.rejects(fx.change(0, { ...how, ...wrong }));
  }
});

test('deleting a tidied line is called that in Undo', async (t) => {
  const fx = await open(t);
  await fx.change(0, { path: NEAT, first: 'keep' });
  await fx.change(0, { parts: [] });
  assert.match(await fx.undo(), /^Rubbed out ink on/);
  assert.equal((await fx.firsts()).size, 1);
  await fx.change(0, { parts: [NEAT.slice(0, 3)] });
  assert.match(await fx.undo(), /^Rubbed out ink on/);
});

test('a line that is tidied as it is drawn is saved through the assistant door too, and only with its line', async (t) => {
  const fx = await open(t);
  const body = { target_id: 'gate', strokes: [{ ...line(NEAT), first_path: ROUGH }] };
  const { ink_node: ink } = await fx.assistant(`${HERE}/ink/annotate`, { method: 'POST', body });
  const at = `${HERE}/view-overrides`;
  const { view_overrides: rows } = await fx.api(`${at}?owner_id=app:drawing&target_container_id=${ink.id}`);
  assert.equal(readFirsts(rows).size, 1);
  const row = { target_container_id: fx.ink.id, owner_id: 'app:drawing', persistence: 'saved', deltas_json: '{}' };
  await assert.rejects(fx.assistant(at, { method: 'POST', body: row }));
  await assert.rejects(fx.assistant(at, { method: 'POST', body: { ...row, persistence: 'ephemeral' } }));
  const [{ id, rev }] = rows;
  const patch = { deltas_json: '{}' };
  await assert.rejects(fx.assistant(`${at}/${id}`, { method: 'PATCH', body: { expected_rev: rev, patch } }));
  // Nor by changing the line itself, which only the user can do.
  const [{ stroke_id: its, rev: version }] = (await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`)).ink_strokes;
  const change = { drawing: ink.id, lines: [{ id: its, rev: version, path: NEAT, first: 'back' }] };
  await assert.rejects(fx.assistant(`${HERE}/ink/change`, { method: 'POST', body: change }));
  await assert.rejects(fx.assistant(`${at}/${id}`, { method: 'DELETE' }));
  assert.equal(readFirsts((await fx.api(`${at}?owner_id=app:drawing&target_container_id=${ink.id}`)).view_overrides).size, 1); // prettier-ignore
});

test('the change log gets one line for each line that is tidied, and not all of them again', async (t) => {
  const fx = await open(t);
  const sizes = [];
  const path = Array.from({ length: 80 }, (_, i) => [i / 79, 0.1 + Math.sin(i) / 77]);
  const strokes = [{ ...line(path), first_path: path }];
  for (let i = 0; i < 12; i++) {
    await fx.post('/ink/annotate', { target_id: 'gate', ink_node_id: fx.ink.id, strokes });
    const last = fx.db.db.prepare(
      "SELECT SUM(LENGTH(diff_json)) AS n FROM revisions WHERE table_name = 'view_overrides'",
    );
    sizes.push(last.get().n);
  }
  assert.equal((await fx.firsts()).size, 12);
  assert.ok(sizes[11] < sizes[0] * 12.5, `${sizes[0]} for one, and ${sizes[11]} for twelve`);
  assert.ok(sizes[0] < 6000, `${sizes[0]} for one line`);
});
