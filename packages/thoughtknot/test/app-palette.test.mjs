// Requirements: storage_contract
// The command palette: what is found for what is typed, and that each part can be added to (#3425).
import assert from 'node:assert/strict';
import test from 'node:test';
import { appActions, createActionList, findClashes } from '../web/app-actions.js';
import { arrange, createMemory, createPalette, nameKeys } from '../web/app-palette.js';
import { SHELL_ACTIONS, startShell } from '../web/app-shell-actions.js';
import { hintKeys, listKeys, startShortcuts } from '../web/app-shortcuts.js';
import { MATCHERS, SIGNALS, createSearch, isNear } from '../web/palette-search.js';
import { actionSource, noteSource, searchWords } from '../web/palette-sources.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen } from './note-screen-fixture.mjs';

/** The real list, with a note open in the real screen and the buttons of the Antigravity app around it. */
async function everything(t) {
  const fx = await openRealScreen(t, 'jobs');
  await fx.select('gate');
  const buttons = new Map(
    SHELL_ACTIONS.map((row) => [
      row[3][0],
      { hidden: false, classList: { contains: () => false }, getAttribute: () => 'set' },
    ]),
  );
  const doc = Object.assign(makeFakeDoc(), { getElementById: (id) => buttons.get(id) || null });
  startShell({ doc, setStatus() {}, readNotes: async () => [], openNote() {}, isOverNotes: () => true });
  return { find: (query) => actionSource(appActions).find(query), fx };
}

test('what people type finds what they mean first', async (t) => {
  const { find } = await everything(t);
  const search = createSearch();
  const first = (query, context) => {
    const [one] = search.rank(find(query), query, context);
    return one && [one.id, one.choice].filter(Boolean).join(' ');
  };
  for (const [query, wanted] of [
    ['undo', 'note.undo'],
    ['fin', 'go.finance'],
    ['money', 'go.finance'],
    ['go to plan', 'go.plan'],
    ['risks', 'go.governance'],
    ['revew', 'go.review'],
    ['ri', 'go.review'],
    ['setings', 'app.settings'],
    ['bigger text', 'app.zoom-in'],
    ['new note', 'app.new-note'],
    ['trash', 'note.bin'],
    ['delete', 'note.item.delete'],
    ['open', 'note.item.open'],
    ['draw', 'note.draw'],
    ['columns', 'note.layout layout-columns'],
    ['look boxes', 'note.look boxed'],
    ['add photo', 'note.insert media'],
    ['sort by name', 'note.sort-by name'],
    ['shortcuts', 'app.keys'],
    ['full screen', 'note.full-screen'],
  ])
    assert.equal(first(query), wanted, query);
  assert.equal(first('xqzw'), undefined);
  assert.equal(first('?!'), undefined);
});

test('no key of the whole app is used twice', async (t) => {
  await everything(t);
  assert.deepEqual(findClashes(appActions.every()), []);
});

test('what is going on decides between results that match as well', () => {
  const search = createSearch();
  const all = [
    { id: 'a', title: 'Open one' },
    { id: 'b', title: 'Open two' },
    { id: 'c', title: 'Open three', fit: 1 },
  ];
  const order = (context, list = all) =>
    search
      .rank(list, 'open', context)
      .map(({ id }) => id)
      .join('');
  assert.equal(order(), 'cab', 'what suits the moment');
  assert.equal(order({ recent: ['b'] }), 'cba', 'then what was used lately');
  assert.equal(order({ counts: { b: 9 } }), 'cba', 'or often');
  assert.equal(order({}, [{ ...all[2], off: 'Not now.' }, all[0]]), 'ac', "what can't be done comes after");
  assert.equal(order({}, [{ id: 'z', title: 'Find', isLast: true }, all[0]]), 'az', 'and some always come last');
});

test('a way to match, a signal and a source are each added in one place', () => {
  const results = [
    { id: 'a', title: 'Alpha' },
    { id: 'b', title: 'Beta', code: '42' },
  ];
  const byCode = { name: 'code', score: (typed, about) => Number(about.title[0] === 'beta' && typed.text === '42') };
  assert.deepEqual(createSearch({ matchers: [...MATCHERS, byCode] }).rank(results, '42'), [results[1]]);
  const evening = { name: 'evening', weight: 0.2, of: (one, { hour }) => Number(hour > 18 && one.id === 'b') };
  const both = [
    { id: 'a', title: 'Go home' },
    { id: 'b', title: 'Go out' },
  ];
  const [one] = createSearch({ signals: [...SIGNALS, evening] }).rank(both, 'go', { hour: 20 });
  assert.equal(one.id, 'b');
});

test('one wrong letter is still found, and two are not', () => {
  for (const [a, b] of [
    ['finance', 'finnce'],
    ['finance', 'fiannce'],
    ['finance', 'finaance'],
    ['plan', 'plam'],
  ])
    assert.ok(isNear(a, b), b);
  assert.ok(!isNear('finance', 'fnnce'));
});

test('what deletes is never first, and never under what was used lately', () => {
  const all = [
    { id: 'del', title: 'Delete', group: 'Item', isRisky: true, fit: 1 },
    { id: 'go', title: 'Go', group: 'Go to' },
    { id: 'edit', title: 'Edit', group: 'Item', fit: 1 },
    { id: 'plan', title: 'Plan', group: 'Go to' },
    { id: 'off', title: 'Off', group: 'Item', off: 'No.' },
  ];
  const shown = arrange(all, { recent: ['del', 'plan'] }).map(({ id, group }) => `${group}: ${id}`);
  assert.deepEqual(shown, ['Used lately: plan', 'Item: edit', 'Go to: go', 'Put away: del']);
});

test('only the ids of actions are kept, and a broken or closed store does no harm', () => {
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key), setItem: (key, value) => kept.set(key, value) };
  const memory = createMemory(storage);
  for (const id of ['a', 'b', 'a']) memory.add(id);
  assert.deepEqual(createMemory(storage).read(), { recent: ['a', 'b'], counts: { a: 2, b: 1 } });
  for (const bad of ['{', 'null', '[]', '{"recent":7,"counts":{"a":"x"}}'])
    assert.deepEqual(createMemory({ getItem: () => bad }).read(), { recent: [], counts: {} });
  const closed = createMemory({
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  });
  closed.add('a');
  assert.deepEqual(closed.read().recent, ['a']);
});

test('notes are found by the words in them, but not in a part that is marked private', async () => {
  const content = {
    blocks: [
      { type: 'text', text: 'the boiler is noisy' },
      { type: 'text', text: 'the safe code', privacy_tier: 'tier1_private' },
    ],
  };
  const note = (id, more = {}) => ({ id, kind: 'note', title: id, content_json: content, ...more });
  assert.equal(searchWords(note('house')), 'the boiler is noisy');
  let reads = 0;
  const source = noteSource({
    read: async () => {
      reads += 1;
      return [
        note('house'),
        note('bill', { properties_json: { _legacy_collection: 'bills' } }),
        note('gone', { deleted_at: '2026-01-01' }),
        note('stroke', { kind: 'ink' }),
      ];
    },
    open() {},
  });
  assert.deepEqual(await source.find('b'), []);
  const found = await source.find('boiler');
  await source.find('boiler');
  assert.deepEqual(
    createSearch()
      .rank(found, 'boiler')
      .map(({ id }) => id),
    ['note:house'],
  );
  assert.deepEqual(createSearch().rank(found, 'safe code'), []);
  assert.equal(reads, 1, 'read once while it is open');
  source.onClose();
  await source.find('boiler');
  assert.equal(reads, 2);
});

test('it stays shut over another window, and keys are named for the keyboard', () => {
  const palette = createPalette({ doc: makeFakeDoc(), canOpen: () => false });
  palette.addSource(actionSource(createActionList()));
  assert.equal(palette.open(), false);
  assert.deepEqual(nameKeys('mod+shift+z', true), [['⌘', '⇧', 'Z']]);
  assert.deepEqual(nameKeys('mod++', false), [['Ctrl', '+']]);
  assert.deepEqual(nameKeys('g f', true), [['G'], ['F']]);
});

/** The keys on their own, with a small list. `press` answers whether the key was taken. */
function keyboard({ letters = null, canOpen = () => true } = {}) {
  const heard = { true: [], false: [] };
  const done = [];
  const doc = makeFakeDoc();
  doc.querySelectorAll = () => [];
  doc.body = doc.createElement('body');
  doc.defaultView = { addEventListener: (_type, fn, first = false) => heard[first].push(fn) };
  const list = createActionList();
  const act = (id, keys, more) => ({
    id,
    scope: 'app',
    group: 'G',
    label: id,
    keys,
    run: () => void done.push(id),
    ...more,
  });
  list.set('one', [
    act('finance', ['g f']),
    act('new', ['n']),
    act('pick', ['l'], { choices: () => [] }),
    act('theme', ['alt+shift+t']),
    act('del', ['backspace']),
  ]);
  const palette = { open: (id) => void done.push(`list of ${id}`) };
  const storage = { getItem: () => letters, setItem() {} };
  startShortcuts({ doc, list, palette, canOpen, storage });
  const press = (key, more = {}) => {
    let isStopped = false;
    const ev = { key, code: `Key${key.toUpperCase()}`, target: {}, defaultPrevented: false, ...more };
    ev.preventDefault = () => (ev.defaultPrevented = true);
    ev.stopImmediatePropagation = () => (isStopped = true);
    for (const fn of [...heard.true, ...heard.false]) if (!isStopped) fn(ev);
    return ev.defaultPrevented;
  };
  return { press, done };
}

test('one key, or G and then one, does the action, and not while typing or over another window', () => {
  const { press, done } = keyboard();
  press('n');
  press('f');
  press('g');
  press('f');
  press('g');
  press('n');
  press('l');
  press('n', { target: { tagName: 'INPUT' } });
  press('n', { target: { isContentEditable: true } });
  press('n', { ctrlKey: true });
  press('n', { repeat: true });
  assert.deepEqual(done, ['new', 'finance', 'list of pick'], 'a letter that follows G never does anything else');
  const shut = keyboard({ canOpen: () => false });
  assert.equal(shut.press('n'), false);
  assert.deepEqual(shut.done, []);
});

test('one-letter keys can be off, and the others stay', () => {
  const { press, done } = keyboard({ letters: 'off' });
  for (const key of ['n', 'g', 'f', '?']) assert.equal(press(key), false, key);
  press('Backspace');
  press('ˇ', { code: 'KeyT', altKey: true, shiftKey: true });
  assert.deepEqual(done, ['del', 'theme']);
});

test('the list of keys leaves out what this window can never do, and a button names its key', () => {
  const act = (id, state) => ({ id, scope: 'app', group: 'Go to', label: id, keys: [`g ${id}`], state: () => state });
  const rows = listKeys([act('a', { off: '' }), act('b', null)]).find(({ group }) => group === 'Go to').rows;
  assert.deepEqual(
    rows.map(({ label }) => label),
    ['a'],
  );
  const said = {};
  const button = {
    title: 'Draw',
    getAttribute: (name) => said[name],
    setAttribute: (name, value) => (said[name] = value),
  };
  hintKeys(button, ['d']);
  hintKeys(button, ['d']);
  assert.equal(button.title, 'Draw (D)');
  assert.equal(said['aria-keyshortcuts'], 'D');
});
