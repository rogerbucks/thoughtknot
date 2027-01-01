// Requirements: container_layouts
// After something only moved on a canvas, the items stay on the screen and go to their new places (#3942).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { spotOf } from '../web/item-place.js';
import { placeFor } from '../web/item-size.js';
import { isSame, onlyMoved } from '../web/note-moved.js';
import { mapFor, moveOnMap } from '../web/note-screen-map.js';
import { frameOf } from '../web/note-screen-pictures.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const placeOf = (fx, id) => listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);

async function open(t) {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  const put = fx.db.db.prepare("UPDATE placements SET x = ?, y = 40 WHERE parent_id = 'garden' AND child_id = ?");
  for (const [i, id] of ['jobs', 'diary'].entries()) put.run(40 + i * 260, id);
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const frame = () => frameOf(ctx.ui);
  const slotOf = (id) => [...mapFor(ctx, 'garden').children].find((slot) => placeFor(slot)?.child_id === id);
  /** Moves an item as the user does, and says whether the items stayed on the screen. */
  const move = async (id, dx, dy, meanwhile = () => {}) => {
    const was = frame();
    const node = ctx.local.nodes.find((one) => one.id === id);
    const by = (moving) => moving.map(spotOf).map(({ l, t: top, r, b }) => ({ l: l + dx, t: top + dy, r: r + dx, b: b + dy })); // prettier-ignore
    meanwhile();
    await ctx.screen.run(() => moveOnMap(ctx, { nodes: [node], from: 'garden' }, by));
    await rest();
    return was === frame();
  };
  return Object.assign(fx, { ctx, frame, slotOf, move });
}
/** Where an item is on the screen and in what was read, next to what is stored. */
const where = (fx, id) => {
  const { x, y, rev } = placeOf(fx, id);
  const { l, t } = spotOf(fx.slotOf(id));
  const [drawn, read] = [placeFor(fx.slotOf(id)), fx.ctx.local.placements.find((p) => p.child_id === id && p.parent_id === 'garden')]; // prettier-ignore
  const shape = (p) => [p.x, p.y, p.rev];
  return { stored: [x, y, rev], shown: [l, t, rev], drawn: shape(drawn), read: shape(read) };
};
const isRight = (fx, id) => {
  const { stored, ...others } = where(fx, id);
  for (const [name, at] of Object.entries(others)) assert.deepEqual(at, stored, name);
  return stored;
};

test('moving an item draws no item again, and the next move starts from where it is now', async (t) => {
  const fx = await open(t);
  const other = fx.slotOf('diary');
  assert.equal(await fx.move('jobs', 0, 400), true);
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [40, 440]);
  assert.equal(fx.slotOf('diary'), other);
  assert.equal(await fx.move('jobs', 20, 60), true, 'with the version that the first move gave it');
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [60, 500]);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual(isRight(fx, 'jobs').slice(0, 2), [40, 440], 'Undo');
  assert.equal(fx.slotOf('diary'), other, 'and it leaves them too');
  // Drawn as a whole, it says the same.
  const was = where(fx, 'jobs');
  fx.ctx.renderStage();
  assert.notEqual(fx.slotOf('diary'), other);
  assert.deepEqual(where(fx, 'jobs'), was);
});

test('anything else that changed meanwhile draws all of it', async (t) => {
  const fx = await open(t);
  const { repo } = fx;
  const title = () =>
    fx
      .all()
      .find((el) => el.dataset.nodeId === 'diary')
      .getAttribute('aria-label');
  const rev = () => repo.getNode('diary').rev;
  assert.equal(await fx.move('jobs', 0, 400, () => repo.updateNode('diary', rev(), { title: 'Renamed' })), false);
  assert.equal(title(), 'Renamed');
  isRight(fx, 'jobs');
  const add = () => {
    repo.createNode({ id: 'late', role: 'element', kind: 'note', title: 'Late', topic: 'garden' });
    repo.createPlacement({ parent_id: 'garden', child_id: 'late', order_idx: 30, x: 900, y: 900 });
  };
  assert.equal(await fx.move('jobs', 0, 40, add), false);
  assert.ok(fx.slotOf('late'), 'one that came from elsewhere');
  const wide = () => fx.db.db.exec("UPDATE placements SET w = 333 WHERE child_id = 'late'");
  assert.equal(await fx.move('jobs', 0, 40, wide), false, 'another size');
  assert.equal(await fx.move('jobs', 0, 40, () => {}), true, 'and after that they stay again');
});

test('what was asked to be drawn as a whole is, also when a move is ready sooner', async (t) => {
  const fx = await open(t);
  const was = fx.frame();
  const both = [fx.ctx.loadStage(), fx.ctx.loadStage({ moved: true })];
  await Promise.all(both);
  await rest();
  assert.notEqual(fx.frame(), was);
  const now = fx.frame();
  await fx.ctx.loadStage({ moved: true });
  assert.equal(fx.frame(), now, 'nothing changed at all');
  // A draw that had to wait, such as for the user to finish typing, is still owed.
  fx.ctx.local.drawn = null;
  await fx.ctx.loadStage({ moved: true });
  assert.notEqual(fx.frame(), now);
});

test('moving a drawing draws only its picture again', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const stroke = { color: '#1a1a1a', width: 3, ref_w: 1000, ref_h: 500 };
  const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0] };
  const strokes = [{ path_json: [[0.5, 0.6], [0.55, 0.6], [0.6, 0.62]], ...stroke }]; // prettier-ignore
  const body = { target_id: 'garden', anchor_space: 'container', strokes, kept };
  const { ink_node: ink } = await fx.api(`${HERE}/ink/annotate?by=another-one`, { method: 'POST', body });
  await fx.ws.load();
  const pictures = () => fx.all().filter((el) => el.classList.contains('tk-kept-ink'));
  const [was] = pictures();
  const [frame, slot] = [fx.frame(), fx.slotOf('jobs')];
  const [line] = await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`).then((out) => out.ink_strokes);
  const path = JSON.parse(line.path_json).map(([x, y]) => [x + 0.1, y]);
  const change = { drawing: ink.id, whole: true, lines: [{ id: line.stroke_id, rev: line.rev, path }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: change });
  await ctx.loadStage({ moved: true });
  assert.deepEqual([fx.frame(), fx.slotOf('jobs')], [frame, slot]);
  assert.equal(pictures().length, 1, 'the one from before is gone');
  assert.notEqual(pictures()[0], was);
  const points = () => pictures()[0].children.at(-1).getAttribute('points');
  const moved = points();
  ctx.renderStage();
  assert.equal(points(), moved, 'as when all of it is drawn');
  // Deleted elsewhere, it is more than a move.
  const [now] = await fx.api(`${HERE}/ink-strokes?ink_node_id=${ink.id}`).then((out) => out.ink_strokes);
  const gone = { drawing: ink.id, lines: [{ id: now.stroke_id, rev: now.rev, parts: [] }] };
  await fx.api(`${HERE}/ink/change?by=another-one`, { method: 'POST', body: gone });
  await ctx.loadStage({ moved: true });
  assert.equal(pictures().length, 0);
});

test('only what a move can change counts as a move', async (t) => {
  const fx = await open(t);
  const { ctx } = fx;
  const all = () => Object.fromEntries(ctx.lists.map((name) => [name, structuredClone(ctx.local[name])]));
  assert.ok(onlyMoved(ctx, all()), 'nothing changed');
  const change = (name, how) => {
    const now = all();
    how(now[name].find((row) => row.child_id === 'jobs' || row.id === 'jobs') ?? now[name]);
    return onlyMoved(ctx, now);
  };
  assert.equal(change('placements', (row) => (row.x = 7)).places.length, 1);
  assert.equal(
    change('placements', (row) => (row.x = null)),
    null,
    'taken off its place',
  );
  assert.equal(
    change('placements', (row) => (row.parent_id = 'diary')),
    null,
    'into another note',
  );
  assert.equal(
    change('placements', (row) => (row.deleted_at = 'now')),
    null,
  );
  assert.equal(
    change('placements', (row) => (row.properties_json = '{"look":{"turn":9}}')),
    null,
  );
  assert.equal(
    change('nodes', (row) => (row.rev += 1)),
    null,
    'an item itself',
  );
  assert.equal(
    change('tags', (rows) => rows.push({ id: 'new' })),
    null,
  );
  ctx.local.activeContainerId = 'jobs';
  assert.equal(onlyMoved(ctx, all()), null, 'another note is open');
});

test('two things that were read are the same only when all of them is', () => {
  const one = { a: [1, { b: null }], c: new Map([['k', { d: 1 }]]) };
  assert.ok(isSame(one, structuredClone(one)));
  for (const other of [
    { ...one, a: [1, { b: 0 }] },
    { ...one, e: undefined },
    { a: one.a },
    { ...one, c: new Map() },
    { ...one, c: {} },
    null,
  ])
    // prettier-ignore
    assert.equal(isSame(one, other), false);
  assert.equal(isSame(Promise.resolve(1), Promise.resolve(1)), false);
});
