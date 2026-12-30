// Requirements: container_layouts, storage_contract
// Putting items inside another note, showing them in a second one, and taking them up a level (#3369).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { moveItems, placeItem } from '../src/core-repo-move.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const post = (fx, at, body) => fx.api(`${HERE}${at}?${by}`, { method: 'POST', body });
const place = (fx, parentId, childId) => {
  const { id, rev } = listPlacements(fx.db, { parentId }).find((p) => p.child_id === childId);
  return { id, rev };
};
const move = (fx, from, ids, to, more = {}) =>
  post(fx, '/groups/move', { from, to, places: ids.map((id) => place(fx, from, id)), ...more });
const step = async (fx, kind, more = {}) => {
  const next = (await fx.api(`${HERE}/steps?${by}`))[kind];
  return { label: next.label, ...(await post(fx, `/steps/${kind}`, { step: next.step, ...more })) };
};
/** Every live row, without the version numbers and times that go up with each change. */
const showing = (fx) =>
  ['nodes', 'placements', 'edges'].map((table) =>
    fx.db.db
      .prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY rowid`)
      .all()
      .map(({ rev: _rev, updated_at: _at, updated_by_kind: _by, ...row }) => row),
  );
const check = async (fx, id) => {
  const { nodes } = await fx.api(`${HERE}/nodes?fingerprints=true`);
  const items = nodes.filter((n) => n.id === id).map(({ fingerprint }) => ({ id, fingerprint }));
  await post(fx, '/checks', { note_id: id, items });
};
const ids = (n) => Array.from({ length: n }, (_, i) => i);

test('items go at the end of a note that holds others, in their order, and undo and redo work twice', async (t) => {
  const fx = await open(t);
  fx.repo.createPlacement({ id: 'also', parent_id: 'garden', child_id: 'allotment', order_idx: 9 });
  const before = showing(fx);
  const out = await move(fx, 'garden', ['allotment', 'diary'], 'jobs');
  assert.equal(out.count, 2);
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs'], ['gate', 'seeds', 'diary', 'allotment']]);
  assert.deepEqual(fx.inside('allotment'), ['diary'], 'its other places stay');
  assert.equal(listPlacements(fx.db, { parentId: 'jobs' })[2].col_span, 2, 'and its size');
  const after = showing(fx);
  for (const _ of ids(2)) {
    const undone = await step(fx, 'undo');
    assert.deepEqual([undone.label, undone.status], ['Moved "diary" and 1 more', 'done']);
    assert.deepEqual(showing(fx), before);
    assert.equal((await step(fx, 'redo')).status, 'done');
    assert.deepEqual(showing(fx), after);
  }
});

test('a plain note that receives an item keeps its words, links, places and check, in one step of Undo', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('diary', 1, { content_json: { text: 'Frost on Monday.' } });
  await post(fx, '/edges', { from_id: 'diary', to_id: 'gate', kind: 'related' });
  await check(fx, 'diary');
  const was = fx.repo.getNode('diary');
  const before = showing(fx);
  await move(fx, 'garden', ['jobs'], 'diary');
  const now = fx.repo.getNode('diary');
  assert.deepEqual([now.role, now.kind, now.default_layout], ['container', 'note', 'flow']);
  for (const field of ['content_json', 'title', 'trust_status', 'verified_at', 'properties_json']) {
    assert.equal(now[field], was[field], field);
  }
  assert.deepEqual([fx.inside('garden'), fx.inside('diary')], [['diary'], ['jobs']]);
  assert.equal((await step(fx, 'undo')).status, 'done');
  assert.deepEqual(showing(fx), before);
  assert.equal((await step(fx, 'redo')).status, 'done');
  assert.deepEqual(fx.inside('diary'), ['jobs']);
});

test('moving out puts the items straight after the note they came from', async (t) => {
  const fx = await open(t);
  await move(fx, 'jobs', ['gate', 'seeds'], 'garden', { after: 'garden>jobs' });
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs', 'gate', 'seeds', 'diary'], []]);
  await step(fx, 'undo');
  assert.deepEqual(
    [fx.inside('garden'), fx.inside('jobs')],
    [
      ['jobs', 'diary'],
      ['gate', 'seeds'],
    ],
  );
  await assert.rejects(move(fx, 'jobs', ['gate'], 'garden', { after: 'allotment>diary' }), /changed or moved since/);
});

test('also showing an item leaves it where it was', async (t) => {
  const fx = await open(t);
  await move(fx, 'jobs', ['gate'], 'allotment', { keep: true });
  assert.deepEqual(
    [fx.inside('jobs'), fx.inside('allotment')],
    [
      ['gate', 'seeds'],
      ['diary', 'gate'],
    ],
  );
  await assert.rejects(move(fx, 'jobs', ['gate'], 'allotment', { keep: true }), /in "allotment" already/);
});

test('an item that is in the receiving note already is there once', async (t) => {
  const fx = await open(t);
  await move(fx, 'garden', ['diary'], 'allotment');
  assert.deepEqual([fx.inside('garden'), fx.inside('allotment')], [['jobs'], ['diary']]);
  await step(fx, 'undo');
  assert.deepEqual([fx.inside('garden'), fx.inside('allotment')], [['jobs', 'diary'], ['diary']]);
});

test('a note never ends up inside itself, by moving or by adding, and nothing changes', async (t) => {
  const fx = await open(t);
  await move(fx, 'garden', ['diary'], 'jobs');
  await move(fx, 'jobs', ['seeds'], 'diary');
  fx.repo.createPlacement({ id: 'top', parent_id: 'allotment', child_id: 'garden', order_idx: 5 });
  const before = [showing(fx), fx.repo.getNode('seeds').rev];
  await assert.rejects(move(fx, 'garden', ['jobs'], 'jobs'), /"jobs" can’t go inside itself/);
  await assert.rejects(move(fx, 'allotment', ['garden'], 'seeds'), /"seeds" is inside "garden"/);
  await assert.rejects(post(fx, '/placements', { parent_id: 'seeds', child_id: 'garden' }), /"seeds" is inside/);
  await assert.rejects(post(fx, '/placements', { parent_id: 'seeds', child_id: 'seeds' }), /inside itself/);
  await assert.rejects(move(fx, 'garden', ['jobs'], 'garden'), /in "garden" already/);
  assert.deepEqual([showing(fx), fx.repo.getNode('seeds').rev], before);
});

test('only a note can receive items, and a failure half way changes nothing', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({ id: 'photo', role: 'element', kind: 'media', title: 'Photo', topic: 'garden' });
  fx.repo.createNode({ id: 'set', role: 'container', kind: 'grouping', title: 'Set', topic: 'garden' });
  const before = showing(fx);
  await assert.rejects(move(fx, 'garden', ['diary'], 'photo'), /"Photo" can’t hold other items/);
  await assert.rejects(move(fx, 'garden', ['diary'], 'set'), /grouping/);
  await assert.rejects(move(fx, 'garden', ['diary'], 'nowhere'), /not found/);
  const stale = { ...place(fx, 'garden', 'jobs'), rev: 7 };
  const wrong = { from: 'garden', to: 'gate', places: [place(fx, 'garden', 'diary'), stale] };
  await assert.rejects(post(fx, '/groups/move', wrong), /changed or moved since/);
  const real = fx.repo.createPlacement;
  let left = 1;
  fx.repo.createPlacement = function (...args) {
    if (left-- === 0) throw new Error('The disk is full.');
    return real.apply(this, args);
  };
  await assert.rejects(move(fx, 'jobs', ['gate', 'seeds'], 'diary'), /disk is full/);
  assert.deepEqual(showing(fx), before);
});

test('adding something to a plain note opens it up, and one Undo closes it again', async (t) => {
  const fx = await open(t);
  await post(fx, '/placements', { parent_id: 'gate', child_id: 'diary' });
  assert.deepEqual([fx.repo.getNode('gate').role, fx.inside('gate')], ['container', ['diary']]);
  assert.equal((await step(fx, 'undo')).label, 'Added "diary"');
  assert.deepEqual([fx.repo.getNode('gate').role, fx.inside('gate')], ['element', []]);
});

test('something added without saying where goes at the end', async (t) => {
  const fx = await open(t);
  await post(fx, '/placements', { parent_id: 'jobs', child_id: 'diary' });
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds', 'diary']);
});

test('undoing a move asks first when the item was taken out of its new note since', async (t) => {
  const fx = await open(t);
  await move(fx, 'garden', ['diary'], 'jobs');
  const { undo } = await fx.api(`${HERE}/steps?${by}`);
  const at = `${HERE}/placements/${place(fx, 'jobs', 'diary').id}?by=another-device-here`;
  await fx.api(at, { method: 'DELETE' });
  const asked = await post(fx, '/steps/undo', { step: undo.step });
  assert.equal(asked.status, 'changed');
  assert.deepEqual([fx.inside('garden'), fx.inside('jobs')], [['jobs'], ['gate', 'seeds']]);
});

test('an assistant can not move items, or open up a plain note', async (t) => {
  const fx = await open(t);
  const ai = { actorKind: 'ai', actorId: 'mcp', txId: 'x', source: 'mcp_core' };
  const what = { from: 'garden', to: 'jobs', places: [place(fx, 'garden', 'diary')] };
  assert.throws(() => moveItems(fx.repo, what, ai), /Privileged/);
  assert.throws(() => placeItem(fx.repo, { parent_id: 'gate', child_id: 'diary' }, ai), /must be a container/);
  assert.throws(
    () => placeItem(fx.repo, { parent_id: 'jobs', child_id: 'garden' }, ai),
    /is inside/,
    'nor make a loop',
  );
});

test('a move that was undone and done again still asks before it is undone', async (t) => {
  const fx = await open(t);
  await move(fx, 'garden', ['diary'], 'jobs');
  await step(fx, 'undo');
  assert.equal((await step(fx, 'redo')).status, 'done', 'doing it again needs no question');
  const { undo } = await fx.api(`${HERE}/steps?${by}`);
  const elsewhere = { from: 'jobs', to: 'seeds', places: [place(fx, 'jobs', 'diary')] };
  await fx.api(`${HERE}/groups/move?by=another-device-here`, { method: 'POST', body: elsewhere });
  assert.equal((await post(fx, '/steps/undo', { step: undo.step })).status, 'changed');
  assert.deepEqual([fx.inside('garden'), fx.inside('seeds')], [['jobs'], ['diary']]);
});

test('moving out finds room between items with the same order, and stays in the column', async (t) => {
  const fx = await open(t);
  const inOrder = () =>
    fx.repo.studioDb.db
      .prepare(
        "SELECT child_id FROM placements WHERE parent_id = 'plot' AND deleted_at IS NULL ORDER BY col, order_idx, id",
      )
      .all()
      .map((p) => p.child_id);
  fx.repo.createNode({
    id: 'plot',
    role: 'container',
    kind: 'note',
    title: 'plot',
    topic: 'garden',
    default_layout: 'columns',
  });
  for (const [id, child_id, col] of [
    ['a', 'garden', 0],
    ['b', 'jobs', 1],
    ['c', 'diary', 1],
    ['d', 'allotment', 1],
  ]) {
    fx.repo.createPlacement({ id, parent_id: 'plot', child_id, order_idx: 999, col });
  }
  const before = showing(fx);
  await move(fx, 'jobs', ['gate', 'seeds'], 'plot', { after: 'b' });
  assert.deepEqual(inOrder(), ['garden', 'jobs', 'gate', 'seeds', 'diary', 'allotment']);
  assert.deepEqual(
    new Set(
      listPlacements(fx.db, { parentId: 'plot' })
        .slice(1)
        .map((p) => p.col),
    ).size,
    1,
  );
  assert.equal((await step(fx, 'undo')).status, 'done');
  assert.deepEqual(showing(fx), before);
});

test('items can be moved out one by one many times, also where the order numbers are very large', async (t) => {
  const fx = await open(t);
  fx.db.db.prepare("UPDATE placements SET order_idx = 1767135600000 + order_idx WHERE parent_id = 'garden'").run();
  for (const i of ids(30)) {
    fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
    fx.repo.createPlacement({ id: `in${i}`, parent_id: 'jobs', child_id: `n${i}`, order_idx: 10 + i });
    await move(fx, 'jobs', [`n${i}`], 'garden', { after: 'garden>jobs' });
  }
  const newestFirst = ids(30)
    .reverse()
    .map((i) => `n${i}`);
  assert.deepEqual(fx.inside('garden'), ['jobs', ...newestFirst, 'diary']);
});

test('an item keeps its width and height, and a wrong place to put it after is refused', async (t) => {
  const fx = await open(t);
  const at = `${HERE}/placements/${encodeURIComponent('garden>diary')}?${by}`;
  await fx.api(at, { method: 'PATCH', body: { expected_rev: 1, patch: { w: 600, h: 400 } } });
  await assert.rejects(move(fx, 'garden', ['diary'], 'jobs', { after: true }), /are required/);
  await move(fx, 'garden', ['diary'], 'jobs');
  const { w, h } = listPlacements(fx.db, { parentId: 'jobs' }).at(-1);
  assert.deepEqual([w, h], [600, 400]);
});

test('undoing a move into a note that has been given something else since leaves it able to hold that', async (t) => {
  const fx = await open(t);
  await move(fx, 'jobs', ['gate'], 'diary');
  const { undo } = await fx.api(`${HERE}/steps?${by}`);
  const more = { parent_id: 'diary', child_id: 'seeds', order_idx: 5 };
  await fx.api(`${HERE}/placements?by=another-device-here`, { method: 'POST', body: more });
  await post(fx, '/steps/undo', { step: undo.step });
  const { role, default_layout } = fx.repo.getNode('diary');
  assert.deepEqual([role, default_layout, fx.inside('diary')], ['container', 'flow', ['seeds']]);
});

test('moving out in a note shown as tabs puts the new tab beside the one it came from', async (t) => {
  const fx = await open(t);
  fx.db.db.prepare("UPDATE placements SET tab_order = order_idx + 1 WHERE parent_id = 'garden'").run();
  await move(fx, 'jobs', ['gate'], 'garden', { after: 'garden>jobs' });
  const tabs = listPlacements(fx.db, { parentId: 'garden' }).sort((a, b) => a.tab_order - b.tab_order);
  assert.deepEqual(
    tabs.map((p) => p.child_id),
    ['jobs', 'gate', 'diary'],
  );
});

test('new tabs take whole numbers, and the tabs that follow move along', async (t) => {
  const fx = await open(t);
  fx.repo.updateNode('garden', 1, { default_layout: 'tabs' });
  fx.db.db.prepare("UPDATE placements SET tab_order = order_idx + 1 WHERE parent_id = 'garden'").run();
  const before = showing(fx);
  await move(fx, 'jobs', ['gate', 'seeds'], 'garden', { after: 'garden>jobs' });
  const tabs = listPlacements(fx.db, { parentId: 'garden' }).sort((a, b) => a.tab_order - b.tab_order);
  assert.deepEqual(
    tabs.map((p) => [p.child_id, p.tab_order]),
    [
      ['jobs', 1],
      ['gate', 2],
      ['seeds', 3],
      ['diary', 4],
    ],
  );
  await step(fx, 'undo');
  assert.deepEqual(showing(fx), before);
});

test('columns that were set in another layout do not change where a moved item goes in a list', async (t) => {
  const fx = await open(t);
  fx.db.db.prepare("UPDATE placements SET col = order_idx WHERE parent_id = 'garden'").run();
  await move(fx, 'jobs', ['gate', 'seeds'], 'garden', { after: 'garden>jobs' });
  assert.deepEqual(fx.inside('garden'), ['jobs', 'gate', 'seeds', 'diary']);
});
