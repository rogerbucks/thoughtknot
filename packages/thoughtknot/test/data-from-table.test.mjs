// "Data from" a data table (#3841): a view of a note that shows its rows, on the real routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { dropRules } from '../src/core-repo-view-rules.mjs';
import { openData } from './data-table-fixture.mjs';

const ME = { actorKind: 'human', actorId: 'human' };
const rows = (fx, owner) =>
  fx.db.db
    .prepare('SELECT * FROM view_overrides WHERE owner_id = ? AND deleted_at IS NULL ORDER BY rowid')
    .all(owner)
    .map((row) => ({ ...row, deltas: JSON.parse(row.deltas_json) }));
const filter = (value) => ({ any: false, rules: [{ id: 'rule-0', field: 'c_1', part: null, op: 'has', value, to: null }] }); // prettier-ignore

/** The note "plan" with one item, and a view of it that shows the table "Plants". */
async function start(t, more = {}) {
  const fx = await openData(t, { at: 'garden', width: 1440, ...more });
  const note = (id, role) => fx.repo.createNode({ id, role, kind: 'note', title: id, topic: 'garden' }, ME);
  note('plan', 'container');
  note('own', 'element');
  fx.repo.createPlacement({ parent_id: 'plan', child_id: 'own', order_idx: 0 }, ME);
  await fx.ws.load();
  const open = async (id) => {
    fx.ws.inner().openNote(id);
    await fx.settle();
    await fx.settle();
  };
  const press = async (key) => {
    assert.ok(key.startsWith('view-') || fx.byKey(key), `there is a button ${key}`);
    await fx.press(key);
    await fx.settle();
    await fx.settle();
  };
  const { setOptions } = await import('../web/note-options.js');
  // As the table itself asks for it.
  const set = async (change) => {
    await setOptions(fx.ws.inner(), fx.id, () => change);
    await fx.settle();
    await fx.settle();
  };
  const board = () => fx.all().findLast((el) => el.classList.contains('tk-dtv'));
  await open('plan');
  await press('view-add');
  await press('view-data-from');
  await press(`from-note-${fx.id}`);
  return Object.assign(fx, { open, pressKeyed: press, set, board });
}

test('a view of a note can show the rows of a data table, and nothing is copied or moved', async (t) => {
  const fx = await start(t);
  const [view] = rows(fx, 'app:view');
  assert.deepEqual([view.target_container_id, view.deltas.from, view.name], ['plan', fx.id, 'Plants']);
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
  assert.match(fx.words(fx.byKey('data-from')), /Plants/);
  const places = fx.db.db.prepare('SELECT parent_id FROM placements WHERE child_id = ? AND deleted_at IS NULL').pluck();
  assert.deepEqual(places.all(fx.id), ['garden']);
  await fx.pressKeyed('view-first');
  assert.equal(fx.table(), undefined);
});

test('its filter and its layout are those of the view, and the table itself stays as it was', async (t) => {
  const fx = await start(t);
  await fx.set({ filter: filter('Fern') });
  assert.deepEqual(fx.column('Plant'), ['Fern']);
  assert.equal(rows(fx, 'app:draft')[0].target_container_id, 'plan');
  assert.equal(rows(fx, 'app:options').length, 0);
  const { pickLayout } = await import('../web/note-layout-keep.js');
  pickLayout(fx.ws.inner(), 'board');
  await fx.settle();
  await fx.settle();
  assert.match(fx.words(fx.board()), /South.*Fern/);
  assert.doesNotMatch(fx.words(fx.board()), /Rose/);
  assert.match(fx.words(fx.board()), /Sort and filter 1/);
  await fx.pressKeyed('view-save');
  await fx.open(fx.id);
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
});

test('the picker has only what rows can show, and a layout of notes becomes a table', async (t) => {
  const fx = await start(t);
  await fx.pressKeyed('layout');
  const keys = fx
    .all(fx.ws.inner().screen.body.layout)
    .flatMap((el) => /^layout-(.+)$/.exec(el.dataset.k ?? '')?.[1] ?? []);
  const only = [...new Set(keys)].filter((one) => one !== 'close').sort();
  assert.deepEqual(only, ['board', 'calendar', 'chart', 'pivot', 'schedule', 'table']);
  // A view of notes that turns to the table, with a filter that is about notes.
  await fx.pressKeyed('view-first');
  await fx.pressKeyed('view-add');
  await fx.tap(fx.all(fx.ws.inner().screen.body['add-view']).find((el) => el.dataset.k === 'layout-gallery'));
  await fx.settle();
  const { setOptions } = await import('../web/note-options.js');
  const about = { id: 'rule-0', field: 'name', part: null, op: 'has', value: 'nothing', to: null };
  await setOptions(fx.ws.inner(), 'plan', () => ({ filter: { any: false, rules: [about] } }));
  const { showFrom } = await import('../web/note-view-jobs.js');
  await showFrom(fx.ws.inner(), fx.id, 'Plants');
  await fx.settle();
  await fx.settle();
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
});

test('what is typed in the view is kept in the table, and a new item goes in the note itself', async (t) => {
  const fx = await start(t);
  await fx.type(0, 'Plant', 'Tulip');
  await fx.settle();
  assert.equal((await fx.read())[0].c_1, 'Tulip');
  const { whereToAdd } = await import('../web/stage2-slash-actions.js');
  assert.equal(whereToAdd(fx.ws.inner().local).id, 'plan');
  assert.equal(fx.byKey('add'), undefined);
});

test('a dated copy of such a view is one of the table, with its filter and its layout', async (t) => {
  const fx = await start(t);
  await fx.set({ filter: filter('Rose') });
  const { copyNow } = await import('../web/kept-copy.js');
  const { openView } = await import('../web/note-views.js');
  const ctx = fx.ws.inner();
  const copy = await copyNow(ctx, 'plan', openView(ctx, 'plan'));
  assert.deepEqual([copy.to, copy.as, copy.look.filter.rules[0].value], [fx.id, 'table', 'Rose']);
});

test('a column that goes for good takes along what these views say of it, and their history', async (t) => {
  const fx = await start(t);
  await fx.set({ filter: filter('Secret word') });
  const all = () =>
    fx.db.db
      .prepare(
        "SELECT deltas_json FROM view_overrides UNION ALL SELECT diff_json FROM revisions WHERE table_name = 'view_overrides'",
      ) // prettier-ignore
      .pluck()
      .all()
      .join();
  assert.match(all(), /Secret word/);
  dropRules(fx.db.db, fx.id, ['c_2']);
  assert.match(all(), /Secret word/, 'another column says nothing of it');
  dropRules(fx.db.db, fx.id, ['c_1']);
  assert.doesNotMatch(all(), /Secret word/);
});

test('a column of one table leaves the views of another alone, also where the two have the same name for it', async (t) => {
  const fx = await start(t);
  await fx.set({ filter: filter('Mine') });
  dropRules(fx.db.db, 'another-table', ['c_1']);
  assert.match(rows(fx, 'app:draft')[0].deltas_json, /Mine/);
});

test('a view that goes to another table starts without the filter of the first, and keeps no word of it', async (t) => {
  const fx = await start(t);
  const columns = [{ name: 'Hive', kind: 'text' }];
  const made = await fx.ask([
    { op: 'create_table', as: 'bees', title: 'Bees', in: 'garden', columns },
    { op: 'add_rows', table: '$bees', columns: [{ id: 'c_1', kind_rev: 1 }], rows: [['Oak'], ['Elm']] },
  ]);
  await fx.ws.load();
  await fx.settle();
  await fx.set({ filter: filter('Secret word') });
  await fx.pressKeyed('view-save');
  const to = async (id) => {
    await fx.pressKeyed('data-from');
    await fx.pressKeyed(`from-note-${id}`);
  };
  const bees = made.answers[0].table;
  await to(bees);
  const hives = () => fx.all(fx.table()).flatMap((el) => (el.classList.contains('tk-t-text') ? [el._text] : []));
  assert.ok(hives().includes('Oak') && hives().includes('Elm'), 'all rows show');
  // Back at what was saved, nothing is left to save.
  await to(fx.id);
  assert.equal(rows(fx, 'app:draft').length, 0);
  await to(bees);
  await fx.pressKeyed('view-save');
  dropRules(fx.db.db, fx.id, ['c_1']);
  const text = "SELECT deltas_json FROM view_overrides UNION ALL SELECT diff_json FROM revisions WHERE table_name = 'view_overrides'"; // prettier-ignore
  assert.doesNotMatch(fx.db.db.prepare(text).pluck().all().join(), /Secret word/);
  assert.equal(rows(fx, 'app:view')[0].deltas.from, bees);
});
