// A data table in the words of a note as a board, a calendar, a schedule, a pivot or a chart (#3542), on the real routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openData } from './data-table-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';
import { unsavedIn } from '../web/unsaved-words.js';

const core = '/api/core/research';

/** A note that shows the table "Plants" in one of these views. */
async function openView(t, as, { kept = '', options = null, before = async () => {}, ...more } = {}) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = { ...PAGE_WORDS };
  await import(`../web/mm-markdown.js?views=${Math.random()}`);
  const fx = await openData(t, { at: 'table', ...more });
  fx.doc.createTextNode = (text) => Object.assign(fx.doc.createElement('#text'), { textContent: text });
  const view = { target_container_id: fx.id, owner_id: 'app:options', deltas_json: { v: 1, ...options } };
  if (options) await fx.api(`${core}/view-overrides`, { method: 'POST', body: view });
  const copy = kept ? (await fx.api(`${core}/places/freeze`, { method: 'POST', body: { note: fx.id } })).kept : null;
  await before(fx);
  const words = `[Shown here: x](tk:note/${fx.id}?as=${as}${copy ? `&kept=${copy}` : ''})`;
  const body = { role: 'element', kind: 'note', title: 'Plan', topic: 'garden', content_json: { note: words } };
  const { node } = await fx.api(`${core}/nodes`, { method: 'POST', body });
  await fx.ws.load();
  await fx.ws.focusContainer(node.id);
  const has = (cls) => fx.all().filter((el) => el.classList?.contains(cls));
  const wrap = () => has('tk-dtv').at(-1);
  const isRead = () => wrap() && !/Reading the rows/.test(fx.words(wrap()));
  for (let n = 0; n < 40 && !isRead(); n += 1) await fx.settle();
  const said = () => fx.words(wrap());
  const item = (name) => fx.all(wrap()).find((el) => el.dataset.k?.startsWith('data-item-') && fx.words(el).includes(name)); // prettier-ignore
  const choose = async (key, value) => {
    const box = fx.all(wrap()).find((el) => el.dataset.k === `pivot-${key}`);
    box.value = value;
    box.onchange();
    for (let n = 0; n < 4; n += 1) await fx.settle();
  };
  const stored = async () => {
    const { view_overrides: rows } = await fx.api(
      `${core}/view-overrides?owner_id=app:options&target_container_id=${fx.id}`,
    );
    return typeof rows[0]?.deltas_json === 'string' ? JSON.parse(rows[0].deltas_json) : rows[0]?.deltas_json;
  };
  return Object.assign(fx, { has, wrap, said, item, choose, stored });
}
const heads = (fx) => fx.has('tk-g-head').map((el) => fx.words(el).replace(/\s+/g, ' ').trim());

test('a board puts the rows in lanes by a column with choices, and its rows are no notes', async (t) => {
  const fx = await openView(t, 'board');
  const [north, south] = heads(fx);
  assert.match(north, /North 2/);
  assert.match(south, /South 1/);
  assert.match(fx.words(fx.item('Rose')), /Price: .*12\.50/);
  assert.ok(fx.all(fx.wrap()).every((el) => el.dataset.nodeId === undefined));
  assert.equal(fx.item('Rose').getAttribute('role'), 'button');
});

test('a press on a row opens it, and a change there moves it to another lane and into the history', async (t) => {
  const fx = await openView(t, 'board');
  await fx.tap(fx.item('Rose'));
  assert.match(fx.panel('data-row'), /Plant.*Price.*Bed/);
  assert.doesNotMatch(fx.panel('data-row'), /Hold Shift/);
  const box = fx.all().find((el) => el.dataset.k === 'data-value-1-c_4');
  const [, south] = (await fx.api(`${core}/data/read`, { method: 'POST', body: { table: fx.id } })).columns[3].choices;
  box.value = south.id;
  box.onchange();
  for (let n = 0; n < 4; n += 1) await fx.settle();
  assert.match(heads(fx)[1], /South 2/);
  assert.equal((await fx.read())[0].c_4, south.id);
  await fx.pressKey('z');
  for (let n = 0; n < 4; n += 1) await fx.settle();
  assert.match(heads(fx)[1], /South 1/);
});

test('each view sorts and filters as the table does, and says how many rows that leaves', async (t) => {
  const filter = { rules: [{ id: 'a', field: 'c_1', op: 'has', value: 'e' }] };
  const fx = await openView(t, 'chart', { options: { filter, sort: [{ id: 'b', field: 'c_2', down: false }] } });
  assert.match(fx.said(), /2 of 3 rows/);
  assert.deepEqual(fx.has('tk-chart-label').map((el) => el._text), ['Fern', 'Rose']); // prettier-ignore
  await fx.tap(fx.has('tk-chart-bar-row')[0]);
  const box = fx.all().find((el) => el.dataset.k?.startsWith('data-value-'));
  assert.equal(box.value, 'Fern');
});

test('a calendar and a schedule go by a column with dates, and rows without one stand apart', async (t) => {
  const fx = await openView(t, 'schedule');
  assert.match(fx.words(fx.has('tk-sch-time')[0]), /Fern.*Rose/);
  assert.match(fx.words(fx.has('tk-tray')[0]), /Mint/);
  const calendar = await openView(t, 'calendar');
  assert.ok(calendar.has('tk-cal')[0]);
  assert.match(calendar.words(calendar.has('tk-tray')[0]), /Mint/);
});

test('a pivot adds up by the chosen columns, and the choice is kept with the table', async (t) => {
  const fx = await openView(t, 'pivot');
  assert.match(fx.said(), /North.*15\.70.*South.*4/);
  assert.doesNotMatch(fx.said(), /Tags/);
  await fx.choose('of', 'items');
  assert.equal((await fx.stored()).pivot.of, 'items');
  const number = fx.has('tk-pv-number')[0];
  await fx.tap(number);
  assert.match(fx.words(fx.has('tk-pv-open')[0]), /2 items in this number.*Rose.*Mint/);
  await fx.tap(fx.item('Mint'));
  assert.match(fx.panel('data-row'), /Plant/);
});

test('a view says which column is missing, and an empty table says so', async (t) => {
  const columns = [{ name: 'Plant', kind: 'text' }];
  const needs = { board: /list to choose from/, calendar: /column with dates/, chart: /column with numbers/ };
  for (const [as, words] of Object.entries(needs)) {
    const fx = await openView(t, as, { columns, rows: [['Rose']] });
    assert.match(fx.said(), words);
  }
  const empty = await openView(t, 'board', { rows: [] });
  assert.match(empty.said(), /no rows in this table yet/);
});

test('a frozen view shows the rows and the choices of then, and nothing in it can be changed', async (t) => {
  const before = async (fx) => {
    const columns = [{ id: 'c_1', kind_rev: 1 }];
    const rows = [{ row: 1, set: ['Tulip'], was: ['Rose'] }];
    await fx.ask([{ op: 'change_rows', table: fx.id, columns, rows }]);
    const { view_overrides: [own] } = await fx.api(`${core}/view-overrides?owner_id=app:options&target_container_id=${fx.id}`); // prettier-ignore
    const patch = { deltas_json: { v: 1, pivot: { down: 'c_4' } } };
    await fx.api(`${core}/view-overrides/${own.id}`, { method: 'PATCH', body: { expected_rev: own.rev, patch } });
  };
  const fx = await openView(t, 'pivot', { kept: true, options: { pivot: { down: 'c_1' } }, before });
  assert.match(fx.said(), /Rose/);
  assert.doesNotMatch(fx.said(), /Tulip/);
  assert.equal(fx.all(fx.wrap()).some((el) => el.dataset.k?.startsWith('pivot-down')), false); // prettier-ignore
  await fx.tap(fx.has('tk-pv-number')[0]);
  await fx.tap(fx.item('Fern'));
  assert.equal(fx.all().some((el) => el.dataset.k?.startsWith('data-value-')), false); // prettier-ignore
});

test('a table of more than a page is added up whole', async (t) => {
  const rows = Array.from({ length: 2500 }, (_, i) => [`Plant ${i}`, '1', null, i % 2 ? 'North' : 'South']);
  const fx = await openView(t, 'pivot', { rows });
  assert.match(fx.said(), /2,500\.00|2500\.00|2,500/);
  const board = await openView(t, 'board', { rows });
  assert.match(board.said(), /first 500 of 2,500 rows/);
  // It is still said when the table tells its views of something and no row is another.
  for (const model of board.ws.inner().local.dataTables.values()) for (const view of model.views) view.draw();
  assert.match(board.said(), /first 500 of 2,500 rows/);
  // Of a part, a number of rows or a sum would be wrong.
  assert.doesNotMatch(heads(board).join(), /[0-9]/);
});

test('a press opens the row that was pressed, also while newer rows are on their way', async (t) => {
  const rows = Array.from({ length: 1500 }, (_, i) => [`Plant ${String(i).padStart(4, '0')}`, '1', null, 'North']);
  const sort = [{ id: 'a', field: 'c_1', down: false }];
  const fx = await openView(t, 'board', { rows, options: { sort } });
  const [model] = [...fx.ws.inner().local.dataTables.values()].filter((one) => one.isWhole);
  // The pages of later are in, and the board still shows those of before.
  model.pages.set(0, [{ row: 9999, c_1: 'Aloe' }, ...model.pages.get(0).slice(0, 999)]);
  model.turn += 1;
  await fx.tap(fx.item('Plant 0005'));
  assert.ok(fx.all().some((el) => el.dataset.k === 'data-value-6-c_1' && el.value === 'Plant 0005'));
});

test('a value that is refused is marked on its row, and in the table too', async (t) => {
  const fx = await openView(t, 'board');
  await fx.tap(fx.item('Rose'));
  const { api } = fx.ws.inner();
  fx.ws.inner().api = (url, how) => (url.endsWith('/data/change') ? Promise.reject(new Error('No.')) : api(url, how));
  const box = fx.all().find((el) => el.dataset.k === 'data-value-1-c_2');
  box.value = '99';
  box.oninput();
  box.onblur();
  for (let n = 0; n < 4; n += 1) await fx.settle();
  assert.match(fx.words(fx.item('Rose')), /12\.50.*Not saved yet/);
  fx.ws.inner().api = api;
  await fx.ws.focusContainer(fx.id);
  await fx.settle();
  assert.match(fx.words(fx.cell(0, 'Price')), /99/);
});

test('Delete on a row of a view does nothing to the table', async (t) => {
  const fx = await openView(t, 'board');
  let isStopped = false;
  fx.wrap().onkeydown({ key: 'Delete', target: fx.item('Rose'), stopPropagation: () => (isStopped = true) });
  assert.ok(isStopped);
});

test('a chart of a column without numbers says so, and never shows those of another one', async (t) => {
  const columns = [
    { name: 'Plant', kind: 'text' },
    { name: 'Price', kind: 'number' },
    { name: 'Spent', kind: 'number' },
  ];
  const rows = [
    ['Rose', '12', null],
    ['Fern', '4', null],
  ];
  const fx = await openView(t, 'chart', { columns, rows });
  assert.equal(fx.has('tk-chart-bar-row').length, 2);
  await fx.choose('size', 'c_3');
  assert.equal((await fx.stored()).measures.size, 'c_3');
  assert.match(fx.said(), /No row here has a number in Spent/);
  assert.equal(fx.has('tk-chart-bar-row').length, 0);
});

test('two presses on a row stay in the note', async (t) => {
  const fx = await openView(t, 'board');
  let isStopped = false;
  fx.has('tk-dtv-body')
    .at(-1)
    .ondblclick({ stopPropagation: () => (isStopped = true) });
  assert.ok(isStopped);
});

test('leaving the vault lets go of the rows of a view and of the panel of a row', async (t) => {
  const fx = await openView(t, 'board');
  await fx.tap(fx.item('Rose'));
  const { local, screen } = fx.ws.inner();
  const [model] = [...local.dataTables.values()].filter((one) => one.isWhole);
  assert.ok(model.last.size > 0);
  assert.ok(screen.fill['data-row']);
  await fx.ws.leaveVault();
  fx.zone = 'private';
  fx.ws.enterVault();
  assert.equal(model.last.size, 0);
  assert.equal(model.pages.size, 0);
  assert.equal(screen.fill['data-row'], undefined);
});

test('a value that waits is listed once, also when the table and a view of it both show it', () => {
  const field = { id: 'c_1', name: 'Plant', kind: 'text', choices: [], settings: {} };
  const drafts = new Map([['1/c_1', { row: 1, field, value: 'Tulip' }]]);
  const model = () => ({ drafts, pending: new Map(), lost: [] });
  const dataTables = new Map([
    ['/api/core/research/t', model()],
    ['/api/core/research/t/whole', model()],
  ]);
  assert.deepEqual(unsavedIn({ unsaved: new Map(), dataTables }, '/api/core/research/'), ['Tulip']);
});

const drag = async (fx, el, to, x = 40) => {
  await fx.point('pointerdown', el);
  await fx.point('pointermove', to, { clientX: x, clientY: 40 });
  const label = fx.all().find((one) => one.className === 'tk-drag-say')?._text;
  await fx.point('pointerup', to, { clientX: x, clientY: 40 });
  for (let n = 0; n < 4; n += 1) await fx.settle();
  return label;
};
const laneOf = (fx, name) => fx.has('tk-lane').find((el) => el.attrs['aria-label'] === name);

test('a row is dragged to another lane, as one step that Undo takes back', async (t) => {
  const fx = await openView(t, 'board');
  const south = (await fx.read())[1].c_4;
  assert.equal(await drag(fx, fx.item('Rose'), laneOf(fx, 'South')), 'Set Bed to South');
  assert.equal((await fx.read())[0].c_4, south);
  assert.match(heads(fx)[1], /South 2/);
  assert.doesNotMatch(fx.panel('data-row'), /Plant/, 'letting go is no press');
  await fx.pressKey('z');
  for (let n = 0; n < 4; n += 1) await fx.settle();
  assert.match(heads(fx)[0], /North 2/);
  assert.equal(
    await drag(fx, fx.item('Rose'), laneOf(fx, 'North')),
    'Drag to another lane',
    'its own lane does nothing',
  );
});

test('a row is dragged to another day, and its end goes along', async (t) => {
  const columns = [
    { name: 'Job', kind: 'text' },
    { name: 'From', kind: 'date' },
    { name: 'Until', kind: 'date' },
  ];
  const rows = [['Dig', '2026-03-02', '2026-03-04']];
  const options = { dates: { start: 'c_2', end: 'c_3' } };
  const fx = await openView(t, 'calendar', { columns, rows, options });
  const day = fx.has('tk-day').find((el) => el.children[0].dataset.group === '2026-03-10');
  assert.match(await drag(fx, fx.item('Dig'), day), /^Set From to .*10/);
  const [row] = await fx.read();
  assert.deepEqual([row.c_2, row.c_3], ['2026-03-10', '2026-03-12']);
  await fx.pressKey('z');
  for (let n = 0; n < 4; n += 1) await fx.settle();
  assert.equal((await fx.read())[0].c_3, '2026-03-04', 'both go back in one step');
});

test('a row is not moved over a change from somewhere else, and not in a frozen view', async (t) => {
  const fx = await openView(t, 'board');
  const [rose, fern] = await fx.read();
  const columns = [{ id: 'c_4', kind_rev: 1 }];
  await fx.ask([{ op: 'change_rows', table: fx.id, columns, rows: [{ row: 1, set: [null], was: [rose.c_4] }] }]);
  await drag(fx, fx.item('Rose'), laneOf(fx, 'South'));
  assert.equal((await fx.read())[0].c_4 ?? null, null);
  assert.match(fx.words(fx.has('tk-undo-toast')[0]), /Bed says "nothing" since/);
  const kept = await openView(t, 'board', { kept: true });
  await drag(kept, kept.item('Rose'), laneOf(kept, 'South'));
  assert.notEqual((await kept.read())[0].c_4, fern.c_4);
});

test('a chart has a bar for each group, added up over all rows', async (t) => {
  const plants = Array.from({ length: 150 }, (_, i) => [`Plant ${i}`, '2', null, i < 10 ? 'South' : 'North']);
  const fx = await openView(t, 'chart', { rows: [...plants, ['Loose', '5', '2026-01-15', null], ['Odd', 'x', null, 'North']] }); // prettier-ignore
  const bars = () => fx.has('tk-chart-bar-row').map((el) => el.children.map((one) => one._text ?? '').join('|'));
  const until = async (test) => {
    for (let n = 0; n < 30 && !test(); n += 1) await fx.settle();
  };
  assert.match(fx.said(), /first 100 of 152 rows/);
  await fx.choose('by', 'c_4');
  await until(() => bars().length === 3);
  assert.deepEqual(bars().map((one) => one.replace(/A?\$/, '')), ['North||280', 'South||20', 'No Bed||5']); // prettier-ignore
  assert.doesNotMatch(fx.said(), /first 100/, 'they cover all rows');
  assert.match(fx.said(), /1 row has a Price that does not fit/);
  assert.ok(
    fx.has('tk-chart-bar-row').every((el) => el.tagName !== 'BUTTON'),
    'there is no row to open',
  );
  await fx.choose('how', 'rows');
  await until(() => /141/.test(fx.said()));
  assert.deepEqual(bars(), ['North||141', 'South||10', 'No Bed||1']);
  assert.deepEqual([(await fx.stored()).measures.by, (await fx.stored()).measures.how], ['c_4', 'rows']);
  await fx.choose('by', '');
  assert.equal(bars().length, 100, 'a bar for each row again');
});

test('groups by words stand from the largest to the smallest, and a table without numbers counts its rows', async (t) => {
  const columns = [{ name: 'Supplier', kind: 'text' }];
  const fx = await openView(t, 'chart', { columns, rows: [['Ann'], ['Bo'], ['Bo'], [null]], options: { measures: { by: 'c_1' } } }); // prettier-ignore
  for (let n = 0; n < 30 && fx.has('tk-chart-bar-row').length === 0; n += 1) await fx.settle();
  assert.deepEqual(fx.has('tk-chart-label').map((el) => el._text), ['Bo', 'Ann', 'No Supplier']); // prettier-ignore
});

test('a frozen chart keeps its groups of then', async (t) => {
  const before = (fx) =>
    fx.ask([{ op: 'change_rows', table: fx.id, columns: [{ id: 'c_2', kind_rev: 1 }], rows: [{ row: 1, set: ['99'], was: ['12.5'] }] }]); // prettier-ignore
  const fx = await openView(t, 'chart', { kept: true, options: { measures: { by: 'c_4', size: 'c_2', how: 'sum' } }, before }); // prettier-ignore
  for (let n = 0; n < 30 && fx.has('tk-chart-bar-row').length === 0; n += 1) await fx.settle();
  assert.match(fx.said(), /North.*15\.70/);
});

test('a place shows the table as it is kept, also when another view of the table was open last', async (t) => {
  const before = async (fx) => {
    const more = { op: 'add_column', table: fx.id, name: 'Size', kind: 'choice', choices: ['Big', 'Small'] };
    const { column } = (await fx.ask([more])).answers[0];
    const deltas_json = { v: 1, at: 1, layout: 'board', lanes: column };
    const view = {
      target_container_id: fx.id,
      owner_id: 'app:view',
      persistence: 'saved',
      name: 'By size',
      deltas_json,
    };
    const { id } = fx.repo.createViewOverride(view, { actorKind: 'human', actorId: 'human' });
    await fx.ws.load();
    const { setOpenView } = await import('../web/note-views.js');
    setOpenView(fx.ws.inner(), fx.id, id);
  };
  const fx = await openView(t, 'board', { before });
  assert.match(fx.said(), /North.*Rose/);
  assert.doesNotMatch(fx.said(), /Big/);
});
