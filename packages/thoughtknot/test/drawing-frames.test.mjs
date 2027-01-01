// Requirements: container_layouts, storage_contract
// The frames of a flip-book as they are kept (#3402): beside the drawing, where no older app and no list shows them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { framesIn, readFrame } from '../web/ink-frames.js';
import { NONE } from '../web/ink-joints.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const line = (y, more = {}) => ({
  ...{ path_json: [0, 0.5, 1].map((x) => [x, y]), color: '#111111', width: 4, ref_w: 100, ref_h: 50 },
  ...more,
});
const SPACE = { from: 'gate', target_id: 'gate', anchor_space: 'element', on: null, kept: { as: 'card', w: 100 } };

async function open(t) {
  const fx = await openRealScreen(t, 'jobs');
  const post = (at, body) => fx.api(`${HERE}${at}?by=a-device`, { method: 'POST', body });
  const draw = async (strokes) =>
    (await post('/ink/annotate', { target_id: 'gate', strokes, kept: { as: 'card', w: 100 } })).ink_node.id;
  const lines = async (id) =>
    (await fx.api(`${HERE}/ink-strokes?ink_node_id=${id}`)).ink_strokes.map((one) => ({
      ...one,
      path_json: JSON.parse(one.path_json),
    }));
  const views = async (more) => (await fx.api(`${HERE}/view-overrides?${more}`)).view_overrides;
  const parts = async () => JSON.parse((await views('owner_id=app:timeline'))[0]?.deltas_json ?? '{}').parts ?? [];
  const frames = async (id) => {
    const all = (await views(`owner_id=app:drawing&target_container_id=${id}`)).map(readFrame).filter(Boolean);
    return framesIn((await parts())[0]).map((name) => all.find((one) => one.id === name));
  };
  /** As the screen asks: with the frame that it shows. */
  const book = async (drawing, body) => {
    const shown = ['add', 'delete'].includes(body.do) && body.at > 0 ? (await frames(drawing))[body.at - 1] : null;
    const seen = shown ? { frame: shown.id, rev: shown.rev } : {};
    return post('/ink/frames', { note: 'jobs', drawing, ...seen, ...body });
  };
  const undo = async (kind = 'undo') => {
    const all = await fx.api(`${HERE}/steps?by=a-device`);
    await post(`/steps/${kind}`, { step: all[kind].step });
    return all[kind].label;
  };
  const send = (rows, how = {}) => rows.map(({ stroke_id: id, rev }) => ({ id, rev, ...how }));
  const change = (body) => post('/ink/change', body);
  return Object.assign(fx, { post, draw, lines, views, parts, frames, book, undo, send, change });
}
const ys = (frame) => frame.lines.map((one) => one.points[0][1]);

test('frames are made, changed, put in order and taken away, each as one step of Undo', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1), line(0.2, { pen: { grain: 'chalk' } }), line(0.9)]);
  const rows = await fx.lines(id);
  const two = rows.slice(0, 2).map((one) => one.stroke_id);
  const { part, at } = await fx.book(id, { do: 'start', lines: two });
  assert.equal(at, 1);
  const [first] = await fx.frames(id);
  assert.deepEqual([first.lines.map((one) => one.limb), ys(first), first.lines[1].pen], [two, [5, 10], { grain: 'chalk' }]); // prettier-ignore
  await assert.rejects(fx.book(id, { do: 'start', lines: [two[0]] }), /in a flip-book already/);

  const moved = first.lines.map((one) => ({ ...one, points: one.points.map(([x, y]) => [x, y + 20]) }));
  await fx.book(id, { do: 'save', part, frame: first.id, rev: first.rev, lines: moved });
  await assert.rejects(
    fx.book(id, { do: 'save', part, frame: first.id, rev: first.rev, lines: moved }),
    /changed since/,
  );
  await assert.rejects(fx.book(id, { do: 'save', part, frame: first.id, rev: first.rev + 1, lines: [{ ...moved[0], color: 'url(#x)' }] }), /place and its look/); // prettier-ignore
  assert.equal((await fx.book(id, { do: 'add', part, at: 0 })).at, 1, 'after the first one');
  assert.deepEqual((await fx.frames(id)).map(ys), [[5, 10], [25, 30]]); // prettier-ignore
  assert.match(await fx.undo(), /^Changed the frames of a drawing on "/);
  assert.deepEqual((await fx.frames(id)).map(ys), [[25, 30]]); // prettier-ignore
  await fx.undo('redo');
  assert.equal((await fx.frames(id)).length, 2);

  // A screen that is behind asks about a frame that is somewhere else by now.
  const stale = { part, at: 1, frame: first.id, rev: first.rev };
  await assert.rejects(fx.book(id, { do: 'delete', ...stale }), /changed since/);
  await assert.rejects(fx.book(id, { do: 'add', ...stale }), /changed since/);
  // Joints are of the part, and a step of Undo too.
  const joints = { bends: { [two[0]]: [0.5] }, pins: [{ of: two[1], end: 0, to: two[0], at: 1 }] };
  await fx.book(id, { do: 'joints', part, joints, was: NONE });
  await assert.rejects(fx.book(id, { do: 'joints', part, joints: NONE, was: NONE }), /changed since/);
  assert.deepEqual((await fx.parts())[0].joints, joints);
  await assert.rejects(fx.book(id, { do: 'joints', part, joints: { bends: 1 } }), /can’t be read/);

  await fx.book(id, { do: 'delete', part, at: 1 });
  assert.equal((await fx.book(id, { do: 'delete', part, at: 0 })).at, 0);
  assert.deepEqual([(await fx.frames(id)).length, (await fx.parts())[0].frames], [0, []]);
  assert.deepEqual((await fx.lines(id)).map((one) => Math.round(one.path_json[0][1] * 50)), [25, 30, 45], 'frame 2 is the first now'); // prettier-ignore
  await assert.rejects(fx.book(id, { do: 'delete', part, at: 0 }), /not there any more/, 'the last one stays');
  await fx.undo();
  assert.deepEqual([(await fx.frames(id)).map(ys), Math.round((await fx.lines(id))[0].path_json[0][1] * 50)], [[[25, 30]], 5]); // prettier-ignore
});

test('a limb that is only in a later frame becomes a line of the drawing when that is the first one', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1), line(0.2)]);
  const [a, b] = await fx.lines(id);
  const { part } = await fx.book(id, { do: 'start', lines: [a.stroke_id, b.stroke_id] });
  const [frame] = await fx.frames(id);
  const extra = { id: 'line-new', limb: 'line-new', points: [[0, 0], [9, 9]], width: 2, color: '#222222', pen: {} }; // prettier-ignore
  await fx.book(id, { do: 'save', part, frame: frame.id, rev: frame.rev, lines: [frame.lines[1], extra] });
  await fx.book(id, { do: 'add', part, at: 1 });
  await fx.book(id, { do: 'delete', part, at: 0 });
  assert.deepEqual((await fx.lines(id)).map((one) => one.stroke_id), [b.stroke_id, 'line-new']); // prettier-ignore
  assert.deepEqual((await fx.parts())[0].lines, [b.stroke_id, 'line-new']);
  assert.deepEqual((await fx.frames(id))[0].lines.map((one) => one.limb), [b.stroke_id, 'line-new']); // prettier-ignore
});

test('later frames go along with the drawing, and not with a pose of the first one', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1), line(0.2)]);
  const all = await fx.lines(id);
  const { part } = await fx.book(id, { do: 'start', lines: all.map((one) => one.stroke_id) });
  const shifted = (rows, by) => rows.map((one) => ({ ...fx.send([one])[0], path: one.path_json.map(([x, y]) => [x, y + by]) })); // prettier-ignore
  await fx.change({ drawing: id, lines: shifted(all, 0.2), place: SPACE });
  assert.deepEqual(ys((await fx.frames(id))[0]), [15, 20]);
  await fx.change({ drawing: id, lines: shifted(await fx.lines(id), 0.2), place: SPACE, pose: true });
  assert.deepEqual(ys((await fx.frames(id))[0]), [15, 20], 'a pose is of one frame');
  // On a phone, what it is on is half as wide. The later frames are kept in that measure too, and else stay as they are.
  const half = shifted(await fx.lines(id), 0).map(({ path, ...one }) => ({ ...one, path: path.map(([x, y]) => [x, y + 0.1]), pose_path: path, ref_w: 50, ref_h: 25 })); // prettier-ignore
  await fx.change({ drawing: id, lines: half, place: SPACE, pose: true });
  assert.deepEqual((await fx.frames(id))[0].lines[0].points, [[0, 7.5], [25, 7.5], [50, 7.5]]); // prettier-ignore
  const whole = shifted(await fx.lines(id), 0).map((one) => ({ ...one, pose_path: one.path, ref_w: 100, ref_h: 50 }));
  await fx.change({ drawing: id, lines: whole, place: SPACE, pose: true });
  assert.deepEqual(ys((await fx.frames(id))[0]), [15, 20]);
  await fx.change({ drawing: id, lines: shifted((await fx.lines(id)).slice(0, 1), 0.2) });
  assert.deepEqual(ys((await fx.frames(id))[0]), [15, 20], 'one line that moves is a pose too');
  const now = await fx.lines(id);
  await fx.change({ drawing: id, lines: fx.send(now, { color: '#aa0000', width: 8, pen: { grain: 'chalk' } }) });
  const [{ lines }] = await fx.frames(id);
  assert.deepEqual([lines[0].color, lines[1].width, lines[0].pen], ['#aa0000', 8, { grain: 'chalk' }]);

  // Its lines stay together when some go to another drawing, and its frames go along when all of them do.
  const rows = await fx.lines(id);
  await assert.rejects(fx.change({ drawing: id, split: true, lines: fx.send(rows.slice(1)), place: SPACE }), /flip-book with others/); // prettier-ignore
  const other = await fx.draw([line(0.9)]);
  const both = [...(await fx.lines(other)), ...rows];
  await fx.change({ drawing: other, take: [id], lines: fx.send(both) });
  assert.deepEqual([(await fx.frames(id))[0], (await fx.frames(other)).length], [undefined, 1]);
  assert.equal((await fx.parts())[0].id, part);
});

test('an older app, a list and an assistant know nothing of later frames, and only the user can change them', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1)]);
  const [one] = await fx.lines(id);
  const { part } = await fx.book(id, { do: 'start', lines: [one.stroke_id] });
  assert.equal((await fx.lines(id)).length, 1);
  const shown = JSON.stringify(await fx.api(`${HERE}/ink/for-target/gate`));
  assert.ok(shown.includes(one.stroke_id) && !shown.includes('limb'));
  assert.ok((await fx.views('limit=1000')).every((row) => row.owner_id !== 'app:drawing'));
  const body = { note: 'jobs', drawing: id, do: 'add', part, at: 0 };
  await assert.rejects(fx.assistant(`${HERE}/ink/frames`, { method: 'POST', body }));
  assert.equal((await fx.frames(id)).length, 1);
});

test('frame 1 has no more lines than the others can have', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1), ...Array.from({ length: 400 }, () => ({ ...line(0.5), path_json: [[0, 0], [1, 1]] }))]); // prettier-ignore
  const [first, ...rest] = (await fx.lines(id)).map((one) => one.stroke_id);
  const { part } = await fx.book(id, { do: 'start', lines: [first] });
  await assert.rejects(fx.book(id, { do: 'grow', part, lines: rest }), /400 lines at most/);
  await fx.book(id, { do: 'grow', part, lines: rest.slice(1) });
  assert.equal((await fx.parts())[0].lines.length, 400);
});

test('a line that bends for the first time in frame 1 still says how large the note is now', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([{ ...line(0.5), path_json: [[0, 0.5], [1, 0.5]] }]); // prettier-ignore
  const [{ stroke_id, rev }] = await fx.lines(id);
  await fx.book(id, { do: 'start', lines: [stroke_id] });
  // The note is half as large on this screen, where 100 became 50.
  const bent = { id: stroke_id, rev, path: [[0, 0.5], [0.5, 0.9], [1, 0.5]], pose_path: [[0, 0.5], [0.5, 0.5], [1, 0.5]] }; // prettier-ignore
  await fx.change({ drawing: id, lines: [{ ...bent, ref_w: 50, ref_h: 25 }], place: SPACE, pose: true });
  const [one] = await fx.frames(id);
  assert.deepEqual(one.lines[0].points.map(([x]) => Math.round(x)), [0, 50]); // prettier-ignore
});

test('joints stay with a line that gets another id, when frame 1 goes', async (t) => {
  const fx = await open(t);
  const id = await fx.draw([line(0.1), line(0.2)]);
  const [a, b] = (await fx.lines(id)).map((one) => one.stroke_id);
  const { part } = await fx.book(id, { do: 'start', lines: [a, b] });
  const joints = { bends: { [a]: [0.5] }, pins: [{ of: b, end: 0, to: a, at: 1 }] };
  await fx.book(id, { do: 'joints', part, joints, was: NONE });
  fx.db.db.prepare('UPDATE ink_strokes SET deleted_at = ? WHERE stroke_id = ?').run(new Date().toISOString(), a);
  await fx.book(id, { do: 'delete', part, at: 0 });
  const now = (await fx.parts())[0];
  const [fresh] = now.lines.filter((one) => one !== b);
  assert.notEqual(fresh, a);
  assert.deepEqual(now.joints, { bends: { [fresh]: [0.5] }, pins: [{ of: b, end: 0, to: fresh, at: 1 }] });
});
