// Requirements: container_layouts, storage_contract
// Items on a map: where they go, what lines them up, and moving and sizing them there (#3398).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements, updatePlacement } from '../src/core-repo-crud.mjs';
import {
  boxAt,
  freeSpot,
  freeSpots,
  isFree,
  makeWay,
  pullSize,
  pullTo,
  settle,
  spread,
  stepTo,
} from '../web/item-map.js';
import { leftOutOn, spotOf } from '../web/item-place.js';
import { stopTrying, trySizes } from '../web/item-size.js';
import { alignOnMap } from '../web/note-align-map.js';
import { changesOn, groupsOn, mapFor } from '../web/note-screen-map.js';
import { blocksOn } from '../web/note-screen-map-ink.js';
import { frameOf } from '../web/note-screen-pictures.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const at = ({ l, t }) => [l, t];
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const placeOf = (fx, id, parentId = 'garden') =>
  listPlacements(fx.db, { parentId }).find((p) => p.child_id === id) ?? null;
const whereIs = (fx, id, parentId) => {
  const { x, y, w, h } = placeOf(fx, id, parentId);
  return [x, y, w, h];
};
const stored = (fx) =>
  JSON.stringify(
    ['placements', 'view_overrides', 'nodes', 'ink_strokes'].map((table) =>
      fx.db.db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY rowid`).all(),
    ),
    (key, value) => (['rev', 'updated_at'].includes(key) ? undefined : value),
  );
async function open(t, options = {}) {
  const fx = await openRealScreen(t, 'garden', options);
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  // Those that were put somewhere. Without that they stand in a column, which has tests of its own.
  if (!options.isBlank) {
    const put = fx.db.db.prepare("UPDATE placements SET x = ?, y = 40 WHERE parent_id = 'garden' AND child_id = ?");
    for (const [i, id] of ['jobs', 'diary'].entries()) put.run(40 + i * 260, id);
  }
  await fx.ws.load();
  return fx;
}
const chooseSize = async (fx, id, key) => {
  await fx.select(id);
  await fx.press('item-more');
  await fx.press('item-size');
  await fx.press(key);
  await rest();
};
/** Drags an item. Every box starts in the same corner here, so how far the mouse goes is the place on the map. */
const dragTo = async (fx, id, x, y, more = {}) => {
  const root = () => fx.all().find((el) => el.classList.contains('is-root') && el.dataset.nodeId === 'garden');
  const el = itemOf(fx, id);
  // What the mouse carries is a copy, and it is only measured here.
  el.cloneNode = () => fx.hostEl.ownerDocument.createElement('div');
  const pointer = (dx, dy) => ({ clientX: 80 + dx, clientY: 60 + dy });
  await fx.point('pointerdown', el, pointer(-20, 0));
  await fx.point('pointermove', el, pointer(0, 0));
  await fx.point('pointermove', root(), { ...pointer(x, y), ...more });
  await fx.point('pointerup', root(), { ...pointer(x, y), ...more });
  await rest(80);
};
const showDiaryOnly = async (fx) => {
  const deltas_json = { v: 1, filter: { any: false, rules: [{ field: 'name', op: 'has', value: 'diary' }] } };
  const body = { target_container_id: 'garden', owner_id: 'app:options', persistence: 'saved', deltas_json };
  await fx.api(`${HERE}/view-overrides`, { method: 'POST', body });
  await fx.ws.load();
  assert.equal(itemOf(fx, 'jobs'), undefined);
};
const undo = async (fx) => {
  await fx.pressKey('z');
  await rest();
};

test('several items on a map line up from their menu, one step in Undo, and none is on top of another', async (t) => {
  const fx = await open(t);
  const places = listPlacements(fx.db, { parentId: 'garden' });
  const spots = [[0, 0], [300, 20]]; // prettier-ignore
  places.forEach(({ id, rev }, i) => {
    const [x, y] = spots[i];
    updatePlacement(fx.db, id, rev, { x, y, w: 200, h: 100 });
  });
  await fx.ws.load();
  const ids = places.map((p) => p.child_id);
  const ctx = fx.ws.inner();
  await alignOnMap(ctx, 'garden', ids, 'left');
  await rest();
  const now = ids.map((id) => whereIs(fx, id));
  assert.deepEqual(now.map(([x]) => x), [0, 0]); // prettier-ignore
  assert.ok(now[1][1] > 20, `the second one made way, to ${now[1][1]}`);
  await undo(fx);
  assert.deepEqual(ids.map((id) => whereIs(fx, id).slice(0, 2)), spots); // prettier-ignore
  await alignOnMap(ctx, 'garden', ids, 'top');
  await rest();
  assert.deepEqual(ids.map((id) => whereIs(fx, id)[1]), [0, 0]); // prettier-ignore
});

test('magnets line up edges and middles, and only what is near', () => {
  const others = [boxAt(100, 100, 200, 100)];
  const pull = (x, y, w = 60, h = 40) => at(pullTo(boxAt(x, y, w, h), others).box);
  assert.deepEqual(pull(104, 300), [100, 300], 'left edges');
  assert.deepEqual(pull(243, 300), [240, 300], 'right edges');
  assert.deepEqual(pull(173, 300), [170, 300], 'middles');
  assert.deepEqual(pull(303, 146), [300, 146], 'side by side');
  assert.deepEqual(pull(400, 127), [400, 130], 'middles, the other way');
  assert.deepEqual(pull(110, 300), [110, 300], 'too far');
  const { lines } = pullTo(boxAt(104, 300, 60, 40), others);
  assert.deepEqual(lines, [{ from: [100, 92], to: [100, 348], kind: 'line' }]);
});

test('magnets find the middle of a gap and of a pair, even gaps, and the middle of the page', () => {
  const pair = [boxAt(0, 100, 100, 50), boxAt(300, 100, 200, 50)];
  // Between them, in their row.
  const inGap = pullTo(boxAt(173, 110, 60, 30), pair);
  assert.equal(inGap.box.l, 170);
  assert.deepEqual(
    inGap.lines.filter(({ kind }) => kind === 'gap').map(({ from, to }) => [from[0], to[0]]),
    [
      [100, 170],
      [230, 300],
    ],
  );
  // Above them: the middle of the gap, and the middle of both together.
  assert.equal(pullTo(boxAt(172, 0, 60, 30), pair).box.l, 170);
  assert.equal(pullTo(boxAt(223, 0, 60, 30), pair).box.l, 220);
  // After them, as far away as they are from each other.
  assert.equal(pullTo(boxAt(697, 110, 60, 30), pair).box.l, 700);
  assert.equal(pullTo(boxAt(468, 400, 60, 30), [], { page: 1000 }).box.l, 470);
});

test('a size is pulled to the edges and the size of another item', () => {
  const others = [boxAt(400, 0, 230, 110)];
  const size = (r, b) => {
    const { box } = pullSize({ l: 0, t: 200, r, b }, others);
    return [box.r, box.b - 200];
  };
  assert.deepEqual(size(228, 300), [230, 100], 'as wide');
  assert.deepEqual(size(300, 313), [300, 110], 'as high');
  assert.deepEqual(size(397, 340), [400, 140], 'up to its edge');
  assert.deepEqual(size(260, 340), [260, 140]);
});

test('nothing is put on top of something else', () => {
  const others = [boxAt(0, 0, 100, 100), boxAt(120, 0, 100, 100)];
  for (const [x, y] of [
    [10, 10],
    [60, 40],
    [130, 90],
  ]) {
    const spot = freeSpot(boxAt(x, y, 80, 50), others);
    assert.ok(isFree(spot, others), `${x},${y}`);
  }
  assert.deepEqual(at(freeSpot(boxAt(300, 0, 80, 50), others)), [300, 0]);
  const group = makeWay([boxAt(0, 50, 50, 50), boxAt(300, 50, 50, 50)], others);
  assert.deepEqual(group.map(at), [
    [0, 116],
    [300, 116],
  ]);
  const crowd = Array.from({ length: 100 }, (_, i) => boxAt((i % 10) * 50, Math.floor(i / 10) * 50, 50, 50));
  assert.ok(isFree(freeSpot(boxAt(210, 210, 40, 40), crowd), crowd));
});

test('one that has grown moves the ones below it, and the ones without a place make way first', () => {
  const grown = { ...boxAt(0, 0, 100, 300), isPlaced: true };
  const below = { ...boxAt(0, 200, 100, 50), isPlaced: true };
  const beside = { ...boxAt(200, 200, 100, 50), isPlaced: true };
  assert.deepEqual(settle([grown, below, beside]).map(at), [
    [0, 0],
    [0, 316],
    [200, 200],
  ]);
  const fresh = { ...boxAt(0, 0, 100, 50), isPlaced: false };
  assert.deepEqual(settle([fresh, below]).map(at), [
    [0, 0],
    [0, 200],
  ]);
  assert.deepEqual(settle([fresh, grown]).map(at), [
    [0, 316],
    [0, 0],
  ]);
  const held = { ...boxAt(0, 220, 100, 50), isPlaced: true, isFirst: true };
  assert.deepEqual(settle([below, held]).map(at), [
    [0, 286],
    [0, 220],
  ]);
});

test('a step goes past what is in the way, and a canvas has no edge', () => {
  const others = [boxAt(100, 0, 100, 100)];
  const step = (x, y, dx, dy) => stepTo([boxAt(x, y, 50, 50)], others, dx, dy)?.map(at)[0] ?? null;
  assert.deepEqual(step(0, 0, 40, 0), [40, 0]);
  assert.deepEqual(step(40, 0, 40, 0), [200, 0]);
  assert.deepEqual(step(20, 0, -40, 0), [-20, 0]);
  assert.deepEqual(step(20, 0, 0, -40), [20, -40]);
});

test('more space makes the gaps larger, and the items keep their sizes and their lines', () => {
  const boxes = [boxAt(40, 40, 100, 50), boxAt(160, 40, 100, 50), boxAt(160, 130, 60, 50)];
  const wide = spread(boxes, 2);
  assert.deepEqual(wide.map(at), [
    [40, 40],
    [180, 40],
    [180, 170],
  ]);
  assert.deepEqual(
    wide.map(({ l, r }) => r - l),
    [100, 100, 60],
  );
  assert.deepEqual(spread(wide, 0.5), boxes);
  // A wide one under a row of others, which reaches further than the one before the last of them.
  const row = [boxAt(0, 0, 230, 110), boxAt(330, 0, 230, 110), boxAt(620, 0, 230, 110), boxAt(0, 140, 590, 110)];
  const far = spread(row, 2.5);
  assert.ok(far.every((one, i) => isFree(one, far.toSpliced(i, 1))));
  assert.deepEqual(at(far[2]), [860, 0]);
});

test('an item is moved from the menu and with the keys, and the others are kept where they show', async (t) => {
  const fx = await open(t);
  const before = stored(fx);
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-map-right');
  await rest();
  assert.match(fx.said(), / Moved "diary"\./);
  assert.deepEqual(
    [whereIs(fx, 'diary'), whereIs(fx, 'jobs')],
    [
      [340, 40, null, null],
      [40, 40, null, null],
    ],
  );
  assert.deepEqual([itemOf(fx, 'diary').parentElement.style.left, placeOf(fx, 'jobs').rev], ['340px', 1]);
  await fx.pressKey('ArrowDown', { ctrlKey: false, altKey: true });
  await rest(80);
  assert.deepEqual([whereIs(fx, 'diary').slice(0, 2), placeOf(fx, 'jobs').rev], [[340, 50], 1]);
  await undo(fx);
  await undo(fx);
  assert.match(fx.said(), /Undone: Moved "diary"\./);
  assert.equal(stored(fx), before);
});

test('a key that is held down moves the item along, and saves once when it is let go', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const down = (repeat) => fx.pressKey('ArrowRight', { ctrlKey: false, altKey: true, repeat });
  await down(false);
  await rest();
  const { x, rev } = placeOf(fx, 'diary');
  for (let i = 0; i < 6; i += 1) await down(true);
  assert.equal(itemOf(fx, 'diary').parentElement.style.translate, '60px 0px');
  assert.equal(placeOf(fx, 'diary').rev, rev, 'nothing is saved yet');
  await fx.pressKey('ArrowRight', { type: 'keyup' });
  await rest();
  assert.deepEqual([placeOf(fx, 'diary').x, placeOf(fx, 'diary').rev], [x + 60, rev + 1]);
  await undo(fx);
  assert.equal(placeOf(fx, 'diary').x, x, 'and it is one step of Undo');
});

test('nothing goes where an item is that a filter leaves out', async (t) => {
  const fx = await open(t);
  await showDiaryOnly(fx);
  await fx.select('diary');
  for (let i = 0; i < 26; i += 1) await fx.pressKey('ArrowLeft', { ctrlKey: false, altKey: true });
  await rest(300);
  // It goes past the one that nobody sees, as it does when that shows.
  const { l, r } = spotOf(itemOf(fx, 'diary').parentElement);
  assert.ok(r <= 40, `at ${l}`);
  assert.deepEqual([placeOf(fx, 'jobs').x, placeOf(fx, 'jobs').rev], [40, 1]);
});

test('an item is dragged and lined up clear of one that a filter leaves out, and no magnet pulls to that', async (t) => {
  const fx = await open(t);
  await showDiaryOnly(fx);
  const jobs = boxAt(40, 40, 100, 50);
  const diary = () => spotOf(itemOf(fx, 'diary').parentElement);
  await dragTo(fx, 'diary', 44, 300);
  assert.deepEqual(whereIs(fx, 'diary').slice(0, 2), [44, 300], 'not in line with what nobody sees');
  await dragTo(fx, 'diary', 60, 60);
  assert.ok(isFree(diary(), [jobs]), 'it is not put on it');
  await dragTo(fx, 'diary', 400, 40);
  await alignOnMap(fx.ws.inner(), 'garden', ['diary'], 'left');
  assert.equal(diary().l, 0);
  assert.ok(isFree(diary(), [jobs]), 'it makes way for it');
});

test('a held key ends where the item showed, also when the first press was still being saved', async (t) => {
  const fx = await open(t);
  // The first step goes past "jobs".
  updatePlacement(fx.db, placeOf(fx, 'diary').id, placeOf(fx, 'diary').rev, { x: 140 });
  await fx.ws.load();
  await fx.select('diary');
  const key = { ctrlKey: false, altKey: true };
  // Nothing waits here, so the first press is saved after the others came.
  const all = [false, true, true, true].map((repeat) => fx.pressKey('ArrowLeft', { ...key, repeat }));
  const slot = itemOf(fx, 'diary').parentElement;
  const shown = spotOf(slot).l + parseFloat(slot.style.translate);
  await Promise.all([...all, fx.pressKey('ArrowLeft', { type: 'keyup' })]);
  await rest(300);
  assert.deepEqual([shown, placeOf(fx, 'diary').x], [-80, -80]);
});

test('a held key that was let go before its first step was saved goes no further than it showed', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const key = { ctrlKey: false, altKey: true };
  const { l } = spotOf(itemOf(fx, 'diary').parentElement);
  const all = [false, true].map((repeat) => fx.pressKey('ArrowRight', { ...key, repeat }));
  await Promise.all([...all, fx.pressKey('ArrowRight', { type: 'keyup' })]);
  await rest(300);
  assert.equal(placeOf(fx, 'diary').x, l + 10);
  await undo(fx);
  assert.equal(spotOf(itemOf(fx, 'diary').parentElement).l, l, 'it is one step');
});

test('Alt with an arrow moves the item while a button of its bar has the focus', async (t) => {
  const fx = await open(t);
  await fx.select('diary');
  const { l } = spotOf(itemOf(fx, 'diary').parentElement);
  fx.byKey('item-more').focus();
  await fx.pressKey('ArrowRight', { ctrlKey: false, altKey: true });
  await rest(80);
  assert.equal(placeOf(fx, 'diary').x, l + 10);
});

test('several items that are let go on another stop beside it, as one does, and keep their places to each other', () => {
  const tall = boxAt(0, 0, 100, 400);
  const pair = [boxAt(80, 100, 50, 50), boxAt(200, 160, 50, 50)];
  assert.deepEqual(freeSpots(pair, [tall]), [boxAt(116, 100, 50, 50), boxAt(236, 160, 50, 50)]);
  assert.deepEqual(freeSpots(pair, []), pair);
});

test('a canvas that is read by its places leaves nothing out, and one that the focus hides keeps its place', async (t) => {
  const fx = await open(t);
  const [jobs, diary] = ['jobs', 'diary'].map((id) => itemOf(fx, id).parentElement);
  jobs.classList.add('is-fit');
  let high = 100;
  Object.defineProperty(jobs, 'offsetHeight', { get: () => high });
  stopTrying(diary, placeOf(fx, 'diary'));
  high = 0;
  stopTrying(diary, placeOf(fx, 'diary'));
  assert.equal(spotOf(jobs).b, 140);
  const deltas_json = { v: 1, sort: [{ field: 'place' }] };
  const body = { target_container_id: 'garden', owner_id: 'app:options', persistence: 'saved', deltas_json };
  await fx.api(`${HERE}/view-overrides`, { method: 'POST', body });
  await fx.ws.load();
  assert.deepEqual(leftOutOn(itemOf(fx, 'jobs').parentElement.parentElement), []);
});

test('zooming out does not move the items of a canvas, though they measure a little higher then', async (t) => {
  const fx = await open(t);
  const [jobs, diary] = ['jobs', 'diary'].map((id) => itemOf(fx, id).parentElement);
  const host = jobs.closest('.tk-tree-host');
  jobs.classList.add('is-fit');
  Object.defineProperty(jobs, 'offsetHeight', { get: () => (host.style.zoom ? 130 : 100) });
  const place = { ...placeOf(fx, 'diary'), x: 40, y: 150 };
  stopTrying(diary, place);
  const was = at(spotOf(diary));
  Object.assign(host.style, { zoom: '0.3', width: '30%' });
  stopTrying(diary, place);
  assert.deepEqual([at(spotOf(diary)), was, host.style.zoom, host.style.width], [[40, 150], [40, 150], '0.3', '30%']);
});

test('what was not put anywhere stands in one column, all of it in sight, and keeps its size once it has a place', async (t) => {
  const fx = await open(t, { isBlank: true });
  const before = stored(fx);
  const slot = (id) => itemOf(fx, id).parentElement;
  const [jobs, diary] = ['jobs', 'diary'].map((id) => spotOf(slot(id)));
  assert.deepEqual([jobs.l, jobs.t, diary.l], [40, 40, 40]);
  assert.ok(diary.t >= jobs.b, 'in reading order');
  assert.ok(slot('diary').classList.contains('is-fit'));
  assert.equal(stored(fx), before, 'and nothing is stored for that');
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-map-right');
  await rest();
  // As wide as the room that this small screen has.
  const wide = 230;
  assert.deepEqual(
    ['diary', 'jobs'].map((id) => whereIs(fx, id)),
    [
      [80, diary.t, wide, null],
      [40, 40, wide, null],
    ],
  );
  for (const id of ['diary', 'jobs']) assert.equal(JSON.parse(placeOf(fx, id).properties_json).look.fit, true);
  await undo(fx);
  assert.match(fx.said(), /Undone: Placed "diary"\./);
  assert.equal(stored(fx), before);
  // A new one comes below what has a place, wherever that is.
  fx.db.db.prepare("UPDATE placements SET x = 900, y = 700, h = 100 WHERE child_id = 'jobs'").run();
  await fx.ws.load();
  assert.deepEqual(at(spotOf(slot('diary'))), [40, spotOf(slot('jobs')).b + 40]);
});

test('an item on a map gets a width, a height, or all of its contents, and Undo names it', async (t) => {
  const fx = await open(t);
  const before = stored(fx);
  await chooseSize(fx, 'diary', 'size-w-340');
  assert.deepEqual(whereIs(fx, 'diary'), [300, 40, 340, null]);
  assert.match(fx.said(), /is now wide/);
  await chooseSize(fx, 'diary', 'size-fixed');
  assert.equal(whereIs(fx, 'diary')[3], 60);
  assert.ok(itemOf(fx, 'diary').parentElement.classList.contains('has-height'));
  await chooseSize(fx, 'diary', 'size-zoom');
  await chooseSize(fx, 'diary', 'size-fit');
  assert.deepEqual(
    [whereIs(fx, 'diary')[3], JSON.parse(placeOf(fx, 'diary').properties_json).look],
    [null, { over: 'zoom', fit: true }],
  );
  assert.ok(itemOf(fx, 'diary').parentElement.classList.contains('is-fit'));
  await fx.pressKey('ArrowRight', { ctrlKey: false, altKey: true, shiftKey: true });
  await rest(80);
  assert.equal(whereIs(fx, 'diary')[2], 360);
  await undo(fx);
  assert.match(fx.said(), /Undone: Resized "diary"\./);
  for (let i = 0; i < 4; i += 1) await undo(fx);
  assert.equal(stored(fx), before);
});

test('space and magnets are options of the map, and space moves its items in the same step', async (t) => {
  const fx = await open(t);
  const before = stored(fx);
  const options = () =>
    JSON.parse(
      fx.db.db.prepare('SELECT deltas_json AS d FROM view_overrides WHERE deleted_at IS NULL').get()?.d ?? '{}',
    );
  await fx.press('more');
  await fx.press('note-space');
  await fx.press('space-2.5');
  await rest();
  assert.deepEqual([options().space, whereIs(fx, 'jobs')[0]], [2.5, 40]);
  assert.ok(whereIs(fx, 'diary')[0] > 300);
  await undo(fx);
  assert.match(fx.said(), /Undone: Changed the space between items of "/);
  assert.equal(stored(fx), before);
  await fx.press('more');
  await fx.press('note-magnets');
  await rest();
  assert.equal(options().magnets, false);
});

test('items are put on a map where they are let go, all of them or none', async (t) => {
  const fx = await open(t);
  const post = (at, body, as = fx.api) => as(`${HERE}${at}?by=device-of-the-mac`, { method: 'POST', body });
  const gate = placeOf(fx, 'gate', 'jobs');
  const places = [{ id: gate.id, rev: gate.rev }];
  const move = (at, as) => post('/groups/move', { from: 'jobs', to: 'garden', places, at }, as);
  for (const wrong of [{ gate: { x: -2e6, y: 0 } }, { gate: { x: 'a', y: 0 } }, { gate: null }, []]) {
    await assert.rejects(move(wrong));
  }
  await assert.rejects(move({ gate: { x: 500, y: 300 } }, fx.assistant));
  await move({ gate: { x: 500, y: 300 } });
  assert.deepEqual(whereIs(fx, 'gate').slice(0, 2), [500, 300]);
  const [jobs, diary] = ['jobs', 'diary'].map((id) => placeOf(fx, id));
  const size = (list) => post('/groups/size', { in: 'garden', places: list });
  const before = stored(fx);
  await assert.rejects(
    size([
      { id: jobs.id, rev: jobs.rev, patch: { x: 9, y: 9 } },
      { id: diary.id, rev: diary.rev, patch: { x: 1, w: -4 } },
    ]),
  );
  assert.equal(stored(fx), before);
});

test('a drawing over two items keeps them together, and moves with them, until they may move freely', async (t) => {
  // The drawing is from before items without a place stood in a column, so they keep the rows it was drawn over.
  const fx = await open(t, { isBlank: true });
  const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true };
  // From the middle of the first to the middle of the second.
  const path = [
    [0.05, 0.12],
    [0.35, 0.12],
  ];
  const ring = [
    [0.04, 0.05],
    [0.6, 0.05],
    [0.6, 0.4],
    [0.04, 0.4],
    [0.04, 0.05],
  ];
  const line = { color: '#111111', width: 2, ref_w: 1000, ref_h: 400 };
  await fx.api(`${HERE}/ink/annotate?by=device-of-the-mac`, {
    method: 'POST',
    body: {
      ...{ target_id: 'garden', anchor_space: 'container', kept },
      strokes: [path, ring].map((path_json) => ({ ...line, path_json })),
    },
  });
  await fx.ws.load();
  assert.deepEqual(at(spotOf(itemOf(fx, 'diary').parentElement)), [300, 40]);
  const before = stored(fx);
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-map-down');
  await rest();
  assert.match(fx.said(), /The item under the same drawing goes along/);
  assert.deepEqual([whereIs(fx, 'diary')[1], whereIs(fx, 'jobs')[1]], [80, 80]);
  const [first] = fx.db.db.prepare('SELECT path_json FROM ink_strokes ORDER BY seq').all();
  assert.deepEqual(
    JSON.parse(first.path_json).map(([, y]) => Math.round(y * 400)),
    [88, 88],
  );
  await undo(fx);
  assert.equal(stored(fx), before);
  // A line that was added elsewhere since is not on this screen, so nothing moves without it.
  const node = fx.db.db.prepare('SELECT ink_node_id AS id FROM ink_strokes').get().id;
  const extra = { ink_node_id: node, target_id: 'garden', anchor_space: 'container' };
  await fx.api(`${HERE}/ink/annotate?by=another-one`, {
    method: 'POST',
    body: { ...extra, strokes: [{ ...line, path_json: path }] },
  });
  await fx.press('item-more');
  await fx.press('item-map-down');
  await rest(80);
  assert.equal(whereIs(fx, 'diary')[1], null);
  fx.db.db.prepare('DELETE FROM ink_strokes WHERE rowid = (SELECT max(rowid) FROM ink_strokes)').run();
  assert.equal(stored(fx), before);
  await fx.ws.load();
  // With more space, those two stay as they are to each other.
  await fx.press('more');
  await fx.press('note-space');
  await fx.press('space-2.5');
  await rest();
  assert.equal(whereIs(fx, 'diary')[0] - whereIs(fx, 'jobs')[0], 260);
  await undo(fx);
  assert.match(fx.said(), /Undone: Changed the space between items of "/);
  assert.equal(stored(fx), before);
});

test('an assistant’s window can’t move anything on a map', async (t) => {
  const fx = await open(t, { assistant: true });
  await fx.press('more');
  assert.deepEqual([fx.byKey('note-space'), fx.byKey('note-magnets')], [undefined, undefined]);
  await fx.select('diary');
  await fx.press('item-more');
  assert.deepEqual([fx.byKey('item-map-left'), fx.byKey('item-size')], [undefined, undefined]);
});

test('what is saved is what the screen shows, with the version that it shows', async (t) => {
  const fx = await open(t);
  const slot = itemOf(fx, 'diary').parentElement;
  const [diary, jobs] = ['diary', 'jobs'].map((id) => placeOf(fx, id));
  // The place was changed on another device, and the screen does not show that yet.
  const local = { placements: [{ ...diary, rev: 7 }, jobs] };
  const { places } = changesOn({ local }, slot.parentElement, new Map([[diary.id, { x: -30, y: 5 }]]));
  assert.deepEqual(places.at(-1), { id: diary.id, rev: diary.rev, patch: { x: -30, y: 5 } });
  assert.equal(places.length, 1, 'the other one shows where it is kept');
});

test('an item that made way stays where it shows while its size is changed, and goes back after Escape', async (t) => {
  const fx = await open(t);
  const [diary, jobs] = ['diary', 'jobs'].map((id) => itemOf(fx, id).parentElement);
  trySizes([[jobs, { ...placeOf(fx, 'jobs'), x: 0, y: 0, h: 300 }]]);
  stopTrying(jobs, { ...placeOf(fx, 'jobs'), x: 0, y: 0, h: 300 });
  const kept = { ...placeOf(fx, 'diary'), x: 0, y: 40 };
  stopTrying(diary, kept);
  const shown = [diary, jobs].map((slot) => at(spotOf(slot)));
  assert.ok(shown[0][1] > 40, 'it made way');
  trySizes([[diary, { ...kept, w: 300 }]]);
  assert.deepEqual(
    [diary, jobs].map((slot) => at(spotOf(slot))),
    shown,
  );
  stopTrying(diary, kept);
  assert.deepEqual(
    [diary, jobs].map((slot) => at(spotOf(slot))),
    shown,
  );
});

test('an item that is in a note twice keeps two places', async (t) => {
  const fx = await open(t);
  fx.repo.createPlacement(
    { parent_id: 'garden', child_id: 'diary', x: 40, y: 400, order_idx: 9 },
    { actorKind: 'human' },
  );
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-map-down');
  await rest();
  assert.match(fx.said(), / Moved "diary"\./);
  const both = listPlacements(fx.db, { parentId: 'garden' }).filter((p) => p.child_id === 'diary');
  assert.deepEqual(
    both.map(({ x, y }) => [x, y]),
    [
      [300, 80],
      [40, 440],
    ],
  );
  // The corner of the second one.
  await fx.select('diary');
  const slots = fx.all().filter((el) => el.classList.contains('tk-slot') && el.children[0]?.dataset.nodeId === 'diary');
  const second = slots.find((slot) => slot.style.top === '440px').children[0];
  await fx.pressOn(second);
  const corner = fx.byKey('item-size-corner');
  const send = (type, x) => corner.dispatch(type, { pointerId: 1, button: 0, clientX: x, clientY: 100 });
  send('pointerdown', 100);
  send('pointermove', 260);
  send('pointerup', 260);
  await rest(80);
  const sized = listPlacements(fx.db, { parentId: 'garden' }).filter((p) => p.child_id === 'diary');
  // The item gets the size in both, and each of them stays where it is.
  assert.deepEqual(
    sized.map(({ x, y, w }) => [x, y, w]),
    [
      [300, 80, 260],
      [40, 440, 260],
    ],
    fx.said(),
  );
});

test('a place left of the start stays there, also with a change of another item', async (t) => {
  const fx = await open(t);
  fx.db.db.prepare('UPDATE placements SET x = -20 WHERE child_id = ? AND parent_id = ?').run('jobs', 'garden');
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-map-down');
  await rest();
  assert.deepEqual([whereIs(fx, 'jobs')[0], whereIs(fx, 'diary')[1]], [-20, 80]);
});

test('a map with more than 500 items is saved in one go, with its space, or not at all', async (t) => {
  const fx = await open(t);
  const items = Array.from({ length: 510 }, (_, i) => ({ item: `leaf-${i}`, patch: { x: i, y: 0 } }));
  for (const { item: id } of items) fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'x' });
  const post = (body) =>
    fx.api(`${HERE}/groups/size?by=device-of-the-mac`, { method: 'POST', body: { in: 'garden', ...body } });
  const before = stored(fx);
  const jobs = placeOf(fx, 'jobs');
  const places = [{ id: jobs.id, rev: jobs.rev, patch: { x: 9, y: 9 } }];
  await assert.rejects(post({ places, options: { v: 1, space: 0 } }));
  await assert.rejects(post({ places, options: { id: 'none', rev: 1, space: 2 } }));
  await assert.rejects(post({ places, drawings: [{ drawing: 'none', lines: [{ id: 'none', rev: 1, path: [] }] }] }));
  assert.equal(stored(fx), before);
  await post({ places, items, options: { v: 1, space: 2 } });
  await fx.ws.load();
  const xOf = (id) =>
    fx.db.db.prepare('SELECT x FROM placements WHERE child_id = ? AND parent_id = ?').get(id, 'garden').x;
  assert.deepEqual([xOf('leaf-509'), xOf('jobs')], [509, 9]);
});

test('Undo names the item that was moved, also where the others had no place yet', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true });
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-map-down');
  await rest(80);
  await undo(fx);
  assert.match(fx.said(), /Undone: Placed "diary"\./);
});

test('an item is dragged to a place on the map, with the magnets or without, and in from another note', async (t) => {
  const fx = await open(t);
  const before = stored(fx);
  const drag = (...how) => dragTo(fx, ...how);
  await drag('diary', 44, 300);
  assert.deepEqual(whereIs(fx, 'diary').slice(0, 2), [40, 300], 'in line with "jobs"');
  await undo(fx);
  assert.equal(stored(fx), before);
  await drag('diary', 44, 300, { ctrlKey: true });
  assert.deepEqual(whereIs(fx, 'diary').slice(0, 2), [44, 300], 'nothing pulls it with Ctrl');
  await undo(fx);
  assert.equal(stored(fx), before);
  await drag('gate', 600, 303);
  assert.deepEqual([placeOf(fx, 'gate')?.x, placeOf(fx, 'gate')?.y, placeOf(fx, 'gate', 'jobs')], [600, 303, null]);
  await undo(fx);
  assert.equal(stored(fx), before);
});

test('the corner sizes an item on a map, also one that an area only lists, and Escape puts it back', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true });
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  const properties_json = { _legacy_collection: 'items', _legacy_id: 'idea' };
  fx.repo.createNode({ id: 'idea', role: 'element', kind: 'note', title: 'idea', topic: 'garden', properties_json });
  await fx.ws.load();
  await rest(80);
  const before = stored(fx);
  await fx.select('idea');
  const corner = fx.byKey('item-size-corner');
  const send = (type, x, y) => corner.dispatch(type, { pointerId: 1, button: 0, clientX: x, clientY: y });
  const pull = (x = 160, y = 160) => {
    send('pointerdown', 100, 100);
    send('pointermove', x, y);
  };
  pull();
  send('pointercancel', 160, 160);
  await rest();
  assert.equal(stored(fx), before);
  pull();
  send('pointerup', 160, 160);
  await rest(80);
  assert.ok(whereIs(fx, 'idea')[2] > 60, fx.said());
  await undo(fx);
  assert.match(fx.said(), /Undone: Placed "idea"\./);
  // Only wider: it still shows all of it.
  await fx.select('idea');
  pull(160, 102);
  send('pointerup', 160, 102);
  await rest(80);
  assert.ok(whereIs(fx, 'idea')[2] > 60 && whereIs(fx, 'idea')[3] === null, fx.said());
});

test('items that are stored too far out do not stop the user from moving another one', async (t) => {
  const fx = await open(t);
  const size = (places) =>
    fx.api(`${HERE}/groups/size?by=device-of-the-mac`, { method: 'POST', body: { in: 'garden', places } });
  const [jobs, diary] = ['jobs', 'diary'].map((id) => placeOf(fx, id));
  await size([
    { id: jobs.id, rev: jobs.rev, patch: { x: 2_000_000, y: 3_000_000 } },
    { id: diary.id, rev: diary.rev, patch: { x: 40, y: 60 } },
  ]);
  assert.deepEqual(whereIs(fx, 'jobs').slice(0, 2), [1e6, 1e6]);
  assert.deepEqual(whereIs(fx, 'diary').slice(0, 2), [40, 60]);
});

test('an item of the column keeps its width and shows all of itself while it is sized, and the others stay', async (t) => {
  const fx = await open(t, { isBlank: true });
  const slot = (id) => itemOf(fx, id).parentElement;
  const spots = () => ['jobs', 'diary'].map((id) => at(spotOf(slot(id))));
  const before = spots();
  await fx.select('diary');
  const corner = fx.byKey('item-size-corner');
  const send = (type, x, y) => corner.dispatch(type, { pointerId: 1, button: 0, clientX: x, clientY: y });
  send('pointerdown', 100, 100);
  send('pointermove', 160, 102);
  assert.deepEqual(spots(), before);
  assert.ok(slot('diary').classList.contains('is-fit'), 'only wider');
  send('pointermove', 102, 400);
  assert.equal(slot('diary').style.width, '230px', 'only higher');
  send('pointerup', 102, 400);
  await rest(80);
  assert.deepEqual(spots(), before);
  assert.equal(whereIs(fx, 'diary')[2], 230);
  assert.ok(whereIs(fx, 'diary')[3] > 0, fx.said());
});

test('the column stays as wide as it was under a drawing, also while drawings are off', async (t) => {
  const fx = await open(t, { isBlank: true });
  const line = { color: '#111111', width: 2, ref_w: 1000, ref_h: 400, path_json: [[0.05, 0.12], [0.3, 0.12]] }; // prettier-ignore
  const kept = { as: 'page', w: 1000, layout: 'spatial', sized: true, start: [0, 0], col: 512 };
  const send = (own) =>
    fx.api(`${HERE}/ink/annotate?by=device-of-the-mac`, {
      ...{ method: 'POST' },
      body: { target_id: 'garden', anchor_space: 'container', kept: { ...kept, ...own }, strokes: [line] },
    });
  await assert.rejects(send({ col: 0.5 }));
  await send({ start: [1_000_100, 2_000_040], w: 1_000_500 });
  await fx.ws.load();
  const wide = () => itemOf(fx, 'jobs').parentElement.style.width;
  assert.equal(wide(), '512px');
  fx.ws.inner().local.inkVisibility.globalVisible = false;
  await fx.ws.load();
  assert.equal(wide(), '512px');
});

test('which items go together is worked out once for a canvas, and not for each item on it', async (t) => {
  const fx = await open(t);
  for (let i = 0; i < 12; i += 1) {
    fx.repo.createNode({ id: `plant-${i}`, role: 'element', kind: 'note', title: `Plant ${i}`, topic: 'garden' });
    fx.repo.createPlacement({
      parent_id: 'garden',
      child_id: `plant-${i}`,
      order_idx: 20 + i,
      x: 40,
      y: 900 + i * 200,
    });
  }
  // Round the first two, and from before drawings remembered their items, so its lines are looked at.
  const path_json = [[0.04, 0.05], [0.6, 0.05], [0.6, 0.4], [0.04, 0.4], [0.04, 0.05]]; // prettier-ignore
  const body = {
    ...{
      target_id: 'garden',
      anchor_space: 'container',
      kept: { as: 'page', w: 1000, layout: 'spatial', sized: true },
    },
    strokes: [{ path_json, color: '#111111', width: 2, ref_w: 1000, ref_h: 400 }],
  };
  await fx.api(`${HERE}/ink/annotate?by=device-of-the-mac`, { method: 'POST', body });
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const strokes = ctx.local.inkStrokes;
  let reads = 0;
  Object.defineProperty(ctx.local, 'inkStrokes', { configurable: true, get: () => ((reads += 1), strokes) });
  // Once to see whether they are still the same ones, and once for which drawings there are. No lines are looked at.
  assert.deepEqual([blocksOn(ctx, frameOf(ctx.ui)), reads], [[], 2]);
  reads = 0;
  const groups = groupsOn(ctx, mapFor(ctx, 'garden'));
  Object.defineProperty(ctx.local, 'inkStrokes', { configurable: true, writable: true, value: strokes });
  assert.deepEqual([groups.length, groups.filter(({ slots }) => slots.length === 2).length], [13, 1]);
  assert.ok(reads < 5, `the lines are read ${reads} times, for 14 items`);
});

test('drawing a canvas measures the page once for all items without a place, and styles it once', async (t) => {
  const fx = await open(t);
  for (let i = 0; i < 12; i += 1) {
    fx.repo.createNode({ id: `plant-${i}`, role: 'element', kind: 'note', title: `Plant ${i}`, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: `plant-${i}`, order_idx: 20 + i });
  }
  await fx.ws.load();
  const ctx = fx.ws.inner();
  const bodyNow = () => fx.all().find((el) => el.classList.contains('layout-body-spatial'));
  const was = bodyNow();
  // Once one item has its size, the next measure would lay out the whole page again.
  const isBegun = () => bodyNow().children.some((slot) => slot.classList.contains('is-fit'));
  const seen = [];
  Object.defineProperty(ctx.ui.scroll, 'clientWidth', {
    configurable: true,
    get: () => (bodyNow() && bodyNow() !== was && seen.push(isBegun()), 600),
  });
  const spaces = [];
  const make = fx.doc.createElement;
  fx.doc.createElement = (...given) => {
    const el = make(...given);
    const kept = new Map();
    el.style.getPropertyValue = (name) => kept.get(name) ?? '';
    el.style.setProperty = (name, value) => {
      if (name === '--tk-space') spaces.push([value, Boolean(el.parentElement)]);
      kept.set(name, value);
    };
    return el;
  };
  ctx.renderStage();
  fx.doc.createElement = make;
  assert.ok(seen.length >= 12, 'the column goes by the page');
  assert.ok(!seen.slice(0, 12).includes(true), 'nothing was written before all of it was measured');
  const bodies = fx.all().filter((el) => el.classList.contains('tk-container-body'));
  const once = bodies.map(() => ['1', false]);
  assert.deepEqual(spaces, once, 'the space of each note is set before it is on the screen, and not again after');
});
