// One research area choice for every research screen, and counts that match the screen (#3336).
import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateFocusFilter } from '../web/focus-filter.js';
import {
  ALL_AREAS,
  buildAreaOptions,
  inScope,
  pruneToFilter,
  saveAreaFor,
  sourcesInScope,
} from '../web/research-scope.js';
import { buildScopedMaps, pickRootNodeId, syncRootForTopicAndFocus } from '../web/stage2-slash-actions.js';
import { buildMaps } from '../web/stage2-scope.js';

const area = (id, title) => ({
  id: `vs-topics-${id}`,
  role: 'container',
  kind: 'topics',
  topic: id,
  title,
  default_layout: 'spatial',
  properties_json: { _legacy_collection: 'topics', _legacy_id: id },
});
const note = (id, topic) => ({
  id,
  role: 'element',
  kind: 'items',
  topic,
  title: id,
  properties_json: { _legacy_collection: 'items' },
});
const page = (id, topic) => ({ id, role: 'container', kind: 'pages', topic, title: id });
const internal = (id, col) => ({
  id,
  role: 'element',
  kind: col,
  topic: 'garden',
  title: id,
  properties_json: { _legacy_collection: col },
});
const place = (parent_id, child_id, order_idx = 0) => ({
  id: `${parent_id}-${child_id}`,
  parent_id,
  child_id,
  order_idx,
});

function makeLocal(scope) {
  const nodes = [
    area('garden', 'Garden plan'),
    area('cycling', 'Cycling holiday'),
    note('g1', 'garden'),
    note('g2', 'garden'),
    note('c1', 'cycling'),
    note('c2', 'cycling'),
    page('g-page', 'garden'),
    internal('log-1', 'journal'),
    internal('spend-1', 'spend_ongoing'),
    internal('watch-1', 'recipes'),
  ];
  const local = { nodes, placements: [place('g-page', 'g1'), place('g-page', 'c1', 1)] };
  syncRootForTopicAndFocus(local, scope);
  return local;
}

function show(local, filter, activeId = local.activeContainerId) {
  const raw = buildMaps(local);
  const maps = buildScopedMaps(local, raw.nodesById, raw.placementsByParent);
  const evaluation = evaluateFocusFilter({ nodes: local.nodes, placements: local.placements, filter });
  const out = pruneToFilter({ activeId, ...maps, evaluation, countable: (n) => n.kind !== 'topics' });
  const drawn = new Set();
  const seen = new Set();
  const walk = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const p of out.placementsByParent.get(id) || []) {
      if (maps.nodesById.get(p.child_id).kind !== 'topics') drawn.add(p.child_id);
      walk(p.child_id);
    }
  };
  walk(activeId);
  return { ...out, drawn: [...drawn].sort() };
}

test('the area picker offers All research first, and General for the starter area', () => {
  const topics = [
    { id: 'workspace-main', name: 'Main Studio' },
    { id: 'garden', name: 'Garden plan' },
  ];
  assert.deepEqual(buildAreaOptions(topics), [
    [ALL_AREAS, 'All research'],
    ['workspace-main', 'General'],
    ['garden', 'Garden plan'],
  ]);
  assert.equal(saveAreaFor('garden', topics), 'garden');
  assert.equal(saveAreaFor(ALL_AREAS, topics), 'workspace-main', 'new records always get a real area');
  assert.equal(inScope({ topic: 'cycling' }, 'garden'), false);
  assert.equal(inScope({ topic: 'cycling' }, ALL_AREAS), true);
  assert.equal(inScope({}, 'garden'), true);
});

test('an area shows only its own items, and the count is what is drawn', () => {
  const local = makeLocal('garden');
  assert.equal(local.rootNodeId, 'vs-topics-garden');
  const out = show(local, { topic: 'garden' });
  assert.deepEqual(out.drawn, ['g-page', 'g1', 'g2']);
  assert.equal(out.visibleCount, 3);
  assert.equal(out.totalCount, 4, 'the page also holds one item from another area');
});

test('an opened page leaves out other areas while an area is chosen, and shows them for All research', () => {
  assert.deepEqual(show(makeLocal('garden'), { topic: 'garden' }, 'g-page').drawn, ['g1']);
  assert.deepEqual(show(makeLocal(ALL_AREAS), null, 'g-page').drawn, ['c1', 'g1']);
});

test('All research lists every area, and never counts internal records', () => {
  const local = makeLocal(ALL_AREAS);
  assert.equal(pickRootNodeId(local.nodes, ALL_AREAS), ALL_AREAS);
  const out = show(local, null);
  assert.deepEqual(out.drawn, ['c1', 'c2', 'g-page', 'g1', 'g2']);
  assert.equal(out.visibleCount, 5);
  assert.equal(out.totalCount, 5);
});

test('changing area moves to that area, and opening a page keeps the way back to it', () => {
  const local = makeLocal('garden');
  local.pendingFocusContainerId = 'g-page';
  syncRootForTopicAndFocus(local, 'garden');
  assert.equal(local.activeContainerId, 'g-page');
  assert.equal(local.rootNodeId, 'vs-topics-garden');
  syncRootForTopicAndFocus(local, 'cycling');
  assert.equal(local.activeContainerId, 'vs-topics-cycling');
  assert.deepEqual(show(local, { topic: 'cycling' }).drawn, ['c1', 'c2']);
});

test('a filter that hides everything counts zero, and a loop of containers ends', () => {
  const local = makeLocal('garden');
  assert.equal(show(local, { topic: 'garden', tags: ['none'] }).visibleCount, 0);
  local.nodes.push(page('p2', 'garden'));
  local.placements.push(place('g-page', 'p2', 2), place('p2', 'g-page'));
  assert.equal(show(local, { topic: 'garden' }, 'g-page').visibleCount, 2);
});

test('References keep a source from another area when the chosen area cites it', () => {
  const sources = [
    { id: 's1', topic: 'garden' },
    { id: 's2', topic: 'cycling' },
    { id: 's3', topic: 'cycling' },
  ];
  const relations = [{ id: 'r', from: 'items/g1', to: 'sources/s2' }];
  const ids = (scope) => sourcesInScope({ sources, relations, records: [{ id: 'g1' }], scope }).map((s) => s.id);
  assert.deepEqual(ids('garden'), ['s1', 's2']);
  assert.deepEqual(ids(ALL_AREAS), ['s1', 's2', 's3']);
});
