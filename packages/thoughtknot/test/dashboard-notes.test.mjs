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
const note = (id, more = {}) => ({ id, title: id, role: 'container', kind: 'note', updated_at: '2027-01-01T00:00:00Z', ...more }); // prettier-ignore

test('the Dashboard starts with the five notes that changed last, and opens them', async () => {
  const went = [];
  let ideate = [note('board', { role: 'element', kind: 'items', updated_at: '2027-01-02T00:00:00Z' })];
  let blank = ['blank'].map((id) => note(id, { role: 'element', updated_at: '2027-01-03T00:00:00Z' }));
  let nodes = [note('t', { kind: 'topics' }), note('g', { kind: 'section' }), ...['a', 'b', 'c', 'd', 'e', 'f'].map((id) => note(id))]; // prettier-ignore
  const { card } = createDashboardNotes({
    doc: { createElement: makeEl },
    read: async (at) => {
      return { nodes: at.includes('kind=note') ? blank : at.includes('role=') ? nodes : ideate };
    },
    open: (id) => went.push(id),
    openAll: () => went.push('all'),
  });
  const { box, filled } = card();
  await filled;
  const rows = (el) => all(el).filter((one) => one.className === 'mm-dash-row');
  assert.equal(rows(box).length, 5);
  rows(box)[0].onclick();
  all(box).find((one) => one.className === 'mm-dash-link').onclick(); // prettier-ignore
  assert.match(box.textContent, /\|blank\|.*\|board\|/);
  assert.deepEqual(went, ['blank', 'all']);
  assert.equal(rows(card().box).length, 5, 'they stay on the screen while they are read again');
  [nodes, ideate, blank] = [[], [], []];
  const empty = card();
  await empty.filled;
  assert.match(empty.box.textContent, /No notes yet/);
});

test('notes that cannot be read are not called no notes', async () => {
  let isOpen = true;
  const read = async () => {
    if (!isOpen) throw new Error('closed');
    return { nodes: [note('a')] };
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

test('a blank note is found among any number of newer items of other notes', async (t) => {
  const { srv } = await start(t);
  const repo = srv.coordinator.researchRepo;
  const you = { actorKind: 'human', actorId: 'user', source: 'http_core' };
  const make = (title, role) => repo.createNode({ role, kind: 'note', title, topic: 'garden' }, you).id;
  const blank = make('Blank', 'element');
  const long = make('Long', 'container');
  for (let i = 0; i < 6; i += 1)
    repo.createPlacement({ parent_id: long, child_id: make(`Line ${i}`, 'element'), order_idx: i }, you);
  const query = { where: [{ field: 'role', op: '=', value: 'element' }], limit: 5 };
  const found = (more) => repo.queryNodes(query, 'guard_v1', more).map((node) => node.id);
  assert.deepEqual(found({ isAlone: true }), [blank]);
  assert.ok(!found({}).includes(blank));
});
