// Requirements: container_layouts, storage_contract
// Placing something in the words of a note, showing it another way and taking it out, on the real screen (#3459).
import assert from 'node:assert/strict';
import test from 'node:test';
import { softDeleteViewOverride } from '../src/core-repo-crud.mjs';
import { writeEmbed } from '../web/note-embed-line.js';
import { openPlaceMenu, placesToShow } from '../web/note-embed-menu.js';
import { withLine } from '../web/note-embed-put.js';
import { createSlash, slashIn } from '../web/note-screen-slash.js';
import { openTable } from './note-table-fixture.mjs';
import { PAGE_WORDS } from './page-words.mjs';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
const line = (id, as = 'card') => writeEmbed({ id, as });

async function open(t, note, options) {
  const was = globalThis.window;
  t.after(() => (globalThis.window = was));
  globalThis.window = { ...PAGE_WORDS };
  await import(`../web/mm-markdown.js?menu=${Math.random()}`);
  const fx = await openTable(t, options);
  fx.doc.createTextNode = (words) => Object.assign(fx.doc.createElement('#text'), { textContent: words });
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note } });
  await fx.ws.load();
  await fx.ws.focusContainer('diary');
  await wait();
  fx.stored = () => JSON.parse(fx.repo.getNode('diary').content_json).note;
  fx.boxes = () => fx.all().filter((el) => el.classList.contains('tk-embed-box'));
  fx.press = async (key) => (await fx.click(fx.byKey(key)), wait());
  fx.keys = (start) =>
    fx
      .all()
      .map((el) => el.dataset.k ?? '')
      .filter((k) => k.startsWith(start));
  fx.choose = async (el) => {
    fx.pressOn(el);
    await wait();
    await fx.press('item-more');
  };
  return fx;
}

test('Add shows a note after the last words, in the view that was typed, and Undo takes it out', async (t) => {
  const fx = await open(t, 'Words.\n');
  await fx.press('add');
  await fx.press('add-place');
  assert.ok(!fx.keys('place-').includes('place-diary-card'), 'not the note itself');
  const find = fx.byKey('place-find');
  find.value = 'job chart';
  find.oninput();
  assert.deepEqual(
    fx.keys('place-').filter((k) => !['place-find', 'place-new-table'].includes(k)),
    ['place-jobs-chart'],
  );
  await fx.press('place-jobs-chart');
  assert.equal(fx.stored(), `Words.\n\n${line('jobs', 'chart')}`);
  assert.equal(fx.boxes()[0].dataset.nodeId, 'jobs');
  assert.equal(fx.repo.listPlacements?.({ parent_id: 'diary' })?.length ?? 0, 0, 'it is no item of the note');
  await fx.pressKey('z');
  await wait(200);
  assert.equal(fx.stored(), 'Words.\n');
});

test('its menu shows it another way, and takes out the line that was pressed and nothing else', async (t) => {
  const fx = await open(t, ['One.', line('jobs', 'table'), 'Two.', line('jobs', 'table'), 'Three.'].join('\n\n'));
  await fx.choose(fx.boxes()[1]);
  assert.equal(fx.byKey('item-archive'), undefined, 'that would put the original away');
  assert.match(fx.panel('item'), /in the words of 1 note/);
  await fx.press('embed-as-chart');
  const both = ['One.', line('jobs', 'table'), 'Two.', line('jobs', 'chart'), 'Three.'];
  assert.equal(fx.stored(), both.join('\n\n'));
  await fx.choose(fx.boxes()[0]);
  await fx.press('embed-out');
  assert.equal(fx.stored(), both.toSpliced(1, 1).join('\n\n'));
  assert.ok(fx.repo.getNode('jobs'), 'the original stays');
});

test("a line that was changed somewhere else is left alone, and so are an assistant's rights", async (t) => {
  const at = 6;
  const words = `One.\n\n${line('jobs', 'table')}\n\nTwo.`;
  const it = { at, id: 'jobs', as: 'table' };
  assert.equal(withLine(words, it, line('jobs')), `One.\n\n${line('jobs')}\n\nTwo.`);
  assert.equal(withLine(words, it, null), 'One.\n\nTwo.');
  assert.equal(withLine(line('jobs', 'table'), { ...it, at: 0 }, null), '');
  assert.equal(withLine(`More. ${words}`, it, null), null);
  assert.equal(withLine(words, { ...it, as: 'chart' }, null), null);
  const fx = await open(t, words, { assistant: true });
  assert.equal(fx.byKey('add-place'), undefined);
  assert.equal(fx.ws.inner().canEditWords(fx.repo.getNode('diary')), false);
});

test('the "/" list: arrows and Enter choose, Escape closes, and the words keep the focus', async (t) => {
  const fx = await open(t, 'Words.');
  const ctx = fx.ws.inner();
  const box = fx.doc.createElement('textarea');
  const got = [];
  const rows = [{ key: 'todo', label: 'To-do', iconName: 'check', run: () => got.push('todo') }];
  const menu = () => openPlaceMenu({ ctx, box, noteId: 'diary', rows, insert: (text) => got.push(text) });
  const press = (one, key) => one.press({ key, preventDefault() {}, stopPropagation() {} });
  const first = menu();
  assert.equal(fx.keys('todo').length, 1, "the editor's own rows come first");
  assert.equal(first.update('jobs table'), true);
  press(first, 'ArrowDown');
  press(first, 'Enter');
  await wait();
  assert.deepEqual(got, [line('jobs', 'table')]);
  assert.equal(first.isOpen(), false);
  const second = menu();
  press(second, 'Enter');
  assert.deepEqual(got.slice(1), ['todo']);
  const third = menu();
  assert.equal(press(third, 'x'), false, 'a letter goes on into the words');
  assert.equal(press(third, 'Escape'), true);
  assert.equal(box.attrs['aria-activedescendant'], undefined);
  assert.equal(menu().update('no such thing'), false);
});

test('each note is listed once until something is typed, in its usual view', async (t) => {
  const fx = await open(t, 'Words.');
  const all = placesToShow(fx.ws.inner(), 'diary');
  assert.equal(all.filter(({ node }) => node.id === 'jobs').length, 1);
  assert.equal(all.find(({ node }) => node.id === 'jobs').as, 'table');
  assert.equal(all.find(({ node }) => node.id === 'gate').as, 'card');
  const views = () => placesToShow(fx.ws.inner(), 'diary', 'jobs').map(({ as }) => as);
  assert.deepEqual(views(), ['table', 'card', 'board', 'calendar', 'schedule', 'pivot', 'map', 'chart']);
  await fx.api('/api/core/research/edges', {
    method: 'POST',
    body: { from_id: 'gate', to_id: 'seeds', kind: 'related' },
  });
  await fx.ws.load();
  assert.ok(views().includes('hierarchy'), 'where two of its items are linked');
  const { local } = fx.ws.inner();
  local.fields = local.fields.filter(({ kind }) => kind !== 'date');
  assert.deepEqual(
    views(),
    ['table', 'card', 'board', 'hierarchy', 'pivot', 'map', 'chart'],
    'without dates there is no calendar',
  );
  const { id } = fx.repo.createNode({
    ...{ role: 'element', kind: 'media', title: 'North wall', topic: 'garden' },
    content_json: { mime: 'image/png', size: 9 },
  });
  await fx.ws.load();
  const named = (query) => placesToShow(fx.ws.inner(), 'diary', query).map(({ node }) => node.id);
  assert.deepEqual(named('photo'), [id], 'a kept file is found by what it is');
  assert.ok(!named('video').includes(id));
});

test('a "/" opens the list at the start of a word, and not in an address, code or a table', () => {
  const at = (before, after = '') => slashIn(before + after, before.length);
  assert.deepEqual(at('One.\n/'), { from: 5, query: '' });
  assert.deepEqual(at('- [ ] see /job ch', ' after'), { from: 10, query: 'job ch' });
  for (const words of ['and/', 'https://', 'a / b\n', 'yes / ', 'yes / no', '```\n/', '| a |\n| --- |\n| /'])
    assert.equal(at(words), null, words);
});

test('while typing, "/" takes itself out of the words when something is chosen, and stays when not', async (t) => {
  const fx = await open(t, 'Words.');
  const ctx = { ...fx.ws.inner(), doc: Object.assign(fx.doc, { getSelection: () => null }) };
  const box = fx.doc.createElement('div');
  const heard = {};
  Object.assign(box, {
    getBoundingClientRect: () => ({ left: 0, top: 0, bottom: 20 }),
    addEventListener: (type, fn) => (heard[type] = fn),
    put(from, to, words, start, end) {
      box.value = box.value.slice(0, from) + words + box.value.slice(to);
      Object.assign(box, { selectionStart: start, selectionEnd: end });
    },
    putLine: (from, to, words) => box.put(from, to, words, from, from),
    setSelectionRange: (start, end) => Object.assign(box, { selectionStart: start, selectionEnd: end }),
  });
  const slash = createSlash(ctx, box, 'diary');
  const type = (value, inputType = 'insertText') => {
    Object.assign(box, { value, selectionStart: value.length, selectionEnd: value.length });
    slash.typed({ inputType });
  };
  const press = (key) => {
    const ev = { key, kept: false, preventDefault() {}, stopPropagation() {} };
    heard.keydown(Object.assign(ev, { stopImmediatePropagation: () => (ev.kept = true) }));
    return ev.kept;
  };
  type('Call /');
  type('Call /to-d');
  assert.equal(press('Enter'), true, 'Enter is for the list');
  assert.equal(box.value, '- [ ] Call ');
  assert.equal(press('Enter'), false, 'and then for the words again');
  for (const word of ['/todo', '/to do', '/task', '/Tick']) {
    type('/');
    type(word);
    assert.equal(fx.keys('slash-')[0], 'slash-todo', word);
    press('Enter');
    assert.equal(box.value, '- [ ] ', word);
  }
  type('/');
  type('/jobs table');
  await wait();
  press('Enter');
  assert.equal(box.value, line('jobs', 'table'));
  type('/');
  type('/no such thing');
  assert.equal(slash.isOpen(), false);
  // A table for text comes after the usual one, and opens as soon as it is in the words (#3456).
  let opened = null;
  Object.assign(ctx.local, { editing: { key: 'note' } });
  Object.assign(ctx, { stopEditing: async () => {}, openTextTable: async (place) => (opened = place) });
  type('/');
  type('/table');
  const offered = fx.keys('slash-');
  assert.ok(offered.indexOf('slash-new-table') < offered.indexOf('slash-text-table'));
  type('/text');
  press('Enter');
  await wait();
  assert.match(box.value, /^\| {2}\| {2}\|\n\| --- \| --- \|/);
  assert.deepEqual(opened, { noteId: 'diary', part: 'note', at: 0, isNew: true });
  ctx.local.editing = null;
  type('a /', 'insertFromPaste');
  assert.equal(slash.isOpen(), false, 'pasted words open nothing');
  type('/');
  press('Escape');
  type('/to');
  assert.equal(slash.isOpen(), false, 'once closed it stays closed for this one');
  type('/');
  type('/table');
  press('Enter');
  type('/table and more');
  await wait(200);
  assert.match(box.value, /^\[[^\]]+\]\(tk:note\/[^)]+\?as=table\) and more$/, 'what is typed while it is saved stays');
  assert.equal(box.selectionEnd, box.value.length);
  type('/');
  slash.close();
  assert.equal(slash.isOpen(), false);
});

test('a new table from "Show in the words" stands in the words, and one Undo takes out both', async (t) => {
  const fx = await open(t, 'Words.\n');
  const body = { parent_id: 'diary', child_id: 'seeds' };
  await fx.api('/api/core/research/placements', { method: 'POST', body });
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { default_layout: 'table' });
  await fx.ws.load();
  await wait();
  await fx.press('add');
  await fx.press('add-place');
  await fx.press('place-new-table');
  const name = fx.byKey('table-name');
  name.value = 'diary';
  name.oninput();
  assert.equal(fx.byKey('table-had-diary'), undefined, 'not the note itself');
  name.value = 'Suppliers';
  name.oninput();
  await fx.press('table-make');
  await wait(200);
  const [, id] = /tk:note\/([^?]+)\?as=table/.exec(fx.stored());
  assert.equal(fx.repo.getNode(id).title, 'Suppliers');
  const said = fx.all().map((el) => el._text ?? '');
  assert.ok(said.some((text) => /"Suppliers" is shown at the end/.test(text)));
  const box = fx.all().find((el) => el.classList.contains('tk-t-box'));
  assert.ok(box, 'its first row is being typed');
  await box.onkeydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  await fx.pressKey('z');
  await wait(200);
  assert.equal(fx.stored(), 'Words.\n');
  assert.ok(!fx.repo.getNode(id) || fx.repo.getNode(id).deleted_at);
});

const FILTER = { any: false, rules: [{ id: 'r1', field: 'name', op: 'has', value: 'gate' }] };
async function withView(t, words, look = { layout: 'table', filter: FILTER }) {
  const fx = await open(t, words);
  const row = { target_container_id: 'jobs', owner_id: 'app:view', persistence: 'saved', name: 'Only the gate' };
  const view = fx.repo.createViewOverride(
    { ...row, deltas_json: { v: 1, at: 1, ...look } },
    { actorKind: 'human', actorId: 'human' },
  );
  await fx.ws.load();
  await wait();
  const rows = (box) => box.querySelectorAll('tr').length;
  const find = "SELECT deltas_json FROM view_overrides WHERE owner_id = 'app:pointer' AND deleted_at IS NULL";
  const all = () => fx.db.db.prepare(find).pluck().all();
  const pointers = () => all().map((text) => JSON.parse(text));
  return Object.assign(fx, { view, rows, pointers });
}

test('a place shows a saved view, and the words say nothing of it', async (t) => {
  const fx = await withView(t, `One.\n\n${line('jobs', 'table')}`);
  const before = fx.stored();
  const all = fx.rows(fx.boxes()[0]);
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  assert.equal(fx.stored(), before, 'an assistant reads the words, and hears of no view');
  const [{ to, of, n }] = fx.pointers();
  assert.deepEqual([to, of, n], ['jobs', fx.view.id, 0]);
  const [box] = fx.boxes();
  assert.match(fx.words(box), /jobs: Only the gate/i);
  assert.ok(fx.rows(box) < all, 'with its filter');
  assert.ok(box.classList.contains('is-fixed'));
  // The note itself, and the lists of the side bar, are as they were.
  assert.equal(fx.keys('side-').filter((k) => k.includes('saved:')).length, 0);
  await fx.press('embed-open-jobs');
  assert.equal(fx.ws.inner().local.activeContainerId, 'jobs');
  assert.ok(
    fx
      .all()
      .find((el) => el.dataset.view === fx.view.id)
      .classList.contains('is-open'),
  );
});

test('a place keeps its saved view while the words around it are open', async (t) => {
  const fx = await withView(t, `One.\n\n${line('jobs', 'table')}`);
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  const some = fx.rows(fx.boxes()[0]);
  const { drawEmbed } = await import('../web/note-embed.js');
  const ctx = fx.ws.inner();
  const box = drawEmbed(ctx, line('jobs', 'table'), { within: ctx.local.activeContainerId });
  await wait();
  assert.equal(fx.rows(box), some);
});

test('two places of one note show two things, and each goes back to how the note is kept', async (t) => {
  const fx = await withView(t, `${line('jobs', 'table')}\n\n${line('jobs', 'table')}`);
  await fx.choose(fx.boxes()[1]);
  await fx.press(`embed-view-${fx.view.id}`);
  assert.equal(fx.stored(), `${line('jobs', 'table')}\n\n${writeEmbed({ id: 'jobs', as: 'table', n: 1 })}`);
  const [one, two] = fx.boxes().map(fx.rows);
  assert.ok(two < one);
  await fx.choose(fx.boxes()[1]);
  await fx.press('embed-as-board');
  assert.equal(fx.pointers().length, 0);
  assert.ok(!fx.boxes()[1].classList.contains('is-fixed'));
});

test('a place shows the note as it is kept when the view goes, and Undo brings both back', async (t) => {
  const fx = await withView(t, line('jobs', 'table'));
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  const some = fx.rows(fx.boxes()[0]);
  await fx.choose(fx.boxes()[0]);
  await fx.press('embed-out');
  assert.equal(fx.pointers().length, 0, 'what it showed goes with the place');
  await fx.pressKey('z');
  await wait();
  assert.equal(fx.rows(fx.boxes()[0]), some);
  softDeleteViewOverride(fx.db, fx.view.id, { actorKind: 'human', actorId: 'human' });
  await fx.ws.load();
  await wait();
  assert.ok(!fx.boxes()[0].classList.contains('is-fixed'));
});

test('a place that is added starts as the note is kept, also beside one with a view and after one was typed away', async (t) => {
  const fx = await withView(t, line('jobs', 'table'));
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  const { numberToAdd } = await import('../web/note-embed-view.js');
  const { addEmbed } = await import('../web/note-embed-put.js');
  const ctx = fx.ws.inner();
  const noteId = ctx.local.activeContainerId;
  const n = numberToAdd(ctx, noteId, 'jobs');
  assert.equal(n, 1);
  await addEmbed(ctx, noteId, { id: 'jobs', as: 'table', n });
  await wait();
  assert.deepEqual(
    fx.boxes().map((box) => box.classList.contains('is-fixed')),
    [true, false],
  );
  assert.equal(numberToAdd(ctx, noteId, 'gate'), null, 'another note needs none');
});

test('a hierarchy of a saved view has what was put under what in the note', async (t) => {
  const fx = await withView(t, line('jobs', 'table'), { layout: 'hierarchy' });
  const ctx = fx.ws.inner();
  const { saveOptions } = await import('../web/note-options.js');
  await saveOptions(ctx, 'jobs', () => ({ tree: { way: 'across', under: { seeds: 'gate' } } }));
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  const inner = fx.words(fx.boxes()[0].querySelectorAll('.tk-tree-list').at(-1));
  assert.match(inner, /seeds/);
  assert.doesNotMatch(inner, /gate/);
});

test('a pasted copy of a place keeps the view when the other one goes back to how the note is kept', async (t) => {
  const fx = await withView(t, line('jobs', 'table'));
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  const id = fx.ws.inner().local.activeContainerId;
  const note = `${line('jobs', 'table')}\n\n${line('jobs', 'table')}`;
  fx.repo.updateNode(id, fx.repo.getNode(id).rev, { content_json: { note } }, { actorKind: 'human', actorId: 'human' });
  await fx.ws.load();
  await wait();
  const fixed = () => fx.boxes().map((box) => box.classList.contains('is-fixed'));
  assert.deepEqual(fixed(), [true, true]);
  await fx.choose(fx.boxes()[1]);
  await fx.press('embed-as-board');
  assert.deepEqual(fixed(), [true, false]);
});

test('the list of changes says that a place shows another view, and not that something was saved', async (t) => {
  const fx = await withView(t, line('jobs', 'table'));
  await fx.choose(fx.boxes()[0]);
  await fx.press(`embed-view-${fx.view.id}`);
  const row = fx.db.db.prepare("SELECT * FROM view_overrides WHERE owner_id = 'app:pointer'").get();
  const { plainWords } = await import('../src/settings-log.mjs');
  const of = (op) => plainWords([{ table_name: 'view_overrides', record_id: row.id, op }], () => row);
  assert.deepEqual(['insert', 'delete'].map(of), ['Changed a view in', 'Changed a view in']);
});
