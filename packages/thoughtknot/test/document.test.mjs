// Requirements: container_layouts
// A note as one page (#3528).
import assert from 'node:assert/strict';
import test from 'node:test';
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
