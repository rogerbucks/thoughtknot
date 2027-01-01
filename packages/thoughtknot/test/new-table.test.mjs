// Requirements: container_layouts, storage_contract
// A new table in one step: from Add, in the words of a note, from copied cells, and by an assistant (#3541).
import assert from 'node:assert/strict';
import test from 'node:test';
import { isAlike } from '../web/new-table-data.js';
import { readColumn } from '../web/new-table-paste.js';
import { useRegion } from '../web/region.js';
import { planCopied, readCopied } from '../web/new-table.js';
import { drawEmbed } from '../web/note-embed.js';
import { openPlaceMenu, tableAsked } from '../web/note-embed-menu.js';
import { makeTable } from '../src/core-repo-tables.mjs';
import { handleTableToolCall } from '../src/table-mcp.mjs';
import { addRow, openTable, settle } from './note-table-fixture.mjs';

const HERE = '/api/core/research';
const wait = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms));
const how = { currency: 'AUD' };
useRegion({}, { languages: ['en-AU'] });
const count = ({ repo }, table) =>
  repo.studioDb.db.prepare(`SELECT COUNT(*) FROM ${table} WHERE deleted_at IS NULL`).pluck().get();
const counts = (fx) => ['nodes', 'placements', 'fields', 'view_overrides'].map((table) => count(fx, table));
const titled = ({ repo }, title) =>
  repo.studioDb.db.prepare('SELECT * FROM nodes WHERE title = ? AND deleted_at IS NULL').all(title);
const inside = ({ repo }, id) =>
  repo.studioDb.db
    .prepare('SELECT child_id FROM placements WHERE parent_id = ? AND deleted_at IS NULL ORDER BY order_idx')
    .pluck()
    .all(id)
    .map((child) => repo.getNode(child));

async function open(t, options) {
  const fx = await openTable(t, options);
  await fx.ws.focusContainer('diary');
  await wait();
  fx.press = async (key) => (await fx.click(fx.byKey(key)), wait());
  return fx;
}

test('names that say the same thing are alike, and an empty or a common word is not', () => {
  for (const pair of [
    'Suppliers|Supplier list',
    'The supplier table|suppliers',
    'Shed costs|Costs',
    'Companies|company',
  ])
    assert.ok(isAlike(...pair.split('|')), pair);
  for (const pair of ['Suppliers|Supplies', 'New table|Table', '|', 'Costs|Dates', 'Table|Suppliers'])
    assert.ok(!isAlike(...pair.split('|')), pair);
});

test('the kind of a copied column follows from its cells, and nothing is lost when they differ', () => {
  const kind = (...texts) => {
    const { kind: found, values } = readColumn(texts, how);
    return { kind: found, values };
  };
  assert.deepEqual(kind('1,200', '', '3.50'), { kind: 'number', values: ['1200', '', '3.5'] });
  assert.deepEqual(kind('$1,200.50', '$3').kind, 'money');
  assert.deepEqual(kind('12%', '3.5 %').kind, 'percent');
  assert.deepEqual(kind('5/01/2026', '31/12/26'), { kind: 'date', values: ['2026-01-05', '2026-12-31'] });
  assert.deepEqual(kind('yes', 'No').kind, 'yesno');
  assert.deepEqual(kind('12', 'about 12'), { kind: 'text', values: ['12', 'about 12'] });
  assert.deepEqual(kind('04001', '0412').kind, 'text', 'a phone number keeps its first 0');
  for (const code of ['01 02 03', '+61 400', '+614', '12E4', '3e2', '01.50', '007'])
    assert.deepEqual(kind(code, '5'), { kind: 'text', values: [code, '5'] }, 'a code stays as it is');
  assert.deepEqual(kind('5/13/2026').kind, 'text', 'there is no month 13');
  assert.deepEqual(kind('30/02/2026').kind, 'text');
  assert.equal(readCopied('just words'), null);
  assert.equal(readCopied('One line\nand another'), null);
});

test('Add makes a table in the open note with one press, ready to type in, and one Undo takes back all of it', async (t) => {
  const fx = await open(t);
  const before = counts(fx);
  await fx.press('add');
  await fx.press('add-table');
  const name = fx.byKey('table-name');
  name.value = 'Suppliers';
  name.oninput();
  await name.onkeydown({ key: 'Enter', preventDefault() {} });
  await wait(200);
  const [table] = titled(fx, 'Suppliers');
  assert.equal(table.default_layout, 'table');
  assert.equal(table.trust_status, 'not checked');
  assert.deepEqual(
    inside(fx, 'diary').map((n) => n.id),
    [table.id],
  );
  const [row] = inside(fx, table.id);
  const box = fx.all().find((el) => el.dataset.k === `box-cell-${row.id}|name`);
  assert.ok(box, 'the name of the first row is being typed');
  const { view_overrides: views } = await fx.api(
    `${HERE}/view-overrides?target_container_id=${table.id}&owner_id=app:options`,
  );
  assert.equal(JSON.parse(views[0].deltas_json).columns.length, 2);
  assert.equal(fx.byKey(`new-row-${table.id}|0`) !== undefined, true, 'rows are added where it stands');
  await addRow(fx, 'Milk', `new-row-${table.id}|0`);
  assert.equal(inside(fx, table.id).length, 2);
  for (const el of fx.all().filter((one) => one.classList.contains('tk-t-box')))
    await el.onkeydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  await wait();
  await fx.pressKey('z');
  await wait(200);
  await fx.pressKey('z');
  await wait(200);
  assert.deepEqual(counts(fx), before);
});

test('a table with a name like it is offered first, and making another is still one press', async (t) => {
  const fx = await open(t);
  await fx.press('add');
  await fx.press('add-table');
  const name = fx.byKey('table-name');
  name.value = fx.repo.getNode('jobs').title;
  name.oninput();
  const before = counts(fx);
  await name.onkeydown({ key: 'Enter', preventDefault() {} });
  await wait();
  assert.deepEqual(counts(fx), before, 'Enter leaves the choice to the user');
  assert.ok(fx.byKey('table-had-jobs'));
  await fx.press('table-make');
  assert.equal(titled(fx, name.value).length, 2);
});

test('pasting from a spreadsheet makes the columns and the rows, with the fields that are there when they fit', async (t) => {
  const fx = await open(t);
  const ctx = fx.ws.inner();
  const text = 'Item\tCost\tDue\tDone\tCost\nDoor\t$1,200.00\t5/01/2026\tyes\tcheap\n\t\t\t\t\nRoof\t$90\t\tno\tdear\n';
  const plan = planCopied(ctx, readCopied(text));
  assert.equal(plan.rows.length, 2, 'an empty row is left out');
  assert.deepEqual(plan.columns[0], { name: 'Cost' }, 'the field that is there');
  assert.equal(plan.columns[3].name, 'Cost 2');
  const wrong = planCopied(ctx, readCopied('Item\tCost\nDoor\tcheap'));
  assert.deepEqual(wrong.columns, [{ name: 'Cost 2', kind: 'text' }], 'words are kept beside a field for money');
  await fx.press('add');
  await fx.press('add-table');
  const name = fx.byKey('table-name');
  name.onpaste({ preventDefault() {}, clipboardData: { getData: () => text } });
  name.value = 'Quotes';
  name.oninput();
  await fx.press('table-make');
  await wait(200);
  const [door, roof] = inside(fx, titled(fx, 'Quotes')[0].id);
  assert.deepEqual([door.title, roof.title], ['Door', 'Roof']);
  const props = JSON.parse(door.properties_json);
  assert.equal(props.Cost, 1200);
  assert.equal(props['Cost 2'], 'cheap');
  assert.equal(props.Done, true);
});

test('a new table is pasted by the signs and the dates of the user, and says how an unclear one was read', async (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const fx = await open(t);
  const ctx = fx.ws.inner();
  useRegion({}, { languages: ['de-DE'] });
  const lines = [
    'Item\tLänge\tTag\tPreis\tNr',
    'Tor\t1.234,5\t3. April 2027\t12,50 AU$\t0412',
    'Dach\t1,250\t01. Mai 2027\t1.250,00 AU$\t7',
  ];
  const plan = planCopied(ctx, readCopied(lines.join('\n')));
  assert.deepEqual(
    plan.columns.map((c) => c.kind),
    ['number', 'date', 'money', 'text'],
  );
  assert.deepEqual(plan.rows[0], ['Tor', '1234.5', '2027-04-03', '12.5', '0412']);
  assert.deepEqual(plan.rows[1], ['Dach', '1.25', '2027-05-01', '1250', '7']);
  assert.equal(plan.unsure, '');
  assert.equal(planCopied(ctx, readCopied('Item\tLänge\nTor\t1.250')).unsure, '“1.250” was read as 1250.');
  const had = planCopied(ctx, readCopied('Item\tCost\nTor\t1.250'));
  assert.deepEqual(
    [had.columns, had.rows[0][1], had.unsure],
    [[{ name: 'Cost' }], '1250', '“1.250” was read as 1250.'],
  );
  useRegion({}, { languages: ['en-US'] });
  assert.equal(planCopied(ctx, readCopied('Item\tDay\nGate\t3/3/2027\nRoof\t5/13/2027')).columns[0].kind, 'date');
  useRegion({}, { languages: ['en-CA'] });
  const dates = planCopied(ctx, readCopied('Item\tDay\nGate\t31/12/26'));
  assert.match(dates.unsure, /“31\/12\/26” was read as .*2031/);

  await fx.press('add');
  await fx.press('add-table');
  const name = fx.byKey('table-name');
  name.onpaste({ preventDefault() {}, clipboardData: { getData: () => 'Item\tDay\nGate\t31/12/26' } });
  await fx.press('table-make');
  await wait(200);
  assert.match(fx.said(), /^\s*Made "New table"\. “31\/12\/26” was read as/);
});

test('more rows than a table takes are not pasted, and nothing is saved', async (t) => {
  const fx = await open(t);
  const before = counts(fx);
  await fx.press('add');
  await fx.press('add-table');
  const name = fx.byKey('table-name');
  const text = `Item\tCount\n${'Nail\t1\n'.repeat(1001)}`;
  name.onpaste({ preventDefault() {}, clipboardData: { getData: () => text } });
  assert.ok(fx.all().some((el) => /too much to paste/.test(el._text ?? '')));
  assert.deepEqual(counts(fx), before);
});

test('a pasted code never becomes a number, also in a field for numbers, and a long name is kept whole', async (t) => {
  const fx = await open(t);
  const ctx = fx.ws.inner();
  await fx.api(`${HERE}/fields`, { method: 'POST', body: { name: 'Code', kind: 'number' } });
  await fx.ws.load();
  await settle();
  const plan = planCopied(ctx, readCopied('Item\tCode\nBolt\t0412'));
  assert.deepEqual(plan.columns, [{ name: 'Code 2', kind: 'text' }]);
  const make = (rows) => makeTable(fx.repo, { title: 'Parts', columns: ['Code'], rows }, { actorKind: 'ai' });
  assert.throws(() => make([['Bolt', '0412']]), /would change as a number/);
  const long = 'word '.repeat(100).trim();
  const { rows } = make([[long, 412]]);
  const row = fx.repo.getNode(rows[0]);
  assert.ok(row.title.length <= 300 && row.title.endsWith('…'));
  assert.equal(JSON.parse(row.content_json).note, long);
});

test('with a filter on, the new table and its rows have its tags, so all of it shows', async (t) => {
  const fx = await open(t);
  const ctx = fx.ws.inner();
  ctx.local.focusFilter = { topic: null, context_id: null, kind: null, tags: ['#cost'], hops: 0 };
  await fx.press('add');
  await fx.press('add-table');
  fx.byKey('table-name').value = 'Suppliers';
  await fx.press('table-make');
  await wait(200);
  const [table] = titled(fx, 'Suppliers');
  const [row] = inside(fx, table.id);
  for (const node of [table, row]) assert.deepEqual(JSON.parse(node.properties_json).tags, ['cost']);
  assert.ok(fx.all().some((el) => el.dataset.k === `box-cell-${row.id}|name`));
});

test('only a note that can hold others has a button for a new row', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({ id: 'pic', role: 'element', kind: 'media', title: 'Photo', topic: 'garden', content_json: {} });
  await fx.ws.load();
  await wait();
  const draw = async (id) => {
    const el = drawEmbed(fx.ws.inner(), `[Shown here: table](tk:note/${id}?as=table)`, { within: 'diary' });
    await wait();
    return el;
  };
  const buttons = (el) => el.querySelectorAll('.tk-t-new-row').length;
  assert.equal(buttons(await draw('pic')), 0);
  assert.equal(buttons(await draw('jobs')), 1);
});

test('"/table" makes one for the words, offers one like it first, and the words are not drawn again', async (t) => {
  assert.equal(tableAsked('table suppliers'), 'suppliers');
  assert.equal(tableAsked('Table Local Suppliers'), 'Local Suppliers');
  assert.equal(tableAsked('tab'), '');
  assert.equal(tableAsked(''), '');
  assert.equal(tableAsked('costs'), null);
  const fx = await open(t);
  const ctx = fx.ws.inner();
  const got = [];
  const box = fx.doc.createElement('textarea');
  const menu = openPlaceMenu({ ctx, box, noteId: 'diary', insert: (line) => got.push(line) });
  const rows = () =>
    fx
      .all()
      .filter((el) => el.classList.contains('tk-place-row'))
      .map((el) => el.dataset.k);
  menu.update(`table ${fx.repo.getNode('jobs').title}`);
  assert.deepEqual(rows().slice(0, 2), ['slash-jobs-table', 'slash-new-table']);
  menu.update('table Suppliers');
  assert.deepEqual(rows()[0], 'slash-new-table');
  menu.press({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await wait();
  const [table] = titled(fx, 'Suppliers');
  assert.deepEqual(got, [`[Shown here: table](tk:note/${table.id}?as=table)`]);
  const shown = drawEmbed(ctx, got[0], { within: 'diary' });
  await wait();
  assert.equal(
    shown.querySelectorAll('.tk-t-cell').filter((td) => td.dataset.k.includes('|name')).length,
    1,
    'its row',
  );
  assert.equal(table.topic, fx.repo.getNode('diary').topic);
  assert.equal(inside(fx, 'diary').length, 0, 'it is no item of the note');
});

test('all of a table is saved or none of it', async (t) => {
  const fx = await openTable(t);
  const before = counts(fx);
  const make = (input) => () => makeTable(fx.repo, input, { actorKind: 'human', actorId: 'u' });
  assert.throws(make({ title: '' }), /needs a name/);
  assert.throws(make({ title: 'A', columns: ['Cost', 'cost'] }), /once/);
  assert.throws(make({ title: 'A', columns: ['New one', 'Cost'], rows: [['Door', 'x', 'cheap']] }), /cheap/);
  assert.throws(make({ title: 'A', columns: ['B'], rows: [['Door', 1, 2]] }), /3 values/);
  assert.throws(make({ title: 'A', columns: [{ name: 'Cost', kind: 'date' }] }), /there already, as money/);
  assert.throws(make({ title: 'A', parent_id: 'nowhere' }), /not found/);
  assert.deepEqual(counts(fx), before);
});

test('an assistant makes one in one step that is new for the user to check, and one Undo takes it back', async (t) => {
  const fx = await openTable(t);
  const before = counts(fx);
  const coordinator = { researchDb: fx.repo.studioDb, researchRepo: fx.repo };
  const ask = (args) =>
    handleTableToolCall(1, 'thoughtknot_make_table', args, { coordinator, appAddress: 'http://localhost:1' }).result
      .structuredContent;
  const columns = [{ name: 'Phone' }, { name: 'Rating' }, { name: 'Notes on it' }];
  const made = ask({ title: 'Suppliers', columns, rows: [['Acme', '0400', 4, null], ['Best', '0401', 5]] }); // prettier-ignore
  assert.equal(made.made, true);
  assert.equal(made.link, `http://localhost:1/app?note=${made.id}`);
  assert.deepEqual(
    made.columns.map((c) => c.kind),
    ['text', 'number', 'text'],
  );
  for (const id of [made.id, ...made.rows]) {
    const node = fx.repo.getNode(id);
    assert.deepEqual([node.trust_status, node.created_by_kind], ['not checked', 'ai']);
  }
  const again = ask({ title: 'Supplier list' });
  assert.deepEqual([again.made, again.tables[0].id], [false, made.id]);
  assert.throws(() => ask({ title: 'Pots', into: 'gate' }), /no such note/);
  assert.throws(() => ask({ title: 'Pots', trust_status: 'official' }), /official/);
  await fx.ws.load();
  await fx.ws.focusContainer(made.id);
  await settle();
  const { changes } = await fx.api(`${HERE}/steps/changes`);
  const [last] = changes;
  assert.match(last.label, /Added .*Suppliers/);
  assert.equal(last.by, 'ai');
  const values = () => made.rows.map((id) => fx.repo.getNode(id)?.properties_json);
  const [had, full] = [values(), counts(fx)];
  await fx.api(`${HERE}/steps/undo`, { method: 'POST', body: { step: last.step } });
  assert.deepEqual(counts(fx), before);
  await fx.api(`${HERE}/steps/redo`, { method: 'POST', body: { step: last.step } });
  assert.deepEqual([values(), counts(fx)], [had, full], 'and it can be done again with its values');
});
