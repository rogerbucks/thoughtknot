// Requirements: container_layouts
// Search inside a note, pressed on the real screen (#3437).
import assert from 'node:assert/strict';
import test from 'node:test';
import { appActions } from '../web/app-actions.js';
import { usePalette } from '../web/app-palette.js';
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
    for (let at = el; at; at = at.parentNode) {
      const has = (name) => at.classList?.contains(name);
      // The name of the open note shows in the bar only.
      if (has('is-no-match') || (has('tk-container-head') && at.parentNode.classList.contains('is-root'))) return true;
    }
    return false;
  };
  doc.defaultView.NodeFilter = { SHOW_TEXT: 4, SHOW_ELEMENT: 1 };
  const watchers = new Set();
  fx.redrawn = () => watchers.forEach((fn) => fn());
  fx.timesRead = 0;
  doc.defaultView.MutationObserver = class {
    constructor(fn) {
      this.fn = fn;
    }
    observe() {
      watchers.add(this.fn);
    }
    takeRecords() {
      return [];
    }
    disconnect() {
      watchers.delete(this.fn);
    }
  };
  doc.createTreeWalker = (from) => {
    if (from.dataset.k !== 'title') fx.timesRead += 1;
    const texts = [];
    const walk = (el) => {
      Object.assign(el, { getClientRects: () => (isOut(el) ? [] : [{}]), scrollIntoView() {} });
      if (el.tagName === 'BR') texts.push(el);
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
  const total = Number(said(fx).split(' ')[2]);
  assert.ok(total > 1, said(fx));
  assert.ok(said(fx).startsWith('1 of '));
  press(fx, 'Enter');
  assert.ok(said(fx).startsWith('2 of '));
  press(fx, 'Enter', { shiftKey: true });
  press(fx, 'Enter', { shiftKey: true });
  assert.ok(said(fx).startsWith(`${total} of `));
});

test('with only the matches shown, new words are also looked for in what was hidden', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  type(fx, 'gate');
  await fx.click(fx.byKey('find-only'));
  assert.deepEqual(hidden(fx), ['diary', 'seeds']);
  type(fx, 'diary');
  assert.equal(said(fx), '1 of 1');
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

const soon = () => new Promise((resolve) => setTimeout(resolve, 10));
test('presenting shows every item, also when only the matches were shown', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  type(fx, 'gate');
  await fx.click(fx.byKey('find-only'));
  assert.equal(hidden(fx).length, 2);
  const { show, screen } = fx.ws.inner();
  t.after(() => show.stop());
  show.start('tour');
  assert.deepEqual([hidden(fx), screen.find.isOpen()], [[], false]);
  await fx.pressKey('f', { ctrlKey: true });
  assert.equal(screen.find.isOpen(), false, 'it does not open behind what is shown');
  show.stop();
  await fx.pressKey('f', { ctrlKey: true });
  assert.equal(screen.find.isOpen(), true);
});

const titleOf = (fx, id) =>
  fx
    .all()
    .find(
      (el) => /tk-(element|container)-title/.test(el.className) && el.closest('[data-node-id]').dataset.nodeId === id,
    );

test('an item stays while its title or a cell of it is being written in', async (t) => {
  const fx = await open(t, 'jobs');
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  type(fx, 'e');
  await fx.click(fx.byKey('find-only'));
  type(fx, 'gate');
  assert.deepEqual(hidden(fx), ['seeds']);
  const title = titleOf(fx, 'seeds');
  Object.assign(title, { isContentEditable: true });
  title.focus();
  fx.redrawn();
  await soon();
  assert.deepEqual(hidden(fx), []);
  fx.doc.activeElement = null;
  const box = fx.doc.createElement('input');
  box.className = 'tk-t-box';
  title.append(box);
  fx.redrawn();
  await soon();
  assert.deepEqual(hidden(fx), []);
  box.remove();
  fx.redrawn();
  await soon();
  assert.deepEqual(hidden(fx), ['seeds']);
});

test('after the page is drawn again, the search stays at the same match', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  type(fx, 'e');
  press(fx, 'Enter');
  const was = said(fx);
  fx.redrawn();
  await soon();
  assert.equal(said(fx), was);
});

test('the words of a note are read once for a whole search, and again after something in it changed', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  for (const words of ['p', 'po', 'pon', 'pond']) type(fx, words);
  assert.equal(fx.timesRead, 1);
  const was = said(fx);
  titleOf(fx, 'diary').textContent = 'Pond diary';
  fx.redrawn();
  await soon();
  assert.equal(fx.timesRead, 2);
  assert.notEqual(said(fx), was, 'the new words are found');
  press(fx, 'Escape');
  await fx.click(fx.byKey('search'));
  assert.equal(fx.timesRead, 3, 'what changed while the search was shut is read when it opens');
});

test('a line break counts as a space, and the capitals button asks for the same capitals', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  const title = titleOf(fx, 'diary');
  const [one, two] = ['the', 'Pond'].map((text) => Object.assign(fx.doc.createElement('span'), { textContent: text }));
  title.append(one, fx.doc.createElement('br'), two);
  await fx.click(fx.byKey('search'));
  type(fx, 'the pond');
  assert.equal(said(fx), '1 of 1');
  await fx.click(fx.byKey('find-capitals'));
  assert.equal(said(fx), 'No match');
  type(fx, 'the Pond');
  assert.equal(said(fx), '1 of 1');
});

test('the name of the open note is found, and hides nothing by itself', async (t) => {
  const fx = await open(t);
  makeReadable(fx);
  await fx.click(fx.byKey('search'));
  await fx.click(fx.byKey('find-only'));
  type(fx, 'garden');
  assert.equal(said(fx), '1 of 1');
  assert.deepEqual(hidden(fx), []);
});

test('asked for from the list of actions, a search that is open stays open', async (t) => {
  const fx = await open(t);
  await appActions.run('note.search');
  assert.ok(isOpen(fx));
  await appActions.run('note.search');
  assert.ok(isOpen(fx));
});

test('the round button opens the palette, and the action looks in this note', async (t) => {
  let opened = 0;
  usePalette({ open: () => (opened += 1) > 0, close() {} });
  t.after(() => usePalette(null));
  const fx = await open(t);
  await fx.click(fx.byKey('search'));
  assert.equal(opened, 1);
  assert.equal(isOpen(fx), false);
  await appActions.run('note.search');
  assert.equal(opened, 1);
  assert.ok(isOpen(fx));
});
