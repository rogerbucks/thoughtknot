// A note opens front and centre, and never in a panel at the side (#3675).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isNote, recordWords, showAsPage } from '../web/record-page.js';
import { openNote } from '../web/note-page.js';
import { backTo } from '../web/note-steps.js';

const web = (name) => fs.readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');

test('a finding opens in the note screen, and a record that has no note there keeps its own page', async () => {
  const asked = [];
  const read = async (at) => {
    asked.push(at);
    return { node: { id: 'f 1' } };
  };
  assert.equal(await isNote('items', { id: 'f 1' }, read), true);
  assert.deepEqual(asked, ['/nodes/f%201']);
  assert.equal(await isNote('goals', { id: 'g1' }, read), false);
  assert.equal(await isNote('items', {}, read), false);
  assert.equal(asked.length, 1, 'only a note is asked for');
  assert.equal(await isNote('items', { id: 'x' }, async () => ({ node: { id: 'x', deleted_at: 'now' } })), false);
  const locked = () => Promise.reject(new Error('locked'));
  assert.equal(await isNote('items', { id: 'x' }, locked), false);
});

test('while a record is open, what lies under it can be neither pressed nor read out', () => {
  const names = new Set();
  const doc = { body: { classList: { toggle: (name, isOn) => (isOn ? names.add(name) : names.delete(name)) } } };
  const under = [{ inert: false }, null];
  showAsPage(doc, under, true);
  assert.deepEqual([under[0].inert, [...names]], [true, ['is-record-page']]);
  showAsPage(doc, under, false);
  assert.deepEqual([under[0].inert, [...names]], [false, []]);
});

function openedFrom(cameFrom) {
  const nodes = ['a', 'b', 'c'].map((id) => ({ id, title: id.toUpperCase(), role: 'container' }));
  const local = { nodes, edges: [], placements: [], steps: [], leftAt: new Map(), activeContainerId: 'b', cameFrom };
  const ui = { scroll: { scrollTop: 0 } };
  return { local, ui, screen: { lastView: { trail: [{ id: 'a', title: 'A' }, { id: 'b' }] } }, renderStage() {} };
}

test('Back leaves for the screen that the note was opened from, but first out of a note opened inside it', () => {
  const run = () => {};
  const ctx = openedFrom({ id: 'b', title: 'Research', run });
  assert.deepEqual(backTo(ctx), { title: 'Research', run });
  openNote(ctx, 'c', false);
  assert.deepEqual(backTo(ctx), { id: 'b', title: 'B' });
  openNote(ctx, 'b', true);
  assert.deepEqual(backTo(ctx), { title: 'Research', run });
  assert.deepEqual(backTo(openedFrom(null)), { id: 'a', title: 'A' });
  assert.equal(recordWords('backTo', { title: 'Research' }), 'Back to Research');
});

test('no screen of either app opens a note at the side', () => {
  assert.doesNotMatch(web('mcp-app.js'), /openDrawer\(/);
  assert.match(web('mcp-app.js'), /if \(!isInNotes\) return openForm\(collection, rec\);/);
  assert.match(web('app.js'), /const item = state\.isRecordPage \? picked : null;/);
  assert.match(
    web('record-page.css'),
    /\.mm-drawer\.tk-record-page,\s*body\.is-record-page[^{]*\{\s*position: fixed;\s*inset: 0;/,
  );
});
