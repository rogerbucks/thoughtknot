// The table of a note (#3346), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readCells } from '../web/note-table-edit.js';
import { openTable as open, settle } from './note-table-fixture.mjs';

test('a table shows its items and the fields they have, in words', async (t) => {
  const fx = await open(t);
  const heads = fx.all().filter((el) => el.tagName === 'TH');
  assert.deepEqual(
    heads.map((el) => el.querySelector('.tk-t-title')?._text ?? el._text),
    ['Name', 'Cost', 'Due', 'Owner', 'Checked', '', '2 rows'],
  );
  assert.equal(fx.text('gate', 'Cost'), '$420.50');
  assert.equal(fx.text('seeds', 'Cost'), '');
});

test('typing over a cell saves it, and Enter goes down', async (t) => {
  const fx = await open(t);
  await fx.type('gate', 'Cost', '99');
  assert.equal(fx.props('gate').Cost, 99);
  assert.equal(fx.text('gate', 'Cost'), '$99');
  assert.ok(fx.isAt('seeds', 'Cost'), 'the focus stays there after the table is drawn again');
  await fx.type('seeds', 'Owner', 'Bo', 'Escape');
  assert.equal(fx.props('seeds').Owner, 'Bo', 'Escape saves what was typed');
  assert.ok(fx.isAt('seeds', 'Owner'));
});

test('Tab saves and goes on to the next row, and leaves the table after the last cell', async (t) => {
  const fx = await open(t);
  await fx.type('gate', 'Owner', 'Cy', 'Tab');
  assert.equal(fx.props('gate').Owner, 'Cy');
  assert.ok(fx.isAt('gate', 'checked'));
  await fx.key(fx.cell('gate', 'checked'), 'Tab');
  assert.ok(fx.isAt('seeds', 'name'));
  await fx.key(fx.cell('seeds', 'name'), 'End');
  assert.ok(fx.isAt('seeds', 'checked'));
  assert.equal(await fx.key(fx.cell('seeds', 'checked'), 'Tab'), false);
});

test('Escape comes out of the table, and an arrow goes back in', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Cost').focus();
  await fx.key(fx.cell('gate', 'Cost'), 'Escape');
  const table = fx.byKey('table-jobs');
  assert.ok(fx.doc.activeElement === table);
  await fx.key(table, 'ArrowDown');
  assert.ok(fx.isAt('gate', 'name'));
});

test('a value that does not fit stays in the cell with the reason, and nothing is saved', async (t) => {
  const fx = await open(t);
  await fx.type('gate', 'Cost', 'lots');
  assert.equal(fx.props('gate').Cost, 420.5);
  assert.equal(fx.text('gate', 'Cost'), 'lots');
  assert.match(fx.cell('gate', 'Cost').querySelector('.tk-t-why')._text, /"lots" is not/);
  await fx.type('gate', 'Cost', '7');
  assert.equal(fx.props('gate').Cost, 7);
  assert.ok(!fx.cell('gate', 'Cost').querySelector('.tk-t-why'));
});

test('a name is changed in its cell, and an empty one is not saved', async (t) => {
  const fx = await open(t);
  await fx.type('gate', 'name', 'Front gate');
  assert.equal(fx.repo.getNode('gate').title, 'Front gate');
  await fx.type('gate', 'name', ' ');
  assert.equal(fx.repo.getNode('gate').title, 'Front gate');
});

test('Delete empties a cell, and Undo fills it again', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'Delete');
  assert.equal(fx.props('gate').Owner, undefined);
  await fx.pressKey('z');
  await settle();
  assert.equal(fx.props('gate').Owner, 'Ann');
});

test('half a word in a cell survives the table being drawn again', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'F2');
  const box = fx.box('gate', 'Owner');
  Object.assign(box, { value: 'Anne', selectionStart: 4, selectionEnd: 4 });
  box.oninput();
  await fx.ws.load();
  await settle();
  assert.ok(fx.box('gate', 'Owner') !== box);
  assert.equal(fx.box('gate', 'Owner').value, 'Anne');
  assert.ok(fx.doc.activeElement === fx.box('gate', 'Owner'));
  assert.equal(fx.props('gate').Owner, 'Ann');
});

test('cells pasted from a spreadsheet are one step of Undo, and say what did not fit', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'name').focus();
  await fx.paste(fx.cell('gate', 'name'), 'Gate post\t$1,200.50\t2027-03-01\r\nSeed box\tlots\t\r\nThird\t1\t\r\n');
  assert.equal(fx.repo.getNode('gate').title, 'Gate post');
  assert.equal(fx.repo.getNode('seeds').title, 'Seed box');
  assert.deepEqual(fx.props('gate'), { Cost: 1200.5, Due: '2027-03-01', Owner: 'Ann' });
  assert.equal(fx.props('seeds').Cost, undefined);
  assert.match(fx.said(), /Pasted 5 cells\. 1 cell left as before.*3 cells fell outside/);
  await fx.pressKey('z');
  await settle();
  assert.equal(fx.repo.getNode('gate').title, 'gate');
  assert.equal(fx.repo.getNode('seeds').title, 'seeds');
  assert.equal(fx.props('gate').Cost, 420.5);
});

test('copied text is read as rows and cells', () => {
  assert.deepEqual(readCells('a\tb\nc\t\n'), [
    ['a', 'b'],
    ['c', ''],
  ]);
  assert.deepEqual(readCells('"two\nlines"\t"say ""hi"""\r\nx'), [['two\nlines', 'say "hi"'], ['x']]);
  assert.deepEqual(readCells('"open\tb'), [['"open', 'b']]);
  assert.deepEqual(readCells('one'), [['one']]);
});

test('a new row starts in its name', async (t) => {
  const fx = await open(t);
  await fx.press('new-row');
  await settle();
  const id = fx.inside('jobs').at(-1);
  assert.equal(fx.inside('jobs').length, 3);
  const box = fx.box(id, 'name');
  assert.ok(fx.doc.activeElement === box);
  box.value = 'Paint';
  box.oninput();
  await fx.key(box, 'Tab');
  assert.equal(fx.repo.getNode(id).title, 'Paint');
  assert.ok(fx.isAt(id, 'Cost'));
});

test('what is typed waits to be saved until the mouse button is up', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'Enter');
  const box = fx.box('gate', 'Owner');
  box.value = 'Di';
  box.oninput();
  const other = fx.cell('seeds', 'Owner');
  await fx.point('pointerdown', other).catch(() => {});
  await fx.pressKey('', { type: 'pointerdown' });
  box.blur();
  await settle();
  assert.equal(fx.props('gate').Owner, 'Ann');
  assert.ok(fx.cell('seeds', 'Owner') === other, 'the cell that is pressed is still there');
  await fx.pressKey('', { type: 'pointerup' });
  await settle();
  assert.equal(fx.props('gate').Owner, 'Di');
});

test('one press chooses a cell, a second changes it, and a double press opens the item', async (t) => {
  const fx = await open(t);
  const cell = fx.cell('gate', 'Owner');
  const press = async (detail) => {
    cell.onmousedown();
    // As a browser does, before it tells of the click.
    cell.focus();
    await cell.onclick({ stopPropagation() {}, target: cell, detail });
  };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 300));
  await press(1);
  await pause();
  assert.ok(!fx.box('gate', 'Owner'));
  await press(1);
  await pause();
  assert.equal(fx.box('gate', 'Owner').value, 'Ann');
  await fx.key(fx.box('gate', 'Owner'), 'Escape');
  await press(1);
  await press(2);
  cell.ondblclick({ stopPropagation() {} });
  await settle();
  assert.equal(fx.ws.getActiveContainerId(), 'gate');
});

test('the bar of a chosen row stands at the foot, and its Edit changes the cell', async (t) => {
  const fx = await open(t);
  fx.cell('seeds', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'ArrowDown');
  assert.ok(fx.byKey('item-edit').closest('.tk-note-item').classList.contains('is-row'));
  await fx.press('item-edit');
  assert.ok(fx.box('seeds', 'Owner'));
});

test('a text of several lines keeps them when its cell is opened and left', async (t) => {
  const fx = await open(t);
  const { rev } = fx.repo.getNode('gate');
  fx.repo.updateNode('gate', rev, { properties_json: { Owner: 'one\r\ntwo' } });
  await fx.ws.load();
  await settle();
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'Enter');
  assert.equal(fx.box('gate', 'Owner').tagName, 'TEXTAREA');
  await fx.key(fx.box('gate', 'Owner'), 'Escape');
  assert.deepEqual(fx.props('gate'), { Owner: 'one\r\ntwo' });
});

test('a pasted choice goes by the name it has now', async (t) => {
  const fx = await open(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: {
      name: 'Size',
      kind: 'choice',
      choices: [
        { id: 'Small', name: 'Tiny' },
        { id: 'second', name: 'Small' },
      ],
    },
  });
  fx.ids.Size = field.id;
  const { rev } = fx.repo.getNode('gate');
  const changes = [{ node_id: 'gate', expected_rev: rev, set: { [field.id]: 'Small' } }];
  await fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } });
  await fx.ws.load();
  await settle();
  assert.equal(fx.text('gate', 'Size'), 'Tiny');
  fx.cell('gate', 'Size').focus();
  await fx.paste(fx.cell('gate', 'Size'), 'small');
  assert.equal(fx.props('gate').Size, 'second');
});

test('Edit in the bar of a row goes to the cell used last, also after the table was drawn again', async (t) => {
  const fx = await open(t);
  fx.cell('seeds', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'ArrowDown');
  await fx.ws.load();
  await settle();
  await fx.press('item-edit');
  assert.ok(fx.box('seeds', 'Owner'));
});

test('a paste says whether part of it was saved', async (t) => {
  const fx = await open(t);
  const { rev } = fx.repo.getNode('gate');
  let left = 1;
  fx.before = (method) => {
    if (method === 'POST' && left-- > 0) throw new Error('No connection.');
  };
  await fx.paste(fx.cell('gate', 'name'), 'Fence\t5');
  assert.match(fx.said(), /Nothing was pasted\. No connection/);
  assert.equal(fx.repo.getNode('gate').rev, rev, 'not the name either');
  fx.before = (method) => {
    if (method === 'PATCH') throw new Error('No connection.');
  };
  await fx.paste(fx.cell('gate', 'name'), 'Fence\t5');
  assert.match(fx.said(), /Only some of that was pasted\. Undo takes it back\./);
  assert.equal(fx.props('gate').Cost, 5);
  assert.equal(fx.repo.getNode('gate').title, 'gate');
});

test('a choice made with the arrow keys is saved by Enter, not by the first arrow', async (t) => {
  const fx = await open(t);
  const body = { name: 'Size', kind: 'choice', choices: ['Small', 'Large'] };
  const { field } = await fx.api('/api/core/research/fields', { method: 'POST', body });
  fx.ids.Size = field.id;
  const [small, large] = field.choices.map((c) => c.id);
  const changes = [{ node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set: { [field.id]: small } }];
  await fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } });
  await fx.ws.load();
  await settle();
  fx.cell('gate', 'Size').focus();
  await fx.key(fx.cell('gate', 'Size'), 'Enter');
  const box = fx.box('gate', 'Size');
  await fx.key(box, 'ArrowDown');
  box.value = large;
  box.onchange();
  await settle();
  assert.equal(fx.props('gate').Size, small);
  await fx.key(box, 'Enter');
  assert.equal(fx.props('gate').Size, large);
});

test('a refused date in a paste over several rows names its item', async (t) => {
  const fx = await open(t);
  const make = async (name, kind, settings) => {
    const out = await fx.api('/api/core/research/fields', { method: 'POST', body: { name, kind, settings } });
    return out.field.id;
  };
  const start = await make('Start', 'date');
  const end = await make('End', 'date');
  await make('Duration', 'duration', { start, end });
  const change = (id, last) => ({
    node_id: id,
    expected_rev: fx.repo.getNode(id).rev,
    set: { [start]: '2027-02-10', [end]: last },
  });
  const changes = [change('gate', '2027-02-12'), change('seeds', '2027-02-01')];
  await assert.rejects(fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } }), /seeds/);
});
