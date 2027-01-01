// The pen, new note and search buttons on every screen of the browser app, and one search for everything (#3884).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { usePalette } from '../web/app-palette.js';
import { hereSource, recordSource } from '../web/palette-sources.js';
import { createQuickButtons } from '../web/quick-buttons.js';

const IDS = ['floatingActionStack', 'btnFloatingInk', 'btnFloatingNote', 'btnFloatingSearch'];

function setUp(now) {
  const els = Object.fromEntries(
    IDS.map((id) => [id, { attrs: {}, setAttribute: (name, value) => (els[id].attrs[name] = value) }]),
  );
  const done = [];
  const buttons = createQuickButtons({
    doc: { getElementById: (id) => els[id] },
    view: () => now,
    toWhiteboard: () => done.push('whiteboard'),
    setPen: (isOn) => done.push(`pen ${isOn}`),
    addNote: async () => done.push('note'),
    tell: (words) => done.push(words),
  });
  buttons.show();
  return { els, done, buttons };
}

test('the three buttons show on a screen, say where a note goes, and do their work', () => {
  const now = { isOn: true, canWrite: true, isOnWhiteboard: false, isDrawing: false, topic: 'Garden' };
  const { els, done, buttons } = setUp(now);
  assert.deepEqual(
    [els.floatingActionStack.hidden, els.btnFloatingInk.hidden, els.btnFloatingNote.hidden],
    [false, false, false],
  );
  assert.equal(els.btnFloatingNote.title, 'New note in Garden');
  els.btnFloatingInk.onclick();
  assert.deepEqual(done.slice(0, 2), ['whiteboard', 'pen true']);
  assert.match(done[2], /whiteboard is where you can draw/, 'it says why the screen changed');
  Object.assign(now, { isOnWhiteboard: true, isDrawing: true });
  buttons.show();
  assert.equal(els.btnFloatingInk.attrs['aria-pressed'], 'true');
  els.btnFloatingInk.onclick();
  assert.equal(done.at(-1), 'pen false');
  els.btnFloatingNote.onclick();
  assert.equal(done.at(-1), 'note');
  let opened = 0;
  usePalette({ open: () => (opened += 1) });
  els.btnFloatingSearch.onclick();
  usePalette(null);
  assert.equal(opened, 1);
});

test('locked private notes leave only the search, and Notes or a signed out page none', () => {
  const { els, buttons } = setUp({ isOn: true, canWrite: false });
  assert.deepEqual(
    [els.floatingActionStack.hidden, els.btnFloatingInk.hidden, els.btnFloatingNote.hidden],
    [false, true, true],
  );
  assert.ok(buttons);
  assert.equal(setUp({ isOn: false }).els.floatingActionStack.hidden, true);
});

test('there is one search: no box or button at the top of either page', () => {
  for (const page of ['index.html', 'mcp-shell.html']) {
    const html = readFileSync(new URL(`../web/${page}`, import.meta.url), 'utf8');
    assert.doesNotMatch(html, /id="(?:btnPalette|search-input|search-results)"/, page);
  }
});

test('the palette finds what only the server knows, once, and keeps the words it was found by', async () => {
  const opened = [];
  const hits = [
    { record_id: 'g1', collection: 'goals', title: 'Grow food' },
    { record_id: 'n1', collection: 'items', title: 'Shed', found_inside: [{ record_id: 'x', title: 'Plan' }] },
  ];
  const source = recordSource({ search: async () => hits, open: (hit) => opened.push(hit.record_id) });
  assert.deepEqual(await source.find('g'), [], 'one letter is not asked');
  const [goal, shed] = await source.find(' beans ');
  assert.deepEqual([goal.id, goal.title, goal.words], ['note:g1', 'Grow food', 'beans']);
  assert.equal(shed.title, 'Shed, with Plan');
  goal.run();
  assert.deepEqual(opened, ['g1']);
});

test('a screen that can not look for words in itself does not offer it', () => {
  assert.deepEqual(hereSource({ nameOf: () => null, look() {} }).find('beans'), []);
  assert.equal(hereSource({ nameOf: () => 'in this note', look() {} }).find('beans').length, 1);
});
