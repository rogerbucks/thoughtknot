// Requirements: container_layouts
// A note as one page (#3528).
import assert from 'node:assert/strict';
import test from 'node:test';
import { setGroup } from '../web/note-options.js';
import { openRealScreen } from './note-screen-fixture.mjs';

const rest = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

/** A made-up report: two groups, one with a group in it, and loose notes. */
async function openReport(t, { layout = 'document' } = {}) {
  const fx = await openRealScreen(t, 'jobs');
  const make = (id, role, kind, more = {}) => fx.repo.createNode({ id, role, kind, title: id, topic: 'garden', ...more }); // prettier-ignore
  make('report', 'container', 'note', { default_layout: layout });
  for (const id of ['soil', 'tests', 'water']) make(id, 'container', 'section', { default_layout: 'flow' });
  for (const id of ['intro', 'clay', 'acid', 'rain']) make(id, 'element', 'note');
  const put = (parent_id, ...ids) =>
    ids.forEach((child_id, order_idx) => fx.repo.createPlacement({ parent_id, child_id, order_idx }));
  put('report', 'intro', 'soil', 'water');
  put('soil', 'clay', 'tests');
  put('tests', 'acid');
  put('water', 'rain');
  await fx.ws.load();
  await fx.ws.focusContainer('report');
  await rest();
  const texts = (cls) => fx.all().filter((el) => el.classList.contains(cls)).map((el) => el._text); // prettier-ignore
  fx.contents = () => texts('tk-doc-contents-row');
  fx.numbers = () => texts('tk-doc-number');
  fx.rows = () => {
    // Only which layout is kept, and with it the version of the note, is meant to change.
    const same = ({ updated_at: _at, rev: _rev, ...row }) => row;
    const all = (name) => JSON.stringify(fx.db.db.prepare(`SELECT * FROM ${name} ORDER BY id`).all().map(same));
    return [all('nodes'), all('placements'), all('edges')];
  };
  return fx;
}

test('a document lists its headings, however deep, and stores nothing for it', async (t) => {
  const fx = await openReport(t);
  const before = fx.rows();
  assert.deepEqual(fx.contents(), ['soil', 'tests', 'water']);
  assert.deepEqual(fx.numbers(), []);
  await fx.press('layout');
  await fx.press('document-numbers');
  await rest(100);
  assert.deepEqual(fx.numbers(), ['1', '1.1', '2']);
  assert.deepEqual(fx.contents(), ['1 soil', '1.1 tests', '2 water']);
  assert.deepEqual(fx.rows(), before, 'no title, order or link changed');
});

test('going to another layout and back changes nothing else that is stored', async (t) => {
  const fx = await openReport(t);
  const before = fx.rows();
  for (const mode of ['flow', 'spatial', 'document']) {
    if (!fx.byKey(`layout-${mode}`)) await fx.press('layout');
    await fx.press(`layout-${mode}`);
    await rest();
  }
  assert.deepEqual(fx.contents(), ['soil', 'tests', 'water']);
  assert.deepEqual(fx.rows(), before);
});

test('a short page has no contents list, and neither has a list', async (t) => {
  const fx = await openRealScreen(t, 'jobs');
  fx.repo.updateNode('jobs', fx.repo.getNode('jobs').rev, { default_layout: 'document' });
  await fx.ws.load();
  await rest();
  assert.ok(!fx.all().some((el) => el.classList.contains('tk-doc-contents')));
  const other = await openReport(t, { layout: 'flow' });
  assert.deepEqual(other.contents(), []);
});

test('an item of a page goes elsewhere in the order by a drag, as in a list', async (t) => {
  const fx = await openReport(t);
  const item = (id) => fx.all().find((el) => el.dataset.nodeId === id);
  const box = (top) => () => ({ left: 0, right: 300, width: 300, top, bottom: top + 60, height: 60 });
  for (const [i, id] of ['intro', 'soil', 'water'].entries()) item(id).getBoundingClientRect = box(i * 100);
  await fx.point('pointerdown', item('intro'), { clientX: 20, clientY: 30 });
  await fx.point('pointermove', item('water'), { clientX: 20, clientY: 257 });
  await fx.point('pointerup', item('water'), { clientX: 20, clientY: 257 });
  await rest();
  assert.deepEqual(fx.inside('report'), ['soil', 'water', 'intro']);
});

test('headings in the words of an item are listed, and those of a note that shows another way are not', async (t) => {
  const fx = await openReport(t);
  // The stand-in for the page can not join the texts of an element, so the headings are made here as mm-markdown.js does.
  const renderMarkdown = (words, { document: doc }) => {
    const el = doc.createElement('div');
    for (const [, signs, text] of words.matchAll(/^(#+) (.*)$/gm))
      el.append(Object.assign(doc.createElement('h3'), { className: `tk-md-h${signs.length}`, textContent: text }));
    return el;
  };
  const { window } = globalThis;
  globalThis.window = { ...window, __TK_MARKDOWN__: { renderMarkdown } };
  t.after(() => (globalThis.window = window));
  const says = (id, text) => fx.repo.updateNode(id, fx.repo.getNode(id).rev, { content_json: { note: text } });
  says('intro', '# Aim\n\nWhy.\n\n## Scope');
  says('acid', '# Method');
  fx.repo.createNode({ id: 'lanes', role: 'container', kind: 'note', title: 'lanes', topic: 'garden', default_layout: 'board' }); // prettier-ignore
  fx.repo.createNode({ id: 'card', role: 'element', kind: 'note', title: 'card', topic: 'garden', content_json: { note: '# Hidden' } }); // prettier-ignore
  fx.repo.createPlacement({ parent_id: 'report', child_id: 'lanes', order_idx: 9 });
  fx.repo.createPlacement({ parent_id: 'lanes', child_id: 'card', order_idx: 0 });
  await fx.ws.load();
  await rest();
  assert.deepEqual(fx.contents(), ['Aim', 'Scope', 'soil', 'tests', 'Method', 'water', 'lanes']);
  await fx.press('layout');
  await fx.press('document-numbers');
  await rest(100);
  assert.deepEqual(fx.numbers(), ['1', '1.1', '2', '2.1', '2.1.1', '3', '4']);
});

test('the contents list is kept open or shut only by a press on it', async (t) => {
  const fx = await openReport(t);
  const list = fx.all().find((el) => el.classList.contains('tk-doc-contents'));
  const { doc } = fx.ws.inner();
  const view = doc.defaultView ?? globalThis;
  const before = Object.getOwnPropertyDescriptor(view, 'localStorage');
  const kept = [];
  Object.defineProperty(view, 'localStorage', {
    value: { getItem: () => null, setItem: (...one) => kept.push(one) },
    configurable: true,
  });
  t.after(() => (before ? Object.defineProperty(view, 'localStorage', before) : delete view.localStorage));
  list.ontoggle();
  assert.deepEqual(kept, [], 'the state it was given is not a choice');
  list.open = !list.open;
  list.ontoggle();
  assert.deepEqual(kept, [['tk.document.contents', list.open ? 'open' : 'shut']]);
});

test('the headings of a field are in the list as well, with what is under them one deeper', async (t) => {
  const fx = await openReport(t);
  await fx.press('layout');
  await fx.press('document-numbers');
  await setGroup(fx.ws.inner(), 'report', { field: { id: 'checked' } });
  await rest(100);
  assert.deepEqual(fx.contents(), ['1 Not checked', '1.1 soil', '1.1.1 tests', '1.2 water']);
  assert.deepEqual(fx.numbers(), ['1', '1.1', '1.1.1', '1.2']);
  await setGroup(fx.ws.inner(), 'soil', { field: { id: 'checked' } });
  await rest(100);
  const inside = ['1.1.1 Not checked', '1.1.1.1 tests'];
  assert.deepEqual(fx.contents(), ['1 Not checked', '1.1 soil', ...inside, '1.2 water']);
});
