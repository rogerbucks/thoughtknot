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
      {
        id: 'long',
        title: 'Long',
        content_json: {
          blocks: [
            { type: 'rich_text', text: 'First.' },
            { type: 'rich_text', text: 'By the pond.' },
          ],
        },
      },
      {
        id: 'shut',
        title: 'Shut',
        content_json: { blocks: [{ type: 'text', text: 'pond', privacy_tier: 'private' }] },
      },
      { id: 'gone', title: 'pond', deleted_at: '2026-01-01' },
      { id: 'elsewhere', title: 'pond' },
    ],
    placements: [
      { parent_id: 'note', child_id: 'tab' },
      { parent_id: 'tab', child_id: 'deep' },
      { parent_id: 'tab', child_id: 'link' },
      { parent_id: 'tab', child_id: 'long' },
      { parent_id: 'tab', child_id: 'shut' },
      { parent_id: 'note', child_id: 'gone' },
      { parent_id: 'note', child_id: 'elsewhere', deleted_at: '2026-01-01' },
      { parent_id: 'deep', child_id: 'note' },
    ],
  };
  const ids = itemsWithin(local, 'note').map((n) => n.id);
  assert.deepEqual(ids, ['tab', 'deep', 'link', 'long', 'shut'], 'and a note inside itself ends');
  assert.equal(
    countUnseen(local, 'note', new Set(), 'pond', {}),
    2,
    'in any part, but not in an address or a closed block',
  );
  assert.equal(countUnseen(local, 'note', new Set(['deep', 'long']), 'pond', {}), 0);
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

/** Lets the search read this pretend page. An item that is hidden has no place on the screen, as in a browser. */
function makeReadable(fx) {
  const root = fx.all()[0];
  const { ownerDocument: doc } = root;
  const isOut = (el) => {
    for (let at = el; at; at = at.parentNode) if (at.classList?.contains('is-no-match')) return true;
    return false;
  };
  doc.defaultView.NodeFilter = { SHOW_TEXT: 4 };
  doc.createTreeWalker = (from) => {
    const texts = [];
    const walk = (el) => {
      Object.assign(el, { getClientRects: () => (isOut(el) ? [] : [{}]), scrollIntoView() {} });
      if (el.textContent) texts.push({ data: el.textContent, parentElement: el });
      for (const child of el.children) walk(child);
    };
    walk(from);
    return { nextNode: () => texts.shift() ?? null };
  };
  doc.createRange = () => ({
    setStart(node, at) {
      Object.assign(this, { startContainer: node, startOffset: at });
    },
    setEnd() {},
  });
}
const type = (fx, words) => {
  const input = fx.byKey('find-words');
  input.value = words;
  input.oninput();
};
const said = (fx) => fx.all().find((el) => el.classList.contains('tk-find-count')).textContent;
const hidden = (fx) =>
  fx
    .all()
    .filter((el) => el.classList.contains('is-no-match'))
    .map((el) => el.dataset.nodeId)
    .sort();

test('matches are counted and stepped through, round and round', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  type(fx, 'e');
  const total = Number(said(fx).split(/[/ ]/)[1]);
  assert.ok(total > 1, said(fx));
  assert.ok(said(fx).startsWith('1/'));
  press(fx, 'Enter');
  assert.ok(said(fx).startsWith('2/'));
  press(fx, 'Enter', { shiftKey: true });
  press(fx, 'Enter', { shiftKey: true });
  assert.ok(said(fx).startsWith(`${total}/`));
});

test('with only the matches shown, new words are also looked for in what was hidden', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  type(fx, 'gate');
  await fx.click(fx.byKey('find-only'));
  assert.deepEqual(hidden(fx), ['diary', 'seeds']);
  type(fx, 'diary');
  assert.equal(said(fx), '1/1');
  assert.ok(!hidden(fx).includes('diary'));
  assert.ok(hidden(fx).includes('gate'));
  press(fx, 'Escape');
  assert.deepEqual(hidden(fx), [], 'and all of it is back when the search closes');
});

test('an old search in a note does not replace the words of the search of all notes', async (t) => {
  const fx = await open(t);
  await fx.click(fx.byKey('search'));
  type(fx, 'gate');
  press(fx, 'Escape');
  await fx.click(fx.byKey('find-all'));
  const all = fx.all().find((el) => el.classList.contains('tk-search-input'));
  assert.equal(all.value || '', '');
});
