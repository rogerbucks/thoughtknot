// Requirements: container_layouts, storage_contract
// Tables in the words of a note whose cells are joined (#3456): how they are stored, drawn, changed and copied.
import assert from 'node:assert/strict';
import test from 'node:test';
import { add, cellAt, findTable, join, plainTables, split, takeOut, writeTable } from '../web/text-table.js';
import { noteAsMarkdown } from '../web/note-markdown.js';
import { newTextTable } from '../web/note-text-table.js';
import { makeFakeDoc, openWords } from './text-table-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const WAS = globalThis.window;
globalThis.window = { ...PAGE_WORDS };
await import('../web/mm-markdown.js');
const { renderMarkdown } = globalThis.window.__TK_MARKDOWN__;
const MD = globalThis.window;
test.beforeEach(() => (globalThis.window = MD));
test.after(() => (globalThis.window = WAS));

const PLAIN = [
  '| Part | Shop | Cost |',
  '| --- | --- | ---: |',
  '| Timber | North | 20 |',
  '| Nails | North | 5 |',
].join('\n');
const read = (words, at = 0) => findTable(words, at).table;
const at = (table, r, c) => cellAt(table, r, c);

test('cells are joined across and down, keep all of their words, and split again', () => {
  const across = join(read(PLAIN), at(read(PLAIN), 1, 0), 'across');
  assert.match(writeTable(across), /\| Timber North \| \{<\} \| 20 \|/);
  const down = join(across, at(across, 1, 0), 'down');
  assert.equal(
    writeTable(down).split('\n').slice(2).join('\n'),
    '| Timber North Nails North | {<} | 20 |\n| {^} | {^} | 5 |',
  );
  assert.deepEqual(read(writeTable(down)), down, 'it reads as it was written');
  const again = split(down, at(down, 2, 1));
  assert.equal(writeTable(again).split('\n')[2], '| Timber North Nails North |  | 20 |');
  assert.equal(again.cells.length, 9);
  assert.equal(join(down, at(down, 1, 2), 'across'), null, 'there is nothing beside the last column');
});

test('a joined cell that is only partly in the way comes in as a whole', () => {
  const table = join(read(PLAIN), at(read(PLAIN), 1, 1), 'down');
  const next = join(table, at(table, 1, 0), 'across');
  const { r, c, h, w, text } = at(next, 2, 0);
  assert.deepEqual({ r, c, h, w, text }, { r: 1, c: 0, h: 2, w: 2, text: 'Timber North North Nails' });
});

test('rows and columns go in and out, and a joined cell over them grows and shrinks', () => {
  const table = join(read(PLAIN), at(read(PLAIN), 1, 1), 'down');
  const more = add(table, 'row', 2);
  assert.equal(at(more, 1, 1).h, 3);
  assert.equal(at(more, 2, 0).text, '');
  const less = takeOut(takeOut(more, 'row', 1), 'row', 1);
  assert.deepEqual([at(less, 1, 1).h, at(less, 1, 1).text], [1, 'North North']);
  const wide = add(table, 'column', 2);
  assert.equal(writeTable(wide).split('\n')[1], '| --- | --- | --- | ---: |', 'a column keeps its side');
  assert.equal(takeOut({ ...table, height: 1 }, 'row', 0), null, 'the last row stays');
});

test('words that hold a sign of a table, and cells past the last heading, are kept', () => {
  const words = '| A |\n| --- |\n| a \\| b | more |';
  const table = read(words);
  assert.deepEqual(
    table.cells.map(({ text }) => text),
    ['A', '', 'a | b', 'more'],
  );
  assert.match(writeTable(table), /\| a \\\| b \| more \|/);
  const typed = { ...table, cells: table.cells.map((one, i) => (i === 1 ? { ...one, text: 'two\nlines' } : one)) };
  assert.match(writeTable(typed), /\| A \| two lines \|/);
  for (const text of ['a\\', 'C:\\new', '\\|', '\\\\|x|', '|']) {
    const odd = { ...table, cells: table.cells.map((one, i) => (i === 1 ? { ...one, text } : one)) };
    assert.deepEqual(read(writeTable(odd)).cells, odd.cells, `${text} comes back as it was typed`);
  }
});

test('joined cells are drawn as one, and a sign that belongs to no cell shows as words', () => {
  const doc = makeFakeDoc();
  const el = renderMarkdown('Before.\n\n| A | {<} |\n| - | - |\n', { document: doc });
  assert.equal(el.querySelectorAll('table').length, 0, 'one dash is no table');
  const words = 'Before.\n\n| A | {<} | {^} |\n| --- | --- | --- |\n| {<} | b | c |\n| {^} | {^} | d |';
  const drawn = renderMarkdown(words, { document: doc, onText: () => {} });
  const cells = [...drawn.querySelectorAll('[data-cell]')].map((cell) => [
    cell.dataset.cell,
    cell.getAttribute('colspan'),
    cell.getAttribute('rowspan'),
  ]);
  assert.deepEqual(cells, [
    ['0|0', '2', null],
    ['0|2', null, null],
    ['1|0', null, '2'],
    ['1|1', null, '2'],
    ['1|2', null, null],
    ['2|2', null, null],
  ]);
  assert.equal(drawn.querySelectorAll('[data-table-at]')[0].dataset.tableAt, '9');
  const quoted = renderMarkdown('> | A |\n> | --- |\n> | b |', { document: doc, onText: () => {} });
  assert.equal(quoted.querySelectorAll('[data-table-at]').length, 0, 'one in a quote is changed as words');
});

test('a copy for another program has a simple table, and code and other tables stay as they are', () => {
  const table = '| A | {<} |\n| --- | --- |\n| b | c |\n| {^} | d |';
  const words = `Hi.\n\n${table}\n\n\`\`\`\n${table}\n\`\`\`\n\n|x|y|\n|---|---|\n|1|2|`;
  const out = plainTables(words);
  assert.ok(out.startsWith('Hi.\n\n| A |  |\n| --- | --- |\n| b | c |\n|  | d |\n\n```\n| A | {<} |'));
  assert.ok(out.endsWith('|x|y|\n|---|---|\n|1|2|'));
});

test('pressing a table opens it, joins two cells, and saves that as one step of Undo', async (t) => {
  const fx = await openWords(t, `Words.\n\n${PLAIN}\n\nMore.`);
  await fx.pressCell('1|1');
  await fx.press('tt-down');
  await fx.typeIn('1|1', 'North shop');
  await fx.press('tt-done');
  const joined = PLAIN.replace('| North | 20', '| North shop | 20').replace('| Nails | North |', '| Nails | {^} |');
  assert.equal(fx.stored(), `Words.\n\n${joined}\n\nMore.`);
  assert.equal(fx.byKey('tt-done'), undefined, 'the window is gone');
  await fx.undo();
  assert.equal(fx.stored(), `Words.\n\n${PLAIN}\n\nMore.`);
});

test('a table that was only looked at is not written again', async (t) => {
  const odd = '|a|b|\n|-----|---|\n|1|2|';
  const fx = await openWords(t, odd);
  const { rev } = fx.repo.getNode('diary');
  await fx.pressCell('0|0');
  await fx.press('tt-done');
  assert.equal(fx.repo.getNode('diary').rev, rev);
  await fx.pressCell('0|0');
  await fx.press('tt-across');
  await fx.press('tt-undo');
  await fx.press('tt-done');
  assert.equal(fx.stored(), odd);
});

test('words above that changed meanwhile stay, and a table that changed is never written over', async (t) => {
  const fx = await openWords(t, PLAIN);
  const change = (note) => fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note } });
  await fx.pressCell('1|0');
  change(`New line.\n\n${PLAIN}`);
  await fx.typeIn('1|0', 'Oak');
  await fx.press('tt-done');
  assert.equal(fx.stored(), `New line.\n\n${PLAIN.replace('Timber', 'Oak')}`);
  await fx.pressCell('1|0');
  change('Only this.');
  await fx.typeIn('1|0', 'Ash');
  await fx.press('tt-done');
  assert.equal(fx.stored(), 'Only this.');
  assert.ok(fx.byKey('tt-leave'), 'the window stays, so nothing typed is lost');
  await fx.press('tt-atEnd');
  await fx.press('tt-done');
  assert.equal(fx.stored(), `Only this.\n\n${PLAIN.replace('Timber', 'Ash')}`);
});

test('a new table that stays empty is taken out again, and one with words stays', async (t) => {
  const empty = newTextTable();
  const fx = await openWords(t, `Words.\n\n${empty}\n\nMore.`);
  const open = () => fx.ws.inner().openTextTable({ noteId: 'diary', part: 'note', at: 8, isNew: true });
  await open();
  await fx.typeIn('0|1', 'Who');
  await fx.press('tt-done');
  assert.equal(fx.stored(), `Words.\n\n${empty.replace('|  |  |', '|  | Who |')}\n\nMore.`);
  await open();
  await fx.typeIn('0|1', ' ');
  await fx.press('tt-done');
  assert.equal(fx.stored(), 'Words.\n\nMore.');
});

test('Enter on a table that has the focus opens it', async (t) => {
  const fx = await openWords(t, PLAIN);
  const table = fx.all().find((el) => el.dataset.tableAt === '0');
  let isTaken = false;
  const ev = { key: 'Enter', target: table, preventDefault: () => (isTaken = true) };
  table.closest('.tk-tree-host').dispatch('keydown', ev);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.ok(isTaken);
  assert.ok(fx.byKey('tt-done'));
  await fx.press('tt-done');
});

test('Copy as Markdown gives a joined table without its signs', async (t) => {
  const fx = await openWords(t, '| A | {<} |\n| --- | --- |\n| b | c |');
  const ctx = fx.ws.inner();
  const note = ctx.local.nodes.find(({ id }) => id === 'diary');
  const { text = '' } = noteAsMarkdown(ctx, note, 'list');
  assert.match(text, /\| A \| {2}\|/);
  assert.doesNotMatch(text, /\{<\}/);
});

test('an empty new table that is gone already closes, and nothing is written', async (t) => {
  const fx = await openWords(t, `${newTextTable()}\n\nMore.`);
  await fx.ws.inner().openTextTable({ noteId: 'diary', part: 'note', at: 0, isNew: true });
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: 'Only this.' } });
  await fx.press('tt-done');
  assert.equal(fx.byKey('tt-done'), undefined);
  assert.equal(fx.stored(), 'Only this.');
});

test('a table is followed when the parts of its note move, and never put in a part that is not words', async (t) => {
  const fx = await openWords(t, 'x');
  const text = (words) => ({ type: 'rich_text', text: words });
  const write = (...blocks) => fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { blocks } });
  const blocks = () => JSON.parse(fx.repo.getNode('diary').content_json).blocks;
  write(text('First.'), text(PLAIN));
  await fx.ws.load();
  await fx.pressCell('1|0');
  const photo = { type: 'image', src: '', caption: 'Wall' };
  write(text('First.'), photo, text(PLAIN));
  await fx.typeIn('1|0', 'Oak');
  await fx.press('tt-done');
  assert.deepEqual(
    blocks().map((block) => block.text),
    ['First.', undefined, PLAIN.replace('Timber', 'Oak')],
  );
  await fx.pressCell('1|0');
  write(text('First.'), photo);
  await fx.typeIn('1|0', 'Ash');
  await fx.press('tt-done');
  await fx.press('tt-atEnd');
  assert.equal(blocks()[0].text, `First.\n\n${PLAIN.replace('Timber', 'Ash')}`);
  assert.equal(blocks()[1].text, undefined);
  await fx.press('tt-done');
});
