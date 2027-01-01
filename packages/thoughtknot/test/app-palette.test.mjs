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
import { sayIfNotOpen } from '../web/stage2-slash-actions.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const makeDoc = () => Object.assign(makeFakeDoc(), { documentElement: { dataset: {} } });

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
  const doc = Object.assign(makeDoc(), { getElementById: (id) => buttons.get(id) || null });
  startShell({ doc, setStatus() {}, readNotes: async () => ({ nodes: [] }), openNote() {}, isOverNotes: () => true });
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
    ['move to another note', 'note.item.move'],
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

test('the first workspace starts with what was kept before there were more, and another does not', (t) => {
  const old = JSON.stringify({ recent: ['a'], counts: { a: 1 } });
  const storage = { getItem: (key) => (key === 'tk-studio:palette' ? old : null), setItem() {} };
  let isFirst = false;
  globalThis.__TK_SPACE__ = { key: (name) => `${name}@abc`, isFirst: () => isFirst };
  t.after(() => delete globalThis.__TK_SPACE__);
  assert.deepEqual(createMemory(storage).read().recent, []);
  const memory = createMemory(storage);
  isFirst = true;
  assert.deepEqual(memory.read().recent, ['a'], 'known only after the page has asked');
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
  assert.equal(
    searchWords(note('copy', { content_json: { ...content, note: 'the safe code' } })),
    'the boiler is noisy',
    'nor in the older field that holds a copy of it',
  );
  const beside = { note: 'the plan', blocks: [{ type: 'comment', text: 'good' }] };
  assert.equal(searchWords(note('beside', { content_json: beside })), 'the plan', 'a public block of another kind');
  assert.equal(searchWords(note('older', { content_json: { note: 'just this' } })), 'just this');
  let reads = 0;
  const source = noteSource({
    read: async () => {
      reads += 1;
      return {
        nodes: [
          note('house'),
          note('bill', { properties_json: { _legacy_collection: 'bills' } }),
          note('gone', { deleted_at: '2026-01-01' }),
          note('stroke', { kind: 'ink' }),
        ],
      };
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

test('of notes that match as well, the last changed ones are shown', async () => {
  const nodes = Array.from({ length: 30 }, (_, i) => ({
    id: `n${String(i).padStart(2, '0')}`,
    role: 'element',
    kind: 'note',
    title: `Garden ${i}`,
    updated_at: `2026-01-${String(((i * 7) % 30) + 1).padStart(2, '0')}T00:00:00Z`,
  }));
  const source = noteSource({ read: async () => ({ nodes }), open() {} });
  await source.find('g');
  const shown = createSearch().rank(await source.find('garden'), 'garden');
  const newest = nodes.toSorted((a, b) => (a.updated_at < b.updated_at ? 1 : -1));
  assert.deepEqual(
    shown.map(({ id }) => id),
    newest.map(({ id }) => `note:${id}`),
  );
});

test('it stays shut over another window, and keys are named for the keyboard', () => {
  const palette = createPalette({ doc: makeDoc(), canOpen: () => false });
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
  const doc = makeDoc();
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
  const palette = { isOpen: () => false, open: (id) => void done.push(`list of ${id}`) };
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
  return { press, done, cover: () => (doc.body.dataset.tkCovered = '') };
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

/** The shell on a page with these windows open, and what a key does there. The first in `ids` is the first in the page. */
function shell(ids, { letters = null, over = null, isLeft = false, says = '', notes = null } = {}) {
  const heard = { true: [], false: [] };
  const doc = makeDoc();
  doc.body = doc.createElement('body');
  doc.getElementById = () => null;
  const { createElement } = doc;
  doc.createElement = (tag) => Object.assign(createElement.call(doc, tag), { showModal() {}, focus() {} });
  doc.querySelectorAll = (query) => {
    if (query === over) return [{ getClientRects: () => (isLeft ? [] : [{}]) }];
    return query.startsWith('dialog[open]') ? ids.map((id) => ({ id })) : [];
  };
  doc.defaultView = { addEventListener: (_type, fn, first = false) => heard[first].push(fn) };
  const done = [];
  const list = createActionList();
  list.set('note', [
    {
      id: 'del',
      scope: 'note',
      group: 'G',
      label: 'Delete',
      keys: ['backspace'],
      run: () => {
        done.push('del');
        if (says) throw new Error(says);
      },
    },
  ]);
  const storage = { getItem: () => letters, setItem() {} };
  doc.querySelector = (query) => (query === '.tk-note-screen' ? notes : null);
  const said = [];
  const host = {
    setStatus: (words) => said.push(words),
    readNotes() {},
    openNote() {},
    isOverNotes: () => Boolean(notes),
  };
  startShell({ doc, storage, ...host }, list);
  const isTaken = (key, more = {}) => {
    const ev = { key, code: '', target: {}, defaultPrevented: false, stopImmediatePropagation() {}, ...more };
    ev.preventDefault = () => (ev.defaultPrevented = true);
    for (const fn of [...heard.true, ...heard.false]) if (!ev.defaultPrevented) fn(ev);
    return ev.defaultPrevented;
  };
  return { isTaken, done, said, root: doc.documentElement };
}

test('no key reaches the notes under another window, wherever that window is in the page', () => {
  for (const ids of [
    ['settingsDialog', 'notesOverlayDialog'],
    ['notesOverlayDialog', 'hostVaultDialog'],
    ['settings-dialog'],
  ]) {
    const { isTaken, done } = shell(ids);
    for (const key of ['Backspace', '/', '?']) assert.equal(isTaken(key), false, `${key} with ${ids}`);
    assert.equal(isTaken('k', { metaKey: true }), false, `the palette with ${ids}`);
    assert.deepEqual(done, []);
  }
  const { isTaken, done } = shell(['notesOverlayDialog']);
  assert.ok(isTaken('Backspace'));
  assert.deepEqual(done, ['del'], 'it works in the notes themselves');
});

test('what an action says shows in the notes while they lie over the page', async () => {
  const notes = makeDoc().createElement('div');
  for (const at of [notes, null]) {
    const { isTaken, said } = shell([], { says: 'Not now.', notes: at });
    assert.ok(isTaken('Backspace'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(said, at ? [] : ['That did not work: Not now.']);
  }
  assert.equal(notes.children[0].children[0].textContent, 'That did not work: Not now.');
});

test('/ is off with the one-letter keys', () => {
  assert.equal(shell([], { letters: 'off' }).isTaken('/'), false);
  assert.ok(shell([]).isTaken('/'));
  assert.ok(shell([]).isTaken('/', { shiftKey: true }), 'some keyboards need Shift for it');
});

test('an open panel and the full view of a drawing keep the keys', () => {
  for (const over of ['.tk-nm:not([hidden])', '.tk-ink-full']) {
    const { isTaken, done } = shell(['notesOverlayDialog'], { over });
    for (const key of ['Backspace', '?', 'g']) assert.equal(isTaken(key), false, `${key} with ${over}`);
    assert.deepEqual(done, []);
    assert.ok(shell([], { over, isLeft: true }).isTaken('Backspace'), 'not when its screen was left');
  }
});

test('with one-letter keys off, a letter still reaches what has the focus', () => {
  const heard = [];
  const doc = makeDoc();
  doc.querySelectorAll = () => [];
  doc.defaultView = { addEventListener: (_type, fn) => heard.push(fn) };
  const storage = { getItem: () => 'off', setItem() {} };
  startShortcuts({ doc, list: createActionList(), palette: { isOpen: () => false }, canOpen: () => true, storage });
  const ev = {
    key: 'a',
    target: { tagName: 'TD' },
    preventDefault: assert.fail,
    stopImmediatePropagation: assert.fail,
  };
  for (const fn of heard) fn(ev);
  assert.equal(doc.documentElement.dataset.letterKeys, 'off', 'the review inbox looks here');
});

test('notes that come late go below, so the row about to be chosen stays', async () => {
  const doc = makeDoc();
  doc.body = doc.createElement('body');
  const { createElement } = doc;
  const made = [];
  doc.createElement = (tag) => {
    const el = Object.assign(createElement.call(doc, tag), {
      focus() {},
      removeAttribute() {},
      showModal() {
        this.open = true;
      },
    });
    made.push(el);
    return el;
  };
  const palette = createPalette({ doc });
  const at = (name) => made.find((el) => String(el.className).includes(name));
  let arrive;
  const one = (id, more) => ({ id, title: id, group: 'G', run() {}, ...more });
  palette.addSource({ id: 'a', find: () => [one('garden tools')] });
  palette.addSource({ id: 'b', find: (query) => (query ? new Promise((resolve) => (arrive = resolve)) : []) });
  palette.addSource({ id: 'd', find: async (query) => (query ? [one('garden late')] : []) });
  palette.addSource({ id: 'c', find: (query) => (query ? [one('look here', { isLast: true })] : []) });
  palette.open();
  const input = at('tk-palette-input');
  const names = () =>
    at('tk-palette-list')
      .children.filter((el) => el.className.includes('row'))
      .map((el) => el.children[1].textContent);
  input.value = 'garden';
  input.oninput();
  assert.deepEqual(names(), ['garden tools']);
  arrive([one('garden')]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(names(), ['garden tools', 'garden', 'garden late', 'look here']);
  input.value = 'garden late';
  input.oninput();
  assert.deepEqual(names(), [], 'nothing is there at first');
  arrive([one('garden late too')]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(names(), ['garden late too', 'garden late', 'look here']);

  assert.equal(at('tk-palette-said').textContent, '');
  palette.addSource({ id: 'e', find: async () => Promise.reject(new Error('the server is gone')) });
  input.oninput();
  arrive([]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(names(), ['garden late', 'look here']);
  assert.match(at('tk-palette-said').textContent, /Not everything was searched: the server is gone/);
});

test('a note that is not among those loaded says so, in the notes themselves', async (t) => {
  const fx = await openRealScreen(t);
  await fx.ws.focusContainer('jobs');
  assert.ok(!fx.all().some((el) => el.classList.contains('tk-undo-toast')));
  await fx.ws.focusContainer('not-there');
  assert.match(fx.said(), /Bin/);
  const doc = makeDoc();
  const hostEl = doc.createElement('div');
  sayIfNotOpen({ doc, hostEl, local: { cannotOpen: true, isCut: { nodes: true } } });
  assert.match(hostEl.children[0].children[0].textContent, /can load, or it is in the Bin/);
});

test('neither the palette nor a key works behind the cover of a lock', () => {
  const doc = makeDoc();
  doc.body = doc.createElement('body');
  doc.body.dataset.tkCovered = '';
  assert.equal(createPalette({ doc }).open(), false);
  const { press, done, cover } = keyboard();
  cover();
  assert.equal(press('n'), false);
  assert.deepEqual(done, []);
});
