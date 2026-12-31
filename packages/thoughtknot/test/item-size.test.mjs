// Requirements: container_layouts, storage_contract
// How big an item is on a note: what is stored, what older versions see of it, and choosing it on the screen (#3398).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { acrossIn, heightIn, lookOf, sizePatch, tierOf } from '../web/item-size.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const placeOf = (fx, id, parentId = 'garden') =>
  listPlacements(fx.db, { parentId }).find((p) => p.child_id === id) ?? null;
const lookIn = (place) => JSON.parse(place.properties_json).look;
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const stored = (fx) =>
  fx.db.db
    .prepare('SELECT * FROM placements WHERE deleted_at IS NULL ORDER BY rowid')
    .all()
    .map(({ rev: _rev, ...row }) => row);

/** Everything in the test's document is 100 wide, which is narrow. */
function makeWide({ doc }) {
  const make = doc.createElement;
  doc.createElement = (...given) => Object.assign(make(...given), { clientWidth: 1190 });
}

async function open(t, layout = 'grid', options = {}) {
  const fx = await openRealScreen(t, 'garden', options);
  makeWide(fx);
  fx.repo.updateNode('garden', 1, { default_layout: layout });
  await fx.ws.load();
  return fx;
}

test('an item without a size of its own keeps the one it had', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 9, null].map((n) => lookOf({ col_span: n }).across),
    [3, 6, 9, 12, 12, 3],
  );
  for (const raw of ['not json', '{"look":7}', '{"look":{"across":99,"height":"tall","over":"x"}}', null]) {
    const look = lookOf({ col_span: 2, properties_json: raw });
    assert.deepEqual(look, {
      across: 6,
      height: null,
      over: null,
      mini: false,
      fit: false,
      turn: 0,
      flip: null,
      scale: 1,
      grows: null,
      narrow: { across: null, height: null, over: null, hide: false },
    });
  }
});

test('with less room, items are fewer beside each other, and the narrow size is its own', () => {
  const look = lookOf({ properties_json: { look: { across: 4, height: 300, narrow: { across: 6 } } } });
  assert.deepEqual(
    ['wide', 'middle', 'narrow'].map((tier) => acrossIn(look, tier)),
    [4, 6, 6],
  );
  assert.deepEqual([heightIn(look, 'middle'), heightIn(look, 'narrow')], [300, null]);
  assert.equal(acrossIn(lookOf({ col_span: 1 }), 'narrow'), 12);
  const changed = lookOf({ col_span: 4, properties_json: { look: { across: 4 } } });
  assert.equal(changed.across, 12, 'an older app made it full width since');
});

test('a note goes by its own width, and keeps its columns under a drawing from before sizes', () => {
  const frame = (clientWidth, held = null) => ({
    children: [{ classList: { contains: (name) => name === 'tk-container-body' }, clientWidth }],
    closest: () => held && { classList: { contains: () => held === 'phone' } },
  });
  assert.deepEqual(
    [1200, 700, 370].map((width) => tierOf(frame(width))),
    ['wide', 'middle', 'narrow'],
  );
  const by = [890, 905, 930].map((width) => [
    tierOf(frame(width), { room: 'middle', width: 889 }),
    tierOf(frame(width), { room: 'narrow', width: 370 }),
  ]);
  assert.deepEqual(by, [
    ['middle', 'middle'],
    ['middle', 'wide'],
    ['wide', 'wide'],
  ]);
  assert.deepEqual([tierOf(frame(700, 'computer')), tierOf(frame(600, 'phone'))], ['wide', 'narrow']);
});

test('a change keeps what else is stored with the place, and gives an older app the nearest size', () => {
  const place = { col_span: 1, row_span: 2, properties_json: '{"mine":1,"look":{"later":true,"narrow":{"across":6}}}' };
  const wide = sizePatch(place, { across: 8, height: 200 }, false);
  assert.deepEqual(wide, {
    ...{ col_span: 3, row_span: 1 },
    properties_json: { mine: 1, look: { later: true, across: 8, height: 200, narrow: { across: 6 } } },
  });
  const narrow = sizePatch(place, { across: null }, true);
  assert.deepEqual(narrow, { properties_json: { mine: 1, look: { later: true } } });
});

test('the menu gives a width, a height and what happens to too much inside, and Undo puts each back', async (t) => {
  const fx = await open(t);
  for (const [setup, key, said] of [
    [[], 'across-4', /a third of the width/i],
    [[], 'row', /matches its row/],
    [[], 'fixed', /is now 60 high/],
    [['fixed'], 'zoom', /shrinks to fit/],
    [['fixed'], 'fit', /fits its contents/],
    [[], 'narrow-6', /half of the width/],
  ]) {
    const choose = async (name) => {
      await fx.select('diary');
      await fx.press('item-more');
      await fx.press('item-size');
      await fx.press(`size-${name}`);
      await rest();
    };
    for (const name of setup) await choose(name);
    const before = stored(fx);
    await choose(key);
    assert.match(fx.said(), said, key);
    assert.notDeepEqual(stored(fx), before);
    await fx.click(fx.toastButton('Undo'));
    await rest();
    assert.match(fx.said(), /Undone: Resized "diary"/);
    assert.deepEqual(stored(fx), before);
  }
});

test('a choice for narrow screens leaves the wide one as it is', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  await fx.press('item-size-corner');
  await fx.press('size-narrow-6');
  await rest();
  const place = placeOf(fx, 'diary');
  assert.deepEqual([place.col_span, lookIn(place)], [2, { narrow: { across: 6 } }]);
});

test('the corner is dragged to another width and height, and Escape puts it back', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const corner = fx.byKey('item-size-corner');
  const slot = itemOf(fx, 'diary').parentElement;
  slot.getBoundingClientRect = () => ({ left: 0, top: 0, width: 595, height: 100, right: 595, bottom: 100 });
  Object.assign(slot, { offsetWidth: 595 });
  itemOf(fx, 'diary').getBoundingClientRect = slot.getBoundingClientRect;
  const at = (clientX, clientY) => ({ clientX, clientY, pointerId: 1, button: 0 });
  const before = stored(fx);
  corner.dispatch('pointerdown', at(595, 100));
  corner.dispatch('pointermove', at(900, 260));
  assert.equal(slot.classList.contains('has-height'), true, 'it shows while it is dragged');
  await fx.pressKey('Escape', { ctrlKey: false });
  corner.dispatch('pointerup', at(900, 260));
  await rest();
  assert.equal(slot.classList.contains('has-height'), false);
  assert.deepEqual(stored(fx), before);
  corner.dispatch('pointerdown', at(595, 100));
  corner.dispatch('pointermove', at(900, 260));
  corner.dispatch('pointerup', at(900, 260));
  await rest();
  assert.deepEqual(lookIn(placeOf(fx, 'diary')), { across: 9, height: 260 });
  assert.match(fx.said(), /three quarters of the width and is now 260 high/);
});

test('in a note that is read from the right, the corner is pulled to the left to make an item wider', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  fx.all().find((el) => el.classList.contains('is-root')).dataset.way = 'rtl';
  delete itemOf(fx, 'diary').dataset.way;
  const corner = fx.byKey('item-size-corner');
  const slot = itemOf(fx, 'diary').parentElement;
  slot.getBoundingClientRect = () => ({ left: 595, top: 0, width: 595, height: 100, right: 1190, bottom: 100 });
  Object.assign(slot, { offsetWidth: 595 });
  itemOf(fx, 'diary').getBoundingClientRect = slot.getBoundingClientRect;
  const at = (clientX) => ({ clientX, clientY: 100, pointerId: 1, button: 0 });
  corner.dispatch('pointerdown', at(595));
  corner.dispatch('pointermove', at(290));
  corner.dispatch('pointerup', at(290));
  await rest();
  assert.equal(lookIn(placeOf(fx, 'diary')).across, 9);
});

test('Alt, Shift and the arrows size the selected item, and in a list only its height', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const press = async (key) => {
    const taken = await fx.pressKey(key, { ctrlKey: false, altKey: true, shiftKey: true });
    await rest();
    return taken;
  };
  assert.equal(await press('ArrowRight'), true);
  await press('ArrowLeft');
  await press('ArrowLeft');
  assert.equal(lookIn(placeOf(fx, 'diary')).across, 4);
  fx.repo.updateNode('garden', 2, { default_layout: 'flow' });
  await fx.ws.load();
  await press('ArrowRight');
  assert.deepEqual(lookIn(placeOf(fx, 'diary')), { across: 4 });
  await press('ArrowDown');
  assert.ok(lookIn(placeOf(fx, 'diary')).height >= 60);
});

test('several selected items get the same size in one step', async (t) => {
  const fx = await open(t);
  const before = stored(fx);
  for (const id of ['jobs', 'diary']) {
    const target = itemOf(fx, id);
    const ev = { target, shiftKey: true, preventDefault() {}, stopPropagation() {} };
    target.closest('.tk-tree-host').dispatch('click', ev);
  }
  await fx.press('pick-move');
  await fx.press('pick-size');
  await fx.press('size-across-6');
  await rest();
  assert.deepEqual(
    ['jobs', 'diary'].map((id) => lookIn(placeOf(fx, id)).across),
    [6, 6],
  );
  await fx.click(fx.toastButton('Undo'));
  await rest();
  assert.deepEqual(stored(fx), before);
});

test('an item that an area only lists gets a place where it shows, and Undo takes both back', async (t) => {
  const fx = await open(t, 'grid', { area: true });
  for (const id of ['rake', 'hoe', 'saw']) {
    const properties_json = { _legacy_collection: 'items', _legacy_id: id };
    fx.repo.createNode({ id, role: 'element', kind: 'items', title: id, topic: 'garden', properties_json });
  }
  await fx.ws.load();
  const shown = () =>
    fx
      .all()
      .filter((el) => el.parentElement?.closest('[data-node-id]')?.dataset.nodeId === 'garden' && el.dataset.nodeId)
      .map((el) => el.dataset.nodeId);
  const [before, order] = [stored(fx), shown()];
  assert.equal(placeOf(fx, 'hoe'), null);
  await fx.select('hoe');
  await fx.press('item-size-corner');
  await fx.press('size-across-12');
  await rest();
  assert.equal(lookIn(placeOf(fx, 'hoe')).across, 12);
  assert.deepEqual(shown(), order);
  await fx.click(fx.toastButton('Undo'));
  await rest();
  assert.match(fx.said(), /Undone: Resized "hoe"/);
  assert.deepEqual(stored(fx), before);
});

test('an assistant’s window has no corner and no sizes, and tabs have none either', async (t) => {
  const fx = await open(t, 'grid', { assistant: true });
  await fx.select('diary');
  await fx.press('item-more');
  assert.deepEqual([fx.byKey('item-size-corner').hidden, fx.byKey('item-size')], [true, undefined]);
  const other = await open(t, 'tabs');
  await other.select('jobs');
  assert.equal(other.byKey('item-size-corner').hidden, true);
});

test('a drag goes by the room there is now, and ends without a change when the note is drawn again', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const corner = fx.byKey('item-size-corner');
  const at = (clientX, clientY, pointerId = 1) => ({ clientX, clientY, pointerId, button: 0 });
  const before = stored(fx);
  corner.dispatch('pointerdown', at(100, 100));
  corner.dispatch('pointermove', at(100, 300));
  corner.dispatch('pointercancel', at(0, 0, 2));
  assert.equal(itemOf(fx, 'diary').parentElement.classList.contains('has-height'), true, 'the other finger is not it');
  const slot = itemOf(fx, 'diary').parentElement;
  itemOf(fx, 'diary').remove();
  corner.dispatch('pointermove', at(400, 300));
  corner.dispatch('pointerup', at(400, 300));
  await rest();
  assert.deepEqual(stored(fx), before);
  await fx.ws.load();
  await fx.select('diary');
  const body = itemOf(fx, 'diary').parentElement.parentElement;
  assert.notEqual(body, slot.parentElement);
  body.dataset.room = 'narrow';
  corner.dispatch('pointerdown', at(100, 100));
  corner.dispatch('pointermove', at(100, 300));
  corner.dispatch('pointerup', at(100, 300));
  await rest();
  const look = lookIn(placeOf(fx, 'diary'));
  assert.deepEqual([Object.keys(look), look.narrow.height > 60], [['narrow'], true]);
});

test('in a sorted note, a size for an item that an area only lists leaves the stored order alone', async (t) => {
  const fx = await open(t, 'grid', { area: true });
  for (const id of ['rake', 'hoe']) {
    const properties_json = { _legacy_collection: 'items', _legacy_id: id };
    fx.repo.createNode({ id, role: 'element', kind: 'items', title: id, topic: 'garden', properties_json });
  }
  const deltas_json = { v: 1, sort: [{ field: 'name' }] };
  const body = { target_container_id: 'garden', owner_id: 'app:options', persistence: 'saved', deltas_json };
  await fx.api(`${HERE}/view-overrides`, { method: 'POST', body });
  await fx.ws.load();
  const before = stored(fx);
  await fx.select('rake');
  await fx.press('item-size-corner');
  await fx.press('size-across-12');
  await rest();
  const [place, ...more] = stored(fx).slice(before.length);
  assert.deepEqual([place.child_id, more, stored(fx).slice(0, before.length)], ['rake', [], before]);
});
