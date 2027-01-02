// Requirements: container_layouts, storage_contract
// Side by side, Scatter, Blocks by size, Dashboard, By date and Hill (#3654).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createField } from '../src/core-repo-fields.mjs';
import { CONTAINER_MCP_TOOLS } from '../src/mcp-container-tools-schema.mjs';
import { blocksOf, flowPlaces, hillAt, placesIn, placesOn, readMeasures, scaleOf, stepAt } from '../web/amounts.js';
import { hasLayout } from '../web/layout-registry.js';
import { comparedOf } from '../web/note-compare.js';
import { optionsOf, saveOptions } from '../web/note-options.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const MODES = ['compare', 'scatter', 'blocks', 'dashboard', 'bydate', 'hill'];
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

test('a scale has round marks, with zero, for any numbers', () => {
  assert.deepEqual(scaleOf([12, 87]).marks, [0, 20, 40, 60, 80, 100]);
  assert.deepEqual(scaleOf([-30, 45]).marks, [-40, -20, 0, 20, 40, 60]);
  assert.deepEqual(scaleOf([0.1, 0.35]).marks, [0, 0.1, 0.2, 0.3, 0.4]);
  for (const values of [[], [0], [0, 0], [5e12, 1], [-7]]) {
    const { marks, at } = scaleOf(values);
    assert.ok(marks.length >= 2 && marks.length <= 8, `${values}: ${marks}`);
    for (const value of values) assert.ok(at(value) >= 0 && at(value) <= 100, `${value}`);
  }
});

test('blocks fill the picture, never overlap, and are as big as their amounts', () => {
  for (const [sizes, aspect] of [
    [[6, 6, 4, 3, 2, 2, 1], 2],
    [[1], 0.9],
    [[1e9, 1, 1], 2],
    [Array(60).fill(3), 0.9],
  ]) {
    const blocks = blocksOf(sizes, aspect);
    const all = sizes.reduce((a, b) => a + b);
    assert.equal(blocks.length, sizes.length);
    for (const [i, { x, y, wide, high }] of blocks.entries()) {
      assert.ok(Math.abs((wide * high) / 1e4 - sizes[i] / all) < 1e-6);
      assert.ok(x > -1e-3 && y > -1e-3 && x + wide < 100.001 && y + high < 100.001);
      for (const other of blocks.slice(i + 1)) {
        const over = (a, b, long) => Math.min(a[b] + a[long], other[b] + other[long]) - Math.max(a[b], other[b]);
        assert.ok(over(blocks[i], 'x', 'wide') < 1e-3 || over(blocks[i], 'y', 'high') < 1e-3);
      }
    }
  }
});

test('points that would cover each other share a place', () => {
  assert.deepEqual(placesOn([-5, 3, 20, 120]), [
    { at: 0, nths: [0, 1] },
    { at: 20, nths: [2] },
    { at: 100, nths: [3] },
  ]);
  assert.deepEqual(
    placesIn([
      [10, 10],
      [50, 50],
      [11, 12],
    ]).map(({ nths }) => nths),
    [[0, 2], [1]],
  );
  assert.deepEqual([hillAt(0), hillAt(50), hillAt(100)].map(Math.round), [0, 100, 0]);
  assert.deepEqual([stepAt(-1), stepAt(0.43), stepAt(2)], [0, 45, 100]);
});

test('what is stored is read without anything strange', () => {
  assert.deepEqual(readMeasures(null), {
    across: null,
    up: null,
    size: null,
    hill: null,
    by: null,
    how: null,
    ...{ style: null, source: null, target: null },
    items: null,
  });
  assert.deepEqual(readMeasures({ across: 3, size: 'f', items: [1, 'a', 'b', 'c', 'd', 'e'] }), {
    ...{ across: null, up: null, size: 'f', hill: null, by: null, how: null },
    ...{ style: null, source: null, target: null },
    items: ['a', 'b', 'c', 'd'],
  });
  assert.deepEqual(comparedOf(['z', 'c'], ['a', 'b', 'c']), ['a', 'b', 'c'], 'one that is left is not enough');
  assert.deepEqual(comparedOf(['c', 'a'], ['a', 'b', 'c']), ['a', 'c']);
});

const VALUES = {
  peas: { cost: '40', far: 10, due: '2027-02-03' },
  beans: { cost: '100', far: 80, due: '2027-01-20' },
  corn: { cost: '-5' },
};

/** The garden with jobs, diary, peas, beans, corn. The last three have a cost, how far they are and when they are due. */
async function openIn(t, layout, { hasFields = true, ...given } = {}) {
  const fx = await openRealScreen(t, 'garden', given);
  const fields = {};
  const make = async (key, name, kind) => {
    const settings = kind === 'money' ? { currency: 'AUD' } : {};
    fields[key] = createField(fx.db, { name, kind, settings }, { actorKind: 'human', actorId: 'human' });
  };
  if (hasFields) {
    await make('cost', 'Cost', 'money');
    await make('far', 'Done so far', 'percent');
    await make('due', 'Due', 'date');
  }
  for (const [i, id] of ['peas', 'beans', 'corn'].entries()) {
    const props = hasFields
      ? Object.fromEntries(Object.entries(VALUES[id]).map(([key, value]) => [fields[key].key, value]))
      : {};
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', properties_json: props });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, order_idx: 10 + i });
  }
  const reload = async () => {
    await fx.ws.load();
    await rest();
  };
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
  await reload();
  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const has = (cls) => fx.all(root()).filter((el) => el.classList.contains(cls));
  const idsIn = (el) =>
    fx
      .all(el)
      .filter((one) => one !== el && one.dataset.nodeId)
      .map((one) => one.dataset.nodeId);
  return Object.assign(fx, {
    ...{ root, has, reload, fields },
    ids: (cls) => has(cls).flatMap(idsIn),
    options: () => optionsOf(fx.ws.inner(), 'garden'),
    valueOf: (id, key) => {
      const raw = fx.repo.getNode(id).properties_json;
      return (typeof raw === 'string' ? JSON.parse(raw) : raw)[fields[key].key] ?? null;
    },
    words: (el) =>
      fx
        .all(el)
        .map((one) => one._text)
        .filter(Boolean)
        .join(' '),
    undo: async () => {
      fx.doc.activeElement = null;
      await fx.pressKey('z');
      await rest();
    },
  });
}

test('the six are known to the picker and to an assistant, and lose no item', async (t) => {
  const schema = JSON.stringify(CONTAINER_MCP_TOOLS);
  for (const mode of MODES)
    for (const hasFields of [true, false]) {
      assert.ok(hasLayout(mode) && schema.includes(`"${mode}"`), mode);
      const fx = await openIn(t, mode, { hasFields });
      const shown = [...new Set(fx.ids(`layout-body-${mode}`))].toSorted();
      const all = ['beans', 'corn', 'diary', 'jobs', 'peas'];
      const wanted = mode === 'compare' ? all.filter((id) => id !== 'corn') : all;
      assert.deepEqual(
        shown.filter((id) => all.includes(id)),
        wanted,
        `${mode} ${hasFields}`,
      );
      fx.db.db.prepare('UPDATE placements SET deleted_at = 1').run();
      await fx.reload();
      assert.deepEqual(fx.ids(`layout-body-${mode}`), [], `${mode} without items`);
    }
});

test('blocks go from the largest down, and what has no size stands apart', async (t) => {
  const fx = await openIn(t, 'blocks');
  assert.deepEqual(fx.ids('tk-block'), ['beans', 'peas']);
  assert.deepEqual(
    fx.has('tk-amount-words').map((el) => el._text),
    ['$100, 71%', '$40, 29%'],
  );
  assert.deepEqual(fx.ids('tk-measure-tray'), ['jobs', 'diary', 'corn']);
});

test('a scatter takes the two fields that most items have, and they can change places', async (t) => {
  const fx = await openIn(t, 'scatter');
  assert.deepEqual(
    fx.has('tk-axis').map((el) => el._text),
    ['Done so far', 'Cost'],
  );
  assert.deepEqual(fx.ids('tk-point'), ['peas', 'beans']);
  await fx.press('layout');
  await fx.press(`measure-across-${fx.fields.far.id}`);
  await rest();
  assert.deepEqual(
    fx.has('tk-axis').map((el) => el._text),
    ['Cost', 'Done so far'],
  );
  await fx.undo();
  assert.deepEqual(
    fx.has('tk-axis').map((el) => el._text),
    ['Done so far', 'Cost'],
  );
});

test('without numbers a scatter offers to add them, as one step of Undo', async (t) => {
  const fx = await openIn(t, 'scatter', { hasFields: false });
  await fx.press('measure-add-garden');
  await rest(150);
  const names = () =>
    fx.ws
      .inner()
      .local.fields.map(({ name }) => name)
      .toSorted();
  assert.deepEqual(names(), ['Amount', 'Amount 2']);
  await fx.undo();
  assert.deepEqual(names(), []);
});

test('a dashboard has the totals first, and percents are never added up', async (t) => {
  const fx = await openIn(t, 'dashboard');
  const totals = fx.has('tk-dash-total').map(fx.words);
  assert.deepEqual(totals, ['Items 5', 'Checked 0 of 5', 'Cost $135', 'Average Done so far 45%']);
  assert.equal(fx.ids('tk-dash-items').length, 5);
});

test('an item goes along the hill by a drag or from its menu, and each is one step of Undo', async (t) => {
  const fx = await openIn(t, 'hill');
  assert.deepEqual(fx.ids('tk-hill-stack'), ['peas', 'beans']);
  const land = fx.has('tk-hill-land')[0];
  land.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 });
  const mini = (id) => fx.all(fx.root()).find((el) => el.dataset.nodeId === id);
  await fx.point('pointerdown', mini('corn'), { clientX: 1, clientY: 1 });
  await fx.point('pointermove', land, { clientX: 90, clientY: 40 });
  assert.equal(fx.all().find((el) => el.className === 'tk-drag-say')?._text, 'Set Done so far to 45%');
  await fx.point('pointerup', land, { clientX: 90, clientY: 40 });
  await rest();
  assert.equal(Number(fx.valueOf('corn', 'far')), 45);
  assert.deepEqual(fx.ids('tk-hill-stack'), ['peas', 'corn', 'beans']);
  await fx.undo();
  assert.equal(fx.valueOf('corn', 'far'), null);
  await fx.select('peas');
  await fx.press('item-more');
  await fx.press('item-hill-100');
  await rest();
  assert.equal(Number(fx.valueOf('peas', 'far')), 100);
  await fx.undo();
  assert.equal(Number(fx.valueOf('peas', 'far')), 10);
});

test('the first item on a hill makes the field that it goes by', async (t) => {
  const fx = await openIn(t, 'hill', { hasFields: false });
  await fx.select('peas');
  await fx.press('item-more');
  await fx.press('item-hill-50');
  await rest(150);
  const names = () => fx.ws.inner().local.fields.map(({ name, kind }) => [name, kind]);
  assert.deepEqual(names(), [['Progress', 'percent']]);
  assert.deepEqual(fx.ids('tk-hill-stack'), ['peas']);
  await fx.undo();
  assert.deepEqual(names(), []);
});

test('by date stands under months from the first on, and a drop in another month sets the date', async (t) => {
  const fx = await openIn(t, 'bydate');
  const heads = () => fx.has('tk-g-name').map((el) => el._text);
  assert.deepEqual(heads(), ['January 2027', 'February 2027', 'No Due']);
  const shown = () => fx.ids('layout-body-bydate').filter((id) => ['peas', 'beans', 'corn'].includes(id));
  assert.deepEqual(shown(), ['beans', 'peas', 'corn']);
  assert.equal(fx.has('tk-day-said').length, 2);
  const item = (id) => fx.all(fx.root()).find((el) => el.dataset.nodeId === id);
  const head = fx.has('tk-g-head')[1];
  await fx.point('pointerdown', item('beans'), { clientX: 1, clientY: 1 });
  await fx.point('pointermove', head, { clientX: 40, clientY: 40 });
  assert.equal(fx.all().find((el) => el.className === 'tk-drag-say')?._text, 'Set Due to February 2027');
  await fx.point('pointerup', head, { clientX: 40, clientY: 40 });
  await rest();
  assert.equal(fx.valueOf('beans', 'due'), '2027-02-20');
  assert.deepEqual(shown(), ['peas', 'beans', 'corn']);
  await fx.undo();
  assert.equal(fx.valueOf('beans', 'due'), '2027-01-20');
});

test('side by side marks what differs, changes a value where it stands, and can show other items', async (t) => {
  const fx = await openIn(t, 'compare');
  assert.deepEqual(
    fx.has('tk-cmp-head').map((el) => el.dataset.nodeId),
    ['jobs', 'diary', 'peas', 'beans'],
  );
  assert.match(fx.words(fx.has('tk-read-bar')[0]), /^4 of 5 items are here\./);
  await fx.press('layout');
  assert.equal(fx.byKey('compare-corn').disabled, true, 'four are the most');
  await fx.press('compare-jobs');
  await fx.press('compare-diary');
  await rest();
  await fx.press('compare-corn');
  await rest();
  assert.deepEqual(
    fx.has('tk-cmp-head').map((el) => el.dataset.nodeId),
    ['peas', 'beans', 'corn'],
  );
  const cost = fx.has('is-different').find((el) => el.children[0]._text === 'Cost');
  assert.deepEqual(
    cost.children.slice(1).map((el) => el.dataset.end),
    [undefined, 'highest', 'lowest'],
  );
});

test('an assistant sees all six and can change nothing', async (t) => {
  for (const mode of MODES) {
    const fx = await openIn(t, mode, { assistant: true });
    assert.ok(fx.ids(`layout-body-${mode}`).length > 0, mode);
    assert.equal(fx.byKey('measure-add-garden'), undefined);
    await fx.select('peas');
    if (fx.byKey('item-more')) await fx.press('item-more');
    assert.equal(fx.byKey('item-hill-50'), undefined);
  }
});

test('500 items are all there, with few enough blocks and points to tell apart', async (t) => {
  for (const mode of MODES.filter((one) => one !== 'compare')) {
    const fx = await openIn(t, mode);
    for (let i = 0; i < 500; i += 1) {
      const properties_json = { [fx.fields.cost.key]: String(i + 1), [fx.fields.far.key]: i % 101 };
      fx.repo.createNode({ id: `x${i}`, role: 'element', kind: 'note', title: `x${i}`, topic: 'garden', properties_json }); // prettier-ignore
      fx.repo.createPlacement({ id: `garden>x${i}`, parent_id: 'garden', child_id: `x${i}`, order_idx: 20 + i });
    }
    await fx.reload();
    await fx.reload();
    const shown = new Set(fx.ids(`layout-body-${mode}`));
    const missing = Array.from({ length: 500 }, (_, i) => `x${i}`).filter((id) => !shown.has(id));
    assert.deepEqual(missing, [], mode);
    assert.ok(fx.has('tk-block').length <= 60 && fx.has('tk-point').length <= 200, mode);
  }
});

test('the hill never goes by a percent that only other notes have', async (t) => {
  const fx = await openIn(t, 'hill', { hasFields: false });
  createField(fx.db, { name: 'Discount', kind: 'percent', settings: {} }, { actorKind: 'human', actorId: 'human' });
  await fx.reload();
  await fx.select('peas');
  await fx.press('item-more');
  await fx.press('item-hill-50');
  await rest(150);
  const names = fx.ws.inner().local.fields.map(({ name }) => name);
  assert.deepEqual(names.toSorted(), ['Discount', 'Progress']);
});

test('by date, a sort says the order within each month', async (t) => {
  const fx = await openIn(t, 'bydate');
  for (const [id, day] of [
    ['peas', '2027-01-25'],
    ['beans', '2027-01-20'],
  ])
    // prettier-ignore
    fx.repo.updateNode(id, fx.repo.getNode(id).rev, {
      properties_json: { ...JSON.parse(fx.repo.getNode(id).properties_json), [fx.fields.due.key]: day },
    });
  await fx.reload();
  const shown = () => fx.ids('layout-body-bydate').filter((id) => ['peas', 'beans'].includes(id));
  assert.deepEqual(shown(), ['beans', 'peas']);
  await saveOptions(fx.ws.inner(), 'garden', () => ({ sort: [{ field: fx.fields.cost.id, part: null, down: false }] }));
  await rest();
  assert.deepEqual(shown(), ['peas', 'beans'], '$40 before $100');
});

test('a long list of items to put side by side is found by name, with the chosen ones first', async (t) => {
  const fx = await openIn(t, 'compare');
  for (let i = 0; i < 70; i++) {
    fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `Seed ${i}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: `n${i}`, order_idx: 20 + i });
  }
  await saveOptions(fx.ws.inner(), 'garden', () => ({ measures: { items: ['n68', 'n69'] } }));
  await fx.reload();
  await fx.press('layout');
  assert.ok(fx.byKey('compare-n68') && fx.byKey('compare-n69'));
  assert.equal(fx.byKey('compare-n67'), undefined);
  const input = fx.all().find((el) => el.className === 'tk-nm-input' && el.placeholder === 'Find by name');
  input.value = 'seed 67';
  input.oninput();
  await fx.press('compare-n67');
  await rest();
  assert.deepEqual(fx.options().measures.items, ['n68', 'n69', 'n67']);
});

test('side by side inside another note says how many items are left out', async (t) => {
  const fx = await openIn(t, 'compare');
  for (let i = 0; i < 6; i++) {
    fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'jobs', child_id: `n${i}`, order_idx: 20 + i });
  }
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'flow' });
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'compare' });
  await fx.reload();
  const all = fx.inside('jobs').length;
  assert.equal(fx.words(fx.has('tk-read-bar')[0]), `4 of ${all} items are here.`);
});

test('a chart has a bar for each real amount, by the field that is chosen, and never makes one up', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  const ids = fx.ws
    .inner()
    .local.placements.filter((p) => p.parent_id === 'jobs')
    .map((p) => p.child_id);
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'chart' });
  await fx.ws.load();
  await rest();
  const bars = () =>
    fx
      .all()
      .filter((el) => el.className === 'tk-chart-bar-row')
      .map((el) => [el.dataset.names, el.children[1].children[0].style.width, el.children[2].textContent]);
  assert.deepEqual(bars(), [], 'nothing has a number yet');
  assert.match(fx.words(fx.hostEl), /Items need a number to have a bar/);

  const api = (path, body) => fx.api(`/api/core/research${path}`, { method: 'POST', body });
  const cost = (await api('/fields', { name: 'Cost', kind: 'number' })).field;
  const days = (await api('/fields', { name: 'Days', kind: 'number' })).field;
  const set = (id, values) =>
    api('/fields/values', { changes: [{ node_id: id, expected_rev: fx.repo.getNode(id).rev, set: values }] });
  await set(ids[0], { [cost.id]: 200, [days.id]: 1 });
  await set(ids[1], { [cost.id]: -50 });
  await fx.ws.load();
  await rest();
  assert.deepEqual(
    bars().map(([id, wide]) => [id, wide]),
    [
      [ids[0], '100%'],
      [ids[1], '25%'],
    ],
  );
  assert.match(bars()[1][2], /50/);
  assert.match(fx.words(fx.hostEl), new RegExp(ids.length > 2 ? `${ids.length - 2} items? ha(s|ve) no Cost` : 'Cost'));
  await fx.press('layout');
  await fx.press(`measure-size-${days.id}`);
  await rest();
  assert.deepEqual(bars().map(([id]) => id), [ids[0]]); // prettier-ignore
});

test('the bands of a flow fill their ends, and names have room between them', () => {
  const bands = [
    { from: 0, to: 0, size: 60 },
    { from: 0, to: 1, size: 1 },
    { from: 1, to: 1, size: 39 },
  ];
  const { left, right, bands: drawn, rows } = flowPlaces(bands);
  for (const [side, key] of [
    [left, 'from'],
    [right, 'to'],
  ]) {
    for (const [i, { at, high }] of side.entries()) {
      const own = drawn.filter((_, nth) => bands[nth][key] === i).reduce((sum, band) => sum + band.high, 0);
      assert.ok(Math.abs(own - high) < 1e-9, 'an end is as high as its bands');
      assert.ok(at >= 0 && at + high <= 100.001);
      if (i > 0) assert.ok(at - side[i - 1].at - side[i - 1].high >= 100 / rows - 1e-9);
    }
  }
  assert.ok(Math.abs(drawn[0].high / drawn[1].high - 60) < 1e-6, 'bands are as wide as their amounts');
});

test('a chart shown as a flow adds up the amounts that go from one group to another, and leaves out none in silence', async (t) => {
  const fx = await openIn(t, 'chart');
  const human = { actorKind: 'human', actorId: 'human' };
  const pay = createField(fx.db, { name: 'Paid from', kind: 'text', settings: {} }, human);
  const use = createField(fx.db, { name: 'Used for', kind: 'text', settings: {} }, human);
  const put = (id, values) => {
    const node = fx.repo.getNode(id);
    const had = typeof node.properties_json === 'string' ? JSON.parse(node.properties_json) : node.properties_json;
    fx.repo.updateNode(id, node.rev, { properties_json: { ...had, ...values } });
  };
  put('peas', { [pay.key]: 'Savings', [use.key]: 'Food' });
  put('beans', { [pay.key]: 'Savings', [use.key]: 'Seeds' });
  await fx.reload();
  await fx.press('layout');
  await fx.press('chart-flow');
  await rest();
  await fx.press('layout');
  await fx.press(`flow-source-${pay.id}`);
  await rest();
  await fx.press('layout');
  await fx.press(`flow-target-${use.id}`);
  await rest();
  const bars = fx.has('tk-chart-bar-row').map((el) => [el.children[0].textContent, el.children[2].textContent]);
  assert.deepEqual(
    bars.map(([name]) => name),
    ['Savings to Seeds', 'Savings to Food'],
  );
  assert.match(bars[0][1], /100/);
  assert.match(fx.words(fx.has('tk-flow-map')[0]), /Savings.*140.*100%.*Seeds.*71%.*Food.*29%/);
  assert.match(fx.words(fx.hostEl), /no amount above zero/, 'the one below zero is counted');
  assert.equal(fx.options().measures.size, null, 'only what was chosen is kept');
});

test('a chart shown as a line has a point for each month, also an empty one, and can add up or count', async (t) => {
  const fx = await openIn(t, 'chart');
  const choose = async (key) => {
    await fx.press('layout');
    await fx.press(key);
    await rest();
  };
  const bars = () => fx.has('tk-chart-bar-row').map((el) => [el.children[0].textContent, el.children[2].textContent]);
  const put = (id, values) => {
    const node = fx.repo.getNode(id);
    const had = typeof node.properties_json === 'string' ? JSON.parse(node.properties_json) : node.properties_json;
    fx.repo.updateNode(id, node.rev, { properties_json: { ...had, ...values } });
  };
  put('peas', { [fx.fields.due.key]: '2027-03-03' });
  await fx.reload();
  await choose('chart-line');
  assert.deepEqual(
    bars().map(([name]) => name),
    ['January 2027', 'February 2027', 'March 2027'],
  );
  assert.deepEqual(
    bars().map(([, text]) => Number(text.replace(/[^\d.]/g, ''))),
    [100, 0, 40],
  );
  assert.equal(fx.has('tk-line-dot').length, 3);
  assert.match(fx.words(fx.hostEl), /no Due, and/, 'those without a date are counted');
  await choose('line-sofar');
  assert.deepEqual(
    bars().map(([, text]) => Number(text.replace(/[^\d.]/g, ''))),
    [100, 100, 140],
  );
  await choose('line-items');
  assert.deepEqual(
    bars().map(([, text]) => text),
    ['1', '1', '2'],
  );
  await choose('chart-bars');
  assert.equal(fx.has('tk-line-dot').length, 0);
  assert.equal(bars().length, 3, 'the bars go by an amount again');
});
