// Requirements: container_layouts
// Which way a note is read: by its first words, or as the user sets it by hand (#3454).
import assert from 'node:assert/strict';
import test from 'node:test';
import { showWays, turnShown, wayOfNote } from '../web/note-way.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const HERE = '/api/core/research';
const pause = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(t, options) {
  const fx = await open(t, 'garden', options);
  fx.repo.updateNode('diary', 1, { content_json: { note: '- [ ] **שלום** and more\n\nEnglish' } });
  await fx.ws.load();
  await pause();
  const rootOf = () => fx.all().find((el) => el.classList.contains('is-root'));
  const itemOf = (id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
  return { ...fx, rootOf, itemOf };
}

test('each note goes by its own first letters, and one inside another can be read the other way', async (t) => {
  const fx = await start(t);
  assert.equal(fx.itemOf('diary').getAttribute('dir'), 'rtl');
  assert.equal(fx.rootOf().getAttribute('dir'), 'ltr');
});

test('in a page from the right, what can be wider than the screen starts from the left, so that all of it can be reached', async (t) => {
  const fx = await start(t);
  const ctx = fx.ws.inner();
  const { scroll, treeHost } = ctx.ui;
  scroll.ownerDocument ??= {};
  scroll.ownerDocument.documentElement = { dir: 'rtl' };
  t.after(() => delete scroll.ownerDocument.documentElement);
  // A name with no letters says nothing about how it is read, so the note goes with the page.
  fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { title: '2027', content_json: { note: '' } });
  await fx.ws.load();
  await pause();
  assert.equal(fx.rootOf().getAttribute('dir'), 'rtl');
  assert.equal(scroll.getAttribute('dir'), 'ltr');
  for (let at = treeHost; at !== scroll; at = at.parentNode) assert.notEqual(at.getAttribute('dir'), 'rtl');
  // Turning one item while its words are typed leaves a note that has a way of its own as it is.
  const root = fx.rootOf();
  root.dataset.way = 'ltr';
  root.setAttribute('dir', 'ltr');
  showWays(ctx, []);
  assert.equal(root.getAttribute('dir'), 'ltr');
});

test('the user can set it by hand, which keeps the check and can be set back', async (t) => {
  const fx = await start(t);
  const before = fx.repo.getNode('garden');
  const choose = async (key) => {
    await fx.byKey('more').onclick({ stopPropagation() {} });
    await fx.byKey(key).onclick({ stopPropagation() {} });
    await pause(80);
  };
  await choose('note-way-rtl');
  assert.equal(fx.rootOf().getAttribute('dir'), 'rtl');
  assert.deepEqual(fx.repo.getNode('garden'), before);
  const { view_overrides: rows } = await fx.api(`${HERE}/view-overrides?owner_id=app%3Aoptions`);
  assert.equal(JSON.parse(rows[0].deltas_json).way, 'rtl');
  if (!fx.byKey('note-way-auto')) await fx.byKey('more').onclick({ stopPropagation() {} });
  await fx.byKey('note-way-auto').onclick({ stopPropagation() {} });
  await pause(80);
  assert.equal(fx.rootOf().getAttribute('dir'), 'ltr');
});

test('something shown at the start of the words says nothing about how they are read', async (t) => {
  const fx = await start(t);
  const ctx = fx.ws.inner();
  const way = (note) => wayOfNote(ctx, { id: 'x', title: 'Name', content_json: { note } });
  const shown = '[Shown here: table](tk:note/jobs?as=table)';
  assert.equal(way(`${shown}\n\nשלום`), 'rtl');
  assert.equal(way(shown), 'ltr', 'then it goes by its name');
});

test('by hand reaches lists and cells, but not code or another note that is shown in the words', () => {
  const doc = makeFakeDoc();
  const make = (parent, tag, className = '', attrs = {}) => {
    const el = doc.createElement(tag);
    el.className = className;
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    parent?.appendChild(el);
    return el;
  };
  const item = make(null, 'article', '', { 'data-node-id': 'a' });
  const words = make(item, 'div', '', { 'data-words': 'note' });
  const all = {
    block: make(words, 'p', '', { dir: 'auto' }),
    li: make(words, 'li'),
    task: make(make(words, 'label', 'tk-md-task'), 'span'),
    cell: make(words, 'td'),
    pre: make(words, 'pre', '', { dir: 'ltr' }),
    other: make(make(words, 'article', '', { 'data-node-id': 'b' }), 'p', '', { dir: 'ltr' }),
  };
  const node = { id: 'a', title: 'A', content_json: { note: 'Latin' } };
  const local = { nodes: [node], triedOptions: new Map([['x/a', { deltas_json: { way: 'rtl' } }]]) };
  turnShown({ local, coreBase: () => 'x' }, item);
  const dirs = Object.fromEntries(Object.entries(all).map(([name, el]) => [name, el.getAttribute('dir')]));
  assert.deepEqual(dirs, { block: 'rtl', li: 'rtl', task: 'rtl', cell: 'rtl', pre: 'ltr', other: 'ltr' });
});
