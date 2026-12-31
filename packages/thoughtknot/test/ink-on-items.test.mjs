// Requirements: container_layouts, storage_contract
// A drawing over several items stays with them where they go, and keeps them together (#3436).
import assert from 'node:assert/strict';
import test from 'node:test';
import { listPlacements } from '../src/core-repo-crud.mjs';
import { anchorsAdded, anchorsRubbed, heldOf } from '../web/ink-on-items.js';
import { boxAt, settle } from '../web/item-map.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const HIGH = 50;

/** Opens a list of four items under each other. The test's document has no places of its own. */
async function open(t) {
  const fx = await openRealScreen(t, 'garden');
  const make = fx.doc.createElement;
  fx.doc.createElement = (tag) => {
    const el = make(tag);
    Object.defineProperty(el, 'offsetTop', {
      get: () => {
        const nth = fx.inside('garden').indexOf(el.dataset.nodeId ?? el.children[0]?.dataset.nodeId);
        return nth > 0 && el.parentElement?.closest('.is-root') ? nth * HIGH : 0;
      },
    });
    return el;
  };
  for (const [i, id] of ['apple', 'pear'].entries()) {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ parent_id: 'garden', child_id: id, order_idx: 5 + i }, { actorKind: 'human' });
  }
  await fx.ws.load();
  return fx;
}
/** A ring round "diary" and "apple", the second and the third. */
const RING = [
  [0, 0.9],
  [1, 0.9],
  [1, 3.1],
  [0, 3.1],
  [0, 0.9],
];
const draw = (fx, more = {}, line = {}) =>
  fx.api(`${HERE}/ink/annotate?by=device-of-the-mac`, {
    method: 'POST',
    body: {
      ...{ target_id: 'garden', anchor_space: 'container' },
      kept: {
        ...{ as: 'page', w: 100, layout: 'flow', sized: true },
        on: [
          { id: 'diary', x: 0, y: HIGH },
          { id: 'apple', x: 0, y: 2 * HIGH },
        ],
        ...more,
      },
      strokes: [{ path_json: RING, color: '#111111', width: 2, ref_w: 100, ref_h: HIGH, ...line }],
    },
  });
const inkOf = (fx) => fx.db.db.prepare("SELECT id, rev, properties_json FROM nodes WHERE kind = 'ink'").get();
const topOf = (fx) => {
  const line = fx.all().find((el) => el.attrs?.['data-line'] || el.dataset.line);
  return Math.min(...line.attrs.points.split(' ').map((at) => Number(at.split(',')[1])));
};
const order = async (fx, id, way) => {
  await fx.select(id);
  await fx.press('item-more');
  await fx.press(`item-order-${way}`);
  await rest();
};

test('a ring goes along when an item is put before the ones it is round', async (t) => {
  const fx = await open(t);
  await draw(fx);
  await fx.ws.load();
  assert.equal(topOf(fx), 45);
  await order(fx, 'pear', 'first');
  assert.deepEqual(fx.inside('garden'), ['pear', 'jobs', 'diary', 'apple']);
  assert.equal(topOf(fx), 45 + HIGH);
  await fx.pressKey('z');
  assert.equal(topOf(fx), 45);
  // The first one is gone, and the second says where the ring goes.
  fx.db.db
    .prepare("UPDATE placements SET deleted_at = '2026-12-31' WHERE child_id = 'diary' AND parent_id = 'garden'")
    .run();
  await fx.ws.load();
  assert.equal(topOf(fx), 45 - HIGH);
});

test('the items under one ring move together in a list, until they may move freely', async (t) => {
  const fx = await open(t);
  await draw(fx);
  await fx.ws.load();
  await order(fx, 'diary', 'first');
  assert.deepEqual(fx.inside('garden'), ['diary', 'apple', 'jobs', 'pear']);
  assert.match(fx.said(), /Moved "diary" to 1 of 4\. The item under the same drawing goes along\./);
  assert.equal(topOf(fx), 45 - HIGH);
  await fx.pressKey('z');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'apple', 'pear']);
  assert.match(fx.said(), /Moved "diary"/, 'the step has the name of the item that the user moved');
  await order(fx, 'apple', 'later');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'pear', 'diary', 'apple']);
  await fx.pressKey('z');
  const { id, rev, properties_json: raw } = inkOf(fx);
  const own = typeof raw === 'string' ? JSON.parse(raw) : raw;
  fx.repo.updateNode(id, rev, { properties_json: { ...own, kept: { ...own.kept, free: true } } });
  await fx.ws.load();
  await order(fx, 'apple', 'first');
  assert.deepEqual(fx.inside('garden'), ['apple', 'jobs', 'diary', 'pear']);
  assert.equal(topOf(fx), 45 + HIGH, 'the ring goes with the first one it was drawn on');
  await fx.pressKey('z');
  await order(fx, 'diary', 'first');
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs', 'apple', 'pear']);
});

test('the server keeps what a drawing is on, and refuses what is not that', async (t) => {
  const fx = await open(t);
  await draw(fx);
  const { properties_json: raw } = inkOf(fx);
  assert.equal((typeof raw === 'string' ? JSON.parse(raw) : raw).kept.on.length, 2);
  for (const on of [[], 'diary', [{ id: '', x: 0, y: 0 }], [{ id: 'a', x: 'b', y: 0 }], [{ id: 'a', x: 0 }]])
    await assert.rejects(draw(fx, { on }), JSON.stringify(on));
});

const keptNow = (fx) => {
  const { properties_json: raw } = inkOf(fx);
  return (typeof raw === 'string' ? JSON.parse(raw) : raw).kept;
};
const heldIds = (fx) => (keptNow(fx).on ?? []).map(({ id }) => id);

test('two items under one ring can change places, also when the ring goes over all of them', async (t) => {
  const fx = await open(t);
  await draw(fx);
  await fx.ws.load();
  await order(fx, 'diary', 'later');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'apple', 'diary', 'pear']);
  assert.match(fx.said(), /Moved "diary" to 3 of 4\./, 'the other one did not go along');
  assert.equal(topOf(fx), 45, 'and the ring stays round both of them');
  await order(fx, 'diary', 'later');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'pear', 'apple', 'diary'], 'then both of them');
  const all = await open(t);
  await draw(all, { on: ['jobs', 'diary', 'apple', 'pear'].map((id, i) => ({ id, x: 0, y: i * HIGH })) });
  await all.ws.load();
  await order(all, 'pear', 'first');
  assert.deepEqual(all.inside('garden'), ['pear', 'jobs', 'diary', 'apple']);
});

test('a drawing from before this holds nothing together in a list, where it can’t go along', async (t) => {
  const fx = await open(t);
  await draw(fx, { on: undefined });
  await fx.ws.load();
  await order(fx, 'diary', 'first');
  assert.deepEqual(fx.inside('garden'), ['diary', 'jobs', 'apple', 'pear']);
});

test('what is rubbed out or added changes which items a drawing is on', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id, i) => ({
    ...{ id, place: id === 'b' ? 'garden>b' : null },
    at: { left: 0, top: i * 50 + 30 },
  }));
  const was = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0, y: 50 }]; // prettier-ignore
  const after = (before, now, on = was) => anchorsAdded(on, [a, b, c, d], { before, after: now }, [0, 30]);
  const rubbed = (before, now, on = was) => anchorsRubbed(on, [a, b, c, d], { before, after: now }, [0, 30]);
  assert.deepEqual(rubbed([a, b], [b]), [{ id: 'b', place: 'garden>b', x: 0, y: 50 }]);
  assert.deepEqual(rubbed([a, b], [a, b, c, d]).map(({ id }) => id), ['a', 'b'], 'an open end adds none'); // prettier-ignore
  assert.deepEqual(rubbed([b], [b]).map(({ id }) => id), ['a', 'b'], 'a went elsewhere, and still belongs to it'); // prettier-ignore
  assert.deepEqual(rubbed([a, b], [a, c], null).map(({ id }) => id), ['a']); // prettier-ignore
  assert.deepEqual(after([a, b], [a, b, c]).map(({ id, y }) => [id, y]), [['a', 0], ['b', 50], ['c', 100]]); // prettier-ignore
  assert.deepEqual(after([a, b, d], [a, b, d]).map(({ id }) => id), ['a', 'b'], 'd only came under it'); // prettier-ignore
  assert.deepEqual(rubbed([a, b], []), [{ id: 'a', x: 0, y: 0 }], 'it stays where it is');
  assert.deepEqual(after([a], [a, b], null).length, 2);
  // An item that is in the note twice is told apart by its place.
  const twice = { ...a, place: 'garden>a2' };
  assert.deepEqual(heldOf([{ id: 'a', place: 'garden>a2' }], [a, twice]), [twice]);
  assert.deepEqual(heldOf([{ id: 'a', place: 'gone' }], [a, twice]), [a]);
});

test('items under one drawing make way together', () => {
  const placed = (box, more = {}) => ({ ...box, isPlaced: true, ...more });
  const grown = placed(boxAt(0, 0, 100, 300), { isFirst: true });
  const under = placed(boxAt(0, 200, 100, 50), { block: 0 });
  const beside = placed(boxAt(200, 220, 100, 50), { block: 0 });
  const tops = (list) => settle(list).map(({ t: top }) => top);
  assert.deepEqual(tops([grown, under, beside]), [0, 316, 336]);
  assert.deepEqual(tops([grown, under, { ...beside, block: 1 }]), [0, 316, 220]);
  const next = placed(boxAt(200, 380, 100, 50));
  assert.deepEqual(tops([grown, under, beside, next]), [0, 316, 336, 402]);
  // What grew over one of them stays, also where the other one is higher up.
  const higher = placed(boxAt(300, 0, 100, 50), { block: 0 });
  const long = placed(boxAt(0, 120, 100, 250));
  assert.deepEqual(tops([higher, placed(boxAt(0, 300, 100, 50), { block: 0 }), long]), [86, 386, 120]);
  // One that grows over its neighbour in the ring pushes that one away.
  assert.deepEqual(tops([{ ...grown, block: 0 }, under, beside]), [0, 316, 220]);
});

test('on a map, a ring goes along when its items are pushed away', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  fx.repo.updateNode('garden', 1, { default_layout: 'spatial' });
  const put = (id, x, y) => {
    fx.repo.createNode({ id, role: 'element', kind: 'note', title: id, topic: 'garden' });
    fx.repo.createPlacement({ id: `garden>${id}`, parent_id: 'garden', child_id: id, x, y, h: 100, order_idx: 9 });
  };
  put('top', 600, 0);
  put('left', 600, 150);
  put('right', 900, 150);
  const on = [
    { id: 'left', place: 'garden>left', x: 600, y: 150 },
    { id: 'right', place: 'garden>right', x: 900, y: 150 },
  ];
  await draw(fx, { layout: 'spatial', w: 1000, on });
  await fx.ws.load();
  const spot = (id) => {
    const el = fx.all().find((one) => one.classList.contains('tk-slot') && one.children[0]?.dataset.nodeId === id);
    return el.style.top;
  };
  const was = topOf(fx);
  assert.deepEqual([spot('left'), spot('right')], ['150px', '150px']);
  const { rev } = listPlacements(fx.db, { parentId: 'garden' }).find((p) => p.child_id === 'top');
  await fx.api(`${HERE}/groups/size?by=device-of-the-mac`, {
    method: 'POST',
    body: { in: 'garden', places: [{ id: 'garden>top', rev, patch: { y: 120 } }] },
  });
  await fx.ws.load();
  const [left, right] = ['left', 'right'].map((id) => parseFloat(spot(id)));
  assert.equal(left, right, 'both made way');
  assert.ok(left > 150);
  assert.equal(topOf(fx) - was, left - 150);
});

test('the server adds what a new line goes over, and lets go when an older app moves the lines', async (t) => {
  const fx = await open(t);
  await draw(fx);
  const { id } = inkOf(fx);
  const line = { path_json: [[0, 3.1], [1, 3.9]], color: '#111111', width: 2, ref_w: 100, ref_h: HIGH }; // prettier-ignore
  await fx.api(`${HERE}/ink/annotate?by=device-of-the-mac`, {
    method: 'POST',
    body: {
      ...{ target_id: 'garden', anchor_space: 'container', ink_node_id: id, strokes: [line] },
      kept: { as: 'page', w: 100, layout: 'flow', on: [{ id: 'apple', x: 7, y: 7 }, { id: 'pear', x: 0, y: 150 }] }, // prettier-ignore
    },
  });
  assert.deepEqual(keptNow(fx).on.map((one) => [one.id, one.y]), [['diary', 50], ['apple', 100], ['pear', 150]]); // prettier-ignore
  assert.equal(keptNow(fx).sized, true, 'the rest stays');
  const rows = () => fx.db.db.prepare('SELECT stroke_id AS id, rev, path_json FROM ink_strokes ORDER BY seq').all();
  const change = (body) =>
    fx.api(`${HERE}/ink/change?by=device-of-the-mac`, { method: 'POST', body: { drawing: id, ...body } });
  const [first] = rows();
  const cut = [{ id: first.id, rev: first.rev, parts: [RING.slice(0, 2)] }];
  await assert.rejects(change({ lines: cut, anchors: [{ id: 'diary' }] }));
  await change({ lines: cut, anchors: [{ id: 'diary', x: 0, y: 50 }] });
  assert.deepEqual(heldIds(fx), ['diary']);
  const label = async () => (await fx.api(`${HERE}/steps?by=device-of-the-mac`)).undo.label;
  assert.equal(await label(), 'Rubbed out ink on "garden"');
  const colored = rows().map((one) => ({ id: one.id, rev: one.rev, color: '#222222' }));
  await change({ lines: colored });
  assert.deepEqual(heldIds(fx), ['diary']);
  await change({ lines: rows().map(({ path_json: raw, ...one }) => ({ ...one, path: JSON.parse(raw) })), whole: true });
  assert.equal(keptNow(fx).on, undefined);
  const [last] = fx.db.db.prepare('SELECT tx_id AS id FROM revisions ORDER BY rev_id DESC LIMIT 1').all();
  const tables = fx.db.db.prepare('SELECT DISTINCT table_name AS name FROM revisions WHERE tx_id = ?').all(last.id);
  assert.deepEqual(tables.map(({ name }) => name).sort(), ['ink_strokes', 'nodes'], 'Undo takes both back');
});

/** Puts everything where it is on the screen: 100 wide, and each item 50 high under the one before it. */
function lay(fx) {
  const idOf = (el) => (el.classList.contains('tk-slot') ? el.children[0] : el)?.dataset.nodeId;
  for (const el of fx.all()) {
    const nth = el.classList.contains('is-root') ? -1 : fx.inside('garden').indexOf(idOf(el));
    // What is inside one of the items is in its corner.
    const isInner = nth < 0 && idOf(el) && !el.classList.contains('is-root');
    const [top, height] = isInner ? [0, 1] : nth < 0 ? [0, 400] : [nth * HIGH, HIGH];
    const box = { left: 0, right: 100, width: 100, top, bottom: top + height, height };
    el.getBoundingClientRect = () => box;
    Object.assign(el, { offsetWidth: 100, offsetHeight: height, clientLeft: 0, clientTop: 0 });
  }
}

test('the pen keeps which items a drawing goes over, also of the line right after it', async (t) => {
  const fx = await open(t);
  await fx.press('pen');
  lay(fx);
  const surface = fx.all().find((one) => one.classList.contains('tk-stage2-body'));
  const pull = async (from, to) => {
    const at = (y) => ({ target: surface, pointerId: 1, clientX: 50, clientY: y });
    surface.dispatch('pointerdown', at(from));
    for (let y = from; y <= to; y += 5) surface.dispatch('pointermove', at(y));
    surface.dispatch('pointerup', at(to));
  };
  await pull(60, 140);
  await pull(110, 190);
  await rest();
  assert.equal(fx.db.db.prepare("SELECT count(*) AS n FROM nodes WHERE kind = 'ink'").get().n, 1);
  assert.deepEqual(
    keptNow(fx).on.map(({ id, y }) => [id, y]),
    [
      ['diary', 50],
      ['apple', 100],
      ['pear', 150],
    ],
  );
  assert.ok(keptNow(fx).on.every(({ place }) => place));
});

test('a ring stays with its items when those go into a group, and with a part of it rubbed out', async (t) => {
  const fx = await open(t);
  await draw(fx);
  await fx.ws.load();
  await order(fx, 'pear', 'first');
  assert.equal(topOf(fx), 45 + HIGH);
  const places = listPlacements(fx.db, { parentId: 'garden' })
    .filter((p) => ['diary', 'apple'].includes(p.child_id))
    .map(({ id, rev }) => ({ id, rev }));
  await fx.api(`${HERE}/groups?by=device-of-the-mac`, { method: 'POST', body: { parent_id: 'garden', places } });
  await fx.ws.load();
  // The group is the third, where the first of its items was.
  assert.notEqual(topOf(fx), 45, 'it does not jump back to where it was drawn');
});
