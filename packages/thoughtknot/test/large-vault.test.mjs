// Requirements: storage_contract
// The notes screen in a vault with more notes than one answer of the server holds (#3473).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveAltitudeForNode } from '../web/altitude-and-media-ui.js';
import { findBy } from '../web/list-index.js';
import { readByParts } from '../web/read-by-parts.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const OLD = '2020-01-01T00:00:00Z';

/** Puts so many made-up notes in the vault that the first answer holds none of the notes that were there. */
function fill(fx, count) {
  const { db } = fx.db;
  const columns = db.prepare('PRAGMA table_info(nodes)').all();
  const names = columns.map((c) => c.name).filter((name) => name !== 'id' && name !== 'title');
  const copy = db.prepare(
    `INSERT INTO nodes (id, title, ${names.join(', ')}) SELECT ?, ?, ${names.join(', ')} FROM nodes WHERE id = 'jobs'`,
  );
  db.exec('BEGIN');
  for (let i = 0; i < count; i += 1) copy.run(`filler-${i}`, `Filler ${i}`);
  db.exec('COMMIT');
  db.prepare("UPDATE nodes SET updated_at = ? WHERE id NOT LIKE 'filler-%'").run(OLD);
}

test('the oldest note of a large vault opens with everything in it, and stays open after an edit', async (t) => {
  const fx = await openRealScreen(t);
  fill(fx, 2300);
  await fx.ws.focusContainer('jobs');
  const isHere = () => {
    assert.equal(fx.ws.getActiveContainerId(), 'jobs');
    assert.deepEqual(
      ['gate', 'seeds'].map((id) => fx.all().some((el) => el.dataset.nodeId === id)),
      [true, true],
    );
    assert.ok(!fx.all().some((el) => el.classList.contains('tk-note-cut')), 'nothing is said to be missing');
  };
  isHere();
  const nodes = fx.ws.getNodes();
  assert.equal(nodes.length, 2306);
  assert.equal(new Set(nodes.map((n) => n.id)).size, 2306);
  const { rev } = fx.repo.getNode('gate');
  await fx.api(`${HERE}/nodes/gate`, { method: 'PATCH', body: { expected_rev: rev, patch: { title: 'New gate' } } });
  await fx.ws.load();
  isHere();
  assert.equal(fx.ws.getNodes()[0].title, 'New gate', 'the newest is still first');
});

test('a small vault is read in one request for each list', async (t) => {
  const fx = await openRealScreen(t);
  const asked = [];
  const { api } = fx.ws.inner();
  fx.ws.inner().api = (url, options) => (asked.push(url), api(url, options));
  await fx.ws.load();
  assert.equal(asked.filter((url) => /\/(?:nodes|placements|edges)\?/.test(url)).length, 3);
});

test('a slow answer does not replace a newer one', async (t) => {
  const fx = await openRealScreen(t);
  const ctx = fx.ws.inner();
  const { api } = ctx;
  let letGo;
  const wait = new Promise((resolve) => (letGo = resolve));
  ctx.api = async (url, options) => {
    const answer = await api(url, options);
    if (url.includes('/nodes?')) await wait;
    return answer;
  };
  const slow = fx.ws.load();
  ctx.api = api;
  const { rev } = fx.repo.getNode('gate');
  await fx.api(`${HERE}/nodes/gate`, { method: 'PATCH', body: { expected_rev: rev, patch: { title: 'New gate' } } });
  await fx.ws.load();
  letGo();
  await slow;
  assert.ok(fx.ws.getNodes().some((n) => n.title === 'New gate'));
});

test('a slow read that fails says nothing over a newer one', async (t) => {
  const fx = await openRealScreen(t);
  const ctx = fx.ws.inner();
  const { api } = ctx;
  const said = [];
  ctx.setStatus = (words) => said.push(words);
  let fail;
  ctx.api = () => new Promise((_, reject) => (fail = reject));
  const slow = fx.ws.load();
  ctx.api = api;
  await fx.ws.load();
  fail(new Error('It broke'));
  await slow;
  assert.deepEqual(said, []);
});

test('a note that is saved while the parts are read is not missed', async (t) => {
  const { api, repo } = await openRealScreen(t);
  const seen = await readByParts(async (part) => {
    const { nodes } = await api(`${HERE}/nodes?${part}`);
    // It would be the newest now, and so in the part that was read already.
    const { rev, id } = repo.getNode('seeds');
    repo.updateNode(id, rev, { title: `Seeds ${rev}` });
    return nodes;
  }, 2);
  assert.deepEqual(
    seen.rows.map((n) => n.id),
    ['allotment', 'diary', 'garden', 'gate', 'jobs', 'seeds'],
  );
  assert.equal(seen.isCut, false);
});

test('the links and the places of notes come in parts too, and a list that never ends is cut', async (t) => {
  const { api, repo } = await openRealScreen(t);
  for (const to of ['jobs', 'gate', 'seeds']) repo.createEdge({ from_id: 'diary', to_id: to, kind: 'related' });
  for (const [name, count] of [
    ['placements', 5],
    ['edges', 3],
  ]) {
    const read = async (part) => (await api(`${HERE}/${name}?${part}`))[name];
    const { rows } = await readByParts(read, 2);
    assert.equal(new Set(rows.map((row) => row.id)).size, count, name);
    assert.deepEqual((await readByParts(read, 1, 2)).isCut, true);
  }
});

test('records are found by a field, also after the list has grown', () => {
  const list = [
    { id: 'a', in: 'x' },
    { id: 'b', in: 'x' },
  ];
  assert.deepEqual(findBy(list, 'in', 'x'), list);
  list.push({ id: 'c', in: 'y' });
  assert.deepEqual(findBy(list, 'in', 'y'), [list[2]]);
  assert.deepEqual([findBy(list, 'id', 'z'), findBy(undefined, 'id', 'a')], [[], []]);
});

test('the depth of an item is that of its nearest place, however many items there are', () => {
  const place = (parent_id, child_id) => ({ parent_id, child_id });
  const placements = [place('r', 'a'), place('a', 'b'), place('b', 'c'), place('c', 'a'), place('r', 'c')];
  for (let i = 0; i < 3000; i += 1) placements.push(place('r', `n${i}`));
  placements.push(place('n2999', 'last'));
  const depthOf = (nodeId) => resolveAltitudeForNode({ nodeId, rootNodeId: 'r', placements }).depth;
  assert.deepEqual(['r', 'a', 'b', 'c', 'last', 'nowhere'].map(depthOf), [0, 1, 2, 1, 2, 0]);
});

test('going to the other vault while the parts are read never mixes the two', async (t) => {
  const fx = await openRealScreen(t);
  fill(fx, 2100);
  const place = fx.db.db.prepare(
    "INSERT INTO placements (id, parent_id, child_id, order_idx) VALUES (?, 'jobs', ?, 9)",
  );
  fx.db.db.transaction(() => {
    for (let i = 0; i < 2100; i += 1) place.run(`many-${i}`, `filler-${i}`);
  })();
  const ctx = fx.ws.inner();
  const { api } = ctx;
  const before = fx.ws.getNodes();
  const asked = [];
  ctx.api = async (url, options) => {
    asked.push(url);
    const answer = await api(url, options);
    if (/\/(?:nodes|placements)\?/.test(url)) fx.zone = 'private';
    return answer;
  };
  await fx.ws.load();
  for (const name of ['nodes', 'placements']) {
    const parts = asked.filter((url) => url.includes(`/${name}?`));
    assert.ok(parts.length > 2, name);
    assert.ok(
      parts.every((url) => url.startsWith(HERE)),
      name,
    );
  }
  assert.equal(fx.ws.getNodes(), before, 'and what came too late is not shown');
});

test('a read that fails after the user has gone to the other vault says nothing', async (t) => {
  const fx = await openRealScreen(t);
  const ctx = fx.ws.inner();
  const said = [];
  ctx.setStatus = (words) => said.push(words);
  const fail = (zone) => async () => {
    fx.zone = zone;
    throw new Error('It broke');
  };
  ctx.api = fail('private');
  await fx.ws.load();
  assert.deepEqual(said, []);
  ctx.api = fail('private');
  await fx.ws.load();
  assert.match(said.join(), /could not be opened/);
});
