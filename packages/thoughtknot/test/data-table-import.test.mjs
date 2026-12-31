// Large pastes and files as data tables (#3542): reading them, putting it right, and going on when it stopped.
import assert from 'node:assert/strict';
import test from 'node:test';
import { partsOf } from '../web/data-table-big.js';
import { hasHeadings, lookAt, readRows, rowsOf, saidOf, separatorOf, textOf } from '../web/data-table-import.js';
import { csvText } from '../web/table-text.js';
import { useRegion } from '../web/region.js';
import { openRealScreen } from './note-screen-fixture.mjs';
import { settle } from './data-table-fixture.mjs';

useRegion({}, { languages: ['en-AU'] });
const ctx = { local: { fields: [] } };
const read = async (text, set = {}) => {
  const found = { ...lookAt(await rowsOf(text, separatorOf(text))), ...set };
  return { found, ...(await readRows(ctx, found)) };
};
const kinds = ({ columns }) => columns.map(({ kind }) => kind);

test('the sign between the values is found, and quotes can hold it', async () => {
  assert.equal(separatorOf('a;b;c\n1,5;2;3\n2,5;3;4'), ';');
  assert.equal(separatorOf('a,b\n"x;y;z",2\n"x;y",3'), ',');
  assert.equal(separatorOf('sep=|\na|b'), '|');
  assert.deepEqual(await rowsOf('a,"b ""c"", d"\r\n"two\nlines",\r\n\r\n5" nail,1', ','), [
    ['a', 'b "c", d'],
    ['two\nlines', ''],
    ['5" nail', '1'],
  ]);
});

test('files from Excel are read in the letters they were written in', () => {
  assert.equal(textOf(new TextEncoder().encode('Café')), 'Café');
  assert.equal(textOf(Uint8Array.from([0x43, 0x61, 0x66, 0xe9])), 'Café');
  assert.equal(textOf(Uint8Array.from([0xff, 0xfe, 0x43, 0, 0xe9, 0])), 'Cé');
  assert.throws(() => textOf(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0])), /not text/);
});

test('a first row of words is the headings, and one of values is not', () => {
  assert.equal(hasHeadings([['Name', 'Price'], ['Nail', '1']]), true); // prettier-ignore
  assert.equal(hasHeadings([['Nail', '1'], ['Bolt', '2']]), false); // prettier-ignore
  assert.equal(hasHeadings([['Nail', 'Nail'], ['Bolt', '2']]), false); // prettier-ignore
});

test('one odd value leaves a column of numbers as it is, and is kept', async () => {
  const lines = Array.from({ length: 30 }, (_, i) => `Nail ${i},${i === 7 ? 'about 5' : i},00${i}`);
  const out = await read(`Name,Count,Code\n${lines.join('\n')}`);
  assert.deepEqual(kinds(out), ['text', 'number', 'text']);
  assert.equal(out.values[7][1], 'about 5');
  assert.equal(out.values[3][2], '003');
  assert.equal(out.misfits, 1);
  assert.match(saidOf(out), /1 value does not fit/);
});

test('a day over 12 says which way round all the dates are, and the user can say it too', async () => {
  const out = await read('Name,When\na,04/03/2026\nb,04/25/2026');
  assert.deepEqual([out.found.order, out.found.isOpen], ['mdy', false]);
  assert.deepEqual(out.values.map(([, when]) => when), ['2026-04-03', '2026-04-25']); // prettier-ignore
  const plain = await read('Name,When\na,04/03/2026');
  assert.equal(plain.values[0][1], '2026-03-04');
  const told = await read('Name,When\na,04/03/2026', { order: 'mdy' });
  assert.equal(told.values[0][1], '2026-04-03');
});

test('one code far down makes the whole column text, and the first unclear number is told', async () => {
  const lines = Array.from(
    { length: 3000 },
    (_, i) => `Nail ${i},${i === 1501 ? '0412' : i + 1000},1.${100 + (i % 800)}`,
  );
  const out = await read(`Name,Code,Weight\n${lines.join('\n')}`);
  assert.deepEqual(kinds(out), ['text', 'text', 'number']);
  assert.equal(out.values[1501][1], '0412');
  const amounts = await read('Name,Count\na,"1,234"\nb,"2,500"');
  assert.match(saidOf(amounts), /“1,234” was read as/);
});

test('the file that this app writes comes back as it was', async () => {
  const text = csvText([['Name', "'=Sum"], ["'=1+1", ' two spaces ']]); // prettier-ignore
  const out = await read(text, { isHeaded: true });
  assert.equal(out.columns[1].name, '=Sum');
  assert.deepEqual(out.values, [['=1+1', ' two spaces ']]);
});

test('dates are read in the order that was chosen, also where the year comes first', async (t) => {
  useRegion({}, { languages: ['sv-SE'] });
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const out = await read('Name;When\na;04/03/2026\nc;05/03/2026', { order: 'mdy' });
  assert.deepEqual(out.values.map(([, when]) => when), ['2026-04-03', '2026-05-03']); // prettier-ignore
});

test('two-digit years are never read as days, also where the year comes first', async (t) => {
  t.after(() => useRegion({}, { languages: ['en-AU'] }));
  const whens = ({ values }) => values.map(([, when]) => when);
  for (const language of ['en-CA', 'sv', 'ja']) {
    useRegion({}, { languages: [language] });
    const last = await read('Name;When\na;13/05/26\nb;25/05/26\nc;04/06/26');
    assert.deepEqual(whens(last), ['2026-05-13', '2026-05-25', '2026-06-04'], language);
    assert.match(saidOf(last), /day, month, year/);
    const first = await read('Name;When\na;26-03-05\nb;26-03-06\nc;26-04-07');
    assert.deepEqual(whens(first), ['2026-03-05', '2026-03-06', '2026-04-07'], language);
    assert.equal(first.found.isOpen, true);
    const told = await read('Name;When\na;05/03/26\nb;06/03/26', { order: 'mdy' });
    assert.deepEqual(whens(told), ['2026-05-03', '2026-06-03'], language);
    const old = await read('Name;When\na;87/03/05\nb;26/03/06');
    assert.deepEqual([whens(old), old.found.isOpen], [['1987-03-05', '2026-03-06'], false], language);
  }
});

test('each column of dates has its own order, and one that is not clear follows the others', async () => {
  const out = await read('Name,Sent,Due,Paid\na,04/25/2026,25/04/2026,04/05/2026\nb,04/03/2026,03/04/2026,05/05/2026');
  assert.deepEqual(out.values[1].slice(1), ['2026-04-03', '2026-04-03', '2026-05-05']);
  assert.equal(out.values[0][3], '2026-04-05');
  assert.match(saidOf(out), /in Sent are read as month, day, year.*in Due are read as day, month, year/);
});

test('one odd date does not turn a column around, unless the user says so', async () => {
  const lines = Array.from({ length: 20 }, (_, i) => `x,04/${13 + (i % 9)}/2026,25/04/2026`);
  const text = `Name,Sent,Due\nfirst,02/05/2026,01/04/2026\nodd,13/04/2026,01/04/2026\n${lines.join('\n')}`;
  const isMixed = async (of) => lookAt(await rowsOf(of, separatorOf(of))).isMixed;
  assert.deepEqual([await isMixed(text), await isMixed('Name,Due\na,01/04/2026')], [true, false]);
  assert.equal((await read(text)).values[0][1], '2026-02-05');
  assert.equal((await read(text, { order: 'dmy', isChosen: true })).values[0][1], '2026-05-02');
  assert.deepEqual(kinds(await read('Name,Lot\na,99-01-05\nb,98-02-06')), ['text', 'text']);
});

test('the mark before a phone number goes before the kind of its column is found', async () => {
  const out = await read(csvText([['Name', 'Phone', 'Note'], ['a', "'+61412345678", "''=x"], ['b', "'+61412345679", 'y']])); // prettier-ignore
  const plain = await read('Name,Phone,Note\na,+61412345678,x\nb,+61412345679,y');
  assert.deepEqual([kinds(out), out.values[0][1]], [kinds(plain), plain.values[0][1]]);
  assert.equal(out.values[0][2], "'=x");
});

test('an amount in another currency is never read as one in the usual currency', async () => {
  const out = await read('Name,Cost\na,€12\nb,€14');
  assert.deepEqual(out.columns[1], { name: 'Cost', kind: 'text' });
  assert.equal(out.values[0][1], '€12');
});

test('parts are small enough for the server, also with long rows', () => {
  assert.deepEqual(partsOf(Array.from({ length: 12_000 }, () => ['x'])), [[0, 5000], [5000, 10_000], [10_000, 12_000]]); // prettier-ignore
  assert.equal(partsOf(Array.from({ length: 500 }, () => ['é'.repeat(9000)])).length, 5);
});

const openAdd = async (t, options) => {
  const fx = await openRealScreen(t, 'garden', options);
  await fx.press('add');
  await fx.press('add-table');
  await settle();
  fx.paste = async (text) => {
    fx.byKey('table-name').onpaste({ preventDefault() {}, clipboardData: { getData: () => text } });
    await settle();
  };
  fx.count = (sql) => fx.db.db.prepare(sql).pluck().get();
  fx.wait = async (test) => {
    for (let n = 0; n < 100 && !test(); n += 1) await settle();
    assert.ok(test());
  };
  return fx;
};
const LINES = Array.from({ length: 6000 }, (_, i) => `Nail ${i}\t${i}`).join('\n');

test('a paste of more than 1,000 rows makes a data table in one step, and one Undo takes it back', async (t) => {
  const fx = await openAdd(t);
  await fx.paste(`Item\tCount\n${LINES}`);
  assert.match(fx.panel('add'), /2 columns and 6,000 rows/);
  fx.byKey('table-name').value = 'Nails';
  await fx.press('table-make');
  await fx.wait(() => fx.toastButton('Change'));
  const { id } = fx.repo.studioDb.db.prepare("SELECT id FROM nodes WHERE title = 'Nails'").get();
  const ask = () => fx.api('/api/core/research/data/read', { method: 'POST', body: { table: id, limit: 1 } });
  assert.ok(fx.doc.activeElement.dataset.k.startsWith(`data-${id}|`));
  assert.equal((await ask()).count, 6000);
  assert.equal(fx.count('SELECT COUNT(*) FROM data_pastes WHERE part > 0'), 0);
  await fx.click(fx.toastButton('Undo'));
  await settle();
  await assert.rejects(ask, /not found/i);
});

test('a paste that stops halfway leaves nothing, and Carry on sends only the rest', async (t) => {
  const fx = await openAdd(t);
  await fx.paste(`Item\tCount\n${LINES}`);
  const sent = [];
  fx.before = (_, at) => {
    if (!at.includes('/pastes/hold')) return;
    sent.push(at);
    if (sent.length === 2) throw new Error('No answer.');
  };
  await fx.press('table-make');
  await fx.wait(() => fx.byKey('table-go-on'));
  assert.equal(fx.count("SELECT COUNT(*) FROM nodes WHERE kind = 'dataset'"), 0);
  await fx.press('table-go-on');
  await fx.wait(() => fx.toastButton('Change'));
  assert.equal(sent.length, 3);
  assert.equal(fx.count("SELECT COUNT(*) FROM nodes WHERE kind = 'dataset' AND deleted_at IS NULL"), 1);
});

test('Change after a paste reads it again another way', async (t) => {
  const fx = await openAdd(t);
  await fx.paste(`Item\tCount\n${LINES}`);
  await fx.press('table-make');
  await fx.wait(() => fx.toastButton('Change'));
  await fx.click(fx.toastButton('Change'));
  await fx.wait(() => fx.isOpen('add') && fx.byKey('table-headed'));
  await fx.press('table-headed');
  assert.match(fx.panel('add'), /6,001 rows/);
  assert.equal(fx.count("SELECT COUNT(*) FROM nodes WHERE kind = 'dataset' AND deleted_at IS NULL"), 0);
});

test('a paste that was left behind can be let go', async (t) => {
  const fx = await openRealScreen(t, 'garden');
  const body = { paste: 'left-in-a-test-1', part: 1, parts: 2, about: 'Old prices', rows: [['a']] };
  await fx.api('/api/core/research/data/pastes/hold', { method: 'POST', body });
  await fx.press('add');
  await fx.press('add-table');
  await settle();
  assert.match(fx.panel('add'), /Old prices/);
  await fx.press('paste-off-left-in-a-test-1');
  await settle();
  assert.deepEqual(await fx.api('/api/core/research/data/pastes'), []);
});

test('pressing Enter again while a paste is read or sent makes one table', async (t) => {
  const fx = await openAdd(t);
  const enter = () => fx.byKey('table-name').onkeydown({ key: 'Enter', preventDefault() {} });
  fx.byKey('table-name').onpaste({ preventDefault() {}, clipboardData: { getData: () => `Item\tCount\n${LINES}` } });
  enter();
  await fx.wait(() => /6,000 rows/.test(fx.panel('add')));
  enter();
  fx.byKey('table-name').oninput();
  assert.equal(fx.byKey('table-make'), undefined);
  enter();
  await fx.wait(() => fx.toastButton('Change'));
  await settle();
  assert.equal(fx.count("SELECT COUNT(*) FROM nodes WHERE kind = 'dataset'"), 1);
  assert.equal(fx.count("SELECT COUNT(*) FROM nodes WHERE title = 'New table' AND kind <> 'dataset'"), 0);
});
