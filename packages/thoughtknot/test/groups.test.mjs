// Requirements: container_layouts, storage_contract
// Titled groups: putting items under a heading, turning a note into one and back, and taking one apart (#3366).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { convertGroup, groupItems } from '../src/core-repo-groups.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const by = 'by=device-of-the-mac';
const post = (fx, at, body) => fx.api(`${HERE}${at}?${by}`, { method: 'POST', body });
const places = (fx, parentId, ids) =>
  listPlacements(fx.db, { parentId })
    .filter((p) => ids.includes(p.child_id))
    .map(({ id, rev }) => ({ id, rev }));
const undo = async (fx) => {
  const { undo: next } = await fx.api(`${HERE}/steps?${by}`);
  return { label: next.label, ...(await post(fx, '/steps/undo', { step: next.step })) };
};
const check = async (fx, id) => {
  const { nodes } = await fx.api(`${HERE}/nodes?fingerprints=true`);
  const items = nodes.filter((n) => n.id === id).map(({ fingerprint }) => ({ id, fingerprint }));
  await post(fx, '/checks', { note_id: 'jobs', items });
};
const rows = (fx, table) => fx.db.db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY rowid`).all();

test('grouped items keep their order, size and other places, and the group takes the place of the first', async (t) => {
  const fx = await open(t);
  fx.repo.createPlacement({ id: 'last', parent_id: 'garden', child_id: 'seeds', order_idx: 9 });
  // Asked for in another order than they show in.
  const [jobs] = places(fx, 'garden', ['jobs']);
  const [diary] = places(fx, 'garden', ['diary']);
  const out = await post(fx, '/groups', { parent_id: 'garden', places: [diary, jobs], title: 'This week' });
  assert.deepEqual([out.group.kind, out.group.role, out.group.title], ['section', 'container', 'This week']);
  assert.deepEqual(fx.inside('garden'), [out.group.id, 'seeds']);
  assert.deepEqual(fx.inside(out.group.id), ['jobs', 'diary']);
  assert.deepEqual(fx.inside('allotment'), ['diary']);
  assert.deepEqual(
    listPlacements(fx.db, { parentId: out.group.id }).map((p) => p.col_span),
    [2, 2],
  );
  const undone = await undo(fx);
  assert.equal(undone.label, 'Grouped items as "This week"');
  assert.equal(undone.status, 'done');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'seeds']);
});

test('nothing is grouped when an item has changed, moved, or is in another note', async (t) => {
  const fx = await open(t);
  const before = rows(fx, 'placements');
  const [jobs] = places(fx, 'garden', ['jobs']);
  const [gate] = places(fx, 'jobs', ['gate']);
  const nodes = rows(fx, 'nodes').length;
  for (const wrong of [[jobs, gate], [{ ...jobs, rev: 7 }], [jobs, jobs], []]) {
    await assert.rejects(post(fx, '/groups', { parent_id: 'garden', places: wrong }));
  }
  assert.deepEqual(rows(fx, 'placements'), before);
  assert.equal(rows(fx, 'nodes').length, nodes);
});

test('a note made a group keeps its id, words, links, places and check, and becomes what it was again', async (t) => {
  const fx = await open(t, 'jobs');
  await post(fx, '/edges', { from_id: 'seeds', to_id: 'gate', kind: 'related' });
  await check(fx, 'gate');
  const was = fx.repo.getNode('gate');
  assert.equal(was.trust_status, 'official');
  const [edges, held] = [rows(fx, 'edges'), rows(fx, 'placements')];
  const { node } = await post(fx, '/groups/convert', { id: 'gate', to: 'group', expected_rev: was.rev });
  assert.deepEqual([node.kind, node.role, node.trust_status], ['section', 'container', 'official']);
  assert.equal(node.verified_at, was.verified_at);
  assert.equal(node.content_json, was.content_json);
  assert.deepEqual(rows(fx, 'edges'), edges);
  // Only the width of its place changes, as a heading runs across the grid.
  const asWas = rows(fx, 'placements').map((p, i) => ({ ...p, col_span: held[i].col_span, rev: held[i].rev }));
  assert.deepEqual(asWas, held);
  const { node: back } = await post(fx, '/groups/convert', { id: 'gate', to: 'note', expected_rev: node.rev });
  assert.deepEqual([back.kind, back.role, back.default_layout], [was.kind, was.role, was.default_layout]);
  assert.equal(back.trust_status, 'official');
});

test('a group that holds items by now stays able to hold them as a note', async (t) => {
  const fx = await open(t, 'jobs');
  await post(fx, '/groups/convert', { id: 'gate', to: 'group', expected_rev: 1 });
  await post(fx, '/placements', { parent_id: 'gate', child_id: 'diary' });
  const { node } = await post(fx, '/groups/convert', { id: 'gate', to: 'note', expected_rev: 2 });
  assert.deepEqual([node.kind, node.role], ['note', 'container']);
  assert.deepEqual(fx.inside('gate'), ['diary']);
});

test('only a note can become a group', async (t) => {
  const fx = await open(t, 'garden', { area: true });
  fx.repo.createNode({ id: 'photo', role: 'element', kind: 'media', title: 'Photo', topic: 'garden' });
  fx.repo.createNode({ id: 'area', role: 'container', kind: 'topics', title: 'Area', topic: 'garden' });
  for (const id of ['photo', 'area']) {
    await assert.rejects(post(fx, '/groups/convert', { id, to: 'group', expected_rev: 1 }), /Only a note/);
  }
  await assert.rejects(post(fx, '/groups/convert', { id: 'jobs', to: 'group', expected_rev: 9 }), /mismatch/);
});

test('taking a group apart moves its items up in order, in every note that shows it', async (t) => {
  const fx = await open(t);
  const { group } = await post(fx, '/groups', { parent_id: 'jobs', places: places(fx, 'jobs', ['gate', 'seeds']) });
  await post(fx, '/placements', { parent_id: 'allotment', child_id: group.id, order_idx: 0 });
  await fx.api(`${HERE}/nodes/${group.id}?${by}`, { method: 'DELETE' });
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
  assert.deepEqual(fx.inside('allotment').sort(), ['diary', 'gate', 'seeds']);
  const { label, status } = await undo(fx);
  assert.deepEqual([label, status], ['Ungrouped "New group"', 'done']);
  assert.deepEqual(fx.inside(group.id), ['gate', 'seeds']);
});

test('undoing a group first says that something was put in it since, and then loses none of it', async (t) => {
  const fx = await open(t);
  const { group } = await post(fx, '/groups', { parent_id: 'jobs', places: places(fx, 'jobs', ['gate', 'seeds']) });
  await fx.api(`${HERE}/placements?by=device-of-the-phone`, {
    method: 'POST',
    body: { parent_id: group.id, child_id: 'diary', order_idx: 5 },
  });
  const asked = await undo(fx);
  assert.equal(asked.status, 'changed');
  assert.match(asked.parts[0].now, /an item inside it/);
  await post(fx, '/steps/undo', { step: asked.step, pick: 'earlier', seen: asked.seen });
  assert.deepEqual(fx.inside('jobs').sort(), ['diary', 'gate', 'seeds']);
});

test('an item that was in the note twice is in the group once, and undo gives back both places', async (t) => {
  const fx = await open(t);
  fx.repo.createPlacement({ id: 'again', parent_id: 'garden', child_id: 'diary', order_idx: 7 });
  const { group, count } = await post(fx, '/groups', {
    parent_id: 'garden',
    places: places(fx, 'garden', ['jobs', 'diary']),
  });
  assert.equal(count, 2);
  assert.deepEqual(fx.inside(group.id), ['jobs', 'diary']);
  assert.equal((await undo(fx)).status, 'done');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'diary']);
});

test('the group goes where the first item shows, also in columns and when two items have the same number', async (t) => {
  const fx = await open(t);
  const spot = (id, child_id, more) => fx.repo.createPlacement({ id, parent_id: 'board', child_id, ...more });
  fx.repo.createNode({
    id: 'board',
    role: 'container',
    kind: 'note',
    title: 'Board',
    topic: 'garden',
    default_layout: 'columns',
  });
  spot('p1', 'gate', { col: 2, order_idx: 0, x: 40, y: 50 });
  spot('p2', 'seeds', { col: 1, order_idx: 3 });
  const before = rows(fx, 'placements');
  const { group, placement } = await post(fx, '/groups', {
    parent_id: 'board',
    places: places(fx, 'board', ['gate', 'seeds']),
  });
  assert.deepEqual([placement.col, placement.order_idx, placement.col_span], [1, 3, 4], 'a heading runs across a grid');
  assert.deepEqual(fx.inside(group.id), ['seeds', 'gate']);
  await undo(fx);
  const spots = (list) => list.map(({ rev: _rev, ...row }) => row);
  assert.deepEqual(spots(rows(fx, 'placements')), spots(before), 'every place is as it was');

  fx.repo.createNode({ id: 'flat', role: 'container', kind: 'note', title: 'Flat', topic: 'garden' });
  for (const [id, child] of [
    ['a', 'gate'],
    ['b', 'seeds'],
    ['c', 'diary'],
  ])
    fx.repo.createPlacement({ id, parent_id: 'flat', child_id: child, order_idx: 0 });
  const flat = await post(fx, '/groups', { parent_id: 'flat', places: places(fx, 'flat', ['seeds']) });
  assert.deepEqual(fx.inside('flat'), ['gate', flat.group.id, 'diary']);
});

test('a place in a group does not keep the page it was on, and undo gives it back', async (t) => {
  const fx = await open(t);
  const properties_json = { page: 'garden', at: 4, _legacy_id: 'old', _legacy_collection: 'placements', note: 'kept' };
  fx.repo.createPlacement({ id: 'paged', parent_id: 'garden', child_id: 'seeds', order_idx: 5, properties_json });
  const { group } = await post(fx, '/groups', { parent_id: 'garden', places: places(fx, 'garden', ['seeds']) });
  const propsIn = (parentId) =>
    listPlacements(fx.db, { parentId })
      .filter((p) => p.child_id === 'seeds')
      .map((p) => JSON.parse(p.properties_json));
  assert.deepEqual(propsIn(group.id), [{ note: 'kept' }]);
  await undo(fx);
  assert.deepEqual(propsIn('garden'), [properties_json]);
});

test('an assistant can not group items or change what kind of thing a note is', async (t) => {
  const fx = await open(t, 'garden', { assistant: true });
  const before = [rows(fx, 'nodes'), rows(fx, 'placements')];
  const ai = { actorKind: 'ai' };
  assert.throws(() => groupItems(fx.repo, { parent_id: 'garden', places: places(fx, 'garden', ['jobs']) }, ai));
  assert.throws(() => convertGroup(fx.db, { id: 'gate', to: 'group', expected_rev: 1 }, ai));
  assert.deepEqual([rows(fx, 'nodes'), rows(fx, 'placements')], before);
});

test('a layout that was picked for a group stays when it is a note again', async (t) => {
  const fx = await open(t);
  const was = fx.repo.getNode('jobs').default_layout;
  const convert = async (to) => {
    const { rev } = fx.repo.getNode('jobs');
    return (await post(fx, '/groups/convert', { id: 'jobs', to, expected_rev: rev })).node;
  };
  await convert('group');
  assert.equal((await convert('note')).default_layout, was);
  const { rev } = await convert('group');
  fx.repo.updateNode('jobs', rev, { default_layout: 'grid' });
  const note = await convert('note');
  assert.deepEqual([note.kind, note.default_layout], ['note', 'grid']);
});

test('tidying the change log keeps what a group was before', async (t) => {
  const fx = await open(t);
  await post(fx, '/groups/convert', { id: 'gate', to: 'group', expected_rev: 1 });
  fx.repo.updateNode('gate', 2, { title: 'Gate one' }, { actorKind: 'human' });
  fx.repo.updateNode('gate', 3, { title: 'Gate two' }, { actorKind: 'human' });
  fx.repo.updateNode('gate', 4, { default_layout: 'grid' }, { actorKind: 'human' });
  assert.ok(fx.repo.compactRevisions({ olderThanIso: '2999-01-01T00:00:00.000Z', keepNewest: 0 }).deletedRows > 0);
  const { node } = await post(fx, '/groups/convert', { id: 'gate', to: 'note', expected_rev: 5 });
  assert.deepEqual([node.kind, node.role, node.title, node.default_layout], ['note', 'element', 'Gate two', 'grid']);
});

test('an item that the older part of the app would lose sight of can not become a group', async (t) => {
  const fx = await open(t);
  const add = (id, properties_json) =>
    fx.repo.createNode({ id, role: 'element', kind: 'items', title: id, topic: 'garden', properties_json });
  add('loose', {});
  add('listed', { _legacy_collection: 'items', _legacy_id: 'listed' });
  await assert.rejects(post(fx, '/groups/convert', { id: 'loose', to: 'group', expected_rev: 1 }), /Only a note/);
  const { node } = await post(fx, '/groups/convert', { id: 'listed', to: 'group', expected_rev: 1 });
  assert.equal(node.kind, 'section');
});

test('undo of a group asks first when an item was taken out of it since, on another device', async (t) => {
  const fx = await open(t);
  const { group } = await post(fx, '/groups', { parent_id: 'garden', places: places(fx, 'garden', ['jobs', 'diary']) });
  const [diary] = places(fx, group.id, ['diary']);
  await fx.api(`${HERE}/placements/${diary.id}?by=device-of-the-phone`, { method: 'DELETE' });
  const asked = await undo(fx);
  assert.equal(asked.status, 'changed');
  assert.deepEqual([asked.parts[0].title, asked.parts[0].now], ['diary', 'Taken out of it']);
  assert.deepEqual(fx.inside('garden'), [group.id], 'nothing changes until the user picks');
  await post(fx, '/steps/undo', { step: asked.step, pick: 'earlier', seen: asked.seen });
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
});

test('grouping one of two places of an item, and undoing it, leaves it there twice', async (t) => {
  const fx = await open(t);
  const again = { id: 'again', parent_id: 'garden', child_id: 'diary', order_idx: 7 };
  const { id, rev } = fx.repo.createPlacement(again);
  await post(fx, '/groups', { parent_id: 'garden', places: [{ id, rev }] });
  assert.equal((await undo(fx)).status, 'done');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'diary']);
});

test('a note that was a group can hold what comes back to it from the bin', async (t) => {
  const fx = await open(t, 'jobs');
  await post(fx, '/groups/convert', { id: 'gate', to: 'group', expected_rev: 1 });
  await post(fx, '/placements', { parent_id: 'gate', child_id: 'diary' });
  await fx.api(`${HERE}/nodes/diary?${by}`, { method: 'DELETE' });
  await post(fx, '/groups/convert', { id: 'gate', to: 'note', expected_rev: 2 });
  await post(fx, '/bin/put-back', { id: 'diary' });
  assert.deepEqual([fx.inside('gate'), fx.repo.getNode('gate').role], [['diary'], 'container']);
});

test('a note made a group runs across the grid in every note, and going back gives each place its width', async (t) => {
  const fx = await open(t);
  const width = (id) => fx.db.db.prepare('SELECT col_span FROM placements WHERE id = ?').get(id).col_span;
  const both = () => [width('garden>diary'), width('allotment>diary')];
  const convert = (to) => post(fx, '/groups/convert', { id: 'diary', to, expected_rev: fx.repo.getNode('diary').rev });
  const before = rows(fx, 'placements').map(({ rev: _rev, ...row }) => row);
  await convert('group');
  assert.deepEqual(both(), [4, 4]);
  assert.equal((await undo(fx)).status, 'done');
  assert.deepEqual(
    rows(fx, 'placements').map(({ rev: _rev, ...row }) => row),
    before,
  );
  await convert('group');
  const { rev } = listPlacements(fx.db, { parentId: 'allotment' })[0];
  const patch = { method: 'PATCH', body: { expected_rev: rev, patch: { col_span: 1 } } };
  await fx.api(`${HERE}/placements/${encodeURIComponent('allotment>diary')}?${by}`, patch);
  await convert('note');
  assert.deepEqual(both(), [2, 1], 'one that was changed since stays');
  // One that was added as a group takes the usual width.
  fx.repo.createNode({ id: 'head', role: 'container', kind: 'section', title: 'head', topic: 'garden' });
  fx.repo.createPlacement({ id: 'h', parent_id: 'garden', child_id: 'head', order_idx: 9, col_span: 4 });
  await post(fx, '/groups/convert', { id: 'head', to: 'note', expected_rev: 1 });
  assert.equal(width('h'), 1);
});
