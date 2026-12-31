// Requirements: #3754
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../web/words.js';
import { softDeletePlacement } from '../src/core-repo-crud.mjs';
import { start } from './folder-load-fixture.mjs';
import { createDashboardNotes } from '../web/dashboard-notes.js';

const makeEl = (tag) => ({
  ...{ tag, className: '', children: [], own: '' },
  append(...more) {
    this.children.push(...more);
  },
  get textContent() {
    return this.own + this.children.map((one) => one.textContent).join('|');
  },
  set textContent(text) {
    this.own = text;
    this.children = [];
  },
});
const all = (el) => [el, ...el.children.flatMap(all)];
const note = (id) => ({ id, title: id, changed_at: '2027-01-01T00:00:00Z' });

test('the Dashboard starts with the notes that changed last, and opens them', async () => {
  const went = [];
  let notes = ['a', 'b'].map(note);
  const { card } = createDashboardNotes({
    doc: { createElement: makeEl },
    read: async (at) => (went.push(at), { notes }),
    open: (id) => went.push(id),
    openAll: () => went.push('all'),
  });
  const { box, filled } = card();
  await filled;
  const rows = (el) => all(el).filter((one) => one.className === 'mm-dash-row');
  assert.equal(rows(box).length, 2);
  rows(box)[0].onclick();
  all(box).find((one) => one.className === 'mm-dash-link').onclick(); // prettier-ignore
  assert.deepEqual(went, ['/latest-notes?limit=5', 'a', 'all']);
  assert.equal(rows(card().box).length, 2, 'they stay on the screen while they are read again');
  notes = [];
  const empty = card();
  await empty.filled;
  assert.match(empty.box.textContent, /No notes yet/);
});

test('notes that cannot be read are not called no notes', async () => {
  let isOpen = true;
  const read = async () => {
    if (!isOpen) throw new Error('closed');
    return { notes: [note('a')] };
  };
  const { card, forget } = createDashboardNotes({ doc: { createElement: makeEl }, read });
  await card().filled;
  assert.ok(all(card().box).some((one) => one.className === 'mm-dash-row'));
  const slow = card();
  forget();
  await slow.filled;
  isOpen = false;
  assert.ok(!all(card().box).some((one) => one.className === 'mm-dash-row'), 'forgotten at once');
  const { box, filled } = card();
  await filled;
  assert.ok(!all(box).some((one) => one.className === 'mm-dash-row'), 'no title stays after signing out');
  assert.match(box.textContent, /could not be read/);
  assert.doesNotMatch(box.textContent, /No notes yet/);
});

test('Notes is the first tab of the app', () => {
  const html = fs.readFileSync(new URL('../web/mcp-shell.html', import.meta.url), 'utf8');
  assert.match(html, /<nav class="mm-nav-tabs"[^>]*>\s*<button id="lensNotes"[^>]*>📝 Notes</);
});

test('the notes that changed last count what is in them, and are not topics, groups or lines', async (t) => {
  const app = await start(t);
  const repo = app.srv.coordinator.researchRepo;
  const at = (minute) => ({ actorKind: 'human', actorId: 'user', source: 'http_core', now: `2027-01-01T00:${10 + minute}:00.000Z` }); // prettier-ignore
  const make = (id, minute, more = {}) =>
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', ...more }, at(minute));
  const put = (child_id, parent_id) => repo.createPlacement({ parent_id, child_id, order_idx: 0 }, at(0)).id;
  const read = async () => (await app.read('/latest-notes?limit=9')).notes.map((one) => one.id);
  const change = (id, minute) => repo.updateNode(id, repo.getNode(id).rev, { title: `${id}, longer` }, at(minute));

  make('area', 9, { kind: 'topics' });
  make('area-by-assistant', 9, { kind: 'topic' });
  make('mission', 9, { kind: 'mission' });
  make('kept-mission', 9, { kind: 'missions' });
  make('mission-line', 9, { role: 'element', kind: 'text' });
  put('mission-line', 'mission');
  make('in-both', 0, { role: 'element', kind: 'text' });
  make('group', 1, { kind: 'section' });
  make('tool-group', 9, { kind: 'sections' });
  make('long', 1);
  // A line with a line of its own is a container, and still a line. So is one from Ideate that was put in a note.
  make('line', 1);
  const kinds = { sub: 'note', words: 'text', board: 'items', blank: 'note', plain: 'text', idea: 'items', photo: 'photo' }; // prettier-ignore
  const minutes = { blank: 2, plain: 3, idea: 4 };
  for (const [id, kind] of Object.entries(kinds)) make(id, minutes[id] ?? 1, { role: 'element', kind });
  put('line', 'group');
  put('group', 'long');
  put('sub', 'line');
  put('board', 'long');
  const gone = put('words', 'long');
  // The app puts each new note in its topic.
  for (const id of ['long', 'blank']) put(id, 'area');
  put('plain', 'area-by-assistant');
  for (const id of ['mission', 'area']) put('in-both', id);
  assert.deepEqual(await read(), ['idea', 'plain', 'blank', 'long', 'in-both']);
  change('sub', 5);
  assert.deepEqual(await read(), ['long', 'idea', 'plain', 'blank', 'in-both']);
  change('blank', 6);
  assert.equal((await read())[0], 'blank');
  softDeletePlacement(repo.studioDb, gone, at(7));
  repo.softDeleteNode('words', at(7));
  assert.deepEqual(await read(), ['long', 'blank', 'idea', 'plain', 'in-both']);
  // To put something that is there already in a note changes only where it is.
  change('blank', 8);
  repo.createPlacement({ parent_id: 'line', child_id: 'photo', order_idx: 1 }, at(9));
  assert.deepEqual((await read()).slice(0, 2), ['long', 'blank']);

  // Each note of a loaded folder is one by itself, and the folders that it came in are not in its place.
  const from = (at) => ({ properties_json: { loaded: { load: 'l', root: 'vault', ...at } } });
  make('vault', 1, from({ folder: '' }));
  make('sub-folder', 1, from({ folder: 'sub' }));
  make('alpha', 1, from({ path: 'sub/alpha.md' }));
  make('alpha-line', 1, { role: 'element', kind: 'text' });
  put('sub-folder', 'vault');
  put('alpha', 'sub-folder');
  put('alpha-line', 'alpha');
  change('alpha-line', 10);
  assert.deepEqual((await read()).slice(0, 2), ['alpha', 'long']);

  // A page, a container and a canvas are notes, in the way each is stored, and their lines are not.
  for (const [id, kind, list] of [
    ['paper', 'page', 'pages'],
    ['box', 'container', 'containers'],
    ['canvas', 'map', undefined],
  ]) {
    make(id, 1, { kind, properties_json: { _legacy_collection: list } });
    make(`${id}-line`, 11, { role: 'element', kind: 'text' });
    put(`${id}-line`, id);
    put(id, 'area');
  }
  assert.deepEqual((await read()).slice(0, 3).sort(), ['box', 'canvas', 'paper']);
});
