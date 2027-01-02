// Data tables on the screen (#3542): reading, changing, sorting, filtering and adding up, on the real routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { leaveTables } from '../web/data-table-model.js';
import { openData, settle } from './data-table-fixture.mjs';

test('a data table shows in the note that holds it, and by itself', async (t) => {
  for (const at of ['garden', 'table']) {
    const fx = await openData(t, { at });
    assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint'], at);
    assert.match(fx.text(0, 'Price'), /12\.50/);
    assert.equal(fx.text(0, 'Bed'), 'North');
    assert.match(fx.words(fx.table()), /3 rows/);
  }
});

test('a cell is changed where it stands, and Undo takes it back', async (t) => {
  const fx = await openData(t);
  await fx.type(1, 'Plant', 'Tree fern');
  assert.equal(fx.text(1, 'Plant'), 'Tree fern');
  assert.equal((await fx.read())[1].c_1, 'Tree fern');
  assert.equal(fx.doc.activeElement, fx.cell(2, 'Plant'));
  await fx.pressKey('z');
  await settle();
  assert.equal((await fx.read())[1].c_1, 'Fern');
  assert.equal(fx.text(1, 'Plant'), 'Fern');
});

test('a value that does not fit its column is kept and marked', async (t) => {
  const fx = await openData(t);
  await fx.type(0, 'Price', 'a lot');
  assert.equal((await fx.read())[0].c_2, 'a lot');
  assert.equal(fx.cell(0, 'Price').getAttribute('aria-invalid'), 'true');
  assert.match(fx.words(fx.cell(0, 'Price')), /not/);
});

test('a cell that another device changed meanwhile asks which one to keep', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.cell(0, 'Plant'));
  await fx.key(fx.cell(0, 'Plant'), 'F2');
  const columns = [{ id: 'c_1', kind_rev: 1 }];
  await fx.ask([{ op: 'change_rows', table: fx.id, columns, rows: [{ row: 1, set: ['Tulip'], was: ['Rose'] }] }]);
  const box = fx.box(0, 'Plant');
  box.value = 'Daisy';
  box.oninput();
  await fx.key(box, 'Enter');
  assert.equal((await fx.read())[0].c_1, 'Tulip');
  assert.equal(fx.text(0, 'Plant'), 'Daisy');
  assert.match(fx.words(fx.cell(0, 'Plant')), /Tulip/);
  await fx.key(fx.cell(0, 'Plant'), 'Enter');
  await fx.key(fx.box(0, 'Plant'), 'Enter');
  assert.equal((await fx.read())[0].c_1, 'Daisy');
});

test('a heading sorts, and a total shows under its column', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Price'));
  await fx.press('data-sort-0');
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Mint', 'Fern', 'Rose']);
  assert.match(fx.words(fx.foot('Price')), /19\.70/);
  await fx.press('data-total-average');
  await settle();
  assert.match(fx.words(fx.foot('Price')), /Average.*6\.57/);
});

test('a filter leaves the rows that match, and says how many', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Bed'));
  await fx.press('data-filter-by');
  await settle();
  assert.equal(fx.isOpen('data-order'), true);
  const pick = fx.all().find((el) => el.tagName === 'SELECT' && el.dataset.k?.startsWith('data-f-0') && fx.all(el).some((o) => o._text === 'South')); // prettier-ignore
  pick.value = fx.all(pick).find((o) => o._text === 'South').value;
  pick.onchange();
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Fern']);
  assert.match(fx.words(fx.table()), /1 of 3 rows/);
});

test('a new row is at the end and ready to type in', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.bar('data-add-row-'));
  for (let n = 0; n < 50 && !(fx.cell(3, 'Plant') && fx.box(3, 'Plant')); n += 1) await settle();
  const box = fx.box(3, 'Plant');
  assert.ok(box);
  box.value = 'Sage';
  box.oninput();
  await fx.key(box, 'Enter');
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint', 'Sage']);
});

test('typing after Enter in the last row does not replace what was just saved', async (t) => {
  const fx = await openData(t);
  await fx.type(2, 'Plant', 'ONE');
  await fx.key(fx.cell(2, 'Plant'), 'T');
  assert.equal(fx.box(2, 'Plant') ?? null, null);
  assert.match(fx.said(), /The table ends here/);
  await fx.key(fx.cell(2, 'Plant'), 'Enter');
  assert.equal(fx.box(2, 'Plant').value, 'ONE');
  await fx.key(fx.box(2, 'Plant'), 'Escape');
  // Tab after the last cell, and Shift and Enter in the first row, have nowhere to go either.
  await fx.key(fx.cell(2, 'Bed'), 'F2');
  await fx.key(fx.box(2, 'Bed'), 'Tab');
  await fx.key(fx.cell(2, 'Plant'), 'T');
  await fx.key(fx.cell(0, 'Plant'), 'F2');
  await fx.key(fx.box(0, 'Plant'), 'Enter', { shiftKey: true });
  await fx.key(fx.cell(0, 'Plant'), 'T');
  assert.deepEqual(
    (await fx.read()).map((row) => row.c_1),
    ['Rose', 'Fern', 'ONE'],
  );
  // In any other row, Enter goes down and typing starts there.
  await fx.type(0, 'Plant', 'Lily');
  await fx.key(fx.cell(1, 'Plant'), 'T');
  assert.equal(fx.box(1, 'Plant').value, 'T');
});

test('a column is added, renamed, changed to another kind and removed', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.bar('data-add-column-'));
  fx.byKey('data-new-name').value = 'Height';
  await fx.press('data-new-text');
  await settle();
  assert.ok(fx.head('c_5'));
  await fx.type(0, 'c_5', '1,200');
  await fx.type(1, 'c_5', 'tall');
  await fx.tap(fx.head('c_5'));
  await fx.press('data-more');
  await fx.press('data-kind-number');
  await settle();
  assert.deepEqual(
    (await fx.read()).map((row) => row.c_5),
    ['1200', 'tall', null],
  );
  assert.match(fx.said(), /1 value does not fit/);
  const name = fx.byKey('data-name');
  name.value = 'Height in mm';
  name.oninput();
  name.onblur();
  await settle();
  assert.match(fx.words(fx.head('c_5')), /Height in mm/);
  await fx.press('data-column-off');
  await settle();
  assert.equal(fx.head('c_5'), undefined);
  await fx.click(fx.toastButton('Undo'));
  await settle();
  assert.ok(fx.head('c_5'));
});

test('several rows are marked with Shift and removed at once', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.number(0));
  await fx.tap(fx.number(1), { shiftKey: true });
  assert.match(fx.panel('data-row'), /2 rows are marked/);
  await fx.press('data-rows-off');
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Mint']);
  await fx.click(fx.toastButton('Undo'));
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Rose', 'Fern', 'Mint']);
});

test('cells from a spreadsheet change what is there and add rows past the end', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.cell(2, 'Plant'));
  const clipboardData = { getData: () => 'Basil\t5\nThyme\t$1,006.10' };
  await fx.table().onpaste({ target: fx.cell(2, 'Plant'), preventDefault() {}, stopPropagation() {}, clipboardData });
  await settle();
  const rows = await fx.read();
  assert.deepEqual(rows.map((row) => [row.c_1, row.c_2]).slice(2), [['Basil', '5'], ['Thyme', '1006.1']]); // prettier-ignore
  assert.match(fx.said(), /Pasted 4 cells.*1 row was added/);
});

test('only the rows in sight are drawn, and the last one is a key away', async (t) => {
  const rows = Array.from({ length: 1500 }, (_, i) => [`Plant ${i + 1}`, String(i), null, null]);
  const fx = await openData(t, { rows });
  assert.ok(fx.column('Plant').length < 60);
  await fx.tap(fx.cell(0, 'Plant'));
  await fx.key(fx.cell(0, 'Plant'), 'End', { ctrlKey: true });
  await settle();
  assert.equal(fx.column('Plant').at(-1), 'Plant 1500');
  assert.equal(fx.doc.activeElement, fx.cell(1499, 'Plant'));
});

test('where reading is refused, the reason shows in place of the rows', async (t) => {
  const fx = await openData(t, { assistant: true });
  assert.ok(!fx.cell(0, 'Plant'));
  assert.match(fx.words(fx.table()), /could not be read/);
});

test('the table is saved as a file, with all rows that the filter leaves', async (t) => {
  const rows = Array.from({ length: 1500 }, (_, i) => [i === 3 ? '=1+1' : `Plant ${i}`, '4.5', '2026-01-15', i % 2 ? 'North' : 'South']); // prettier-ignore
  const fx = await openData(t, { rows, at: 'table' });
  let text = '';
  const out = { write: async (more) => (text += more), close: async () => {} };
  const view = { showSaveFilePicker: async () => ({ createWritable: async () => out }) };
  view.self = view.top = view;
  fx.doc.defaultView = view;
  const save = async () => {
    text = '';
    await fx.press('more');
    await fx.press('more-export');
    await settle();
    await fx.press('export-save');
    await settle();
    return text.replace('\uFEFF', '').trimEnd().split('\r\n');
  };
  const all = await save();
  assert.deepEqual(all.slice(0, 2), ['Plant,Price (AUD),Planted,Bed', 'Plant 0,4.5,2026-01-15,South']);
  assert.deepEqual([all.length, all[4]], [1501, "'=1+1,4.5,2026-01-15,North"]);
  await fx.tap(fx.head('Bed'));
  await fx.press('data-filter-by');
  await settle();
  const pick = fx.all().find((el) => el.tagName === 'SELECT' && el.dataset.k?.startsWith('data-f-0') && fx.all(el).some((o) => o._text === 'South')); // prettier-ignore
  pick.value = fx.all(pick).find((o) => o._text === 'South').value;
  pick.onchange();
  await settle();
  const some = await save();
  assert.equal(some.length, 751);
  assert.ok(some.slice(1).every((line) => line.endsWith('South')));
});

test('choices are put in another order', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Bed'));
  await fx.press('data-more');
  const names = () => fx.all().filter((el) => /^data-choice-choice-/.test(el.dataset?.k ?? '')).map((el) => el.value); // prettier-ignore
  assert.deepEqual(names(), ['North', 'South']);
  await fx.tap(fx.all().find((el) => el.dataset?.k?.startsWith('data-choice-up-')));
  assert.deepEqual(names(), ['South', 'North']);
});

const sortBy = async (fx, name) => {
  await fx.tap(fx.head(name));
  await fx.press('data-sort-0');
  await settle();
};
const paste = async (fx, i, name, text) => {
  const clipboardData = { getData: (type) => (type === 'text/plain' ? text : '') };
  await fx.tap(fx.cell(i, name));
  await fx.table().onpaste({ target: fx.cell(i, name), preventDefault() {}, stopPropagation() {}, clipboardData });
  await settle();
};
/** Types without leaving the box. */
const startTyping = async (fx, i, name, text) => {
  await fx.tap(fx.cell(i, name));
  await fx.key(fx.cell(i, name), 'F2');
  const box = fx.box(i, name);
  box.value = text;
  box.oninput();
  return box;
};

test('after a change that the sort has not followed yet, rows are removed, emptied and pasted as they are seen', async (t) => {
  const fx = await openData(t);
  await sortBy(fx, 'Price');
  assert.deepEqual(fx.column('Plant'), ['Mint', 'Fern', 'Rose']);
  // Mint costs the most now, and still stands first until the user leaves the table.
  await fx.type(0, 'Price', '99');
  await paste(fx, 0, 'Bed', 'South');
  assert.equal((await fx.read()).find((row) => row.c_1 === 'Mint').c_4, (await fx.read())[1].c_4);
  await fx.type(0, 'Price', '98');
  const seen = fx.column('Plant');
  await fx.tap(fx.number(0));
  await fx.press('data-rows-off');
  await settle();
  assert.deepEqual((await fx.read()).map((row) => row.c_1).includes(seen[0]), false);
});

test('marks go when another device puts other rows in those places', async (t) => {
  const fx = await openData(t);
  await sortBy(fx, 'Plant');
  await fx.tap(fx.number(0));
  await fx.tap(fx.number(1), { shiftKey: true });
  const columns = [{ id: 'c_1', kind_rev: 1 }];
  await fx.ask([{ op: 'add_rows', table: fx.id, columns, rows: [['Aloe']] }]);
  await fx.ws.load();
  await settle();
  assert.deepEqual(fx.column('Plant'), ['Aloe', 'Fern', 'Mint', 'Rose']);
  await fx.press('data-rows-off');
  await settle();
  assert.equal((await fx.read()).length, 4);
});

test('what was being typed is saved when the user goes on in another cell without leaving the first', async (t) => {
  const rows = Array.from({ length: 1500 }, (_, i) => [`Plant ${i + 1}`, String(i), null, null]);
  const fx = await openData(t, { rows });
  await startTyping(fx, 2, 'Plant', 'Half a sen');
  const scroll = fx.table().querySelector('.tk-dt-scroll');
  scroll.scrollTop = 36 * 900;
  scroll.onscroll();
  await settle();
  await settle();
  assert.equal((await fx.read({ limit: 5 }))[2].c_1, 'Half a sen');
});

test('text typed in a row that was removed meanwhile stays above the table until the user chooses', async (t) => {
  const fx = await openData(t);
  const box = await startTyping(fx, 0, 'Plant', 'A long text');
  await fx.ask([{ op: 'remove_rows', table: fx.id, rows: [1] }]);
  await fx.key(box, 'Enter');
  await fx.type(0, 'Plant', 'Another');
  assert.match(fx.words(fx.table()), /"A long text" is not saved/);
  await fx.press('data-put-back-1-c_1');
  await settle();
  assert.deepEqual((await fx.read()).map((row) => row.c_1), ['A long text', 'Another', 'Mint']); // prettier-ignore
  assert.doesNotMatch(fx.words(fx.table().querySelector('.tk-dt-states')), /is not saved/);
});

test('pasted dates of one column are all read the same way round, and the app says so', async (t) => {
  const fx = await openData(t);
  await paste(fx, 0, 'Planted', '5/6/2026\n5/13/2026');
  assert.deepEqual((await fx.read()).slice(0, 2).map((row) => row.c_3), ['2026-05-06', '2026-05-13']); // prettier-ignore
  assert.match(fx.said(), /month, day, year/);
});

test('a copied cell with lines stays one cell, and words like a formula get a mark for other programs', async (t) => {
  const fx = await openData(t, { rows: [['one\ntwo', null, null, null], ['=1+1', null, null, null], ['c', null, null, null]] }); // prettier-ignore
  const kept = new Map();
  const clipboardData = { setData: (type, text) => kept.set(type, text), getData: (type) => kept.get(type) ?? '' };
  const ev = (i) => ({ target: fx.cell(i, 'Plant'), preventDefault() {}, stopPropagation() {}, clipboardData });
  await fx.tap(fx.cell(0, 'Plant'));
  fx.table().oncopy(ev(0));
  await fx.tap(fx.cell(2, 'Plant'));
  await fx.table().onpaste(ev(2));
  await settle();
  assert.deepEqual((await fx.read()).map((row) => row.c_1), ['one\ntwo', '=1+1', 'one\ntwo']); // prettier-ignore
  await fx.tap(fx.cell(1, 'Plant'));
  fx.table().oncopy(ev(1));
  assert.equal(kept.get('text/plain'), "'=1+1");
  // Words in a column of dates don't fit it, and can be a formula as well.
  await fx.ask([{ op: 'change_rows', table: fx.id, columns: [{ id: 'c_3', kind_rev: 1 }], rows: [{ row: 1, set: ['=2+2'], was: [null] }] }]); // prettier-ignore
  await fx.ws.load();
  await settle();
  await fx.tap(fx.cell(0, 'Planted'));
  fx.table().oncopy({ ...ev(0), target: fx.cell(0, 'Planted') });
  assert.equal(kept.get('text/plain'), "'=2+2");
  await fx.tap(fx.cell(1, 'Plant'));
  fx.table().oncopy(ev(1));
  await fx.tap(fx.cell(2, 'Plant'));
  await fx.table().onpaste(ev(2));
  await settle();
  assert.equal((await fx.read())[2].c_1, '=1+1');
});

test('a column moves, and a name that is saved with Enter is saved once', async (t) => {
  const fx = await openData(t);
  const heads = () => fx.all(fx.table()).filter((el) => el.dataset.k?.startsWith('data-col-')).map((el) => fx.words(el).trim()); // prettier-ignore
  await fx.tap(fx.head('Price'));
  await fx.press('data-more');
  await fx.press('data-right');
  await settle();
  assert.deepEqual(heads(), ['Plant', 'Planted', 'Price', 'Bed']);
  await fx.press('data-left');
  await settle();
  assert.deepEqual(heads(), ['Plant', 'Price', 'Planted', 'Bed']);
  const box = fx.byKey('data-name');
  box.value = 'Cost';
  box.oninput();
  box.onkeydown({ key: 'Enter', preventDefault() {} });
  box.onblur();
  await settle();
  await fx.click(fx.toastButton('Undo'));
  await settle();
  assert.deepEqual(heads(), ['Plant', 'Price', 'Planted', 'Bed']);
});

test('on a narrow screen every column can be reached from the bar', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.bar('data-columns-'));
  await fx.press('data-pick-c_4');
  await settle();
  await fx.press('data-sort-0');
  await settle();
  await settle();
  assert.match(fx.words(fx.table().querySelector('.tk-dt-why')), /3 rows, Bed sorted up/);
  await fx.press('data-column-off');
  await settle();
  assert.equal(fx.head('Bed'), undefined);
});

test('search in a note offers to look in every row and column, beside the filter, and back', async (t) => {
  const rows = Array.from({ length: 500 }, (_, i) => [`Plant ${i + 1}`, String(1000 + i), '2026-03-01', null]);
  const fx = await openData(t, { rows });
  await fx.tap(fx.head('Price'));
  await fx.press('data-filter-by');
  await settle();
  const look = async (text) => {
    const box = fx.byKey('find-words');
    box.value = text;
    box.oninput();
    const button = fx.byKey(`find-data-${fx.id}`);
    button.focus();
    await fx.click(button);
    await settle();
  };
  await fx.press('search');
  await look('$1,498');
  assert.deepEqual(fx.column('Plant'), ['Plant 499']);
  assert.equal(fx.doc.activeElement.dataset.k, 'find-words');
  await look('1 mar 2026');
  assert.match(fx.words(fx.table()), /500 rows/);
  await look('nowhere');
  assert.match(fx.words(fx.table()), /has “nowhere”/);
  await fx.press(`data-all-rows-${fx.id}`);
  await settle();
  assert.match(fx.words(fx.table()), /500 rows/);
  // The filter of the user is still there.
  assert.match(fx.words(fx.table()), /Sort and filter 1/);
  assert.equal(fx.doc.activeElement, fx.table());
});

test('a row that is hidden while it is empty can be shown, and typing goes on in it', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Bed'));
  await fx.press('data-filter-by');
  await settle();
  await fx.press('data-f-add');
  await settle();
  await fx.press('data-f-clear');
  await settle();
  assert.match(fx.words(fx.table()), /3 rows/);
  await fx.tap(fx.head('Bed'));
  await fx.press('data-filter-by');
  await settle();
  await fx.tap(fx.bar('data-add-row-'));
  await settle();
  const button = fx.toastButton('Show all rows');
  assert.equal(fx.doc.activeElement, button);
  await fx.click(button);
  for (let n = 0; n < 50 && !(fx.cell(3, 'Plant') && fx.box(3, 'Plant')); n += 1) await settle();
  assert.equal(fx.doc.activeElement, fx.box(3, 'Plant'));
});

test('a row that comes back with a newer value in the cell asks which one to keep', async (t) => {
  const fx = await openData(t);
  const box = await startTyping(fx, 0, 'Plant', 'Mine');
  const columns = [{ id: 'c_1', kind_rev: 1 }];
  await fx.ask([
    { op: 'change_rows', table: fx.id, columns, rows: [{ row: 1, set: ['Theirs'], was: ['Rose'] }] },
    { op: 'remove_rows', table: fx.id, rows: [1] },
  ]);
  await fx.key(box, 'Enter');
  await settle();
  await fx.press('data-put-back-1-c_1');
  await settle();
  await settle();
  assert.equal((await fx.read())[0].c_1, 'Theirs');
  assert.equal(fx.text(0, 'Plant'), 'Mine');
  assert.match(fx.words(fx.cell(0, 'Plant')), /Theirs/);
  assert.equal(fx.doc.activeElement, fx.table());
});

test('a name that is typed on after Enter is no clash', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Price'));
  const box = fx.byKey('data-name');
  for (const text of ['Cost', 'Costs']) {
    box.value = text;
    box.oninput();
    box.onkeydown({ key: 'Enter', preventDefault() {} });
    if (text === 'Cost') {
      box.value = 'Costs';
      box.oninput();
    }
    await settle();
  }
  assert.equal(fx.words(fx.head('Price')).trim(), 'Costs');
  assert.doesNotMatch(fx.said(), /another device/);
});

test('a filter is saved also when another window changed how the table shows', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Price'));
  await fx.press('data-sort-0');
  await settle();
  const url = '/api/core/research/view-overrides';
  const [row] = (await fx.api(`${url}?owner_id=app%3Aoptions&limit=50`)).view_overrides.filter(
    (one) => one.target_container_id === fx.id,
  );
  const deltas = JSON.parse(row.deltas_json);
  await fx.api(`${url}/${row.id}`, { method: 'PATCH', body: { expected_rev: row.rev, patch: { deltas_json: { ...deltas, widths: { c_1: 300 } } } } }); // prettier-ignore
  await fx.press('data-total-average');
  await settle();
  await settle();
  assert.match(fx.words(fx.foot('Price')), /Average/);
  const [now] = (await fx.api(`${url}?owner_id=app%3Aoptions&limit=50`)).view_overrides.filter(
    (one) => one.target_container_id === fx.id,
  );
  assert.equal(JSON.parse(now.deltas_json).widths.c_1, 300);
});

test('when another vault is opened, the rows are let go and only words that are not saved stay', async (t) => {
  const fx = await openData(t);
  const { local } = fx.ws.inner();
  const [model] = local.dataTables.values();
  leaveTables(local);
  assert.equal(local.dataTables.size, 0);
  model.drafts.set('1/c_1', { row: 1, value: 'Typed' });
  local.dataTables.set('kept', model);
  leaveTables(local);
  assert.deepEqual([model.pages.size, model.views.size, model.drafts.size], [0, 0, 1]);
});

test('a cell that was saved while the table was read, or once the server was back, shows what is stored', async (t) => {
  const fx = await openData(t);
  let isSlow = false;
  let at = '';
  fx.before = (_method, url) => void (at = url);
  fx.after = async () => {
    if (!isSlow || !at.includes('/data/read')) return;
    isSlow = false;
    await new Promise((resolve) => setTimeout(resolve, 200));
  };
  const box = await startTyping(fx, 0, 'Plant', 'Typed');
  isSlow = true;
  void fx.ws.load();
  for (let n = 0; n < 50 && isSlow; n += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  await fx.key(fx.box(0, 'Plant') ?? box, 'Enter');
  for (let n = 0; n < 8; n += 1) await settle();
  assert.deepEqual([(await fx.read())[0].c_1, fx.text(0, 'Plant')], ['Typed', 'Typed']);
});

test('words of a slow save stay with their table when another vault is opened meanwhile', async (t) => {
  const fx = await openData(t);
  const { local } = fx.ws.inner();
  const [model] = local.dataTables.values();
  fx.before = async (_method, url) => {
    if (!url.includes('/data/change')) return;
    await new Promise((resolve) => setTimeout(resolve, 150));
    throw new Error('Refused');
  };
  await fx.type(0, 'Plant', 'Typed');
  leaveTables(local);
  assert.deepEqual([...local.dataTables.values()], [model]);
  for (let n = 0; n < 5; n += 1) await settle();
  assert.equal([...model.drafts.values()][0].value, 'Typed');
  assert.equal(model.pages.size, 0);
});

test('a paste over a row that was removed meanwhile says which cells are not saved', async (t) => {
  const fx = await openData(t);
  fx.before = async (_method, url) => {
    if (url.includes('/data/change') && !fx.isSent) throw new Error('Refused');
  };
  await fx.type(0, 'Plant', 'Typed');
  fx.isSent = true;
  await fx.ask([{ op: 'remove_rows', table: fx.id, rows: [1] }]);
  await paste(fx, 0, 'Plant', 'One\nTwo');
  assert.match(fx.said(), /Pasted 1 cell\. 1 cell was not saved, because its row was removed/);
  assert.match(fx.words(fx.table()), /"Typed" is not saved/);
  assert.deepEqual((await fx.read()).map((row) => row.c_1), ['Two', 'Mint']); // prettier-ignore
});

test('choices become another kind by their names', async (t) => {
  const columns = [{ name: 'Plant' }, { name: 'When', kind: 'choice', choices: ['5/3/2026', '25/3/2026', 'later'] }];
  const rows = [['Rose', '5/3/2026'], ['Fern', '25/3/2026'], ['Mint', 'later']]; // prettier-ignore
  const fx = await openData(t, { columns, rows });
  await fx.tap(fx.head('When'));
  await fx.press('data-more');
  await fx.press('data-kind-date');
  await settle();
  assert.deepEqual((await fx.read()).map((row) => row.c_2), ['2026-03-05', '2026-03-25', 'later']); // prettier-ignore
  assert.match(fx.said(), /1 value does not fit/);
});

test('a column with as many different values as there can be choices becomes one of choices', async (t) => {
  const rows = Array.from({ length: 200 }, (_, i) => [`Bed ${i}`]);
  const fx = await openData(t, { columns: [{ name: 'Bed' }], rows });
  await fx.tap(fx.head('Bed'));
  await fx.press('data-more');
  await fx.press('data-kind-choice');
  await settle();
  const { columns } = await fx.api('/api/core/research/data/read', { method: 'POST', body: { table: fx.id } });
  assert.deepEqual([columns[0].kind, columns[0].choices.length], ['choice', 200]);
});

for (const [key, kept] of [
  ['mine', 'Daisy'],
  ['theirs', 'Tulip'],
]) {
  test(`in the panel of a row, a value changed on two devices has a button for each: ${key}`, async (t) => {
    const fx = await openData(t);
    await fx.tap(fx.cell(0, 'Plant'));
    await fx.key(fx.cell(0, 'Plant'), 'F2');
    const columns = [{ id: 'c_1', kind_rev: 1 }];
    await fx.ask([{ op: 'change_rows', table: fx.id, columns, rows: [{ row: 1, set: ['Tulip'], was: ['Rose'] }] }]);
    const box = fx.box(0, 'Plant');
    box.value = 'Daisy';
    box.oninput();
    await fx.key(box, 'Enter');
    await fx.tap(fx.number(0));
    await fx.press(`data-${key}-1-c_1`);
    // The made-up page drops the focus when the panel is drawn twice, as it is for a save. A browser does not.
    if (key === 'theirs') assert.equal(fx.doc.activeElement.dataset.k, 'data-value-1-c_1');
    await settle();
    assert.equal((await fx.read())[0].c_1, kept);
    assert.equal(fx.text(0, 'Plant'), kept);
    assert.ok(!fx.byKey(`data-${key}-1-c_1`), 'the question is gone');
  });
}

test('a column of choices without any says where to add them', async (t) => {
  const columns = [
    { name: 'Plant', kind: 'text' },
    { name: 'Bed', kind: 'choice', choices: [] },
  ];
  const fx = await openData(t, { columns, rows: [['Rose', null]] });
  await fx.tap(fx.cell(0, 'Bed'));
  await fx.key(fx.cell(0, 'Bed'), 'F2');
  const [, hint] = fx.box(0, 'Bed').children;
  assert.match(hint.textContent, /No choices yet/);
  assert.equal(hint.disabled, true);
});

test('Escape on a value that does not fit gives the saved one back, and says what was typed', async (t) => {
  const fx = await openData(t);
  await fx.type(0, 'Price', 'a lot', 'Escape');
  assert.equal((await fx.read())[0].c_2, '12.5');
  assert.match(fx.text(0, 'Price'), /12\.50/);
  assert.match(fx.said(), /"a lot" is not an amount in this currency, so Price was not changed/);
  await fx.type(0, 'Price', '14', 'Escape');
  assert.equal((await fx.read())[0].c_2, '14', 'what fits is saved, also with Escape');
});

test('the panel of a column has the name of that column', async (t) => {
  const fx = await openData(t);
  await fx.tap(fx.head('Price'));
  const name = () =>
    fx
      .all()
      .find((el) => el.classList.contains('tk-nm-data-column'))
      .getAttribute('aria-label');
  assert.equal(name(), 'Price');
  fx.ws.render();
  assert.equal(name(), 'Price');
});

test('a table on the screen shows what another device changed, and waits while the user types', async (t) => {
  const fx = await openData(t);
  const tulip = (was, now) =>
    fx.ask([{ op: 'change_rows', table: fx.id, columns: [{ id: 'c_1', kind_rev: 1 }], rows: [{ row: 1, set: [now], was: [was] }] }]); // prettier-ignore
  const later = async () => {
    await new Promise((resolve) => setTimeout(resolve, 400));
    await settle();
  };
  await tulip('Rose', 'Tulip');
  assert.equal(fx.text(0, 'Plant'), 'Rose');
  fx.ws.changedElsewhere({ by: 'another-device' });
  await later();
  assert.equal(fx.text(0, 'Plant'), 'Tulip');
  await fx.tap(fx.cell(1, 'Plant'));
  await fx.key(fx.cell(1, 'Plant'), 'F2');
  fx.box(1, 'Plant').value = 'Half a na';
  fx.box(1, 'Plant').oninput();
  await tulip('Tulip', 'Daisy');
  fx.ws.changedElsewhere({ by: 'another-device' });
  await later();
  assert.equal(fx.box(1, 'Plant').value, 'Half a na');
  assert.equal(fx.text(0, 'Plant'), 'Tulip');
  await fx.key(fx.box(1, 'Plant'), 'Enter');
  fx.table().dispatch('focusout', { relatedTarget: null });
  await settle();
  assert.equal(fx.text(0, 'Plant'), 'Daisy');
  assert.equal((await fx.read())[1].c_1, 'Half a na');
});
