// Requirements: #3754
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../web/words.js';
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

test('the notes that changed last count their items, and are not topics, groups or items', async (t) => {
  const app = await start(t);
  const repo = app.srv.coordinator.researchRepo;
  const at = (minute) => ({
    actorKind: 'human',
    actorId: 'user',
    source: 'http_core',
    now: `2027-01-01T00:0${minute}:00.000Z`,
  });
  const make = (id, minute, more = {}) =>
    repo.createNode({ id, role: 'container', kind: 'note', title: id, topic: 'garden', ...more }, at(minute));
  make('long', 1);
  const line = make('line', 1, { role: 'element' });
  repo.createPlacement({ parent_id: 'long', child_id: 'line', order_idx: 0 }, at(1));
  make('blank', 2, { role: 'element' });
  make('idea', 3, { role: 'element', kind: 'items' });
  make('group', 4, { kind: 'section' });
  make('area', 4, { kind: 'topics' });
  repo.updateNode('line', line.rev, { title: 'Line, longer' }, at(5));
  const data = await app.read('/latest-notes?limit=3');
  assert.deepEqual(data.notes.map((one) => one.id), ['long', 'idea', 'blank']); // prettier-ignore
});
