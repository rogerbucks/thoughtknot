// Requirements: container_layouts, storage_contract
// Showing only the title of an item, leaving it out where there is little room, and the space between items (#3398).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const lookOf = (fx, id) => {
  const place = listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === id);
  return JSON.parse(place.properties_json).look;
};
const stored = (fx) =>
  JSON.stringify(
    ['placements', 'view_overrides', 'nodes'].map((table) =>
      fx.db.db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY rowid`).all(),
    ),
    (key, value) => (['rev', 'updated_at'].includes(key) ? undefined : value),
  );
const isSmall = (fx, id) => {
  const el = itemOf(fx, id);
  return el.parentElement.classList.contains('is-mini') || el.classList.contains('is-folded');
};
async function open(t, layout = 'flow', options = {}) {
  const fx = await openRealScreen(t, 'garden', options);
  fx.repo.updateNode('garden', 1, { default_layout: layout });
  await fx.ws.load();
  return fx;
}
/** A press on a note opens it, so it is picked with Shift, as several items are. */
const choose = async (fx, id, key) => {
  if (id === 'jobs') {
    const target = itemOf(fx, id);
    const ev = { target, shiftKey: true, preventDefault() {}, stopPropagation() {} };
    if (!fx.byKey('pick-move')) target.closest('.tk-tree-host').dispatch('click', ev);
    await fx.press('pick-move');
    await fx.press(key.replace('item', 'pick'));
    return rest();
  }
  await fx.select(id);
  await fx.press('item-more');
  await fx.press(key);
  await rest();
};

test('an item, and a note inside a note, is made small and shows in full again, and Undo names it', async (t) => {
  for (const id of ['diary', 'jobs']) {
    const fx = await open(t);
    const before = stored(fx);
    await choose(fx, id, 'item-mini');
    assert.match(fx.said(), /shows only its title/);
    assert.deepEqual([lookOf(fx, id).mini, isSmall(fx, id)], [true, true]);
    await fx.click(fx.toastButton('Undo'));
    await rest();
    assert.match(fx.said(), /Undone: Minimised/);
    assert.deepEqual([stored(fx), isSmall(fx, id)], [before, false]);
    await choose(fx, id, 'item-mini');
    await choose(fx, id, 'item-full');
    assert.deepEqual([lookOf(fx, id), isSmall(fx, id)], [{}, false]);
  }
});

test('the arrow opens a small item for now and closes it again, and nothing is saved', async (t) => {
  const fx = await open(t);
  await choose(fx, 'diary', 'item-mini');
  const before = stored(fx);
  const arrow = () => itemOf(fx, 'diary').querySelector('.tk-expander');
  assert.equal(arrow().getAttribute('aria-label'), 'Show "diary" in full');
  for (const is of [false, true]) {
    await fx.click(arrow());
    assert.equal(isSmall(fx, 'diary'), is);
  }
  assert.equal(stored(fx), before);
});

test('everything is made small in one step, and other layouts show it in full', async (t) => {
  const fx = await open(t, 'grid');
  const before = stored(fx);
  await fx.press('more');
  await fx.press('all-mini');
  await rest();
  assert.deepEqual([isSmall(fx, 'diary'), isSmall(fx, 'jobs')], [true, true]);
  await fx.press('layout');
  await fx.press('layout-tabs');
  assert.equal(isSmall(fx, 'jobs'), false);
  await fx.press('layout');
  await fx.press('layout-grid');
  await rest(120);
  // Each layout is a step of its own.
  for (let i = 0; i < 3; i += 1) {
    await fx.pressKey('z');
    await rest(60);
  }
  assert.equal(stored(fx), before);
});

test('Undo and another layout end what the arrow did, and a small item has no height to choose', async (t) => {
  const fx = await open(t);
  await choose(fx, 'diary', 'item-mini');
  await fx.click(itemOf(fx, 'diary').querySelector('.tk-expander'));
  assert.equal(isSmall(fx, 'diary'), false);
  await fx.pressKey('z');
  await rest();
  assert.deepEqual([isSmall(fx, 'diary'), itemOf(fx, 'diary').querySelector('.tk-expander')], [false, null]);
  await choose(fx, 'diary', 'item-mini');
  await choose(fx, 'diary', 'item-size');
  assert.deepEqual([fx.byKey('size-fixed'), fx.byKey('size-fit')], [undefined, undefined]);
});

test('making everything small says so in Undo when the last item was small already', async (t) => {
  const fx = await open(t);
  const last = fx.db.db
    .prepare("SELECT child_id FROM placements WHERE parent_id = 'garden' ORDER BY order_idx DESC")
    .get();
  await choose(fx, last.child_id, 'item-mini');
  await fx.press('more');
  await fx.press('all-mini');
  await rest();
  await fx.pressKey('z');
  await rest();
  assert.match(fx.said(), /Undone: Minimised/);
});

test('an item that shows only its title is not checked with the note', async (t) => {
  const fx = await open(t);
  await choose(fx, 'diary', 'item-mini');
  await fx.press('check');
  await rest();
  const [diary] = fx.db.db.prepare("SELECT trust_status FROM nodes WHERE id = 'diary'").all();
  assert.notEqual(diary.trust_status, 'official');
  assert.match(fx.said(), /not showing/);
});

test('an item is left out where there is little room, and a button shows it for now', async (t) => {
  // Everything in the test's document is 100 wide, which is narrow.
  const fx = await open(t, 'grid');
  await choose(fx, 'diary', 'item-size');
  await fx.press('size-hide');
  await rest();
  assert.deepEqual(lookOf(fx, 'diary'), { narrow: { hide: true } });
  const isOut = () => itemOf(fx, 'diary').parentElement.classList.contains('is-left-out');
  const button = () => fx.byKey('left-out-garden');
  assert.deepEqual([isOut(), button().textContent], [true, '1 item hidden on narrow screens. Show']);
  await fx.click(button());
  assert.deepEqual([isOut(), button().textContent], [false, 'Hide 1 item again']);
  await fx.click(button());
  assert.equal(isOut(), true);
});

test('an item that is left out in a list can be put back in, on a narrow and on a wide screen', async (t) => {
  for (const isWide of [false, true]) {
    const fx = await open(t);
    if (isWide) {
      const make = fx.doc.createElement;
      fx.doc.createElement = (...given) => Object.assign(make(...given), { clientWidth: 1190 });
      await fx.ws.load();
    }
    const before = stored(fx);
    await choose(fx, 'diary', 'item-size');
    await fx.press('size-hide');
    await rest();
    assert.deepEqual(lookOf(fx, 'diary'), { narrow: { hide: true } });
    if (!isWide) await fx.click(fx.byKey('left-out-garden'));
    await choose(fx, 'diary', 'item-size');
    await fx.press('size-hide');
    await rest();
    assert.deepEqual(lookOf(fx, 'diary'), {});
    assert.match(fx.said(), /shows when space is narrow too/);
    await fx.pressKey('z');
    await rest();
    await fx.pressKey('z');
    await rest();
    assert.equal(stored(fx), before);
  }
});

test('the space between items is an option of the note, one step of Undo, and an assistant can only try it', async (t) => {
  const fx = await open(t);
  const spaceIn = () => fx.db.db.prepare('SELECT deltas_json FROM view_overrides WHERE deleted_at IS NULL').all();
  const before = stored(fx);
  await fx.press('more');
  await fx.press('note-space');
  await fx.press('space-1.75');
  await rest();
  assert.deepEqual([spaceIn().length, JSON.parse(spaceIn()[0].deltas_json).space], [1, 1.75]);
  const range = fx.byKey('space-range');
  assert.equal(range.value, '1.75');
  range.value = '2.2';
  range.onchange();
  await rest();
  assert.equal(JSON.parse(spaceIn()[0].deltas_json).space, 2.2);
  await fx.pressKey('z');
  await rest();
  await fx.pressKey('z');
  await rest();
  assert.equal(stored(fx), before);
  const other = await open(t, 'flow', { assistant: true });
  await other.press('more');
  assert.deepEqual([other.byKey('all-mini'), other.byKey('item-mini')], [undefined, undefined]);
  await other.press('note-space');
  await other.press('space-0.5');
  await rest();
  assert.equal((await other.api(`${HERE}/view-overrides?owner_id=app:options`)).view_overrides.length, 0);
});
