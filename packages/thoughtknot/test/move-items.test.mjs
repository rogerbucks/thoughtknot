// Requirements: container_layouts, storage_contract
// Putting items inside another note, showing them in a second one, and taking them up a level (#3369).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements, updatePlacement } from '../src/core-repo-crud.mjs';
import { resizeItems } from '../src/core-repo-move.mjs';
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
  assert.equal((await step(fx, 'undo')).label, 'Added "diary" to "gate"');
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
  await assert.rejects(move(fx, 'garden', ['diary'], 'jobs', { after: true }), /not valid/);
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

/** Changes the order: `at` is `{ after }` or `{ before }`, each an item of the note. */
const order = (fx, id, moved, { after, before, ...more }) =>
  post(fx, '/groups/order', {
    in: id,
    places: moved.map((one) => place(fx, id, one)),
    ...(after ? { after: { id: place(fx, id, after).id } } : { before: { id: place(fx, id, before).id } }),
    ...more,
  });
/** Every row that can change here, just as it is stored, apart from versions. */
const stored = (fx) =>
  JSON.stringify(
    ['nodes', 'placements', 'edges', 'spans', 'view_overrides'].map((table) =>
      fx.db.db
        .prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY rowid`)
        .all()
        .map(({ rev: _rev, updated_at: _at, updated_by_kind: _by, ...row }) => row),
    ),
  );
async function openFive(t, orders = [0, 1, 2, 3, 4]) {
  const fx = await open(t);
  fx.repo.createNode({ id: 'shed', role: 'container', kind: 'note', title: 'Shed', topic: 'garden' });
  for (const [i, id] of ['a', 'b', 'c', 'd', 'e'].entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ id: `shed>${id}`, parent_id: 'shed', child_id: id, order_idx: orders[i] });
  }
  return fx;
}

for (const [what, orders] of [
  ['with room between them', [0, 1, 2, 3, 4]],
  ['that all have the same number', [0, 0, 0, 0, 0]],
  ['as large as a time', [1, 2, 3, 1_893_456_000_000, 1_893_456_000_001]],
]) {
  test(`items ${what} go before or after another, undo puts every row back, and no check comes off`, async (t) => {
    const fx = await openFive(t, orders);
    await check(fx, 'a');
    const before = stored(fx);
    for (const [moved, at, wanted] of [
      [['a'], { after: 'c' }, 'bcade'],
      [['e'], { before: 'a' }, 'eabcd'],
      [['d', 'b'], { before: 'a' }, 'bdace'],
      [['b', 'd'], { after: 'e' }, 'acebd'],
      [['c'], { after: 'a' }, 'acbde'],
    ]) {
      await order(fx, 'shed', moved, at);
      assert.equal(fx.inside('shed').join(''), wanted);
      assert.equal(fx.repo.getNode('a').trust_status, 'official');
      const undone = await step(fx, 'undo');
      assert.deepEqual([undone.label, undone.status], [`Moved "${moved.toSorted().at(-1)}"`, 'done']);
      assert.equal(stored(fx), before);
    }
  });
}

test('a hundred moves to the same spot keep the order right', async (t) => {
  const fx = await openFive(t);
  for (const _ of ids(50)) {
    await order(fx, 'shed', ['c'], { after: 'a' });
    await order(fx, 'shed', ['b'], { after: 'a' });
  }
  assert.equal(fx.inside('shed').join(''), 'abcde');
});

test('in columns an item takes the column of the one it is put beside', async (t) => {
  const fx = await openFive(t);
  for (const id of ['d', 'e']) updatePlacement(fx.db, `shed>${id}`, 1, { col: 1 });
  await order(fx, 'shed', ['a'], { before: 'e', columns: true });
  const at = listPlacements(fx.db, { parentId: 'shed' }).find((p) => p.child_id === 'a');
  assert.equal(at.col, 1);
  assert.ok(at.order_idx > 3 && at.order_idx < 4);
});

test('the order on the screen is kept first when the note was sorted', async (t) => {
  const fx = await openFive(t);
  const shown = ['e', 'd', 'c', 'b', 'a'].map((id) => ({ id: `shed>${id}` }));
  const before = stored(fx);
  await order(fx, 'shed', ['a'], { after: 'e', order: shown });
  assert.equal(fx.inside('shed').join(''), 'eadcb');
  assert.equal((await step(fx, 'undo')).label, 'Moved "a"');
  assert.equal(stored(fx), before);
});

test('items that an area only lists get a place when one is put between them', async (t) => {
  const fx = await openFive(t);
  for (const id of ['x', 'y']) fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
  const before = stored(fx);
  const body = { in: 'shed', items: ['y'], before: { item: 'x' }, order: [{ item: 'x' }, { item: 'y' }] };
  const all = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id: `shed>${id}` }));
  await post(fx, '/groups/order', { ...body, order: [...all, ...body.order] });
  assert.equal(fx.inside('shed').join(''), 'abcdeyx');
  const undone = await step(fx, 'undo');
  assert.deepEqual([undone.label, undone.status], ['Moved "y"', 'done']);
  assert.equal(stored(fx), before);
});

test('an item goes to an exact place in another note, also one that an area only lists', async (t) => {
  const fx = await openFive(t);
  await move(fx, 'garden', ['diary'], 'shed', { before: { id: 'shed>a' } });
  await move(fx, 'jobs', ['gate'], 'shed', { after: { id: 'shed>b' } });
  assert.equal(fx.inside('shed').join(' '), 'diary a b gate c d e');
  fx.repo.createNode({ id: 'x', role: 'element', kind: 'note', title: 'x', topic: 'garden' });
  await post(fx, '/groups/move', { from: 'garden', to: 'shed', items: ['x'], before: { id: 'shed>e' } });
  assert.equal(fx.inside('shed').join(' '), 'diary a b gate c d x e');
});

test('only the user can change the order, and not when it changed since', async (t) => {
  const fx = await openFive(t);
  const body = { in: 'shed', places: [place(fx, 'shed', 'a')], after: { id: 'shed>b' } };
  await assert.rejects(fx.assistant(`${HERE}/groups/order`, { method: 'POST', body }));
  for (const wrong of [
    { ...body, places: [{ id: 'shed>a', rev: 7 }] },
    { ...body, after: { id: 'garden>diary' } },
    { ...body, after: { id: 'shed>a' } },
    { ...body, order: [{ item: 'nothing' }] },
  ]) {
    await assert.rejects(post(fx, '/groups/order', wrong), /changed or moved since/);
  }
  for (const wrong of [
    { ...body, after: null },
    { ...body, places: [] },
    { ...body, before: { id: 'shed>c' } },
  ]) {
    await assert.rejects(post(fx, '/groups/order', wrong));
  }
  assert.equal(fx.inside('shed').join(''), 'abcde');
});

const addLoose = (fx, ...all) =>
  all.map((id) => fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' }));

test('an item is never in a note twice after a move, also when it is in the order that is kept', async (t) => {
  const fx = await openFive(t);
  addLoose(fx, 'x');
  await move(fx, 'garden', ['diary'], 'jobs');
  const before = stored(fx);
  const order = [...['a', 'b', 'c', 'd', 'e'].map((id) => ({ id: `shed>${id}` })), { item: 'diary' }, { item: 'x' }];
  await move(fx, 'jobs', ['diary'], 'shed', { after: { item: 'x' }, order });
  assert.equal(fx.inside('shed').join(' '), 'a b c d e x diary');
  await step(fx, 'undo');
  assert.equal(stored(fx), before);
  const twice = {
    in: 'shed',
    places: [place(fx, 'shed', 'a')],
    after: { item: 'x' },
    order: [{ item: 'x' }, { item: 'x' }],
  };
  await assert.rejects(post(fx, '/groups/order', twice), /in the order twice/);
  assert.equal(stored(fx), before);
});

test('an item that is in the other note already goes to the spot that was asked for', async (t) => {
  const fx = await openFive(t);
  fx.repo.createPlacement({ id: 'also', parent_id: 'jobs', child_id: 'e', order_idx: 9 });
  const before = stored(fx);
  await move(fx, 'jobs', ['e', 'gate'], 'shed', { before: { id: 'shed>b' } });
  assert.deepEqual([...fx.inside('shed')].sort().join(' '), 'a b c d e gate');
  const now = fx.inside('shed');
  assert.deepEqual([now[0], now[3]], ['a', 'b']);
  assert.ok(!fx.inside('jobs').includes('e'));
  assert.equal((await step(fx, 'undo')).status, 'done');
  assert.equal(stored(fx), before);
});

test('what an area lists goes after the items that a filter hides', async (t) => {
  const fx = await openFive(t);
  addLoose(fx, 'x', 'y');
  // Only a, x and y are on the screen.
  const order = [{ id: 'shed>a' }, { item: 'y' }];
  await post(fx, '/groups/order', { in: 'shed', items: ['x'], after: { item: 'y' }, order: [...order, { item: 'x' }] });
  assert.equal(fx.inside('shed').join(''), 'abcdeyx');
});

test('a note that is kept in columns and looked at as a list takes an item where the list shows it', async (t) => {
  const fx = await openFive(t);
  fx.db.db.prepare("UPDATE nodes SET default_layout = 'columns' WHERE id = 'shed'").run();
  for (const id of ['b', 'd']) updatePlacement(fx.db, `shed>${id}`, 1, { col: 1 });
  await move(fx, 'jobs', ['gate'], 'shed', { after: { id: 'shed>a' }, columns: false });
  const rows = listPlacements(fx.db, { parentId: 'shed' }).toSorted((a, b) => a.order_idx - b.order_idx);
  assert.equal(rows.map((p) => p.child_id).join(' '), 'a gate b c d e');
});

test('an item sent without its place is refused once it has one', async (t) => {
  const fx = await openFive(t);
  const before = stored(fx);
  for (const places of [[], [place(fx, 'shed', 'a')]]) {
    const body = { in: 'shed', places, items: ['a'], after: { id: 'shed>c' } };
    await assert.rejects(post(fx, '/groups/order', body), /changed or moved since/);
  }
  assert.equal(stored(fx), before);
});

for (const orders of [
  [1e16, 2e16, 2e16, 3e16, 9e16],
  [-1e17, -1e17, -1e17, 0, 1e17],
]) {
  test(`numbers too large to go between, such as ${orders[0]}, are counted again`, async (t) => {
    const fx = await openFive(t, orders);
    const before = stored(fx);
    await order(fx, 'shed', ['a'], { after: 'd' });
    assert.equal(fx.inside('shed').join(''), 'bcdae');
    assert.equal((await step(fx, 'undo')).label, 'Moved "a"');
    assert.equal(stored(fx), before);
    await move(fx, 'jobs', ['gate'], 'shed');
    assert.equal(fx.inside('shed').join(' '), 'a b c d e gate');
  });
}

test('the end of a sort is saved with the new order, or neither is', async (t) => {
  const fx = await openFive(t);
  const deltas = { v: 1, sort: [{ field: 'name' }], widths: { cost: 200 } };
  const input = { target_container_id: 'shed', owner_id: 'app:options', persistence: 'saved', deltas_json: deltas };
  const { view_override: row } = await post(fx, '/view-overrides', input);
  const before = stored(fx);
  const other = { id: row.id, rev: row.rev + 1 };
  await assert.rejects(order(fx, 'shed', ['a'], { after: 'e', sorted: other }), /changed or moved since/);
  assert.equal(stored(fx), before);
  await order(fx, 'shed', ['a'], { after: 'e', sorted: { id: row.id, rev: row.rev } });
  const [now] = (await fx.api(`${HERE}/view-overrides?owner_id=app:options`)).view_overrides;
  const kept = typeof now.deltas_json === 'string' ? JSON.parse(now.deltas_json) : now.deltas_json;
  assert.deepEqual(kept, { ...deltas, sort: [] });
  assert.equal((await step(fx, 'undo')).label, 'Moved "a"');
  assert.equal(stored(fx), before);
});

test('items that get a place in columns do not change the order of another column', async (t) => {
  const fx = await openFive(t);
  addLoose(fx, 'x');
  for (const id of ['b', 'c']) updatePlacement(fx.db, `shed>${id}`, 1, { col: 1 });
  const order = [{ id: 'shed>a' }, { item: 'x' }, { id: 'shed>b' }];
  const items = [{ item: 'x', patch: { col_span: 2 } }];
  await post(fx, '/groups/size', { in: 'shed', items, order, columns: true });
  const rows = listPlacements(fx.db, { parentId: 'shed' }).filter((p) => p.col === 1);
  assert.deepEqual(
    rows.map((p) => [p.child_id, p.order_idx]),
    [
      ['b', 1],
      ['c', 2],
    ],
  );
});

test('a size for several items is saved for all of them or for none, and is only for the user', async (t) => {
  const fx = await openFive(t);
  addLoose(fx, 'x');
  const patch = { col_span: 3, properties_json: { look: { across: 8 } } };
  const places = (rev) => ['a', 'b'].map((id) => ({ id: `shed>${id}`, rev: id === 'b' ? rev : 1, patch }));
  const before = stored(fx);
  for (const [body, says] of [
    [{ places: places(7) }, /changed or moved since/],
    [{ places: [{ ...places(1)[0], patch: { child_id: 'c' } }] }, /size is not valid/],
    [{ places: [{ ...places(1)[0], patch: { col_span: 99 } }] }, /size is not valid/],
    [{ items: [{ item: 'a', patch }] }, /changed or moved since/],
    [{ places: places(1).slice(0, 1), items: [{ item: 'nothing', patch }] }, /changed or moved since/],
    [{ items: ['x', 'x'].map((item) => ({ item, patch })) }, /listed twice/],
  ]) {
    await assert.rejects(post(fx, '/groups/size', { in: 'shed', ...body }), says);
    assert.equal(stored(fx), before);
  }
  const input = { in: 'shed', places: places(1), items: [{ item: 'x', patch }] };
  assert.throws(() => resizeItems(fx.repo, input, { actorKind: 'ai' }));
  assert.throws(() =>
    updatePlacement(fx.db, 'shed>a', 1, { properties_json: patch.properties_json }, { actorKind: 'ai' }),
  );
  assert.equal(stored(fx), before);
  await post(fx, '/groups/size', input);
  assert.equal(fx.inside('shed').join(''), 'abcdex');
  assert.match((await step(fx, 'undo')).label, /^Resized/);
  assert.equal(stored(fx), before);
});
