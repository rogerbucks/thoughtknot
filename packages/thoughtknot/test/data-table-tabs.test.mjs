// A data table with views (#3851): tabs with their own filter, order and layout, on the real routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openData } from './data-table-fixture.mjs';

const rows = (fx, owner) =>
  fx.db.db
    .prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .all(owner)
    .map((row) => ({ ...row, deltas: JSON.parse(row.deltas_json) }));
const filter = (value) => ({ any: false, rules: [{ id: 'rule-0', field: 'c_1', part: null, op: 'has', value, to: null }] }); // prettier-ignore

async function start(t, more = {}) {
  const fx = await openData(t, { at: 'table', ...more });
  const press = async (key) => {
    assert.ok(key.startsWith('view-') || fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await fx.settle();
  };
  const { setOptions } = await import('../web/note-options.js');
  const set = async (change) => {
    await setOptions(fx.ws.inner(), fx.id, () => change);
    await fx.settle();
    await fx.settle();
  };
  const add = async (layout) => {
    await press('view-add');
    await fx.tap(fx.all(fx.ws.inner().screen.body['add-view']).find((el) => el.dataset.k === `layout-${layout}`));
    await fx.settle();
  };
  const board = () => fx.all().findLast((el) => el.classList.contains('tk-dtv'));
  return Object.assign(fx, { pressKeyed: press, set, add, board });
}

test('a table opens as it always did, with one tab, and its picker has only what rows can show', async (t) => {
  const fx = await start(t);
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
  assert.match(fx.words(fx.byKey('view-first')), /Table/);
  await fx.pressKeyed('layout');
  const keys = fx
    .all()
    .flatMap((el) => /^layout-(.+)$/.exec(el.dataset.k ?? '')?.[1] ?? [])
    .filter((one) => one !== 'close');
  assert.deepEqual([...new Set(keys)].sort(), ['board', 'calendar', 'chart', 'pivot', 'schedule', 'table']);
});

test('a filter in a view is a draft of it, and the first tab still has all rows', async (t) => {
  const fx = await start(t);
  await fx.add('table');
  await fx.set({ filter: filter('Fern') });
  assert.deepEqual(fx.column('Plant'), ['Fern']);
  assert.equal(rows(fx, 'app:draft')[0].deltas.filter.rules[0].value, 'Fern');
  assert.equal(rows(fx, 'app:options').length, 0);
  await fx.pressKeyed('view-save');
  assert.equal(rows(fx, 'app:draft').length, 0);
  await fx.pressKeyed('view-first');
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
});

test('a view can be a board of the rows, with the filter above it', async (t) => {
  const fx = await start(t);
  await fx.add('board');
  await fx.settle();
  assert.match(fx.words(fx.board()), /North.*Rose.*South.*Fern/);
  await fx.set({ filter: filter('Rose') });
  assert.doesNotMatch(fx.words(fx.board()), /Fern/);
  assert.match(fx.words(fx.board()), /Sort and filter 1/);
  assert.equal(rows(fx, 'app:view')[0].deltas.layout, 'board');
  await fx.pressKeyed('view-first');
  assert.equal(fx.board(), undefined);
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
});

test('another layout on the first tab is a draft, and the saved one is kept with the table', async (t) => {
  const fx = await start(t);
  const { pickLayout } = await import('../web/note-layout-keep.js');
  pickLayout(fx.ws.inner(), 'board');
  await fx.settle();
  await fx.settle();
  assert.ok(fx.board());
  assert.equal(rows(fx, 'app:draft')[0].deltas.layout, 'board');
  await fx.pressKeyed('view-save');
  assert.ok(fx.board());
  assert.equal(fx.repo.getNode(fx.id).default_layout, 'board');
});

test('a dated copy of a view of a table keeps its filter and its layout', async (t) => {
  const fx = await start(t);
  await fx.add('board');
  await fx.set({ filter: filter('Rose') });
  const { copyNow } = await import('../web/kept-copy.js');
  const { openView } = await import('../web/note-views.js');
  const ctx = fx.ws.inner();
  const copy = await copyNow(ctx, fx.id, openView(ctx, fx.id));
  assert.deepEqual([copy.to, copy.as, copy.look.filter.rules[0].value], [fx.id, 'board', 'Rose']);
});

test('a filter that is changed just before another tab opens stays with its own view, and so does the order', async (t) => {
  const fx = await start(t);
  await fx.add('table');
  await fx.set({ filter: filter('Fern'), sort: [{ field: 'c_1', part: null, down: true }] });
  await fx.pressKeyed('view-save');
  const { changeFilter } = await import('../web/data-table-filter.js');
  const { sortByOne } = await import('../web/data-table-order.js');
  const { showView } = await import('../web/note-view-jobs.js');
  const ctx = fx.ws.inner();
  const model = { id: fx.id, fields: [{ id: 'c_1', name: 'Plant', kind: 'text' }] };
  void changeFilter({ ctx, model }, (now) => ({ ...now, rules: [{ ...now.rules[0], value: 'Mint' }] }));
  void sortByOne({ ctx, model }, model.fields[0], false);
  showView(ctx, 'first');
  await fx.settle();
  await fx.settle();
  const [{ deltas }, ...more] = rows(fx, 'app:draft');
  assert.deepEqual([deltas.filter.rules[0].value, deltas.sort[0].down, more.length], ['Mint', false, 0]);
  assert.equal(rows(fx, 'app:options').length, 0);
});

test('a row that is dragged to another day leaves nothing to save on its tab', async (t) => {
  const columns = [
    { name: 'Job', kind: 'text' },
    { name: 'From', kind: 'date' },
    { name: 'Until', kind: 'date' },
  ];
  const fx = await start(t, { columns, rows: [['Dig', '2026-03-02', '2026-03-04']] });
  await fx.add('calendar');
  for (let n = 0; n < 4; n += 1) await fx.settle();
  const item = fx.all().find((el) => el.dataset.k?.startsWith('data-item-'));
  const day = fx.all().find((el) => el.classList.contains('tk-day') && el.children[0].dataset.group === '2026-03-10');
  await fx.point('pointerdown', item);
  await fx.point('pointermove', day, { clientX: 40, clientY: 40 });
  await fx.point('pointerup', day, { clientX: 40, clientY: 40 });
  for (let n = 0; n < 4; n += 1) await fx.settle();
  assert.equal((await fx.read())[0].c_2, '2026-03-10');
  assert.equal(rows(fx, 'app:draft').length, 0);
  assert.equal(rows(fx, 'app:view')[0].deltas.dates.start, 'c_2');
});
