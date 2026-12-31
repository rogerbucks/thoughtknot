// Requirements: container_layouts, storage_contract
// Tidying up a canvas, and the drawings that go along with its items (#3430).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { crossings, tidyBoxes } from '../web/canvas-tidy.js';
import { boxAt, isFree } from '../web/item-map.js';
import { tidyMap } from '../web/note-screen-map-tidy.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const KINDS = ['hierarchy', 'cluster', 'tidy_grid', 'align_distribute'];
const noneOnAnother = (boxes) => boxes.every((box, i) => isFree(box, boxes.toSpliced(i, 1)));

test('no way to tidy up puts one box on another, or changes a size', () => {
  // Made up, but the same each time: sizes and places that go in all directions.
  const rough = (n) => (n * 7919) % 613;
  const boxes = Array.from({ length: 40 }, (_, i) => boxAt(rough(i) - 200, rough(i + 50), 140 + (rough(i + 9) % 400), 60 + (rough(i + 3) % 500))); // prettier-ignore
  const links = Array.from({ length: 45 }, (_, i) => [rough(i) % 30, rough(i + 21) % 30]);
  const size = ({ l, t, r, b }) => [r - l, b - t];
  for (const kind of KINDS)
    for (const some of [boxes, boxes.slice(0, 1), boxes.slice(0, 5)]) {
      const own = links.filter((ends) => ends.every((one) => one < some.length));
      const out = tidyBoxes(kind, some, own);
      assert.deepEqual(out.map(size), some.map(size), kind);
      assert.ok(noneOnAnother(out), `${kind} of ${some.length}`);
      assert.deepEqual(tidyBoxes(kind, some, own), out, 'the same each time');
    }
  assert.deepEqual(tidyBoxes('tidy_grid', []), []);
  assert.throws(() => tidyBoxes('constructor', boxes), /Unknown way/);
});

test('from the top down, what is linked goes below, and lines that need not cross do not', () => {
  const boxes = Array.from({ length: 6 }, () => boxAt(0, 0, 200, 100));
  // Two above, each with two below them that are in the wrong order. The last link goes round.
  const links = [
    [0, 3],
    [0, 5],
    [1, 2],
    [1, 4],
    [5, 0],
  ];
  const out = tidyBoxes('hierarchy', boxes, [...links, [0, 1]]);
  for (const [a, b] of links.slice(0, 4)) assert.ok(out[a].b < out[b].t, `${b} is below ${a}`);
  assert.equal(crossings([0, 1], [2, 3, 4, 5], links), 3);
  const row = [2, 3, 4, 5].sort((a, b) => out[a].l - out[b].l);
  assert.equal(crossings([0, 1], row.filter((id) => out[id].t === out[2].t), links), 0); // prettier-ignore
});

test('what has the most links is in the middle, and what has none is below', () => {
  const boxes = Array.from({ length: 10 }, () => boxAt(0, 0, 100, 100));
  const out = tidyBoxes('cluster', boxes, [0, 1, 2, 3, 5, 6, 7, 8].map((one) => [4, one])); // prettier-ignore
  const linked = out.slice(0, 9);
  const middle = (way) => (Math.min(...linked.map((o) => o[way])) + Math.max(...linked.map((o) => o[way]))) / 2;
  assert.deepEqual([out[4].l, out[4].t], [middle('l'), middle('t')]);
  assert.ok(out[9].t >= Math.max(...linked.map((o) => o.b)));
});

test('lining up keeps the rows and their order', () => {
  const out = tidyBoxes('align_distribute', [boxAt(300, 30, 100, 80), boxAt(0, 0, 100, 80), boxAt(10, 200, 100, 80)]);
  assert.deepEqual(
    out.map(({ l, t }) => [l, t]),
    [
      [132, 0],
      [0, 0],
      [10, 112],
    ],
  );
});

const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const placeOf = (fx, id, parentId) => listPlacements(fx.db, { parentId }).find((p) => p.child_id === id);
const stored = (fx) =>
  JSON.stringify(
    ['placements', 'nodes', 'ink_strokes'].map((table) => fx.db.db.prepare(`SELECT * FROM ${table} WHERE deleted_at IS NULL ORDER BY rowid`).all()), // prettier-ignore
    (key, value) => (['rev', 'updated_at'].includes(key) ? undefined : value),
  );

async function openBoard(t, ids = ['a', 'b', 'c', 'd']) {
  const fx = await openRealScreen(t, 'jobs');
  fx.repo.createNode({ id: 'wall', role: 'container', kind: 'note', title: 'Wall', topic: 'garden', default_layout: 'spatial' }); // prettier-ignore
  for (const [i, id] of ids.entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'wall', child_id: id, order_idx: i, x: 40 + i * 37, y: 40 + i * 170, w: 200, h: 100 }); // prettier-ignore
  }
  fx.at = (id) => ['x', 'y'].map((way) => placeOf(fx, id, 'wall')[way]);
  fx.draw = (to, kept, path, ref = [1000, 1000]) =>
    fx.api(`${HERE}/ink/annotate?by=device-of-the-mac`, {
      method: 'POST',
      body: {
        ...{ target_id: to, anchor_space: kept.as === 'page' ? 'container' : 'element', kept },
        strokes: [{ color: '#111111', width: 2, ref_w: ref[0], ref_h: ref[1], path_json: path }],
      },
    });
  return fx;
}

test('tidying up is one step of Undo, and only the selected items move', async (t) => {
  const fx = await openBoard(t);
  fx.repo.createEdge({ from_id: 'a', to_id: 'd', kind: 'links_to' });
  await fx.ws.load();
  await fx.ws.focusContainer('wall');
  const before = stored(fx);
  await fx.press('layout');
  await fx.press('tidy-tidy_grid');
  await rest();
  assert.match(fx.said(), /Tidied up 3 items\./);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(fx.at), [
    // Everything is 100 by 50 on a page without a screen.
    [40, 40],
    [172, 40],
    [304, 40],
    [40, 122],
  ]);
  fx.ws.inner().doc.activeElement?.blur?.();
  await fx.pressKey('z');
  await rest();
  assert.equal(stored(fx), before);
  fx.ws.inner().local.picked = { holder: 'wall', ids: ['a', 'd'], many: true };
  await fx.ws.load();
  if (!fx.byKey('tidy-hierarchy')) await fx.press('layout');
  await fx.press('tidy-hierarchy');
  await rest();
  assert.deepEqual([fx.at('b'), fx.at('c')], [[77, 210], [114, 380]]); // prettier-ignore
  const boxes = ['a', 'b', 'c', 'd'].map((id) => boxAt(...fx.at(id), 100, 50));
  assert.ok(noneOnAnother(boxes));
  assert.ok(fx.at('a')[1] < fx.at('d')[1]);
});

test('an older drawing over an item goes along when the item above it gets larger', async (t) => {
  const fx = await openBoard(t);
  await fx.draw('wall', { as: 'page', w: 1000, layout: 'spatial', sized: true }, [[0.09, 0.23], [0.13, 0.24], [0.17, 0.23]]); // prettier-ignore
  await fx.ws.load();
  await fx.ws.focusContainer('wall');
  const lineAt = () =>
    JSON.parse(fx.db.db.prepare('SELECT path_json FROM ink_strokes ORDER BY rowid').get().path_json)[0][1] * 1000;
  const was = [fx.at('b')[1], lineAt()];
  await fx.select('a');
  Object.defineProperty(itemOf(fx, 'a').parentElement, 'offsetHeight', { value: 400 });
  const corner = fx.byKey('item-size-corner');
  for (const [type, y] of [['pointerdown', 100], ['pointermove', 300], ['pointerup', 300]]) corner.dispatch(type, { pointerId: 1, button: 0, clientX: 100, clientY: y }); // prettier-ignore
  await rest(100);
  const by = fx.at('b')[1] - was[0];
  assert.ok(by > 0, 'the item below made way');
  assert.equal(Math.round(lineAt() - was[1]), by);
});

test('items under one drawing stay as they are to each other when all is tidied, and it goes along', async (t) => {
  const fx = await openBoard(t);
  // One from before drawings remembered their items, over b, and a newer one that holds b and c together.
  await fx.draw('wall', { as: 'page', w: 1000, layout: 'spatial', sized: true }, [[0.09, 0.23], [0.13, 0.24], [0.17, 0.23]]); // prettier-ignore
  const on = ['b', 'c'].map((id) => ({ id, place: placeOf(fx, id, 'wall').id, x: fx.at(id)[0], y: fx.at(id)[1] }));
  await fx.draw('wall', { as: 'page', w: 1000, layout: 'spatial', sized: true, on }, [
    [0.1, 0.2],
    [0.2, 0.4],
  ]);
  await fx.ws.load();
  await fx.ws.focusContainer('wall');
  const lineAt = () => {
    const [x, y] = JSON.parse(fx.db.db.prepare('SELECT path_json FROM ink_strokes ORDER BY rowid').get().path_json)[0];
    return [x, y].map((one) => Math.round(one * 1000));
  };
  const minus = (a, b) => a.map((one, i) => one - b[i]);
  const before = stored(fx);
  const was = { b: fx.at('b'), c: fx.at('c'), line: lineAt() };
  await fx.press('layout');
  await fx.press('tidy-tidy_grid');
  await rest();
  const by = minus(fx.at('b'), was.b);
  assert.notDeepEqual(by, [0, 0]);
  assert.deepEqual(minus(fx.at('c'), was.c), by);
  assert.deepEqual(minus(lineAt(), was.line), by);
  assert.ok(noneOnAnother(['a', 'b', 'c', 'd'].map((id) => boxAt(...fx.at(id), 100, 50))));
  await fx.pressKey('z', { target: null });
  await rest();
  assert.equal(stored(fx), before, 'one step of Undo');
});

test('items that an area only lists are tidied too, and get their place in one step of Undo', async (t) => {
  const fx = await openRealScreen(t, 'garden', { area: true });
  const properties_json = { _legacy_collection: 'items', _legacy_id: 'listed' };
  fx.repo.createNode({
    id: 'listed',
    role: 'element',
    kind: 'note',
    title: 'Listed',
    topic: 'garden',
    properties_json,
  });
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  await rest();
  assert.ok(itemOf(fx, 'listed'));
  assert.equal(placeOf(fx, 'listed', 'garden'), undefined);
  const before = stored(fx);
  const asked = [];
  fx.before = (method, at) =>
    void (method === 'GET' || asked.push(`${method} ${at.split('?')[0].split('/research')[1]}`));
  await fx.press('layout');
  await fx.press('tidy-tidy_grid');
  await rest();
  assert.deepEqual(asked, ['POST /groups/size']);
  assert.ok(Number.isFinite(placeOf(fx, 'listed', 'garden')?.x));
  await fx.pressKey('z');
  await rest();
  assert.equal(stored(fx), before);
});

test('beside an assistant it says where a canvas can be tidied, and changes nothing', async (t) => {
  const fx = await openRealScreen(t, 'garden', { assistant: true });
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  const before = stored(fx);
  const said = [];
  await tidyMap({ ...fx.ws.inner(), setStatus: (text) => said.push(text) }, 'tidy_grid');
  assert.deepEqual(said, ['A canvas can only be tidied in ThoughtKnot itself.']);
  assert.equal(stored(fx), before);
});

test('an item that is minimised before it had a place on the canvas is named so in Undo', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  await rest();
  assert.equal(placeOf(fx, 'diary', 'garden').x, null);
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-mini');
  await rest();
  assert.ok(Number.isFinite(placeOf(fx, 'diary', 'garden').x));
  fx.ws.inner().doc.activeElement?.blur?.();
  await fx.pressKey('z');
  await rest();
  assert.match(fx.said(), /Undone: Minimised/);
});

test('a canvas inside another note shows as a picture of it, so nothing on it is moved from there', async (t) => {
  const fx = await openBoard(t);
  fx.repo.createPlacement({ parent_id: 'jobs', child_id: 'wall', order_idx: 9 });
  await fx.ws.load();
  await rest();
  const wall = itemOf(fx, 'wall') ?? fx.all().find((el) => el.classList.contains('tk-map-preview-foot'));
  assert.ok(wall);
  assert.equal(itemOf(fx, 'a'), undefined);
});
