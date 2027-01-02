// Requirements: container_layouts
// Where an item is used, and items that share a name, pressed on the real screen (#3359).
import assert from 'node:assert/strict';
import test from 'node:test';
import { renderSearchFilterBar } from '../web/search-filter-ui.js';
import { namesakes, partNote, pathOf, tellApart, tellApartIfNeeded, usesOf } from '../web/note-screen-used.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
const node = (id, title, more = {}) => ({ id, title, role: 'element', kind: 'note', ...more });
const place = (parent_id, child_id) => ({ id: `${parent_id}>${child_id}`, parent_id, child_id });
const link = (fx, id, from_id, to_id, kind = 'related_to') => fx.repo.createEdge({ id, from_id, to_id, kind });
const textOf = (fx, el) =>
  [el, ...fx.all(el)]
    .map((x) => x._text)
    .filter(Boolean)
    .join(' ');
const typeName = (fx, name) => {
  const input = fx.byKey('add-name');
  input.value = name;
  input.oninput();
};

test('the count is the other notes an item is in, and the links either way', () => {
  const local = {
    nodes: [
      node('a', 'A'),
      node('b', 'B'),
      node('gone', 'Gone', { deleted_at: 'x' }),
      node('g', 'G', { kind: 'grouping' }),
      node('one', 'One'),
      node('two', 'Two'),
      node('ink', '', { kind: 'ink' }),
    ],
    placements: [place('one', 'a'), place('two', 'a'), place('g', 'a'), place('gone', 'a'), place('one', 'b')],
    edges: [
      { from_id: 'a', to_id: 'b', kind: 'supports' },
      { from_id: 'b', to_id: 'a', kind: 'cites' },
      { from_id: 'a', to_id: 'gone', kind: 'cites' },
      { from_id: 'a', to_id: 'a', kind: 'cites' },
      { from_id: 'a', to_id: 'b', kind: 'cites', deleted_at: 'x' },
      { from_id: 'ink', to_id: 'a', kind: 'annotates' },
      { from_id: 'a', to_id: 'b', kind: 'at_altitude' },
    ],
  };
  const uses = usesOf(local, 'a');
  assert.deepEqual(
    uses.shownIn.map((n) => n.id),
    ['one', 'two'],
  );
  assert.deepEqual([uses.linksTo.length, uses.linkedFrom.length, uses.count], [1, 1, 3]);
  assert.equal(usesOf(local, 'one').count, 0);
});

test('two items with one name are told apart by where they are, then by first words, then by date', () => {
  const local = {
    nodes: [
      node('jobs', 'Jobs'),
      node('home', 'Home'),
      node('c1', 'Costs', { content_json: { text: 'Fence and gate' }, created_at: '2026-03-01T00:00:00Z' }),
      node('c2', ' costs ', { content_json: { text: 'Seeds' } }),
      node('c3', 'Costs'),
      node('d1', 'Same', { created_at: '2026-03-01T12:00:00Z' }),
      node('d2', 'Same', { created_at: '2026-04-01T12:00:00Z' }),
      node('u1', ''),
      node('u2', ''),
    ],
    placements: [
      place('jobs', 'c1'),
      place('jobs', 'c2'),
      place('home', 'c3'),
      place('jobs', 'd1'),
      place('jobs', 'd2'),
    ],
  };
  const of = (id) =>
    tellApart(
      local,
      local.nodes.find((n) => n.id === id),
    );
  assert.equal(of('c1'), 'in Jobs, Fence and gate');
  assert.equal(of('c2'), 'in Jobs, Seeds');
  assert.equal(of('c3'), 'in Home');
  assert.match(of('d1'), /^in Jobs, .*2026/);
  assert.notEqual(of('d1'), of('d2'));
  assert.deepEqual(namesakes(local, ''), []);
});

test('a path stops when notes hold each other', () => {
  const local = { nodes: [node('a', 'A'), node('b', 'B')], placements: [place('a', 'b'), place('b', 'a')] };
  assert.equal(pathOf(local, local.nodes[0]), 'B / A');
});

test('each item shows its count, and each line in the list goes there', async (t) => {
  const fx = await open(t);
  link(fx, 'e1', 'diary', 'seeds');
  link(fx, 'e2', 'gate', 'diary', 'depends_on');
  await fx.ws.load();
  assert.equal(fx.byKey('used-jobs'), undefined);
  const count = fx.byKey('used-diary');
  assert.equal(count.title, '2 linked notes: seeds and gate');
  assert.equal(
    count.getAttribute('aria-label'),
    '2 linked notes: seeds and gate. Where "diary" is used: shown in 2 notes, 2 links',
  );
  assert.match(textOf(fx, count), /2 linked notes/);
  await fx.click(count);
  assert.ok(fx.isOpen('used'));
  assert.match(
    fx.panel('used'),
    /Shown in 2 notes.*garden You are here.*allotment at the top.*Links to\s+seeds related to, in jobs/,
  );
  assert.match(fx.panel('used'), /Linked from\s+gate depends on, in jobs/);
  await fx.press('used-in-allotment');
  assert.equal(fx.byKey('title').textContent, 'allotment');
  assert.ok(!fx.isOpen('used'));
  await fx.click(fx.byKey('used-diary'));
  await fx.press('used-to-0');
  assert.equal(fx.byKey('title').textContent, 'seeds');
});

test('the item menu and the More menu both open the list', async (t) => {
  const fx = await open(t, 'jobs');
  assert.match(textOf(fx, fx.byKey('note-used')), /only here/);
  await fx.press('note-used');
  assert.match(fx.panel('used'), /Shown in 1 note .*garden.*Nothing links to this yet/);
});

test('a note in several notes says so once when its title is edited', async (t) => {
  const fx = await open(t, 'jobs');
  fx.repo.createPlacement({ id: 'x', parent_id: 'allotment', child_id: 'jobs' });
  await fx.ws.load();
  fx.byKey('title').onfocus();
  const shown = () => fx.all().some((el) => /This note is in 2 notes/.test(el._text || ''));
  assert.ok(shown());
});

test('a name that exists offers the one you have or another, and picks neither by itself', async (t) => {
  const fx = await open(t);
  await fx.press('add');
  typeName(fx, 'Seeds');
  assert.match(textOf(fx, fx.byKey('use-0')), /Use the one you have in jobs/);
  assert.match(textOf(fx, fx.byKey('add-named')), /Make another/);
  fx.byKey('add-name').onkeydown({ key: 'Enter', preventDefault() {} });
  await wait();
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary']);
  await fx.press('use-0');
  assert.deepEqual(fx.inside('garden'), ['jobs', 'diary', 'seeds']);
});

test('making another keeps both, and a new name is made with Enter', async (t) => {
  const fx = await open(t);
  await fx.press('add');
  typeName(fx, 'diary');
  assert.equal(fx.byKey('use-0'), undefined);
  assert.match(fx.panel('add'), /One is in this note already/);
  await fx.press('add-named');
  await wait();
  const titled = (title) => fx.inside('garden').filter((id) => fx.repo.getNode(id).title === title);
  assert.equal(titled('diary').length, 2);
  await fx.press('add');
  typeName(fx, 'Compost');
  fx.byKey('add-name').onkeydown({ key: 'Enter', preventDefault() {} });
  await wait(30);
  assert.equal(titled('Compost').length, 1);
  assert.match(fx.said(), /Added/);
});

test('a name that could not be saved is still in the box', async (t) => {
  const fx = await open(t);
  fx.before = (method) => {
    if (method === 'POST') throw new Error('offline');
  };
  await fx.press('add');
  typeName(fx, 'Compost');
  fx.byKey('add-name').onkeydown({ key: 'Enter', preventDefault() {} });
  await wait(30);
  assert.deepEqual([fx.isOpen('add'), fx.byKey('add-name').value], [true, 'Compost']);
  // So is the name of a table.
  typeName(fx, '');
  await fx.press('add-table');
  fx.byKey('table-name').value = 'Seeds bought';
  fx.byKey('table-name').oninput();
  await fx.press('table-make');
  await wait(30);
  assert.deepEqual([fx.isOpen('add'), fx.byKey('table-name').value], [true, 'Seeds bought']);
  fx.before = null;
  await fx.press('table-make');
  await wait(30);
  assert.equal(fx.isOpen('add'), false);
  assert.match(fx.said(), /Seeds bought/);
});

test('renaming to a name in use is saved, says where the other is, and can show it or be undone', async (t) => {
  const fx = await open(t, 'allotment');
  const retitle = async (title) => {
    fx.byKey('title').textContent = title;
    fx.byKey('title').onblur();
    await wait(20);
  };
  await retitle('gate');
  assert.equal(fx.repo.getNode('allotment').title, 'gate');
  assert.match(fx.said(), /Another item is called "gate", in jobs/);
  await fx.click(fx.toastButton('Undo'));
  await wait(20);
  assert.equal(fx.repo.getNode('allotment').title, 'allotment');
  await retitle('gate');
  await fx.click(fx.toastButton('Show'));
  assert.equal(fx.byKey('title').textContent, 'jobs');
});

test('a note given the name of something inside it says that it is inside', async (t) => {
  const fx = await open(t);
  fx.byKey('title').textContent = 'diary';
  fx.byKey('title').onblur();
  await wait(20);
  assert.match(fx.said(), /Another item is called "diary", inside this note/);
});

test('the warning about a shared note is given again the next time the note is opened', async (t) => {
  const fx = await open(t, 'jobs');
  fx.repo.createPlacement({ id: 'x', parent_id: 'allotment', child_id: 'jobs' });
  await fx.ws.load();
  const line = () => fx.all().find((el) => /This note is in 2 notes/.test(el._text || ''));
  fx.byKey('title').onfocus();
  const said = line();
  assert.ok(said);
  said._text = '';
  fx.byKey('title').onfocus();
  assert.ok(!line(), 'only once while it is open');
  await fx.ws.focusContainer('garden');
  await fx.ws.focusContainer('jobs');
  fx.byKey('title').onfocus();
  assert.ok(line());
});

test('a list that can not hold everything says that some may be missing', () => {
  const local = { nodes: [], edges: [], placements: [] };
  assert.equal(partNote(local), '');
  assert.match(partNote({ ...local, isCut: { nodes: false, edges: true } }), /some may be missing/);
});

test('a search result says where it is when another item has its name', () => {
  const doc = makeFakeDoc();
  const targetEl = doc.createElement('div');
  const local = {
    nodes: [node('jobs', 'Jobs'), node('home', 'Home'), node('c1', 'Costs'), node('c2', 'Costs'), node('d', 'Diary')],
    placements: [place('jobs', 'c1'), place('home', 'c2')],
  };
  const matches = local.nodes.slice(2).map((n) => ({ node: n }));
  renderSearchFilterBar({
    doc,
    targetEl,
    params: { q: 'o', expanded: true },
    evaluation: { active: true, count: 3, matches },
    callbacks: { tellApart: (n) => tellApartIfNeeded(local, n) },
  });
  const all = (el) => el.children.flatMap((c) => [c, ...all(c)]);
  const chips = all(targetEl).filter((el) => /tk-search-hit-chip/.test(el.className));
  assert.deepEqual(
    chips.map((c) => c.textContent),
    ['Costs (note, in Jobs)', 'Costs (note, in Home)', 'Diary (note)'],
  );
});

test('every link is counted, and the list and the Add panel both say when a vault is too large for that', async (t) => {
  const fx = await open(t);
  for (let i = 0; i < 1000; i += 1) link(fx, `many-${i}`, 'gate', 'seeds', `kind_${i}`);
  await fx.ws.load();
  await fx.press('note-used');
  assert.doesNotMatch(fx.panel('used'), /some may be missing/);
  fx.ws.inner().local.isCut = { nodes: true };
  await fx.press('note-used');
  await fx.press('note-used');
  assert.match(fx.panel('used'), /some may be missing/);
  await fx.press('add');
  typeName(fx, 'Costs');
  assert.match(fx.panel('add'), /some may be missing/);
});

test('the round + button makes a note where the user is, and says where', async (t) => {
  const fx = await open(t);
  const plus = () => fx.byKey('new-note');
  assert.equal(plus().title, 'New note in "garden"');
  await fx.pressOn(fx.all().find((el) => el.dataset.nodeId === 'gate'));
  assert.equal(plus().title, 'New note in "jobs"', 'the one around what is selected');
  for (const id of ['gate', 'seeds']) {
    const el = fx.all().find((one) => one.dataset.nodeId === id);
    el.closest('.tk-tree-host').dispatch('click', { target: el, shiftKey: true });
  }
  assert.equal(plus().title, 'New note in "jobs"', 'and around several picked ones');
  const before = fx.inside('jobs').length;
  await fx.press('new-note');
  assert.equal(fx.inside('jobs').length, before + 1);
  assert.notEqual(fx.byKey('title').textContent, 'garden', 'it opens, ready to type in');
});
