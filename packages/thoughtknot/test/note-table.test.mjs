// The table of a note (#3346), pressed in the real screen with the real routes behind it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { saveTitle } from '../web/note-page.js';
import { isHalfDate } from '../web/note-fields-data.js';
import { readCells } from '../web/note-table-edit.js';
import { openRealScreen } from './note-screen-fixture.mjs';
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
  assert.match(fx.said(), /Cost was not changed\. "lots" is not/, 'it is read out too');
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

test('a pasted column with a date the other way round leaves out the ones that could be either', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Due').focus();
  await fx.paste(fx.cell('gate', 'Due'), '3/4/2027\r\n5/13/2027\r\n');
  assert.equal(fx.props('gate').Due, '2027-02-01');
  assert.equal(fx.props('seeds').Due, '2027-05-13');
  assert.match(fx.said(), /“5\/13\/2027” is not in your date order, so dates such as “3\/4\/2027” were left out/);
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
  const box = fx.byKey('box-new-row');
  assert.ok(fx.doc.activeElement === box);
  assert.equal(box.placeholder, 'Name');
  assert.equal(fx.inside('jobs').length, 2, 'no row is made until something is typed');
  box.value = 'Paint';
  box.oninput();
  await fx.key(box, 'Tab');
  await settle();
  const id = fx.inside('jobs').at(-1);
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

/** The value of a cell is changed somewhere else, and then the note is drawn again. */
async function changeElsewhere(fx, set) {
  const { rev } = fx.repo.getNode('gate');
  const body = { changes: [{ node_id: 'gate', expected_rev: rev, set }] };
  await fx.api('/api/core/research/fields/values', { method: 'POST', body });
  await fx.ws.load();
  await settle();
}
const toastButton = (fx, text) => fx.all().find((el) => el.tagName === 'BUTTON' && el._text === text);

test('a cell that was opened and left alone never writes over a newer value', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'F2');
  await changeElsewhere(fx, { [fx.ids.Owner]: 'Newer' });
  assert.equal(fx.box('gate', 'Owner').value, 'Newer');
  await fx.key(fx.box('gate', 'Owner'), 'Escape');
  assert.equal(fx.props('gate').Owner, 'Newer');
  await fx.key(fx.cell('gate', 'name'), 'F2');
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, { title: 'New gate' });
  await fx.ws.load();
  await settle();
  await fx.key(fx.box('gate', 'name'), 'Escape');
  assert.equal(fx.repo.getNode('gate').title, 'New gate');
});

test('typing over a value that has changed since asks which one to keep', async (t) => {
  const fx = await open(t);
  const typeLate = async (text, newer) => {
    await fx.key(fx.cell('gate', 'Owner'), 'F2');
    const box = fx.box('gate', 'Owner');
    box.value = text;
    box.oninput();
    await changeElsewhere(fx, { [fx.ids.Owner]: newer });
    await fx.key(fx.box('gate', 'Owner'), 'Escape');
    assert.equal(fx.props('gate').Owner, newer);
    assert.equal(fx.text('gate', 'Owner'), text, 'what was typed is still there');
    assert.match(fx.said(), /changed somewhere else/);
  };
  await typeLate('Anne', 'Newer');
  await fx.click(toastButton(fx, 'Keep "Newer"'));
  assert.equal(fx.text('gate', 'Owner'), 'Newer');
  await typeLate('Anne', 'Newest');
  await fx.click(toastButton(fx, 'Use "Anne"'));
  await settle();
  assert.equal(fx.props('gate').Owner, 'Anne');
  await typeLate('Bo', 'Cy');
  await fx.key(fx.cell('gate', 'Owner'), 'F2');
  await fx.key(fx.box('gate', 'Owner'), 'Enter');
  assert.equal(fx.props('gate').Owner, 'Bo', 'Enter uses it as well');
  assert.ok(!toastButton(fx, 'Use "Bo"'), 'and then the question goes');
  await typeLate('Di', 'Ed');
  await fx.key(fx.cell('gate', 'Owner'), 'Delete');
  assert.deepEqual([fx.props('gate').Owner, fx.text('gate', 'Owner')], ['Ed', 'Ed']);
});

test('a choice that was changed somewhere else is asked about by its name', async (t) => {
  const fx = await open(t);
  const body = { name: 'Size', kind: 'choice', choices: ['Small', 'Large', 'Huge'] };
  const { field } = await fx.api('/api/core/research/fields', { method: 'POST', body });
  const [small, large, huge] = field.choices.map((c) => c.id);
  fx.ids.Size = field.id;
  await changeElsewhere(fx, { [field.id]: small });
  const choices = field.choices.map((c) => ({ ...c, name: `${c.name}!` }));
  const url = `/api/core/research/fields/${encodeURIComponent(field.id)}`;
  await fx.api(url, { method: 'PATCH', body: { expected_rev: field.rev, patch: { choices } } });
  await fx.ws.load();
  await settle();
  await fx.key(fx.cell('gate', 'Size'), 'F2');
  const box = fx.box('gate', 'Size');
  box.value = large;
  box.oninput?.();
  await changeElsewhere(fx, { [field.id]: huge });
  await fx.key(fx.box('gate', 'Size'), 'Escape');
  assert.equal(fx.text('gate', 'Size'), 'Large!');
  assert.match(fx.cell('gate', 'Size').querySelector('.tk-t-why')._text, /changed to "Huge!"/);
  assert.ok(toastButton(fx, 'Use "Large!"') && toastButton(fx, 'Keep "Huge!"'));
});

test("a change that came in with a save of this window is still someone else's", async (t) => {
  const fx = await open(t);
  const press = (el, key) => el.onkeydown({ key, target: el, preventDefault() {}, stopPropagation() {} });
  // The window has not seen this yet, so its save is refused once and sent again.
  const { rev } = fx.repo.getNode('gate');
  const changes = [{ node_id: 'gate', expected_rev: rev, set: { [fx.ids.Owner]: 'Theirs' } }];
  await fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } });
  const type = (name, text) => {
    press(fx.cell('gate', name), 'F2');
    const box = fx.box('gate', name);
    box.value = text;
    box.oninput();
  };
  type('Cost', '7');
  press(fx.box('gate', 'Cost'), 'Escape');
  type('Owner', 'Mine');
  for (let i = 0; i < 4; i += 1) await settle();
  await fx.key(fx.box('gate', 'Owner'), 'Escape');
  assert.deepEqual([fx.props('gate').Cost, fx.props('gate').Owner], [7, 'Theirs']);
  assert.ok(toastButton(fx, 'Keep "Theirs"'));
});

test('what this window wrote before typing began is not taken for its own when it is set again', async (t) => {
  const fx = await open(t);
  await fx.type('gate', 'Owner', 'Bo', 'Escape');
  await changeElsewhere(fx, { [fx.ids.Owner]: 'Cy' });
  await fx.key(fx.cell('gate', 'Owner'), 'F2');
  const box = fx.box('gate', 'Owner');
  box.value = 'Di';
  box.oninput();
  await changeElsewhere(fx, { [fx.ids.Owner]: 'Bo' });
  await fx.key(fx.box('gate', 'Owner'), 'Escape');
  assert.equal(fx.props('gate').Owner, 'Bo');
  assert.ok(toastButton(fx, 'Keep "Bo"'));
});

test('typing on before the last save is done is not taken for a change somewhere else', async (t) => {
  const fx = await open(t);
  const press = (el, key) => el.onkeydown({ key, target: el, preventDefault() {}, stopPropagation() {} });
  for (const text of ['Bo', 'Bob']) {
    press(fx.cell('gate', 'Owner'), 'F2');
    const box = fx.box('gate', 'Owner');
    box.value = text;
    box.oninput();
    press(box, 'Escape');
  }
  for (let i = 0; i < 4; i += 1) await settle();
  assert.equal(fx.props('gate').Owner, 'Bob');
  assert.equal(fx.cell('gate', 'Owner').getAttribute('aria-invalid'), null);
});

test('a name is saved over the version that the change before it left, and not over a newer name', async () => {
  const sent = [];
  const local = { nodes: [{ id: 'gate', rev: 1, title: 'Gate' }], unsaved: new Map(), ownWrites: new Map() };
  const waitFor = { change: { rev: 2 } };
  const ctx = {
    local,
    coreBase: () => '',
    api: async (_url, { body }) => void sent.push(body),
    getZone: () => 'research',
    titleIsSaved: () => {},
    titleIsNotSaved: () => {},
    // Another change is still being saved, and gives the note a new version.
    asStep: async (fn) => {
      local.nodes = local.nodes.map((n) => ({ ...n, ...waitFor.change }));
      await fn();
    },
    loadStage: async () => {},
    renderStage: () => {},
  };
  await saveTitle(ctx, 'gate', 'New gate');
  assert.deepEqual(sent, [{ expected_rev: 2, patch: { title: 'New gate' } }]);
  assert.equal(local.unsaved.size, 0);
  // Its own name from a moment ago is not someone else's.
  local.nodes = [{ id: 'gate', rev: 2, title: 'Gate' }];
  waitFor.change = { rev: 3, title: 'New gate' };
  await saveTitle(ctx, 'gate', 'Newest gate');
  assert.equal(sent.pop().patch.title, 'Newest gate');
  waitFor.change = { rev: 4, title: 'Named elsewhere' };
  await saveTitle(ctx, 'gate', 'Mine');
  assert.equal(sent.length, 1);
  assert.match([...local.unsaved.values()][0].why, /changed to "Named elsewhere"/);
});

test('a date that could not be saved stays in its cell with the reason', async (t) => {
  const fx = await open(t);
  fx.db.db.exec(`CREATE TRIGGER full BEFORE UPDATE OF properties_json ON nodes BEGIN SELECT RAISE(ABORT, 'full'); END`);
  await fx.type('gate', 'Due', '2027-03-04', 'Escape');
  assert.equal(fx.text('gate', 'Due'), '2027-03-04');
  assert.equal(fx.cell('gate', 'Due').getAttribute('aria-invalid'), 'true');
  assert.equal(fx.props('gate').Due, '2027-02-01');
});

test('what is typed in a cell is saved the next time when the app closes before the cell is left', async (t) => {
  const fx = await open(t);
  const { saving, kept } = fx.ws.inner();
  const typeIn = async (name, text) => {
    fx.cell('gate', name).focus();
    await fx.key(fx.cell('gate', name), text[0] === ' ' ? 'F2' : text[0]);
    const box = fx.box('gate', name);
    box.value = text;
    box.oninput();
    return box;
  };
  await fx.key(await typeIn('Owner', 'Ben'), 'Escape');
  assert.deepEqual([fx.props('gate').Owner, saving.state(), fx.storage.kept.size], ['Ben', 'saved', 0]);
  // Typed back to what it was: nothing is left waiting.
  await fx.key(await typeIn('Owner', 'Ben'), 'Escape');
  await fx.key(await typeIn('name', ' '), 'Escape');
  assert.deepEqual([saving.state(), fx.storage.kept.size], ['saved', 0]);
  await fx.key(await typeIn('Cost', 'lots'), 'Escape');
  assert.deepEqual([saving.state(), fx.storage.kept.size], ['failed', 1], 'a value that does not fit waits');
  await fx.key(await typeIn('Cost', '7'), 'Escape');
  assert.deepEqual([fx.props('gate').Cost, saving.state(), fx.storage.kept.size], [7, 'saved', 0]);

  // The window closes in the middle of a word, once in a value and once in a name.
  for (const [name, text, stored] of [
    ['Owner', 'Cleo', () => fx.props('gate').Owner],
    ['name', 'Front gate', () => fx.repo.getNode('gate').title],
  ]) {
    const before = stored();
    const page = await openRealScreen(t, 'jobs', { from: fx });
    await settle();
    page.byKey(`cell-gate|${fx.ids[name] ?? name}`).onkeydown({
      key: text[0],
      target: page.byKey(`cell-gate|${fx.ids[name] ?? name}`),
      preventDefault() {},
      stopPropagation() {},
    });
    const box = page.byKey(`box-cell-gate|${fx.ids[name] ?? name}`);
    box.value = text;
    box.oninput();
    await settle();
    assert.deepEqual([stored(), page.storage.kept.size], [before, 1]);
    page.before = () => {
      throw new TypeError('Failed to fetch');
    };
    page.ws.inner().kept.forget('research');
    const next = await openRealScreen(t, 'jobs', { from: fx });
    for (let i = 0; i < 50 && stored() !== text; i += 1) await settle();
    assert.equal(stored(), text);
    await settle();
    assert.equal(next.storage.kept.size, 0);
  }
  kept.forget('research');
});

test('a value whose note is gone can be copied or let go, and does not wait for ever', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  local.fieldDrafts.set(`/api/core/research/not-there/${fx.ids.Owner}`, { text: 'Dora' });
  await settle();
  fx.ws.inner().kept.forget('research');
  const next = await openRealScreen(t, 'jobs', { from: fx });
  await settle();
  const all = () =>
    next
      .all()
      .map((el) => el._text)
      .join(' ');
  for (let i = 0; i < 50 && !/Not saved: "Dora"/.test(all()); i += 1) await settle();
  assert.match(all(), /Not saved: "Dora".*no longer here/);
  assert.equal(next.ws.inner().saving.state(), 'failed');
  await next.click(next.all().find((el) => el.dataset.k?.startsWith('unsaved-drop-')));
  await settle();
  assert.deepEqual([next.ws.inner().saving.state(), next.storage.kept.size], ['saved', 0]);
});

test('a date that is only partly typed is never kept, so it can not clear the stored one later', async (t) => {
  const fx = await open(t);
  const { local, saving } = fx.ws.inner();
  fx.cell('gate', 'Due').focus();
  await fx.key(fx.cell('gate', 'Due'), 'F2');
  const box = fx.box('gate', 'Due');
  assert.equal(box.type, 'date');
  const now = async (value, badInput) => {
    Object.assign(box, { value, validity: { badInput } });
    box.oninput();
    await settle();
    return fx.storage.kept.size;
  };
  assert.equal(await now('2027-03-01', false), 1);
  assert.equal(await now('', true), 0, 'one part was cleared');
  assert.equal(await now('0002-03-01', false), 0, 'the year is half typed');
  await now('', true);
  await fx.key(box, 'Escape');
  assert.deepEqual([fx.props('gate').Due, saving.state(), fx.storage.kept.size], ['2027-02-01', 'saved', 0]);

  // The row of fields under a title does the same.
  local.fieldDrafts.set(`/api/core/research/gate/${fx.ids.Due}`, { text: '', from: '2027-02-01', isHalf: true });
  await settle();
  assert.equal(fx.storage.kept.size, 0);
  assert.ok(isHalfDate({ type: 'date', value: '', validity: { badInput: true } }));
  assert.ok(!isHalfDate({ type: 'date', value: '', validity: { badInput: false } }), 'cleared on purpose');
  assert.ok(!isHalfDate({ type: 'text', value: '07', validity: {} }));
});

test('a value of a note in the Bin says so in words, and is saved once the note is back', async (t) => {
  const fx = await open(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'State', kind: 'choice', choices: [{ name: 'Rusty' }] },
  });
  const [{ id: rusty }] = field.choices;
  const bin = (when) => fx.db.db.prepare("UPDATE nodes SET deleted_at = ? WHERE id = 'gate'").run(when);
  bin(new Date().toISOString());
  const { local } = fx.ws.inner();
  local.fieldDrafts.set(`/api/core/research/gate/${field.id}`, { text: rusty });
  await settle();
  fx.ws.inner().kept.forget('research');
  const next = await openRealScreen(t, 'jobs', { from: fx });
  const line = () => next.all().find((el) => /^Not saved: "Rusty"/.test(el._text));
  for (let i = 0; i < 50 && !line(); i += 1) await settle();
  assert.ok(line());
  const again = () => next.click(next.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')));
  await again();
  await settle();
  assert.ok(line(), 'it is still in the Bin');
  bin(null);
  await again();
  for (let i = 0; i < 50 && (line() || !fx.props('gate')[field.key]); i += 1) await settle();
  assert.equal(fx.props('gate')[field.key], rusty);
  assert.deepEqual([next.ws.inner().saving.state(), next.storage.kept.size], ['saved', 0]);
});

test('a number or a date that was still being typed waits for the user when the app opens again', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  const at = (name) => `/api/core/research/gate/${fx.ids[name]}`;
  local.fieldDrafts.set(at('Cost'), { text: '7', from: '420.50' });
  local.fieldDrafts.set(at('Due'), { text: '1/3/20', from: '2027-02-01' });
  await settle();
  fx.ws.inner().kept.forget('research');
  const next = await openRealScreen(t, 'jobs', { from: fx });
  const { saving, local: there } = next.ws.inner();
  for (let i = 0; i < 50 && saving.state() !== 'failed'; i += 1) await settle();
  await settle();
  assert.match(there.fieldDrafts.get(at('Due')).why, /still typing "1\/3\/20" in Due/);
  assert.deepEqual([fx.props('gate').Cost, fx.props('gate').Due], [420.5, '2027-02-01']);
  assert.equal(next.storage.kept.size, 2);
  const cell = next.byKey(`cell-gate|${fx.ids.Cost}`);
  await fx.key(cell, 'F2');
  await fx.key(next.byKey(`box-cell-gate|${fx.ids.Cost}`), 'Enter');
  assert.equal(fx.props('gate').Cost, 7, 'Enter says that it is done');
});

test('words typed for a note that goes while the app is open can still be copied', async (t) => {
  const fx = await open(t);
  const { local, saving } = fx.ws.inner();
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'E');
  const box = fx.box('gate', 'Owner');
  box.value = 'Elsa';
  box.oninput();
  local.nodes = local.nodes.filter((n) => n.id !== 'gate');
  await fx.key(box, 'Escape');
  assert.ok(fx.all().some((el) => /^Not saved: "Elsa"/.test(el._text)));
  assert.deepEqual([saving.state(), fx.storage.kept.size], ['failed', 1]);
});

test('a number that was changed elsewhere is not replaced by one that was still being typed', async (t) => {
  // An empty field counts as a value too.
  for (const before of [420.5, null]) await tryIt(before);
  async function tryIt(before) {
    const fx = await open(t);
    const put = (value) => {
      const changes = [{ node_id: 'gate', expected_rev: fx.repo.getNode('gate').rev, set: { [fx.ids.Cost]: value } }];
      return fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } });
    };
    if (before === null) await put(null);
    const { local } = fx.ws.inner();
    local.fieldDrafts.set(`/api/core/research/gate/${fx.ids.Cost}`, {
      text: '7',
      from: before === null ? '' : '420.50',
    });
    await settle();
    fx.ws.inner().kept.forget('research');
    await put(500);
    const next = await openRealScreen(t, 'jobs', { from: fx });
    const there = next.ws.inner();
    for (let i = 0; i < 50 && there.saving.state() !== 'failed'; i += 1) await settle();
    await settle();
    const enter = async () => {
      await fx.key(next.byKey(`cell-gate|${fx.ids.Cost}`), 'F2');
      await fx.key(next.byKey(`box-cell-gate|${fx.ids.Cost}`), 'Enter');
    };
    await enter();
    assert.equal(fx.props('gate').Cost, 500);
    assert.match([...there.local.fieldDrafts.values()][0].why, /changed to "500"/);
    await enter();
    assert.equal(fx.props('gate').Cost, 7, 'the user saw it, and chose');
  }
});

test('half a date stays as it was typed in the row under a title too, and does not clear the date', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  local.fieldDrafts.set(`/api/core/research/gate/${fx.ids.Due}`, { text: '1/3/20', from: '2027-02-01' });
  await settle();
  fx.ws.inner().kept.forget('research');
  const next = await openRealScreen(t, 'gate', { from: fx });
  for (let i = 0; i < 50 && next.ws.inner().saving.state() !== 'failed'; i += 1) await settle();
  await settle();
  const box = next.byKey(`value-${fx.ids.Due}`);
  assert.deepEqual([box.type, box.value], ['text', '1/3/20']);
  box.onblur();
  await settle();
  assert.equal(fx.props('gate').Due, '2027-02-01');
});

test('a cell that is typed in again while it is being saved keeps the newer words', async (t) => {
  const fx = await open(t);
  const { saving } = fx.ws.inner();
  const go = [];
  const typeIn = async (text) => {
    fx.cell('gate', 'Owner').focus();
    await fx.key(fx.cell('gate', 'Owner'), text[0]);
    const box = fx.box('gate', 'Owner');
    box.value = text;
    box.oninput();
    await fx.key(box, 'Escape');
  };
  fx.before = (method) => (method === 'POST' ? new Promise((resolve) => go.push(resolve)) : null);
  await typeIn('Ben');
  await typeIn('Cleo');
  assert.equal(go.length, 1);
  go.shift()();
  for (let i = 0; i < 50 && go.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fx.storage.kept.size, 1, 'the second is still kept');
  assert.notEqual(saving.state(), 'saved');
  go.shift()();
  await settle();
  assert.deepEqual([fx.props('gate').Owner, saving.state(), fx.storage.kept.size], ['Cleo', 'saved', 0]);
});

const toastOf = (fx) => fx.all().findLast((el) => el.classList.contains('tk-undo-toast'));
const isChecked = (fx, id) => fx.repo.getNode(id).trust_status === 'official';

test('Enter, Space, a press and a double press change the tick of a row, and the table stays (#3698)', async (t) => {
  const fx = await open(t);
  const cell = () => fx.cell('gate', 'checked');
  const stays = () => {
    assert.equal(fx.ws.getActiveContainerId(), 'jobs');
    assert.ok(fx.isAt('gate', 'checked'));
  };
  assert.equal(fx.text('gate', 'checked'), 'No');
  cell().focus();
  assert.equal(await fx.key(cell(), 'Enter'), true);
  assert.equal(isChecked(fx, 'gate'), true);
  assert.equal(fx.text('gate', 'checked'), 'Yes');
  stays();
  assert.equal(await fx.key(cell(), ' '), true);
  assert.equal(isChecked(fx, 'gate'), false);
  stays();
  await fx.key(cell(), ' ', { repeat: true });
  await fx.key(cell(), 'x');
  assert.equal(isChecked(fx, 'gate'), false);
  const press = (detail) => {
    cell().onmousedown();
    cell().onclick({ stopPropagation() {}, target: cell(), detail });
  };
  press(1);
  press(2);
  cell().ondblclick({ stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 300));
  await settle();
  assert.equal(isChecked(fx, 'gate'), true);
  stays();
  await toastOf(fx)
    .querySelector('button')
    .onclick({ stopPropagation() {} });
  await settle();
  assert.equal(isChecked(fx, 'gate'), false);
  assert.equal(isChecked(fx, 'seeds'), false);
});

test('a tick covers only the words that the table showed', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'checked').focus();
  fx.repo.updateNode('gate', fx.repo.getNode('gate').rev, { title: 'Changed elsewhere' });
  await fx.key(fx.cell('gate', 'checked'), 'Enter');
  assert.equal(isChecked(fx, 'gate'), false);
  assert.match(fx.words(toastOf(fx)), /changed since you looked/);
});

test("beside an assistant, and on a note that holds others, a table's tick stays as it is", async (t) => {
  const fx = await open(t, { assistant: true });
  for (const key of ['Enter', ' ']) {
    fx.cell('gate', 'checked').focus();
    await fx.key(fx.cell('gate', 'checked'), key);
    assert.equal(isChecked(fx, 'gate'), false);
    assert.equal(fx.ws.getActiveContainerId(), 'jobs');
  }
  const own = await open(t);
  own.repo.createNode({ id: 'box', role: 'container', kind: 'note', topic: 'garden', title: 'Box', content_json: {} });
  own.repo.createPlacement({ id: 'jobs-box', parent_id: 'jobs', child_id: 'box', order_idx: 9 });
  await own.ws.load();
  await settle();
  own.cell('box', 'checked').focus();
  await own.key(own.cell('box', 'checked'), 'Enter');
  assert.equal(isChecked(own, 'box'), false);
});

/** Presses keys on whatever has the focus, one after another, without waiting for what they start. */
const typeOn = (fx, ...keys) => {
  for (const key of keys) {
    const el = fx.doc.activeElement;
    let isTaken = false;
    el.onkeydown?.({ key, target: el, preventDefault: () => (isTaken = true), stopPropagation() {} });
    // The box that the first letter opened has it already.
    if (!isTaken && el.tagName === 'INPUT') {
      el.value = key === 'Backspace' ? el.value.slice(0, -1) : el.value + key;
      el.oninput();
    }
  }
};
/** As in a browser: a box that is left hears of it. */
const leaveFor = async (fx, el) => {
  const box = fx.doc.activeElement;
  el.focus();
  box.onblur?.();
  await new Promise((go) => setTimeout(go, 5));
};
const isOnNewRow = (fx) => fx.doc.activeElement.dataset.k === 'box-new-row';

test('Enter in the last row goes on to a new row, and what is typed next never replaces a filled cell', async (t) => {
  const fx = await open(t);
  await fx.type('seeds', 'name', '2 litres');
  assert.ok(isOnNewRow(fx));
  typeOn(fx, 'B', 'r', 'e', 'a', 'd', ' ', '2');
  await settle();
  assert.equal(fx.inside('jobs').length, 2, 'no row is made before Enter');
  assert.equal(fx.doc.activeElement.value, 'Bread 2');
  typeOn(fx, 'Enter');
  await settle();
  assert.equal(fx.repo.getNode('seeds').title, '2 litres');
  assert.equal(fx.repo.getNode(fx.inside('jobs').at(-1)).title, 'Bread 2');
  assert.ok(isOnNewRow(fx));
  assert.equal(fx.doc.activeElement.value, '');
  const beside = () => fx.all().find((el) => el.classList.contains('tk-t-typed'))._text;
  assert.equal(beside(), '', 'a stored row does not wait any more');
  slow(fx);
  typeOn(fx, 'E', 'g', 'g', 'Enter');
  assert.equal(beside(), 'Egg');
  await wait(300);
  assert.equal(beside(), '');
});

test('a new row goes on in the column that was being filled, or in its name', async (t) => {
  const fx = await open(t);
  await fx.type('seeds', 'Owner', 'Bo');
  typeOn(fx, 'C', 'y', 'Escape');
  await settle();
  const id = fx.inside('jobs').at(-1);
  assert.equal(fx.props('seeds').Owner, 'Bo');
  assert.equal(fx.props(id).Owner, 'Cy');
  assert.equal(fx.doc.activeElement.dataset.k, 'new-row');
  fx.cell('gate', 'Owner').focus();
  await fx.click(fx.cell('gate', 'Owner'));
  await fx.press('new-row');
  assert.equal(fx.doc.activeElement.placeholder, 'Name');
});

test('Shift and Enter in the first row goes to the heading, and a held Enter makes no rows', async (t) => {
  const fx = await open(t);
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'Enter');
  await fx.key(fx.box('gate', 'Owner'), 'Enter', { shiftKey: true });
  assert.equal(fx.doc.activeElement.dataset.k, `head-jobs|${fx.ids.Owner}`);
  await fx.type('seeds', 'Owner', 'Bo');
  assert.equal(await fx.key(fx.doc.activeElement, 'Enter', { repeat: true }), true);
  await fx.key(fx.doc.activeElement, 'Escape');
  assert.equal(await fx.key(fx.doc.activeElement, 'Enter', { repeat: true }), true);
  assert.equal(await fx.key(fx.doc.activeElement, 'Enter'), false, 'a press of its own works as on any button');
  assert.equal(fx.inside('jobs').length, 2);
});

test('after Enter in the last row, no key is about that row any more', async (t) => {
  const fx = await open(t);
  const isLetGo = () => assert.ok(!fx.all().some((el) => el.classList.contains('is-selected') && el.tagName === 'TR'));
  await fx.type('seeds', 'Owner', 'Bo');
  assert.ok(isOnNewRow(fx));
  isLetGo();
  await fx.key(fx.doc.activeElement, 'Escape');
  for (const key of ['Backspace', 'Delete'])
    assert.equal(await fx.key(fx.byKey('new-row'), key), true, `${key} goes no further`);
  assert.deepEqual(fx.inside('jobs'), ['gate', 'seeds']);
  fx.cell('gate', 'Owner').focus();
  await fx.key(fx.cell('gate', 'Owner'), 'Enter');
  await fx.key(fx.box('gate', 'Owner'), 'Enter', { shiftKey: true });
  isLetGo();
});

const titles = (fx) => fx.inside('jobs').map((id) => fx.repo.getNode(id).title);
/** A server that takes its time for each change. */
const slow = (fx, ms = 60) => (fx.before = (method) => method !== 'GET' && new Promise((go) => setTimeout(go, ms)));
const wait = async (ms = 700) => {
  await new Promise((go) => setTimeout(go, ms));
  await settle();
};

test('on a slow server each Enter makes a row, and typing goes on in the box', async (t) => {
  const fx = await open(t);
  const before = titles(fx);
  await fx.type('seeds', 'name', 'Seeds');
  slow(fx);
  typeOn(fx, 'A', 'l', 'p', 'h', 'x', 'Backspace', 'a', 'Enter', 'Enter', 'B', 'e', 't', 'a', 'Enter', 'C', 'y');
  await wait();
  assert.deepEqual(titles(fx).slice(before.length), ['Alpha', 'Beta']);
  assert.ok(isOnNewRow(fx));
  assert.equal(fx.doc.activeElement.value, 'Cy');
  typeOn(fx, 'Enter');
  await wait(200);
  assert.deepEqual(titles(fx).slice(before.length), ['Alpha', 'Beta', 'Cy']);
});

test('an Enter at the end makes no empty row, also in another column', async (t) => {
  const fx = await open(t);
  await fx.type('seeds', 'Owner', 'Bo');
  slow(fx);
  typeOn(fx, 'D', 'i', 'Enter', 'Enter');
  await wait();
  const [, , id, ...more] = fx.inside('jobs');
  assert.equal(more.length, 0);
  assert.equal(fx.props(id).Owner, 'Di');
  assert.ok(isOnNewRow(fx));
  assert.equal(fx.doc.activeElement.placeholder, 'Owner');
});

const waitingLines = (fx) => [...fx.ws.inner().local.unsaved.values()].map((one) => one.title);

test('rows that wait when the vault changes are never written in the other one, and are saved on the way back', async (t) => {
  const fx = await open(t);
  const asked = [];
  await fx.type('seeds', 'name', 'Seeds');
  slow(fx, 150);
  const { before } = fx;
  fx.before = (method, at) => (method === 'GET' || asked.push([at, fx.zone]), before(method));
  typeOn(fx, 'A', 'l', 'p', 'h', 'a', 'Enter', 'B', 'e', 't', 'a', 'Enter', 'C', 'y', 'Enter');
  await fx.ws.leaveVault({ maxMs: 200 });
  fx.zone = 'private';
  fx.ws.enterVault();
  await wait();
  assert.deepEqual(
    asked.filter(([at]) => at.includes('/private/') && !at.includes('typing-key')),
    [],
  );
  assert.doesNotMatch(fx.words(fx.hostEl), /Beta|Cy/);
  fx.before = null;
  await fx.ws.leaveVault();
  fx.zone = 'research';
  fx.ws.enterVault();
  await fx.ws.load();
  await wait(1200);
  const all = titles(fx);
  for (const name of ['Alpha', 'Beta', 'Cy']) assert.equal(all.filter((one) => one === name).length, 1, name);
  assert.deepEqual(waitingLines(fx), []);
});

test('lines that could not be saved are shown, and Try again makes a row for each', async (t) => {
  const fx = await open(t);
  await fx.type('seeds', 'name', 'Seeds');
  fx.before = async (method) => {
    await new Promise((go) => setTimeout(go, 20));
    if (method !== 'GET') throw new Error('The disk is full.');
  };
  typeOn(fx, 'A', 'b', 'Enter', 'C', 'd', 'Enter');
  await wait(300);
  assert.deepEqual(waitingLines(fx), ['Ab\nCd']);
  assert.equal(fx.inside('jobs').length, 2);
  fx.before = null;
  const again = fx.all().find((el) => el.dataset.k?.startsWith('unsaved-again-rows-'));
  again.focus();
  await fx.click(again);
  await wait();
  assert.deepEqual(titles(fx).slice(-2), ['Ab', 'Cd']);
  assert.deepEqual(waitingLines(fx), []);
});

test('a cell that is pressed while rows are being saved stays chosen, and keeps its box', async (t) => {
  const fx = await open(t);
  await fx.type('seeds', 'name', 'Seeds');
  slow(fx);
  typeOn(fx, 'A', 'b', 'Enter', 'C', 'd');
  await leaveFor(fx, fx.cell('gate', 'Owner'));
  await fx.key(fx.cell('gate', 'Owner'), 'F2');
  fx.box('gate', 'Owner').value = 'Zed';
  fx.box('gate', 'Owner').oninput();
  await wait();
  assert.equal(fx.box('gate', 'Owner')?.value, 'Zed');
  assert.deepEqual(titles(fx).slice(-2), ['Ab', 'Cd']);
});

const signOf = (fx) => fx.byKey('save-sign').getAttribute('aria-label');
const down = (method) => {
  if (method) throw new TypeError('Failed to fetch');
};
const countOf = (fx) => fx.db.db.prepare('SELECT count(*) AS n FROM nodes WHERE deleted_at IS NULL').get().n;
const isInOne = (fx) => assert.equal(new Set(fx.inside('jobs')).size, fx.inside('jobs').length);
/** Until nothing waits any more. The app looks again by itself whether there is an answer. */
const untilSaved = async (fx) => {
  for (let i = 0; i < 80 && (waitingLines(fx).length > 0 || fx.ws.inner().local.catchingUp); i += 1) await wait(100);
  await settle();
};
const untilWaits = async (fx) => {
  for (let i = 0; i < 80 && waitingLines(fx).length === 0; i += 1) await new Promise((go) => setTimeout(go, 5));
};
/** The app closes: nothing that this screen still wants to do reaches the vault. */
const close = async (fx) => {
  fx.before = down;
  fx.ws.inner().kept.forget('research');
  await wait(50);
};

test('without a server the letters go on in one row, and it is saved once when there is one again (#3450)', async (t) => {
  const fx = await open(t);
  fx.before = down;
  await fx.press('new-row');
  for (const letter of 'Buy') {
    typeOn(fx, letter);
    await wait(100);
  }
  typeOn(fx, ...' milk', 'Enter');
  await wait(50);
  assert.deepEqual(waitingLines(fx), ['Buy milk']);
  assert.match(fx.words(fx.hostEl), /Buy milk/);
  assert.ok(isOnNewRow(fx));
  assert.equal(signOf(fx), 'Offline');
  typeOn(fx, 'E', 'g', 'x', 'Backspace', 'g', 'Enter');
  assert.deepEqual(waitingLines(fx), ['Buy milk\nEgg']);
  assert.equal(fx.inside('jobs').length, 2);
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  assert.deepEqual(titles(fx).slice(2), ['Buy milk', 'Egg']);
  assert.deepEqual(waitingLines(fx), []);
  await wait(50);
  assert.equal(signOf(fx), 'Saved');
});

test('rows that wait are still there after the app was closed, each in its column', async (t) => {
  for (const [name, before] of [
    ['without a server', down],
    ['on a server that never answers', (method) => method !== 'GET' && new Promise(() => {})],
  ]) {
    const fx = await open(t);
    await fx.type('seeds', 'Owner', 'Bo');
    fx.before = before;
    typeOn(fx, 'D', 'i', 'Enter', 'E', 'd');
    await wait(400);
    await close(fx);
    assert.ok(![...fx.storage.kept.values()].some((one) => /"(?:Di|Ed)"/.test(one)), 'only as a secret');
    const next = await openRealScreen(t, 'jobs', { from: fx });
    await untilSaved(next);
    await wait(400);
    const added = next.inside('jobs').slice(2);
    assert.deepEqual(
      added.map((id) => JSON.parse(next.repo.getNode(id).properties_json).Owner),
      ['Di', 'Ed'],
      name,
    );
    assert.deepEqual(waitingLines(next), []);
  }
});

test('a row whose answer got lost is not made twice, and is never left outside its table', async (t) => {
  for (const nth of [1, 2]) {
    const fx = await open(t);
    fx.byKey('new-row').focus();
    let count = 0;
    fx.after = (method) => {
      if (method !== 'GET' && (count += 1) === nth) throw new TypeError('Failed to fetch');
    };
    const before = countOf(fx);
    typeOn(fx, 'A', 'b', 'Enter');
    await wait(600);
    fx.after = null;
    await fx.ws.load();
    await untilSaved(fx);
    assert.deepEqual(titles(fx).slice(2), ['Ab'], `answer ${nth}`);
    assert.equal(countOf(fx), before + 1);
    isInOne(fx);
  }
});

test('when the table is in the Bin, its waiting rows stay, to copy or for when it is back', async (t) => {
  const fx = await open(t);
  fx.before = down;
  fx.byKey('new-row').focus();
  typeOn(fx, 'A', 'b', 'Enter');
  await wait(400);
  const before = countOf(fx);
  fx.repo.softDeleteNode('jobs', { expectedRev: fx.repo.getNode('jobs').rev });
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  assert.equal(countOf(fx), before - 1, 'no row is made');
  assert.deepEqual(waitingLines(fx), ['Ab']);
  assert.match(fx.words(fx.hostEl), /The table is no longer here/);
});

test('a later try leaves an open panel and what is chosen alone', async (t) => {
  const fx = await open(t);
  fx.before = down;
  fx.byKey('new-row').focus();
  typeOn(fx, 'A', 'b', 'Enter');
  await wait(400);
  fx.cell('gate', 'Owner').focus();
  await fx.press('more');
  assert.ok(fx.isOpen('more'));
  const chosen = fx.ws.inner().local.selectedNodeId;
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  assert.deepEqual(titles(fx).slice(2), ['Ab']);
  assert.ok(fx.isOpen('more'));
  assert.equal(fx.ws.inner().local.selectedNodeId, chosen);
});

test('when the session has ended the whole word is kept, and it is saved after signing in', async (t) => {
  const fx = await open(t);
  fx.before = (method) => {
    if (method !== 'GET') throw Object.assign(new Error('Please sign in.'), { status: 403, code: 'auth' });
  };
  fx.byKey('new-row').focus();
  typeOn(fx, 'M', 'i', 'l', 'k');
  await leaveFor(fx, fx.cell('gate', 'Owner'));
  await wait(100);
  assert.deepEqual(waitingLines(fx), ['Milk']);
  fx.cell('gate', 'Owner').focus();
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  assert.deepEqual(titles(fx).slice(2), ['Milk']);
});

test('Discard lets go of the rows that wait, and not of what is in the box', async (t) => {
  const fx = await open(t);
  fx.before = down;
  fx.byKey('new-row').focus();
  typeOn(fx, 'A', 'b');
  await leaveFor(fx, fx.byKey('new-row'));
  await wait(50);
  typeOn(fx, 'C', 'd');
  assert.deepEqual(waitingLines(fx), ['Ab']);
  await fx.click(fx.all().find((el) => el.dataset.k?.startsWith('unsaved-drop-rows-')));
  assert.equal(fx.byKey('box-new-row').value, 'Cd');
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  assert.equal(fx.inside('jobs').length, 2);
  typeOn(fx, 'Enter');
  await wait(100);
  assert.deepEqual(titles(fx).slice(2), ['Cd']);
});

test('closing the page asks first while a row waits, and not after', async (t) => {
  const asks = new Set();
  const had = globalThis.window;
  globalThis.window = {
    addEventListener: (type, fn) => type === 'beforeunload' && asks.add(fn),
    removeEventListener: (type, fn) => type === 'beforeunload' && asks.delete(fn),
  };
  t.after(() => (globalThis.window = had));
  const isAsking = () => [...asks].some((fn) => (fn({ preventDefault: () => (fn.did = true) }), fn.did));
  const fx = await open(t);
  fx.before = down;
  fx.byKey('new-row').focus();
  typeOn(fx, 'A');
  assert.ok(isAsking(), 'from the first letter on');
  await leaveFor(fx, fx.cell('gate', 'Owner'));
  await wait(50);
  assert.ok(isAsking());
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  assert.equal(asks.size, 0);
});

test('words for a column that is deleted meanwhile go in the name, and hold up no other row', async (t) => {
  const fx = await open(t);
  await fx.type('seeds', 'Owner', 'Bo');
  fx.before = down;
  typeOn(fx, 'D', 'i', 'Enter', 'E', 'd', 'Enter');
  await wait(400);
  fx.before = null;
  await fx.api(`/api/core/research/fields/${fx.ids.Owner}`, { method: 'DELETE' });
  await fx.ws.load();
  await untilSaved(fx);
  assert.deepEqual(titles(fx).slice(2), ['Di', 'Ed']);
  assert.deepEqual(waitingLines(fx), []);
});

test('a letter that is taken off again makes no row, and the sign says Saved', async (t) => {
  const fx = await open(t);
  fx.byKey('new-row').focus();
  typeOn(fx, 'A', 'Backspace');
  await leaveFor(fx, fx.cell('gate', 'Owner'));
  await wait(400);
  assert.equal(fx.inside('jobs').length, 2);
  assert.equal(signOf(fx), 'Saved');
});

test('letters typed after the app opens again start a row of their own', async (t) => {
  const fx = await open(t);
  fx.byKey('new-row').focus();
  fx.before = down;
  typeOn(fx, 'A', 'b', 'Enter');
  await wait(400);
  await close(fx);
  const next = await openRealScreen(t, 'jobs', { from: fx });
  let isOpen = false;
  next.before = (method) => method !== 'GET' && !isOpen && down(method);
  await untilWaits(next);
  next.byKey('new-row').focus();
  typeOn(next, 'C', 'd', 'Enter');
  assert.deepEqual(waitingLines(next), ['Ab\nCd']);
  isOpen = true;
});

test('words in the box are stored when another note opens, also when the box never hears that it was left', async (t) => {
  for (const isHeard of [true, false]) {
    const fx = await open(t);
    fx.byKey('new-row').focus();
    typeOn(fx, 'M', 'i', 'l', 'k');
    if (isHeard) await leaveFor(fx, fx.cell('gate', 'name'));
    // In this page only what was taken away itself knows that it is gone, and not what was in it.
    else Object.defineProperty(fx.byKey('box-new-row'), 'isConnected', { value: false });
    await fx.ws.focusContainer('diary');
    await wait(isHeard ? 100 : 1300);
    assert.deepEqual(titles(fx).slice(2), ['Milk']);
    await wait(50);
    assert.equal(signOf(fx), 'Saved');
  }
});

test('half a word in the box survives the table being drawn again', async (t) => {
  const fx = await open(t);
  fx.byKey('new-row').focus();
  typeOn(fx, 'M', 'i');
  await fx.ws.load();
  await wait(100);
  assert.ok(isOnNewRow(fx));
  typeOn(fx, 'l', 'k', 'Enter');
  await wait(100);
  assert.deepEqual(titles(fx).slice(2), ['Milk']);
});

test('without a server each row goes in the column that it was typed in', async (t) => {
  const fx = await open(t);
  fx.before = down;
  fx.byKey('new-row').focus();
  typeOn(fx, 'A', 'b', 'Enter', 'Escape');
  await wait(50);
  fx.cell('seeds', 'Owner').focus();
  await fx.key(fx.cell('seeds', 'Owner'), 'F2');
  await fx.key(fx.box('seeds', 'Owner'), 'Enter');
  typeOn(fx, 'B', 'o', 'Enter', 'Escape');
  fx.before = null;
  await fx.ws.load();
  await untilSaved(fx);
  const [one, two] = fx.inside('jobs').slice(2);
  assert.equal(fx.repo.getNode(one).title, 'Ab');
  assert.equal(fx.props(two).Owner, 'Bo');
});

test('rows that an earlier version kept are stored too', async (t) => {
  const fx = await open(t);
  fx.repo.createNode({
    id: 'made',
    role: 'element',
    kind: 'note',
    topic: 'garden',
    title: 'New Note',
    content_json: {},
  });
  fx.repo.createPlacement({ parent_id: 'jobs', child_id: 'made', order_idx: 5 });
  const lines = [
    { text: 'Ab', col: 'name', id: 'made', isMade: true },
    { text: 'Bo', col: fx.ids.Owner, id: null, isMade: false },
    { text: 'Cy', col: fx.ids.Owner, id: null, isMade: false },
  ];
  await fx.ws.inner().keep('research', 'rows/jobs', { kind: 'rows', note: 'jobs', lines });
  await close(fx);
  const next = await openRealScreen(t, 'jobs', { from: fx });
  await wait();
  const [made, ...more] = next.inside('jobs').slice(2);
  assert.equal(next.repo.getNode(made).title, 'Ab');
  assert.deepEqual(
    more.map((id) => JSON.parse(next.repo.getNode(id).properties_json).Owner),
    ['Bo', 'Cy'],
  );
  assert.deepEqual(waitingLines(next), []);
});

test('a value of a new row never turns up in the other vault, whenever that one is opened', async (t) => {
  for (const ms of [0, 60, 130, 200, 270]) {
    const fx = await open(t);
    await fx.type('seeds', 'Owner', 'Bo');
    slow(fx, 80);
    typeOn(fx, 'S', 'e', 'c', 'r', 'e', 't', 'Enter');
    await new Promise((go) => setTimeout(go, ms));
    await fx.ws.leaveVault({ maxMs: 0 });
    fx.zone = 'private';
    fx.ws.enterVault();
    await wait(400);
    const { local } = fx.ws.inner();
    assert.doesNotMatch(fx.words(fx.hostEl), /Secret/, `after ${ms}`);
    assert.ok(![...local.unsaved.keys(), ...local.fieldDrafts.keys()].some((key) => key.includes('/private/')));
    assert.ok(![...fx.storage.kept.keys()].some((key) => key.includes('tk-kept/private/')));
    fx.before = null;
    fx.zone = 'research';
    fx.ws.enterVault();
    await fx.ws.load();
    await untilSaved(fx);
    await wait(100);
    const added = fx.inside('jobs').slice(2);
    assert.deepEqual(
      added.map((id) => fx.props(id).Owner),
      ['Secret'],
      `after ${ms}`,
    );
  }
});

test('with nothing in the box, Undo is about the row before it, and with words it is about them', async (t) => {
  const fx = await open(t);
  fx.byKey('new-row').focus();
  typeOn(fx, 'A');
  const press = (more) => {
    let isStopped = false;
    const el = fx.doc.activeElement;
    el.onkeydown({ key: 'z', target: el, preventDefault() {}, stopPropagation: () => (isStopped = true), ...more });
    return isStopped;
  };
  assert.equal(press({ ctrlKey: true }), true);
  assert.ok(isOnNewRow(fx));
  typeOn(fx, 'Enter');
  await wait(100);
  for (const more of [{ ctrlKey: true }, { metaKey: true, shiftKey: true, key: 'Z' }]) {
    fx.byKey('box-new-row').focus();
    assert.equal(press(more), false, 'the app hears of it');
    assert.equal(fx.doc.activeElement.dataset.k, 'new-row');
  }
  await fx.pressKey('z');
  await settle();
  assert.equal(fx.inside('jobs').length, 2);
});
