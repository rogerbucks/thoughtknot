// Requirements: container_layouts, storage_contract
// Cycle, Cause and effect and Overlap (#3646).
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONTAINER_MCP_TOOLS } from '../src/mcp-container-tools-schema.mjs';
import { hasLayout } from '../web/layout-registry.js';
import { MOST_CAUSES, readBoxes } from '../web/note-box-sets.js';
import { optionsOf } from '../web/note-options.js';
import { overlapBy, readOverlap, tagsUsed } from '../web/note-overlap-tags.js';
import { extractNodeTags } from '../web/tags-ui.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const MODES = ['cycle', 'fishbone', 'overlap'];
const TAGS = { peas: ['cost', 'advice', 'may'], beans: ['cost'], corn: ['advice', 'may'] };
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** The garden with three small items as well: jobs, diary, peas, beans, corn. The last three have tags. */
async function openIn(t, layout, given) {
  const fx = await openRealScreen(t, 'garden', given);
  for (const [i, id] of ['peas', 'beans', 'corn'].entries()) {
    const more = { content_json: { note: `About ${id}` }, properties_json: { tags: TAGS[id] } };
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden', ...more });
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
    ...{ root, body, reload, lanes },
    shown: () => slotsIn(body()).map(idOf),
    has: (cls) => fx.all(root()).filter((el) => el.classList.contains(cls)),
    inBoxes: () =>
      Object.fromEntries(
        lanes()
          .map((el) => [el.dataset.lane, slotsIn(el).map(idOf)])
          .filter(([, ids]) => ids.length > 0),
      ),
    options: () => optionsOf(fx.ws.inner(), 'garden'),
    tagsOf: (id) => extractNodeTags(fx.repo.getNode(id)),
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

test('the three are known to the picker and to an assistant', () => {
  const schema = JSON.stringify(CONTAINER_MCP_TOOLS);
  for (const mode of MODES) {
    assert.ok(hasLayout(mode), mode);
    assert.ok(schema.includes(`"${mode}"`), `${mode} in the tools`);
  }
});

test('every one shows all items, with none, one or 500 of them', async (t) => {
  for (const mode of MODES) {
    const fx = await openIn(t, mode);
    const shown = () => (mode === 'cycle' ? fx.shown() : Object.values(fx.inBoxes()).flat()).toSorted();
    assert.deepEqual(shown(), ['beans', 'corn', 'diary', 'jobs', 'peas'], mode);
    for (let i = 0; i < 495; i++) {
      fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
      fx.repo.createPlacement({ parent_id: 'garden', child_id: `n${i}`, order_idx: 20 + i });
    }
    await fx.reload();
    assert.equal(shown().length, 500, mode);
    const drop = (sql) => fx.db.db.prepare(sql).run();
    drop("UPDATE placements SET deleted_at = '2027-01-01' WHERE parent_id = 'garden' AND child_id <> 'diary'");
    await fx.reload();
    assert.deepEqual(shown(), ['diary'], mode);
    drop("UPDATE placements SET deleted_at = '2027-01-01' WHERE parent_id = 'garden'");
    await fx.reload();
    assert.ok(fx.root(), mode);
  }
});

test('three to twelve closed items stand in a ring, and an open one or more of them make it a list', async (t) => {
  const fx = await openIn(t, 'cycle');
  const isRing = () => fx.body().classList.contains('is-ring');
  assert.equal(isRing(), true);
  assert.equal(fx.has('tk-cycle-arrow').length, 5);
  assert.equal(fx.has('tk-cycle-again')[0]._text, '5 steps, then again from 1');
  await fx.press('fold-garden>peas');
  assert.equal(isRing(), false);
  assert.equal(fx.has('tk-cycle-again').length, 1, 'it still says that it starts again');
  await fx.press('fold-garden>peas');
  assert.equal(isRing(), true);
  for (let i = 0; i < 8; i++) {
    fx.repo.createNode({ id: `n${i}`, role: 'element', kind: 'note', title: `n${i}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: `n${i}`, order_idx: 20 + i });
  }
  await fx.reload();
  assert.equal(isRing(), false, 'thirteen are too many');
  fx.db.db.prepare("UPDATE placements SET deleted_at = '2027-01-01' WHERE child_id LIKE 'n%'").run();
  await fx.reload();
  await fx.menu('corn', 'item-order-first');
  assert.deepEqual(fx.shown(), ['corn', 'jobs', 'diary', 'peas', 'beans']);
  await fx.undo();
  assert.deepEqual(fx.shown(), ['jobs', 'diary', 'peas', 'beans', 'corn']);
});

test('in a ring the side of an item that a drag aims at goes by which way the ring runs there', async (t) => {
  const fx = await openIn(t, 'cycle');
  fx.body().dataset.room = 'wide';
  const items = Object.fromEntries(fx.shown().map((id) => [id, fx.all(fx.body()).find((el) => el.dataset.nodeId === id)])); // prettier-ignore
  const middles = Object.values(items).map((el, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const [x, y] = [500 + 300 * Math.cos(angle), 300 + 180 * Math.sin(angle)];
    const box = { left: x - 90, right: x + 90, top: y - 20, bottom: y + 20, width: 180, height: 40 };
    el.getBoundingClientRect = () => box;
    return [x, y];
  });
  fx.root().getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600 });
  const says = async (id, nth, [byX, byY]) => {
    await fx.point('pointerdown', items[id], { clientX: 1, clientY: 1 });
    const [x, y] = middles[nth];
    const under = Object.values(items)[nth];
    await fx.point('pointermove', under, { clientX: x + byX, clientY: y + byY });
    const said = fx.all().find((el) => el.className === 'tk-drag-say')?._text;
    await fx.pressKey('Escape', { target: fx.doc });
    await fx.point('pointercancel', under, { clientX: x, clientY: y });
    return said;
  };
  // The fourth is at the lower left, where the ring runs to the left and up.
  assert.equal(await says('jobs', 3, [80, 0]), 'Move before "beans"');
  assert.equal(await says('jobs', 3, [-80, 0]), 'Move after "beans"');
  // The second is at the right, where it runs down.
  assert.equal(await says('beans', 1, [0, -15]), 'Move before "diary"');
  assert.equal(await says('beans', 1, [0, 15]), 'Move after "diary"');
});

test('causes go in groups that can be renamed and deleted, apart from the places in Named boxes', async (t) => {
  const fx = await openIn(t, 'fishbone');
  assert.equal(fx.lanes().length, 7);
  assert.match(fx.has('tk-effect')[0]._text, /^What leads to /);
  assert.equal(await fx.drag('peas', 'tools'), 'Put in Tools');
  await fx.menu('beans', 'item-box-money');
  assert.deepEqual(fx.inBoxes(), { tools: ['peas'], money: ['beans'], '': ['jobs', 'diary', 'corn'] });
  assert.deepEqual(fx.options().boxes.in, { causes: { peas: 'tools', beans: 'money' } });
  await fx.press('layout');
  const box = fx.byKey('box-name-tools');
  box.value = 'Gear';
  box.onchange();
  await rest();
  assert.equal(
    fx
      .lanes()
      .find((el) => el.dataset.lane === 'tools')
      .getAttribute('aria-label'),
    'Gear',
  );
  assert.deepEqual(fx.inBoxes().tools, ['peas']);
  await fx.press('box-off-money');
  await rest();
  assert.equal(fx.lanes().length, 6);
  assert.ok(fx.inBoxes()[''].includes('beans'));
  await fx.undo();
  assert.deepEqual(fx.inBoxes().money, ['beans']);
  await fx.pick('boxes-add');
  assert.equal(fx.options().boxes.causes.length, 7);
  assert.equal(fx.options().boxes.causes.at(-1).name, 'New group');
  assert.equal(fx.options().boxes.set, 'swot');
});

test('Overlap starts with the tags that most items have, and a move sets only the tags that show', async (t) => {
  const fx = await openIn(t, 'overlap');
  // Three tags are on two items each, so the first two by name.
  assert.deepEqual(fx.inBoxes(), { '0+1': ['peas'], 0: ['corn'], 1: ['beans'], '': ['jobs', 'diary'] });
  assert.equal(await fx.drag('peas', '1'), 'Take off #advice');
  assert.deepEqual(fx.tagsOf('peas'), ['cost', 'may'], 'the other tag stays');
  await fx.undo();
  assert.deepEqual(fx.tagsOf('peas'), ['advice', 'cost', 'may']);
  assert.equal(await fx.drag('corn', '1'), 'Add #cost, take off #advice');
  assert.deepEqual(fx.tagsOf('corn'), ['cost', 'may']);
  await fx.menu('diary', 'item-box-0+1');
  assert.deepEqual(fx.tagsOf('diary').filter((tag) => ['advice', 'cost'].includes(tag)), ['advice', 'cost']); // prettier-ignore
  assert.equal(await fx.drag('diary', ''), 'Take off #advice, #cost');
});

test('two or three tags are chosen, also one that no item has yet', async (t) => {
  const fx = await openIn(t, 'overlap');
  await fx.pick('overlap-may');
  assert.deepEqual(fx.options().overlap, ['advice', 'cost', 'may']);
  assert.deepEqual(fx.inBoxes()['0+1+2'], ['peas']);
  assert.equal(fx.byKey('overlap:other'), undefined, 'three are the most');
  await fx.press('overlap-cost');
  await rest();
  await fx.press('overlap-advice');
  await rest();
  assert.equal(fx.has('tk-shape').length, 0, 'one tag overlaps with nothing');
  assert.match(fx.has('tk-read-bar')[0]._text, /choose two or three tags/);
  const box = fx.byKey('overlap:other');
  box.value = '#New idea';
  box.onkeydown({ key: 'Enter', preventDefault() {} });
  await rest();
  assert.equal(fx.options().overlap.length, 2);
  assert.equal(fx.has('tk-shape').length, 2);
  await fx.undo();
  assert.deepEqual(fx.options().overlap, ['may']);
  const again = fx.byKey('overlap:other');
  again.value = 'café';
  again.onkeydown({ key: 'Enter', preventDefault() {} });
  assert.match(fx.panel('layout'), /A tag has only the letters a to z/);
  // Two presses before the first is saved both count.
  fx.byKey('overlap-cost').onclick({ stopPropagation() {} });
  fx.byKey('overlap-advice').onclick({ stopPropagation() {} });
  await rest(150);
  assert.deepEqual(fx.options().overlap, ['may', 'cost', 'advice']);
});

test('a note without tags says what to do', async (t) => {
  const fx = await openIn(t, 'overlap');
  fx.db.db.prepare("UPDATE placements SET deleted_at = '2027-01-01' WHERE child_id IN ('peas','beans','corn')").run();
  await fx.reload();
  assert.match(fx.has('tk-read-bar')[0]._text, /choose two or three tags/);
  assert.deepEqual(fx.inBoxes()[''], ['jobs', 'diary']);
});

test('odd options do no harm', () => {
  assert.equal(readOverlap('x'), null);
  assert.deepEqual(readOverlap(['a', 'a', 3, 'b', 'c', 'd']), ['a', 'b', 'c']);
  assert.equal(readBoxes({ causes: 'x' }).causes, null);
  assert.deepEqual(readBoxes({ causes: [] }).causes, []);
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, name: 'x' }));
  assert.equal(readBoxes({ causes: many }).causes.length, MOST_CAUSES);
  assert.deepEqual(tagsUsed([]), []);
  assert.deepEqual(overlapBy({ overlap: [] }, []).every, []);
});

test('what an area only lists can be moved too', async (t) => {
  const fx = await openIn(t, 'fishbone', { area: true });
  const properties_json = { _legacy_collection: 'items', topic_id: 'garden', topicId: 'garden' };
  fx.repo.createNode({ id: 'loose', role: 'element', kind: 'note', title: 'loose', topic: 'garden', properties_json });
  await fx.reload();
  await fx.drag('loose', 'time');
  assert.deepEqual(fx.inBoxes().time, ['loose']);
});

test('an assistant sees them, and can not press anything in them', async (t) => {
  const fx = await openIn(t, 'fishbone', { assistant: true });
  assert.equal(fx.lanes().length, 7);
  await fx.drag('peas', 'tools');
  assert.equal(fx.inBoxes()[''].length, 5, 'a drag moves nothing');
});
