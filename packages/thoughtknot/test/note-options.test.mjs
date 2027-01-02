// Columns, widths and sort of a note (#3346), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inOrder, moved } from '../web/note-options.js';
import { NAME } from '../web/note-rules.js';
import { draftIn, openTable, settle } from './note-table-fixture.mjs';

const heads = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('tk-t-title'))
    .map((el) => el._text);
const rows = (fx) =>
  fx
    .all()
    .filter((el) => el.tagName === 'TR' && el.dataset.nodeId)
    .map((el) => el.dataset.nodeId);
const head = (fx, name) => fx.byKey(`head-jobs|${fx.ids[name] ?? name}`);
const stored = (fx) =>
  fx.db.db.prepare("SELECT * FROM view_overrides WHERE owner_id = 'app:options' AND deleted_at IS NULL").all();
const press = async (fx, key) => {
  await fx.press(key);
  await settle();
};

test('a column is moved, hidden and brought back, and the settings stay beside the note', async (t) => {
  const fx = await openTable(t);
  const { rev } = fx.repo.getNode('jobs');
  await fx.click(head(fx, 'Due'));
  await press(fx, 'col-left');
  assert.deepEqual(heads(fx), ['Name', 'Due', 'Cost', 'Owner', 'Checked']);
  assert.ok(fx.isOpen('column'), 'the panel stays for the next press');
  await press(fx, 'col-hide');
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Owner', 'Checked']);
  assert.ok(!fx.isOpen('column'));
  await press(fx, 'add-column');
  assert.ok(fx.isOpen('options'));
  await press(fx, `col-on-${fx.ids.Due}`);
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Owner', 'Checked', 'Due']);
  assert.equal(stored(fx).length, 0, 'what is saved stays as it was');
  assert.equal(draftIn(fx).columns.length, 4);
  assert.equal(fx.repo.getNode('jobs').rev, rev, 'the note itself is not changed');
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Owner', 'Checked']);
});

test('options that another window saved first are changed, and not hidden or refused', async (t) => {
  const fx = await openTable(t);
  const deltas = { v: 1, zoom: { wide: 2 }, widths: { [fx.ids.Due]: 300 } };
  const input = { target_container_id: 'jobs', owner_id: 'app:options', persistence: 'saved', deltas_json: deltas };
  await fx.api('/api/core/research/view-overrides', { method: 'POST', body: input });
  await fx.click(head(fx, 'Cost'));
  await press(fx, 'col-sort-0');
  const [row, ...more] = stored(fx);
  assert.equal(more.length, 0);
  const now = JSON.parse(row.deltas_json);
  assert.deepEqual([now.zoom, now.widths], [deltas.zoom, deltas.widths]);
  assert.equal(now.sort, undefined);
  assert.equal(draftIn(fx).sort[0].field, fx.ids.Cost);
});

test('renaming a field breaks neither its column nor its sort', async (t) => {
  const fx = await openTable(t);
  await fx.click(head(fx, 'Cost'));
  await press(fx, 'col-left');
  await press(fx, 'col-sort-0');
  assert.deepEqual(rows(fx), ['gate', 'seeds'], 'one without a value comes last');
  const { fields } = await fx.api('/api/core/research/fields');
  const { rev } = fields.find((f) => f.id === fx.ids.Cost);
  const body = { expected_rev: rev, patch: { name: 'Price' } };
  await fx.api(`/api/core/research/fields/${encodeURIComponent(fx.ids.Cost)}`, { method: 'PATCH', body });
  await fx.ws.load();
  await settle();
  assert.deepEqual(heads(fx), ['Name', 'Price', 'Due', 'Owner', 'Checked']);
  assert.equal(head(fx, 'Cost').closest('th').getAttribute('aria-sort'), 'ascending');
});

test('a new field becomes a column in one step of Undo', async (t) => {
  const fx = await openTable(t);
  await press(fx, 'add-column');
  const box = fx.byKey('col-find');
  box.value = 'Colour';
  box.oninput();
  await press(fx, 'col-new-text');
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Due', 'Owner', 'Checked', 'Colour']);
  await fx.pressKey('z');
  await settle();
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Due', 'Owner', 'Checked']);
  const { fields } = await fx.api('/api/core/research/fields');
  assert.ok(!fields.some((f) => f.name === 'Colour'));
});

test('items are sorted from the heading, turned round, and put back in their own order', async (t) => {
  const fx = await openTable(t);
  const order = () => fx.inside('jobs');
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  await fx.click(head(fx, 'name'));
  await press(fx, 'col-sort-1');
  assert.deepEqual(rows(fx), ['seeds', 'gate']);
  assert.deepEqual(order(), ['gate', 'seeds'], 'no item is moved');
  await press(fx, 'options');
  await press(fx, 'options-sort');
  await press(fx, 'sort-way-0');
  assert.deepEqual(rows(fx), ['gate', 'seeds']);
  await press(fx, `sort-by-${fx.ids.Cost}`);
  assert.equal(draftIn(fx).sort.length, 2);
  await press(fx, 'sort-off-0');
  await press(fx, 'sort-off-0');
  assert.equal(draftIn(fx), null, 'as it was saved, so there is no change left to keep');
});

test('a column is made wider from its panel and by its edge', async (t) => {
  const fx = await openTable(t);
  await fx.click(head(fx, 'Owner'));
  await press(fx, 'col-wider');
  assert.equal(fx.cell('gate', 'Owner').style.width, '140px');
  await press(fx, 'col-auto');
  assert.equal(fx.cell('gate', 'Owner').style.width, '');
  const edge = () => head(fx, 'Owner').closest('th').querySelector('.tk-t-edge');
  const at = (clientX) => ({ button: 0, clientX, preventDefault() {}, stopPropagation() {} });
  edge().onpointerdown(at(100));
  edge().onpointermove(at(130));
  assert.equal(fx.cell('gate', 'Owner').style.width, '130px', 'it follows the pointer');
  edge().onpointerup();
  await settle();
  assert.equal(fx.cell('gate', 'Owner').style.width, '130px');
  edge().onpointerdown(at(100));
  edge().onpointermove(at(-900));
  assert.equal(fx.cell('gate', 'Owner').style.width, '64px', 'never too narrow to find again');
  edge().onpointercancel();
  assert.equal(fx.cell('gate', 'Owner').style.width, '130px');
});

test('read from the right, the edge and the arrows go the other way', async (t) => {
  const fx = await openTable(t);
  const th = head(fx, 'Owner').closest('th');
  th.closest('[data-node-id]').dataset.way = 'rtl';
  const edge = th.querySelector('.tk-t-edge');
  const at = (clientX) => ({ button: 0, clientX, preventDefault() {}, stopPropagation() {} });
  edge.onpointerdown(at(100));
  edge.onpointermove(at(70));
  assert.equal(fx.cell('gate', 'Owner').style.width, '130px');
  edge.onpointercancel();
  fx.cell('gate', 'Cost').focus();
  await fx.key(fx.cell('gate', 'Cost'), 'ArrowLeft');
  assert.ok(fx.isAt('gate', 'Due'));
  await fx.key(fx.cell('gate', 'Due'), 'ArrowUp');
  // It was drawn again when the cell was chosen.
  head(fx, 'Due').closest('[data-node-id]').dataset.way = 'rtl';
  await fx.key(head(fx, 'Due'), 'ArrowRight');
  assert.ok(fx.doc.activeElement === head(fx, 'Cost'));
});

test('the arrows reach the headings, and Escape comes out', async (t) => {
  const fx = await openTable(t);
  fx.cell('gate', 'Cost').focus();
  await fx.key(fx.cell('gate', 'Cost'), 'ArrowUp');
  assert.ok(fx.doc.activeElement === head(fx, 'Cost'));
  await fx.key(head(fx, 'Cost'), 'ArrowRight');
  assert.ok(fx.doc.activeElement === head(fx, 'Due'));
  await fx.key(head(fx, 'Due'), 'ArrowDown');
  assert.ok(fx.isAt('gate', 'Due'));
  await fx.key(head(fx, 'Due'), 'Escape');
  assert.ok(fx.doc.activeElement === fx.byKey('table-jobs'));
});

test('beside an assistant the settings are only tried, and nothing is stored', async (t) => {
  const fx = await openTable(t, { assistant: true });
  await fx.click(head(fx, 'name'));
  await press(fx, 'col-sort-1');
  assert.deepEqual(rows(fx), ['seeds', 'gate']);
  await fx.ws.load();
  await settle();
  assert.deepEqual(rows(fx), ['seeds', 'gate']);
  assert.equal(stored(fx).length, 0);
});

test('what a newer app keeps in the settings stays, and what can not be read is passed over', async (t) => {
  const fx = await openTable(t);
  await fx.click(head(fx, 'name'));
  await press(fx, 'col-sort-0');
  const { id } = draftIn(fx);
  const put = (deltas) =>
    fx.db.db.prepare('UPDATE view_overrides SET deltas_json = ? WHERE id = ?').run(JSON.stringify(deltas), id);
  put({ v: 9, of: 'first', later: 1, columns: 'x', widths: { name: 'wide' }, sort: [null, { field: 'gone' }] });
  await fx.ws.load();
  await settle();
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Due', 'Owner', 'Checked']);
  await press(fx, 'col-sort-0');
  const { v, later, sort } = draftIn(fx);
  assert.deepEqual([v, later, sort.map((one) => one.field)], [9, 1, ['name']]);
});

/** The titles in the order that these rules ask for. */
function ordered(fields, items, sort) {
  const rows = [{ id: 'o', target_container_id: 'n', deltas_json: { sort } }];
  const ctx = {
    coreBase: () => '',
    local: {
      fields,
      noteOptions: rows,
      triedOptions: new Map(),
      newItems: new Set(),
      foldedGroups: new Set(),
      itemsIn: new Map(),
    },
  };
  const nodes = items.map(([title, props = {}], i) => ({ id: `i${i}`, title, properties_json: props }));
  const places = nodes.map((n, i) => ({ id: `p${i}`, child_id: n.id, order_idx: i }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  return inOrder(ctx, 'n', places, byId).map((p) => byId.get(p.child_id).title);
}
const field = (id, kind, more = {}) => ({ id, key: id, name: id, kind, choices: [], settings: {}, ...more });

test('sorting goes by several fields and by a part of one, exactly, with nothing last', () => {
  const day = field('day', 'date');
  const cost = field('cost', 'money', { settings: { currency: 'AUD' } });
  const size = field('size', 'choice', {
    choices: [
      { id: 'l', name: 'Low' },
      { id: 'h', name: 'High' },
    ],
  });
  const dated = [
    ['a', { day: '2026-05-01' }],
    ['b', { day: '2027-01-09' }],
    ['c'],
    ['d', { day: '2025-05-02' }],
    ['e', { day: 'soon' }],
  ];
  assert.deepEqual(ordered([day], dated, [{ field: 'day' }]), ['d', 'a', 'b', 'e', 'c']);
  assert.deepEqual(ordered([day], dated, [{ field: 'day', down: true }]), ['b', 'a', 'd', 'e', 'c']);
  const byMonth = [
    { field: 'day', part: 'month' },
    { field: 'name', down: true },
  ];
  assert.deepEqual(ordered([day], dated, byMonth), ['b', 'd', 'a', 'e', 'c']);
  const big = [
    ['x', { cost: '9007199254740993.02' }],
    ['y', { cost: '9007199254740993.01' }],
    ['z', { cost: 10 }],
    ['w', { cost: 9 }],
  ];
  assert.deepEqual(ordered([cost], big, [{ field: 'cost' }]), ['w', 'z', 'y', 'x']);
  const sized = [
    ['a', { size: 'h' }],
    ['b', { size: 'l' }],
  ];
  assert.deepEqual(ordered([size], sized, [{ field: 'size' }]), ['b', 'a']);
  const named = [['Bed 10 oak'], ['Bed 9 pine'], ['Apple 1,200'], ['Path']];
  assert.deepEqual(ordered([], named, [{ field: NAME.id }]), ['Apple 1,200', 'Bed 9 pine', 'Bed 10 oak', 'Path']);
  const byNumber = [{ field: NAME.id, part: 'number' }];
  assert.deepEqual(ordered([], named, byNumber), ['Bed 9 pine', 'Bed 10 oak', 'Apple 1,200', 'Path']);
  const byWord = [{ field: NAME.id, part: 'word', down: true }];
  assert.deepEqual(ordered([], named, byWord), ['Path', 'Bed 10 oak', 'Bed 9 pine', 'Apple 1,200']);
});

test('a list item moves by one and not past the ends', () => {
  assert.deepEqual(moved(['a', 'b', 'c'], 'c', -1), ['a', 'c', 'b']);
  assert.deepEqual(moved(['a', 'b'], 'a', -1), ['a', 'b']);
  assert.deepEqual(moved(['a', 'b'], 'x', 1), ['a', 'b']);
});

test('turning one sort off from its heading leaves the others', async (t) => {
  const fx = await openTable(t);
  await press(fx, 'options');
  await press(fx, 'options-sort');
  await press(fx, `sort-by-${fx.ids.Due}`);
  await press(fx, `sort-by-${fx.ids.Cost}`);
  await fx.click(head(fx, 'Cost'));
  await press(fx, 'col-sort-0');
  const { sort } = draftIn(fx);
  assert.deepEqual(
    sort.map((one) => one.field),
    [fx.ids.Due],
  );
});

test('a sort also orders tabs, and leaves the highest number where it was', () => {
  const rows = [{ id: 'o', target_container_id: 'n', deltas_json: { sort: [{ field: 'name' }] } }];
  const ctx = {
    coreBase: () => '',
    local: { fields: [], noteOptions: rows, triedOptions: new Map(), newItems: new Set(), foldedGroups: new Set() },
  };
  const byId = new Map(['c', 'a', 'b'].map((title) => [title, { id: title, title }]));
  const places = [
    { id: '1', child_id: 'c', order_idx: 0, tab_order: 7 },
    { id: '2', child_id: 'a', order_idx: 1, tab_order: null },
    { id: '3', child_id: 'b', order_idx: 2, tab_order: 3 },
  ];
  const out = inOrder(ctx, 'n', places, byId);
  assert.deepEqual(
    out.map((p) => [p.child_id, p.tab_order ?? p.order_idx]),
    [
      ['a', 5],
      ['b', 6],
      ['c', 7],
    ],
  );
});

test('a column is renamed from its own menu, and Name and Checked have no Rename', async (t) => {
  const fx = await openTable(t);
  await fx.click(head(fx, 'Owner'));
  await press(fx, 'col-rename');
  assert.ok(fx.isOpen('field'));
  const input = fx.byKey('field-name');
  assert.equal(input.value, 'Owner');
  assert.ok(!fx.byKey('field-off'), 'there is no single note to take it off');
  input.value = 'Who';
  input.oninput();
  await fx.key(input, 'Enter');
  assert.deepEqual(heads(fx), ['Name', 'Cost', 'Due', 'Who', 'Checked']);
  assert.ok(fx.isOpen('field'), 'the panel stays');
  assert.equal(fx.text('gate', 'Owner'), 'Ann');
  for (const name of ['name', 'checked']) {
    await fx.click(head(fx, name));
    assert.ok(fx.isOpen('column'));
    assert.ok(!fx.byKey('col-rename'), name);
  }
});

test('beside an assistant, Rename says where to do it', async (t) => {
  const fx = await openTable(t, { assistant: true });
  await fx.click(head(fx, 'Owner'));
  await press(fx, 'col-rename');
  assert.ok(!fx.byKey('field-name'));
  assert.match(fx.byKey('field-elsewhere').href, /note=jobs/);
});
