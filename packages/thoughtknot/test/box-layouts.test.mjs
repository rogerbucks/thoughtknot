// Requirements: container_layouts, storage_contract
// Steps, Named boxes, Matrix and Pyramid (#3637).
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTAINER_MCP_TOOLS } from '../src/mcp-container-tools-schema.mjs';
import { suggest } from '../web/layout-picker.js';
import { hasLayout } from '../web/layout-registry.js';
import { MOST_BOXES, matrixOf, readBoxes, readMatrix } from '../web/note-box-sets.js';
import { whyNotSides } from '../web/note-boxes.js';
import { optionsOf } from '../web/note-options.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const MODES = ['steps', 'boxes', 'matrix', 'pyramid'];
const CORE = '/api/core/research';
const LEVELS = ['Low', 'Medium', 'High'].map((name) => ({ name }));
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** The garden with three small items as well: jobs, diary, peas, beans, corn. */
async function openIn(t, layout, given) {
  const fx = await openRealScreen(t, 'garden', given);
  for (const [i, id] of ['peas', 'beans', 'corn'].entries()) {
    const content_json = { note: `About ${id}` };
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', content_json });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, order_idx: 10 + i });
  }
  const reload = async () => {
    await fx.ws.load();
    await rest();
  };
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: layout });
  await reload();
  const root = () => fx.all().find((el) => el.classList.contains('is-root'));
  const body = () => root().children.find((el) => el.classList.contains(`layout-body-${layout}`));
  const idOf = (slot) => slot.children.find((el) => el.dataset.nodeId)?.dataset.nodeId;
  const slotsIn = (el) => el.children.filter((one) => one.classList.contains('tk-slot'));
  const lanes = () => body().children.filter((el) => el.classList.contains('tk-lane'));
  const lane = (key) => lanes().find((el) => el.dataset.lane === key);
  return Object.assign(fx, {
    ...{ root, body, reload, lanes, lane },
    slots: () => slotsIn(body()),
    shown: () => slotsIn(body()).map(idOf),
    /** What is in which box, without the empty ones. */
    inBoxes: () =>
      Object.fromEntries(
        lanes()
          .map((el) => [el.dataset.lane, slotsIn(el).map(idOf)])
          .filter(([, ids]) => ids.length > 0),
      ),
    options: () => optionsOf(fx.ws.inner(), 'garden'),
    fields: () => fx.ws.inner().local.fields,
    field: (name, choices = LEVELS) =>
      fx
        .api(`${CORE}/fields`, { method: 'POST', body: { name, kind: 'choice', choices } })
        .then(({ field: made }) => made),
    drag: async (id, key) => {
      const item = fx.all(body()).find((el) => el.dataset.nodeId === id);
      await fx.point('pointerdown', item);
      await fx.point('pointermove', lane(key), { clientX: 40, clientY: 40 });
      const label = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
      await fx.point('pointerup', lane(key), { clientX: 40, clientY: 40 });
      await rest();
      return label;
    },
    menu: async (id, key) => {
      await fx.select(id);
      await fx.press('item-more');
      await fx.press(key);
      await rest();
    },
    pick: async (key) => {
      await fx.press('layout');
      await fx.press(key);
      await rest();
    },
    undo: async () => {
      // The row that was pressed has the focus, and not the box to search in.
      fx.doc.activeElement = null;
      await fx.pressKey('z');
      await rest();
    },
  });
}

test('the four are known to the picker and to an assistant, and risks suggest a matrix', () => {
  const schema = JSON.stringify(CONTAINER_MCP_TOOLS);
  for (const mode of MODES) {
    assert.ok(hasLayout(mode), mode);
    assert.ok(schema.includes(`"${mode}"`), `${mode} in the tools`);
  }
  const node = (id) => ({ id, role: 'element', kind: 'note', content_json: { note: id }, properties_json: { l: 'a', i: 'a' } }); // prettier-ignore
  const field = (key, name) => ({ id: key, key, name, kind: 'choice', choices: [{ id: 'a', name: 'Low' }, { id: 'b', name: 'High' }], settings: {} }); // prettier-ignore
  const ids = (fields) => {
    const local = { fields, edges: [], blankFields: new Map(), openFields: new Set() };
    return suggest({ coreBase: () => '', local }, [node('x'), node('y')]).map(([id]) => id);
  };
  assert.ok(ids([field('l', 'Likelihood'), field('i', 'Impact')]).includes('matrix'));
  assert.ok(!ids([field('l', 'Likelihood')]).includes('matrix'));
});

test('every one shows the items in the order of the note, with none, one or 500 of them', async (t) => {
  for (const mode of MODES) {
    const fx = await openIn(t, mode);
    const isBoxed = ['boxes', 'matrix'].includes(mode);
    const shown = () => (isBoxed ? (fx.inBoxes()[''] ?? []) : fx.shown());
    assert.deepEqual(shown(), ['jobs', 'diary', 'peas', 'beans', 'corn'], mode);
    for (let i = 0; i < 495; i++) {
      fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
      fx.repo.createPlacement({ parent_id: 'garden', child_id: `n${i}`, order_idx: 20 + i });
    }
    await fx.reload();
    assert.equal(shown().length, 500, mode);
    const drop = (sql) => fx.db.db.prepare(sql).run();
    drop("UPDATE placements SET deleted_at = '2027-01-01' WHERE parent_id = 'garden' AND child_id <> 'peas'");
    await fx.reload();
    assert.deepEqual(shown(), ['peas'], mode);
    drop("UPDATE placements SET deleted_at = '2027-01-01' WHERE parent_id = 'garden'");
    await fx.reload();
    assert.ok(fx.root(), mode);
  }
});

test('steps are numbered in their order, and the numbers go along when one moves', async (t) => {
  const fx = await openIn(t, 'steps');
  const numbers = () =>
    fx
      .all(fx.body())
      .filter((el) => el.classList.contains('tk-step-no'))
      .map((el) => el._text);
  assert.deepEqual(numbers(), ['1', '2', '3', '4', '5']);
  await fx.menu('corn', 'item-order-first');
  assert.deepEqual(fx.shown(), ['corn', 'jobs', 'diary', 'peas', 'beans']);
  assert.deepEqual(numbers(), ['1', '2', '3', '4', '5']);
  await fx.undo();
  assert.deepEqual(fx.shown(), ['jobs', 'diary', 'peas', 'beans', 'corn']);
});

test('a pyramid can go the other way, and Undo turns it back', async (t) => {
  const fx = await openIn(t, 'pyramid');
  assert.equal(fx.options().isFunnel, false);
  await fx.pick('shape-funnel');
  assert.equal(fx.options().isFunnel, true);
  assert.deepEqual(fx.shown(), ['jobs', 'diary', 'peas', 'beans', 'corn'], 'the order stays');
  await fx.undo();
  assert.equal(fx.options().isFunnel, false);
});

test('a drag puts an item in a box and out of it, each with one Undo, and nothing changes on the item', async (t) => {
  const fx = await openIn(t, 'boxes');
  assert.deepEqual(
    fx.lanes().map((el) => el.dataset.lane),
    ['strengths', 'weaknesses', 'opportunities', 'threats', ''],
  );
  const before = fx.repo.getNode('peas').rev;
  assert.equal(await fx.drag('peas', 'strengths'), 'Put in Strengths');
  assert.deepEqual(fx.inBoxes(), { strengths: ['peas'], '': ['jobs', 'diary', 'beans', 'corn'] });
  assert.equal(fx.repo.getNode('peas').rev, before);
  assert.equal(await fx.drag('peas', ''), 'Take out of its box');
  assert.equal(fx.inBoxes().strengths, undefined);
  await fx.undo();
  assert.deepEqual(fx.inBoxes().strengths, ['peas']);
  await fx.undo();
  assert.equal(fx.inBoxes().strengths, undefined);
});

test('the menu of an item does the same as a drag, and the box it is in is marked', async (t) => {
  const fx = await openIn(t, 'boxes');
  await fx.menu('beans', 'item-box-threats');
  assert.deepEqual(fx.inBoxes().threats, ['beans']);
  assert.equal(fx.isOpen('item'), true, 'the menu stays open');
  assert.ok(fx.byKey('item-box-threats').classList.contains('is-on'));
  const toast = fx.said();
  await fx.press('item-box-threats');
  assert.equal(fx.said(), toast, 'pressing it again does nothing');
  await fx.press('item-box-none');
  await rest();
  assert.equal(fx.inBoxes().threats, undefined);
});

test('each set of boxes keeps its own places, and own boxes start as the ones that show', async (t) => {
  const fx = await openIn(t, 'boxes');
  await fx.drag('peas', 'strengths');
  await fx.pick('boxes-pros');
  assert.deepEqual(Object.keys(fx.inBoxes()), ['']);
  await fx.drag('peas', 'against');
  await fx.pick('boxes-swot');
  assert.deepEqual(fx.inBoxes().strengths, ['peas']);
  await fx.pick('boxes-own');
  assert.deepEqual(fx.inBoxes().strengths, ['peas']);
  assert.deepEqual(
    fx.options().boxes.own.map(({ name }) => name),
    ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'],
  );
});

test('own boxes are named, added and deleted, and what was in a deleted one is not lost', async (t) => {
  const fx = await openIn(t, 'boxes');
  await fx.pick('boxes-own');
  await fx.drag('corn', 'threats');
  await fx.pick('boxes-add');
  const names = () => fx.options().boxes.own.map(({ name }) => name);
  assert.equal(names().at(-1), 'New box');
  const { id } = fx.options().boxes.own.at(-1);
  const rename = async (value) => {
    const box = fx.byKey(`box-name-${id}`);
    box.value = value;
    box.onchange();
    await rest();
  };
  await rename('Surprises');
  assert.equal(names().at(-1), 'Surprises');
  await rename('  ');
  assert.equal(names().at(-1), 'Surprises', 'a box always has a name');
  await fx.press('box-off-threats');
  await rest();
  assert.deepEqual(names(), ['Strengths', 'Weaknesses', 'Opportunities', 'Surprises']);
  assert.ok(fx.inBoxes()[''].includes('corn'));
  await fx.undo();
  assert.deepEqual(fx.inBoxes().threats, ['corn'], 'Undo brings the box back with what was in it');
});

test('an item that is taken off the note and put back is in its box again', async (t) => {
  const fx = await openIn(t, 'boxes');
  await fx.drag('corn', 'threats');
  const run = (sql) => fx.db.db.prepare(sql).run();
  run("UPDATE placements SET deleted_at = '2027-01-01' WHERE id = 'garden>corn'");
  await fx.reload();
  assert.equal(fx.inBoxes().threats, undefined);
  run("UPDATE placements SET deleted_at = NULL WHERE id = 'garden>corn'");
  await fx.reload();
  assert.deepEqual(fx.inBoxes().threats, ['corn']);
});

test('the first item in a matrix makes its two fields, and one Undo takes it out', async (t) => {
  const fx = await openIn(t, 'matrix');
  assert.equal(fx.lanes().length, 10, 'nine cells, and what is not placed');
  assert.equal(await fx.drag('peas', '2|1'), 'Likelihood: High, Impact: Medium');
  assert.deepEqual(fx.inBoxes()['2|1'], ['peas']);
  assert.deepEqual(
    fx
      .fields()
      .map(({ name, kind, choices }) => [name, kind, choices.map((one) => one.name).join()])
      .sort(),
    [
      ['Impact', 'choice', 'Low,Medium,High'],
      ['Likelihood', 'choice', 'Low,Medium,High'],
    ],
  );
  assert.match(fx.lane('2|1').getAttribute('aria-label'), /^High\. Impact: Medium, Likelihood: High$/);
  await fx.undo();
  assert.equal(fx.inBoxes()['2|1'], undefined);
  await fx.menu('beans', 'item-side0-0');
  assert.equal(fx.inBoxes()['0|0'], undefined, 'one side is not enough for a cell');
  await fx.press('item-side1-0');
  await rest();
  assert.deepEqual(fx.inBoxes()['0|0'], ['beans']);
  assert.equal(fx.fields().length, 2, 'the fields are made once');
  assert.equal(await fx.drag('beans', ''), 'Clear Likelihood and Impact');
  assert.ok(fx.inBoxes()[''].includes('beans'));
});

test('a side of a matrix stays the same field when it gets another name', async (t) => {
  const fx = await openIn(t, 'matrix');
  await fx.drag('peas', '2|1');
  const { id, rev } = fx.fields().find(({ name }) => name === 'Impact');
  await fx.api(`${CORE}/fields/${id}`, { method: 'PATCH', body: { expected_rev: rev, patch: { name: 'Harm' } } });
  await fx.reload();
  assert.deepEqual(fx.inBoxes()['2|1'], ['peas']);
  await fx.menu('beans', 'item-side1-0');
  assert.equal(fx.fields().length, 2, 'and no other one is made');
});

test('a matrix of the user goes by two of their fields, and they can change places', async (t) => {
  const fx = await openIn(t, 'matrix');
  const cost = await fx.field('Cost', [{ name: 'Cheap' }, { name: 'Dear' }]);
  const size = await fx.field('Size');
  await fx.reload();
  await fx.pick('matrix-fields');
  assert.equal(fx.lanes().length, 7, 'two by three, and what is not placed');
  assert.equal(await fx.drag('corn', '1|2'), 'Cost: Dear, Size: High');
  await fx.pick(`matrix-x-${size.id}`);
  assert.deepEqual(fx.options().matrix, { kind: 'fields', x: size.id, y: cost.id });
  assert.deepEqual(fx.inBoxes()['2|1'], ['corn']);
});

test('a field with that name that can not be a side is not taken over', async (t) => {
  const fx = await openIn(t, 'matrix');
  await fx.api(`${CORE}/fields`, { method: 'POST', body: { name: 'Impact', kind: 'text', choices: [], settings: {} } });
  await fx.reload();
  assert.match(await fx.drag('peas', '1|1'), /"Impact" is used for something else here/);
  assert.equal(fx.fields().length, 1);
  assert.deepEqual(Object.keys(fx.inBoxes()), ['']);
});

test('which matrix a note has goes by its fields until one is chosen, and odd options do no harm', () => {
  const choice = (name) => ({ id: name, name, kind: 'choice', choices: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }); // prettier-ignore
  const kindFor = (raw, ...names) => matrixOf({ matrix: readMatrix(raw) }, names.map(choice)).kind;
  assert.equal(kindFor(null), 'risk');
  assert.equal(kindFor(null, 'Effort', 'Value'), 'priority');
  assert.equal(kindFor(null, 'One', 'Two'), 'fields');
  assert.equal(kindFor({ kind: 'risk' }, 'Effort', 'Value'), 'risk');
  assert.equal(kindFor({ kind: 'fields' }, 'One'), 'risk', 'one field is not enough');
  const { x, y } = matrixOf({ matrix: readMatrix({ kind: 'fields', x: 'Two', y: 'Two' }) }, ['One', 'Two'].map(choice));
  assert.deepEqual([x.name, y.name], ['Two', 'One']);
  assert.deepEqual(readBoxes('x'), { set: 'swot', own: [], causes: null, in: {} });
  const odd = readBoxes({
    set: 'no',
    own: [{ id: 1 }, null, { id: 'a', name: 'A' }],
    in: { swot: { a: 3, b: 'for' } },
  });
  assert.deepEqual(odd, { set: 'swot', own: [{ id: 'a', name: 'A' }], causes: null, in: { swot: { b: 'for' } } });
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, name: 'x' }));
  assert.equal(readBoxes({ own: many }).own.length, MOST_BOXES);
});

test('what an area only lists can go in a box too', async (t) => {
  const fx = await openIn(t, 'boxes', { area: true });
  const properties_json = { _legacy_collection: 'items', topic_id: 'garden', topicId: 'garden' };
  fx.repo.createNode({ id: 'loose', role: 'element', kind: 'note', title: 'loose', topic: 'garden', properties_json });
  await fx.reload();
  await fx.drag('loose', 'opportunities');
  assert.deepEqual(fx.inBoxes().opportunities, ['loose']);
});

test('an assistant sees the boxes, and can not press anything in them', async (t) => {
  const fx = await openIn(t, 'boxes', { assistant: true });
  assert.equal(fx.lanes().length, 5);
  await fx.drag('peas', 'strengths');
  assert.equal(fx.inBoxes()[''].length, 5, 'a drag moves nothing');
  await fx.select('peas');
  if (fx.byKey('item-more')) await fx.press('item-more');
  assert.equal(
    fx.all().some((el) => el.dataset.k?.startsWith('item-box-')),
    false,
  );
});

test('a matrix stays the same one once an item is placed, also when other fields are made', async (t) => {
  const fx = await openIn(t, 'matrix');
  const cost = await fx.field('Cost');
  const size = await fx.field('Size');
  await fx.reload();
  await fx.drag('peas', '2|2');
  assert.deepEqual(fx.options().matrix, { kind: 'fields', x: cost.id, y: size.id });
  await fx.field('Area');
  await fx.field('Effort');
  await fx.field('Value');
  await fx.reload();
  assert.deepEqual(fx.inBoxes()['2|2'], ['peas']);
  await fx.undo();
  assert.equal(fx.inBoxes()['2|2'], undefined);
});

test('a field that goes from High to Low still makes the risk go up', async (t) => {
  const fx = await openIn(t, 'matrix');
  const down = LEVELS.toReversed();
  const likelihood = await fx.field('Likelihood', down);
  await fx.field('Impact', down);
  await fx.reload();
  assert.match(fx.lane('2|2').getAttribute('aria-label'), /^High\. Impact: High, Likelihood: High$/);
  await fx.drag('peas', '2|0');
  assert.deepEqual(fx.inBoxes()['2|0'], ['peas']);
  const { choices, key } = likelihood;
  assert.equal(JSON.parse(fx.repo.getNode('peas').properties_json)[key], choices[0].id);
});

test('two quick presses on Add a box make two boxes', async (t) => {
  const fx = await openIn(t, 'boxes');
  await fx.pick('boxes-own');
  const add = fx.byKey('boxes-add');
  add.onclick({ stopPropagation() {}, target: add });
  add.onclick({ stopPropagation() {}, target: add });
  await rest(150);
  const { own } = fx.options().boxes;
  assert.equal(own.length, 6);
  assert.equal(new Set(own.map(({ id }) => id)).size, 6);
});

test('the line above the items says which boxes show, and opens the layouts', async (t) => {
  const fx = await openIn(t, 'boxes');
  assert.match(fx.words(fx.byKey('chip-boxes')), /Boxes: SWOT/);
  await fx.press('chip-boxes');
  assert.equal(fx.isOpen('layout'), true);
});

test('what a formula works out is not dropped on, and the reason is said', () => {
  const nodes = [{ id: 'a', role: 'element', kind: 'note', properties_json: {} }];
  const side = (settings) => ({ name: 'Impact', taken: null, field: { id: 'i', key: 'i', name: 'Impact', kind: 'choice', choices: [], settings } }); // prettier-ignore
  assert.equal(whyNotSides(nodes, [side({})]), null);
  assert.equal(whyNotSides(nodes, [side({ formula: '=1' })]), 'Impact is worked out by a formula');
});
