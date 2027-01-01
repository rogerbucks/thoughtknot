// One research area choice for every research screen, and counts that match the screen (#3336).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { useRegion } from '../web/region.js';
import { evaluateFocusFilter } from '../web/focus-filter.js';
import {
  ALL_AREAS,
  buildAreaOptions,
  inScope,
  pageToShow,
  pruneToFilter,
  saveAreaFor,
  sourcesInScope,
} from '../web/research-scope.js';
import { bindDropAndPasteCapture } from '../web/uxin-capture-and-tabs.js';
import { renderFocusSection } from '../web/stage2-workspace-actions.js';
import {
  buildScopedMaps,
  createSlashHandlers,
  pickRootNodeId,
  syncRootForTopicAndFocus,
} from '../web/stage2-slash-actions.js';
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
  const out = pruneToFilter({ activeId, ...maps, evaluation, countable: (n) => !n._virtual && n.kind !== 'topics' });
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

test('the area picker offers All research first, and General for the starter area', (t) => {
  t.after(() => useRegion({}));
  const topics = [
    { id: 'workspace-main', name: 'Main Studio' },
    { id: 'garden', name: 'Garden plan' },
  ];
  assert.deepEqual(buildAreaOptions(topics), [
    [ALL_AREAS, 'All research'],
    ['workspace-main', 'General'],
    ['garden', 'Garden plan'],
  ]);
  // Its name is stored in English, and shown in the user's language.
  assert.deepEqual(buildAreaOptions([{ id: 'workspace-main', name: 'General' }])[1], ['workspace-main', 'General']);
  useRegion({ language: 'en-XA' });
  assert.match(buildAreaOptions([{ id: 'workspace-main', name: 'General' }])[1][1], /^\[Géñérál/);
  assert.equal(buildAreaOptions([{ id: 'workspace-main', name: 'My home' }])[1][1], 'My home');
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

test('All research lists every area with its other records, and never counts what the app keeps for itself', () => {
  const local = makeLocal(ALL_AREAS);
  assert.equal(pickRootNodeId(local.nodes, ALL_AREAS), ALL_AREAS);
  const out = show(local, null);
  // A bill is listed (#3931). A watcher is a setting, and the two rows that hold the bill are not counted.
  assert.deepEqual(
    out.drawn.filter((id) => !id.startsWith('*others:')),
    ['c1', 'c2', 'g-page', 'g1', 'g2', 'spend-1'],
  );
  assert.equal(out.visibleCount, 6);
  assert.equal(out.totalCount, 6);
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

function paste(defaultTopic, filter) {
  const on = {};
  let plan = null;
  bindDropAndPasteCapture({
    containerEl: { addEventListener: (type, fn) => (on[type] = fn) },
    containerId: 'c-page',
    defaultTopic,
    getFocusFilter: () => filter,
    onCapture: (p) => (plan = p),
  });
  on.paste({
    clipboardData: { getData: (type) => (type === 'text/plain' ? 'Pasted text' : ''), files: [], items: [] },
    preventDefault() {},
    stopPropagation() {},
  });
  return plan[0].nodePayload.topic;
}

test('a pasted note is saved in the area of the container it lands in, or in General', () => {
  assert.equal(paste('cycling', null), 'cycling');
  assert.equal(paste(undefined, null), 'workspace-main');
});

test('a note saved earlier with no area is never hidden by an area', () => {
  const local = makeLocal('garden');
  local.nodes.push(note('old', 'default'));
  local.placements.push(place('g-page', 'old', 3));
  assert.ok(show(local, { topic: 'garden' }, 'g-page').drawn.includes('old'));
  assert.equal(inScope({ topic: 'default' }, 'garden'), true);
});

test('Clear keeps the research area, and the picker lists only areas that have a record', async () => {
  const { ctx, areaChanges, ribbon } = makeFocusContext('garden');
  ctx.local.focusFilter = { topic: 'garden', tags: ['cost'], hops: 1 };
  renderFocusSection(ctx);
  assert.deepEqual(
    find(ribbon(), (e) => e.attrs['aria-label'] === 'Topic').children.map((o) => o.textContent),
    ['All research', 'Cycling holiday', 'Garden plan'],
  );
  find(ribbon(), (e) => e.textContent === 'Clear').onclick();
  assert.deepEqual(areaChanges, []);
  assert.deepEqual(ctx.local.focusFilter, { topic: 'garden', context_id: null, kind: null, tags: [], hops: 0 });
});

test('the area picker in a container changes the area for the whole app', () => {
  const { ctx, areaChanges, ribbon } = makeFocusContext('garden');
  ctx.local.focusFilter = { topic: 'garden' };
  renderFocusSection(ctx);
  const picker = find(ribbon(), (e) => e.attrs['aria-label'] === 'Topic');
  picker.value = 'cycling';
  picker.onchange();
  picker.value = '';
  picker.onchange();
  assert.deepEqual(areaChanges, ['cycling', ALL_AREAS]);
});

async function insertUnderAll(local) {
  const placed = [];
  const handlers = createSlashHandlers({
    local,
    coreBase: () => '/core',
    setStatus() {},
    loadStage: async () => {},
    api: async (url, { body }) => {
      if (url.endsWith('/nodes')) {
        local.nodes.push({ id: 'new', properties_json: {}, ...body });
        return { node: { id: 'new' } };
      }
      placed.push(body);
      local.placements.push({ id: 'p-new', ...body });
      return {};
    },
  });
  await handlers.create_element({ kind: 'text' });
  return placed;
}

test('something inserted under All research goes in General and stays on the screen', async () => {
  const local = makeLocal(ALL_AREAS);
  local.nodes.push(area('workspace-main', 'Main Studio'));
  const placed = await insertUnderAll(local);
  assert.equal(placed[0].parent_id, 'vs-topics-workspace-main');
  assert.ok(show(local, {}, ALL_AREAS).drawn.includes('new'));
  assert.ok(show(local, { topic: 'workspace-main' }, 'vs-topics-workspace-main').drawn.includes('new'));
});

test('something inserted under All research still shows when General has no record yet', async () => {
  const local = makeLocal(ALL_AREAS);
  assert.deepEqual(await insertUnderAll(local), []);
  assert.ok(show(local, {}, ALL_AREAS).drawn.includes('new'));
});

function find(el, match) {
  if (match(el)) return el;
  for (const c of el.children) {
    const hit = find(c, match);
    if (hit) return hit;
  }
  return null;
}

function makeFocusContext(scope) {
  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(),
      className: '',
      textContent: '',
      children: [],
      attrs: {},
      dataset: {},
      style: {},
      classList: { toggle() {}, add() {}, remove() {} },
      setAttribute: (k, v) => (el.attrs[k] = v),
      appendChild: (c) => (el.children.push(c), c),
      append: (...cs) => el.children.push(...cs),
      prepend: (...cs) => el.children.unshift(...cs),
      addEventListener() {},
      querySelector: () => null,
    };
    return el;
  };
  const doc = { createElement: makeEl };
  const local = {
    ...makeLocal(scope),
    edges: [],
    tags: [],
    peekingAll: false,
    noteOptions: [],
    triedOptions: new Map(),
    newItems: new Set(),
    foldedGroups: new Set(),
    itemsIn: new Map(),
  };
  local.nodes.push(note('stray', 'no-record'));
  const areaChanges = [];
  const focusHost = makeEl('div');
  const ctx = {
    doc,
    coreBase: () => '/api/core/research',
    ui: { filterHost: focusHost, searchHost: makeEl('div'), groupingsHost: makeEl('div') },
    local,
    getTopic: () => scope,
    onAreaChange: (s) => areaChanges.push(s),
    renderStage() {},
  };
  return { ctx, areaChanges, ribbon: () => focusHost };
}

test('The Publisher page follows the chosen topic (#3884)', () => {
  const pages = [
    { id: 'shared', topic: 'default' },
    { id: 'garden-page', topic: 'garden' },
  ];
  assert.equal(pageToShow(pages, 'garden')?.id, 'garden-page');
  assert.equal(pageToShow(pages, 'kitchen'), null, 'a topic with no page of its own shows what is in it');
  assert.equal(pageToShow(pages, 'kitchen', 'garden-page'), null, 'a page of another topic does not stay');
  assert.equal(pageToShow(pages, 'kitchen', 'shared')?.id, 'shared', 'a shared page can still be picked');
  assert.equal(pageToShow(pages, ALL_AREAS)?.id, 'shared');
  assert.equal(pageToShow(pages, 'garden', '__live__'), null);
});

test('The Publisher page is drawn again when its records change, and it scrolls (#3884)', () => {
  const read = (name) => readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
  const renderAll = read('app.js').split('function renderAll() {')[1].split('\n}')[0];
  assert.match(renderAll, /state\.surface === 'publisher'\) drawPublisherPage\(\)/);
  const rule = read('styles.css').match(/\n\.publisher-wrap \{([^}]*)\}/)[1];
  assert.match(rule, /overflow: auto/);
  assert.match(rule, /min-height: 0/);
});
