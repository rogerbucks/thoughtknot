// Requirements: container_layouts
// Search inside a note, pressed on the real screen (#3437).
import assert from 'node:assert/strict';
import test from 'node:test';
import { countUnseen, itemsWithin, placesIn } from '../web/note-screen-find.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

test('words are found with or without their capitals, and any space counts as a space', () => {
  const text = 'The Pond, and the\npond (small).';
  assert.deepEqual(placesIn(text, 'pond'), [
    [4, 8],
    [18, 22],
  ]);
  assert.deepEqual(placesIn(text, 'Pond', { capitals: true }), [[4, 8]]);
  assert.deepEqual(placesIn(text, 'the pond'), [
    [0, 8],
    [14, 22],
  ]);
  assert.deepEqual(placesIn(text, '(small).'), [[23, 31]], 'signs are only signs');
  assert.deepEqual(placesIn(text, '  '), []);
  // This letter grows when it is made small, and what comes after it has to stay in its place.
  assert.deepEqual(placesIn('İİ pond', 'POND'), [[3, 7]]);
});

test('a match that is not on the screen is counted, and one that is gone is not', () => {
  const local = {
    nodes: [
      { id: 'note', title: 'pond' },
      { id: 'tab', title: 'Second tab' },
      { id: 'deep', title: 'Fish', content_json: { note: 'They live in the **pond**.' } },
      { id: 'link', title: 'Shop', content_json: { note: 'See [the shop](https://example.org/pond).' } },
      { id: 'gone', title: 'pond', deleted_at: '2026-01-01' },
      { id: 'elsewhere', title: 'pond' },
    ],
    placements: [
      { parent_id: 'note', child_id: 'tab' },
      { parent_id: 'tab', child_id: 'deep' },
      { parent_id: 'tab', child_id: 'link' },
      { parent_id: 'note', child_id: 'gone' },
      { parent_id: 'note', child_id: 'elsewhere', deleted_at: '2026-01-01' },
      { parent_id: 'deep', child_id: 'note' },
    ],
  };
  const ids = itemsWithin(local, 'note').map((n) => n.id);
  assert.deepEqual(ids, ['tab', 'deep', 'link'], 'and a note inside itself ends');
  assert.equal(countUnseen(local, 'note', new Set(), 'pond', {}), 1, 'an address is not one of the words');
  assert.equal(countUnseen(local, 'note', new Set(['deep']), 'pond', {}), 0);
});

const bar = (fx) => fx.all().find((el) => el.classList.contains('tk-find'));
const isOpen = (fx) => bar(fx).hidden === false;
const press = (fx, key, more = {}) => {
  let taken = false;
  const words = fx.byKey('find-words');
  bar(fx).dispatch('keydown', { key, target: words, preventDefault: () => (taken = true), ...more });
  return taken;
};

test('the button and the keys open it, and Esc closes only that', async (t) => {
  const fx = await open(t);
  assert.equal(isOpen(fx), false);
  await fx.click(fx.byKey('search'));
  assert.ok(isOpen(fx));
  assert.equal(fx.byKey('search').getAttribute('aria-pressed'), 'true');
  assert.ok(press(fx, 'Escape'), 'nothing else hears of it');
  assert.equal(isOpen(fx), false);
  assert.equal(fx.byKey('search').getAttribute('aria-pressed'), 'false');
  assert.ok(await fx.pressKey('f'));
  assert.ok(isOpen(fx));
  assert.equal(await fx.pressKey('f', { shiftKey: true }), false, 'only that key');
  await fx.click(fx.byKey('find-close'));
  assert.equal(isOpen(fx), false);
});

test('the pen and the search close each other', async (t) => {
  const fx = await open(t);
  await fx.click(fx.byKey('search'));
  await fx.click(fx.byKey('pen'));
  assert.equal(isOpen(fx), false);
  assert.equal(fx.byKey('pen').getAttribute('aria-pressed'), 'true');
  await fx.click(fx.byKey('search'));
  assert.ok(isOpen(fx));
  assert.equal(fx.byKey('pen').getAttribute('aria-pressed'), 'false');
});

test('the same words go on to the search of all notes', async (t) => {
  const fx = await open(t);
  await fx.click(fx.byKey('search'));
  const words = fx.byKey('find-words');
  words.value = 'gate';
  words.oninput();
  await fx.click(fx.byKey('find-all'));
  assert.equal(isOpen(fx), false);
  assert.ok(fx.isOpen('search'));
  const all = fx.all().find((el) => el.classList.contains('tk-search-input'));
  assert.equal(all.value, 'gate');
});
