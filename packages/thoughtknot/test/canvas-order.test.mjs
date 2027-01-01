// Requirements: container_layouts, storage_contract
// The reading order of a canvas, and that going between Canvas and Document changes nothing that is stored (#3528).
import assert from 'node:assert/strict';
import test from 'node:test';
import { shiftOf } from '../web/ink-on-items.js';
import { canvasOf, reachOnMap, roomBefore, spotOf } from '../web/item-place.js';
import { changeSort, optionsOf } from '../web/note-options.js';
import { NAME } from '../web/note-rules.js';
import { PLACE, readingOrder } from '../web/note-sort.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 50) => new Promise((resolve) => setTimeout(resolve, ms));

test('a canvas is read from the top down, and along each row, also when a row is not quite level', () => {
  const at = (id, x, y, h) => ({ id, x, y, h });
  const all = [
    at('d', 40, 300),
    at('b', 300, 40),
    at('a', 40, 60),
    at('c', 600, 20),
    at('up', 900, -200),
    { id: 'new' },
  ];
  const read = (isTurned) => [...readingOrder(all, isTurned).keys()].map((p) => p.id).join(' ');
  assert.equal(read(false), 'up a b c d');
  assert.equal(read(true), 'up c b a d', 'from right to left');
  assert.equal([...readingOrder([at('tall', 40, 0, 600), at('beside', 400, 250)]).keys()][1].id, 'beside');
});

async function openCanvas(t) {
  const fx = await openRealScreen(t, 'garden');
  const put = fx.db.db.prepare("UPDATE placements SET x = ?, y = ? WHERE parent_id = 'garden' AND child_id = ?");
  put.run(40, 500, 'jobs');
  put.run(40, 40, 'diary');
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { default_layout: 'spatial' });
  await fx.ws.load();
  // The panel can still be open.
  fx.choose = async (key) => {
    if (!fx.byKey(key)) await fx.press('layout');
    await fx.press(key);
    await rest();
  };
  fx.shown = () =>
    fx
      .all(fx.all().find((el) => el.classList.contains('is-root')))
      .filter((el) => ['jobs', 'diary'].includes(el.dataset?.nodeId))
      .map((el) => el.dataset.nodeId);
  fx.stored = () =>
    JSON.stringify(
      ['nodes', 'placements', 'view_overrides', 'ink_strokes'].map((table) =>
        // Which layout is kept is meant to change, and with it the version of the note.
        fx.db.db
          .prepare(
            `SELECT * FROM ${table} ${table === 'view_overrides' ? 'WHERE deleted_at IS NULL' : ''} ORDER BY rowid`,
          )
          .all()
          .map((row) => (table === 'nodes' ? { ...row, rev: 0, updated_at: '', updated_by_kind: '' } : row)),
      ),
    );
  return fx;
}

test('Document and Canvas show the same items, and going between them only changes which one is kept', async (t) => {
  const fx = await openCanvas(t);
  const before = fx.stored();
  for (const layout of ['document', 'spatial', 'flow', 'spatial']) {
    await fx.choose(`layout-${layout}`);
    await rest();
    assert.deepEqual(fx.shown(), ['jobs', 'diary'], `${layout} keeps the order that the user made`);
  }
  assert.equal(fx.stored(), before);
});

test('the reading order can follow the places, and then goes for Document too, until the user moves something', async (t) => {
  const fx = await openCanvas(t);
  await fx.choose('order-places');
  await rest();
  assert.equal(optionsOf(fx.ws.inner(), 'garden').sort[0].field, 'place');
  assert.deepEqual(fx.shown(), ['diary', 'jobs']);
  await fx.choose('order-show');
  await rest();
  const numbers = () => fx.all().filter((el) => el.className === 'tk-canvas-no');
  assert.deepEqual(
    numbers().map((el) => [el._text, el.parentElement.children[0].dataset.nodeId]),
    [
      ['1', 'diary'],
      ['2', 'jobs'],
    ],
  );
  await fx.choose('layout-document');
  await rest();
  assert.deepEqual([fx.shown(), numbers().length], [['diary', 'jobs'], 0]);
  await fx.choose('layout-spatial');
  await rest();
  await fx.select('diary');
  await fx.press('item-more');
  await fx.press('item-order-later');
  await rest(80);
  assert.deepEqual(fx.shown(), ['jobs', 'diary']);
  assert.match(fx.said(), /"diary" is now read 2 of 2/);
  assert.deepEqual(optionsOf(fx.ws.inner(), 'garden').sort, []);
  const places = fx.db.db.prepare("SELECT x, y FROM placements WHERE parent_id = 'garden' ORDER BY y").all();
  assert.deepEqual(
    places.map(({ x, y }) => [x, y]),
    [
      [40, 40],
      [40, 500],
    ],
    'nothing on the canvas moved',
  );
  await changeSort(fx.ws.inner(), 'garden', () => [{ field: PLACE, part: null, down: true }]);
  assert.deepEqual(fx.shown(), ['jobs', 'diary'], 'also from the bottom up');
});

test('a new canvas is read in the order of its places', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  await fx.press('add');
  await fx.press('add-map');
  await rest(120);
  const { id } = fx.db.db.prepare("SELECT id FROM nodes WHERE kind = 'map' AND deleted_at IS NULL").get();
  assert.equal(optionsOf(fx.ws.inner(), id).sort[0]?.field, 'place');
  await fx.pressKey('z');
  await rest();
  assert.match(fx.said(), /Undone: Added/);
  const left = fx.db.db.prepare('SELECT count(*) AS n FROM view_overrides WHERE deleted_at IS NULL').get().n;
  assert.equal(left, 0, 'in one step');
});

test('a calm view goes back to what was tried out before it', async (t) => {
  const fx = await openCanvas(t);
  const { applyTemporaryOverride, toggleCalmMode, local } = fx.ws.inner();
  applyTemporaryOverride({ chrome: 'boxed' });
  toggleCalmMode();
  toggleCalmMode();
  assert.equal(local.activeOverride?.chrome, 'boxed');
});

test('the reading order says when it ends another sort', async (t) => {
  const fx = await openCanvas(t);
  const ctx = fx.ws.inner();
  await changeSort(ctx, 'garden', () => [{ field: NAME, part: null, down: false }]);
  await fx.ws.load();
  await fx.choose('order-show');
  for (const key of ['order-own', 'order-places']) assert.notEqual(fx.byKey(key).getAttribute('aria-checked'), 'true');
  const said = [];
  ctx.setStatus = (words) => said.push(words);
  await fx.press('order-own');
  await rest(80);
  assert.match(said.at(-1), /no longer sorted/);
});

test('along a row, a note is read the way its own name is', async (t) => {
  const fx = await openCanvas(t);
  fx.db.db.prepare("UPDATE placements SET x = 600, y = 40 WHERE parent_id = 'garden' AND child_id = 'jobs'").run();
  await fx.ws.load();
  await fx.choose('order-places');
  assert.deepEqual(fx.shown(), ['diary', 'jobs']);
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { title: 'חצר 2' });
  await fx.ws.load();
  assert.deepEqual(fx.shown(), ['jobs', 'diary']);
});

test('what is left of the start or above it gets room, and the view stays where it is', async (t) => {
  const fx = await openCanvas(t);
  const { ui } = fx.ws.inner();
  const canvas = () => canvasOf(fx.all().find((el) => el.classList.contains('is-root')));
  const put = async (x, y) => {
    fx.db.db.prepare("UPDATE placements SET x = ?, y = ? WHERE parent_id = 'garden' AND child_id = 'diary'").run(x, y);
    await fx.ws.load();
    await rest();
    const { left, top } = canvas().style;
    return [left, top];
  };
  assert.deepEqual(await put(0, 0), ['', '']);
  Object.assign(ui.scroll, { scrollLeft: 100, scrollTop: 50 });
  assert.deepEqual(await put(-300, -200), ['340px', '240px']);
  assert.deepEqual([ui.scroll.scrollLeft, ui.scroll.scrollTop], [440, 290]);
  const slot = [...canvas().children].find((one) => spotOf(one)?.l === -300);
  assert.equal(slot.style.left, '-300px', 'the item itself is where the user put it');
  assert.deepEqual(await put(0, 0), ['', '']);
  assert.deepEqual([ui.scroll.scrollLeft, ui.scroll.scrollTop], [100, 50]);
  // A drawing gets room in the same way, and the items stay.
  assert.equal(reachOnMap(canvas(), [{ l: -60, t: 10, r: 50, b: 50 }]), true);
  assert.deepEqual(roomBefore(canvas()), [100, 0]);
  assert.equal(reachOnMap(canvas(), [{ l: -60, t: 10, r: 50, b: 50 }]), false, 'nothing moved again');
});

test('a small map shows while some of the canvas is out of sight', async (t) => {
  const fx = await openCanvas(t);
  const { ui } = fx.ws.inner();
  const drawn = () => fx.all(ui.minimapHost).filter((el) => /tk-mm-(node|frame)/.test(el.attrs?.class ?? '')).length;
  assert.equal(ui.minimapHost.hidden, false);
  assert.ok(drawn() >= 2, String(drawn()));
  Object.assign(ui.scroll, { clientWidth: 5000, clientHeight: 5000 });
  ui.drawMinimap();
  assert.equal(ui.minimapHost.hidden, true);
});

test('the numbers follow the sort of the note, as Document does', async (t) => {
  const fx = await openCanvas(t);
  const numbers = () =>
    Object.fromEntries(
      fx
        .all()
        .filter((el) => el.classList.contains('tk-canvas-no'))
        .map((el) => [el.parentElement.querySelector('[data-node-id]').dataset.nodeId, el._text]),
    );
  await fx.choose('order-show');
  assert.deepEqual([numbers().jobs, numbers().diary].map(Number).sort(), [1, 2]);
  for (const down of [false, true]) {
    await changeSort(fx.ws.inner(), 'garden', () => [{ field: NAME, part: null, down }]);
    await rest();
    const { jobs, diary } = numbers();
    const isFirst = fx.repo.getNode('diary').title.localeCompare(fx.repo.getNode('jobs').title) < 0;
    assert.equal(Number(diary) < Number(jobs), isFirst !== down, JSON.stringify(numbers()));
  }
});

test('a drawing on an empty part stays there when the canvas gets room', () => {
  const canvas = { offsetLeft: 40, offsetTop: 60, classList: { contains: (name) => name === 'layout-body-spatial' } };
  const root = { children: [canvas] };
  assert.deepEqual(shiftOf(root, [], { width: 900, height: 500 }, { start: [40, 60] }), [0, 0]);
  Object.assign(canvas, { offsetLeft: 380, offsetTop: 300 });
  assert.deepEqual(shiftOf(root, [], { width: 900, height: 500 }, { start: [40, 60] }), [340, 240]);
});
