// Requirements: container_layouts
// Changing the words of a note where they are read, pressed on the real screen (#3374).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { findBy } from '../web/list-index.js';
import { nameFrom, offerInItems, renamed } from '../web/note-screen-write.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const box = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-box'));
const line = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-line'));
const stored = (fx, id) => JSON.parse(fx.repo.getNode(id).content_json);
const tryAgain = (fx) => fx.all().find((el) => el.dataset.k?.startsWith('unsaved-again-'));
const notSaved = (fx) =>
  fx
    .all()
    .map((el) => el._text)
    .filter((text) => /^Not saved: "/.test(text));
const down = () => {
  throw new Error('Failed to fetch');
};
/** A change made somewhere else, that this screen has not heard of. */
const elsewhere = (fx, content, id = 'diary') =>
  fx.repo.updateNode(id, fx.repo.getNode(id).rev, { content_json: content });
const part = (text) => ({ type: 'rich_text', text });
const CONTENT = { note: 'Week one.', fields: { cost: 5 }, later: [1] };

/** The usual vault, with words in the diary. */
async function start(t, at, options) {
  const fx = await open(t, at, options);
  fx.repo.updateNode('diary', 1, { content_json: CONTENT });
  await fx.ws.load();
  return fx;
}

async function edit(fx, id = 'diary') {
  await fx.select(id);
  await fx.press('item-edit');
}

async function done(fx) {
  await fx.press('edit-done');
  await wait(40);
}

const type = (fx, words) => {
  box(fx).value = words;
  box(fx).oninput();
};

test('words are changed where they are read, and nothing else in the note is', async (t) => {
  const fx = await start(t);
  await edit(fx);
  assert.equal(box(fx).value, 'Week one.');
  type(fx, 'Week two.');
  await done(fx);
  assert.ok(!box(fx));
  assert.deepEqual(stored(fx, 'diary'), { ...CONTENT, note: 'Week two.' });
  assert.match(fx.said(), /Saved\./);
  assert.ok(fx.refreshed.length > 0, 'the rest of the app reads it again');
});

test('everything typed in one go is one step of Undo, however often it was saved', async (t) => {
  const fx = await start(t);
  await edit(fx);
  for (const words of ['Week two.', 'Week two. Rain.']) {
    type(fx, words);
    await wait(950);
    assert.equal(stored(fx, 'diary').note, words, 'saved soon after the typing stops');
    const [found] = findBy(fx.ws.inner().local.nodes, 'id', 'diary');
    assert.equal(JSON.parse(found.content_json).note, words, 'and what is looked up is what was saved');
  }
  type(fx, 'Week two. Rain again.');
  await done(fx);
  await fx.click(fx.toastButton('Undo'));
  await wait();
  assert.deepEqual(stored(fx, 'diary'), CONTENT);
  await fx.click(fx.toastButton('Redo'));
  await wait();
  assert.equal(stored(fx, 'diary').note, 'Week two. Rain again.');
});

test('looking and changing nothing writes nothing, so a check stays', async (t) => {
  const fx = await start(t);
  const before = fx.repo.getNode('diary');
  await edit(fx);
  await done(fx);
  assert.deepEqual(fx.repo.getNode('diary'), before);
});

test('changing the words of a checked note says that it needs checking again', async (t) => {
  const fx = await start(t);
  fx.db.db.prepare("UPDATE nodes SET trust_status = 'official', verified_at = updated_at WHERE id = 'diary'").run();
  await fx.ws.load();
  await edit(fx);
  type(fx, 'Week two.');
  await done(fx);
  assert.notEqual(fx.repo.getNode('diary').trust_status, 'official');
  assert.match(fx.said(), /It needs checking again/);
});

test('a refresh while typing leaves the words and the box alone', async (t) => {
  const fx = await start(t);
  await edit(fx);
  const was = box(fx);
  type(fx, 'Half a sen');
  await fx.ws.load();
  assert.ok(box(fx) === was && was.value === 'Half a sen');
});

test('a change to something else in the note goes together with the new words', async (t) => {
  const fx = await start(t);
  await edit(fx);
  const { rev } = fx.repo.getNode('diary');
  fx.repo.updateNode('diary', rev, { title: 'Log', content_json: { ...CONTENT, fields: { cost: 9 } } });
  type(fx, 'Week two.');
  await done(fx);
  assert.equal(fx.repo.getNode('diary').title, 'Log');
  assert.deepEqual(stored(fx, 'diary'), { ...CONTENT, fields: { cost: 9 }, note: 'Week two.' });
});

test('when the same words changed elsewhere, both are shown and the user picks', async (t) => {
  for (const [button, kept] of [
    ['edit-mine', 'Mine.'],
    ['edit-theirs', 'Theirs.'],
  ]) {
    const fx = await start(t);
    await edit(fx);
    fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { ...CONTENT, note: 'Theirs.' } });
    type(fx, 'Mine.');
    await wait(950);
    assert.equal(stored(fx, 'diary').note, 'Theirs.', 'nothing is written over');
    assert.ok(box(fx).value === 'Mine.' && line(fx).children.some((el) => el.textContent === 'Theirs.'));
    await fx.press(button);
    await wait();
    assert.ok(!fx.byKey('edit-mine') && !fx.byKey('edit-theirs'), 'the question goes once it is answered');
    await done(fx);
    assert.equal(stored(fx, 'diary').note, kept);
  }
});

test('words that could not be saved stay on the screen, and can be tried again', async (t) => {
  const fx = await start(t);
  await edit(fx);
  fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { ...CONTENT, note: 'Theirs.' } });
  type(fx, 'Mine.');
  await done(fx);
  const again = tryAgain(fx);
  assert.ok(again, 'the line above the note keeps them');
  assert.equal(stored(fx, 'diary').note, 'Theirs.');
  await fx.click(again);
  await wait(40);
  assert.equal(box(fx).value, 'Mine.');
  await fx.press('edit-mine');
  await done(fx);
  assert.equal(stored(fx, 'diary').note, 'Mine.');
  assert.ok(!tryAgain(fx));
});

const writeHere = async (fx) => {
  const place = fx.all().find((el) => el.classList.contains('tk-write-here'));
  place.onkeydown({ key: 'Enter', preventDefault() {}, stopPropagation() {} });
  await wait(5);
};

test('a note with no words has a place to type them, and keeps the name it was given', async (t) => {
  const fx = await start(t, 'gate');
  await writeHere(fx);
  type(fx, 'The hinge is loose.');
  await done(fx);
  assert.equal(stored(fx, 'gate').note, 'The hinge is loose.');
  assert.equal(fx.repo.getNode('gate').title, 'gate');
});

test('an item with nothing in it has a place to press for its first words, and others do not (#3698)', async (t) => {
  const fx = await start(t, 'jobs');
  const placeIn = (id) => itemOf(fx, id).querySelector('.tk-write-here');
  assert.equal(placeIn('gate').dataset.hint, 'Add words…');
  const target = placeIn('gate');
  target.closest('.tk-tree-host').dispatch('click', { target });
  await wait(320);
  assert.ok(box(fx), 'one press is enough, without selecting it first');
  type(fx, 'The hinge is loose.');
  await done(fx);
  assert.equal(stored(fx, 'gate').note, 'The hinge is loose.');
  assert.equal(placeIn('gate'), null);
});

test('no place is offered beside an assistant, or in an item that has words', async (t) => {
  const fx = await start(t);
  assert.equal(itemOf(fx, 'diary').querySelector('.tk-write-here'), null);
  const other = await start(t, 'jobs', { assistant: true });
  assert.equal(itemOf(other, 'gate').querySelector('.tk-write-here'), null);
});

test('the place stays while the user draws, and is not in an item that shows only its name', async (t) => {
  const fx = await start(t, 'jobs');
  const ctx = fx.ws.inner();
  const body = itemOf(fx, 'gate').querySelector('.tk-mm-unified');
  const again = () => {
    body.textContent = '';
    offerInItems(ctx);
    return Boolean(body.querySelector('.tk-write-here'));
  };
  const { inkController } = ctx;
  ctx.inkController = { getState: () => ({ drawMode: true }) };
  assert.equal(ctx.canEditWords(fx.repo.getNode('gate')), false);
  assert.equal(again(), true, 'or what is below would move under the pen');
  ctx.inkController = inkController;
  for (const name of ['is-folded', 'tk-mini', 'tk-map-preview']) {
    itemOf(fx, 'gate').classList.add(name);
    assert.equal(again(), false, name);
    itemOf(fx, 'gate').classList.remove(name);
  }
  assert.equal(again(), true);
  const css = fs.readFileSync(new URL('../web/note-screen.css', import.meta.url), 'utf8');
  assert.match(css, /:is\(\.tk-copy, \.is-show\) \.tk-write-here \{\s*visibility: hidden;/);
});

test('a new note opens ready to type, and its first words are its name', async (t) => {
  const fx = await start(t, 'garden');
  await fx.press('add');
  await fx.press('add-blank');
  await wait(40);
  assert.ok(box(fx), 'the box is open at once');
  assert.equal(box(fx).value, '');
  type(fx, '# Trip to **Hobart**\n\nBook the ferry.');
  await done(fx);
  const titles = fx.db.db.prepare('SELECT title FROM nodes WHERE deleted_at IS NULL').all();
  assert.ok(titles.some(({ title }) => title === 'Trip to Hobart'));
});

test('names that come from the words follow them, and others do not', () => {
  const note = (title) => ({ title });
  assert.equal(renamed(note('New Note'), '', '- [ ] Buy milk'), 'Buy milk');
  assert.equal(renamed(note('Buy milk'), '- [ ] Buy milk', 'Buy tea'), 'Buy tea');
  assert.equal(renamed(note('Shopping'), 'Buy milk', 'Buy tea'), null);
  assert.equal(renamed(note('Buy milk'), 'Buy milk', ''), null);
  assert.equal(nameFrom('---\n\n***\nשלום'), 'שלום');
});

test('Escape saves and stops, and the note stays open', async (t) => {
  const fx = await start(t);
  await edit(fx);
  type(fx, 'Week two.');
  let left = true;
  const ev = { key: 'Escape', preventDefault: () => (left = false), stopPropagation() {} };
  box(fx).closest('.tk-note-screen').dispatch('keydown', ev);
  await wait(40);
  assert.ok(!left && !box(fx));
  assert.equal(stored(fx, 'diary').note, 'Week two.');
});

test('pressing the words of a selected item opens them, and a first press only selects', async (t) => {
  const fx = await start(t);
  const words = () => fx.all().find((el) => el.dataset.words && el.closest('[data-node-id]') === itemOf(fx, 'diary'));
  await fx.pressOn(itemOf(fx, 'diary'));
  assert.ok(!box(fx));
  words().closest('.tk-tree-host').dispatch('click', { target: words() });
  await wait(320);
  assert.equal(box(fx).value, 'Week one.');
});

test('an assistant, an area and a group are not offered it', async (t) => {
  const ai = await start(t, 'garden', { assistant: true });
  await ai.select('diary');
  assert.ok(!ai.byKey('item-edit'));
  const fx = await start(t, 'garden', { area: true });
  assert.ok(!fx.byKey('note-edit'));
});

test('opening the words and closing them never brings old words back', async (t) => {
  const fx = await start(t);
  await edit(fx);
  elsewhere(fx, { note: 'Week one. A long addition.' });
  await fx.ws.load();
  await done(fx);
  await edit(fx);
  assert.equal(box(fx).value, 'Week one. A long addition.');
  await done(fx);
  assert.equal(stored(fx, 'diary').note, 'Week one. A long addition.');
});

test('words from a conflict are not mixed into the next part that is changed', async (t) => {
  const fx = await start(t);
  elsewhere(fx, { blocks: [part('One.'), part('Two.')] });
  await fx.ws.load();
  await edit(fx);
  type(fx, 'One, mine.');
  elsewhere(fx, { blocks: [part('One, theirs.'), part('Two.')] });
  await fx.ws.load();
  const two = fx.all().find((el) => el.dataset.words === 'b1');
  two.closest('.tk-tree-host').dispatch('click', { target: two });
  await wait(400);
  type(fx, 'Two, mine.');
  await done(fx);
  assert.deepEqual(stored(fx, 'diary').blocks, [part('One, theirs.'), part('Two, mine.')]);
  assert.deepEqual(notSaved(fx), ['Not saved: "One, mine."']);
});

test('words for a note that was deleted stay on the screen after trying again', async (t) => {
  const fx = await start(t);
  await edit(fx);
  type(fx, 'Mine.');
  fx.repo.softDeleteNode('diary', {});
  await done(fx);
  await fx.click(tryAgain(fx));
  await wait(40);
  assert.deepEqual(notSaved(fx), ['Not saved: "Mine."']);
});

test('without a connection the words stay on the screen, and are saved once it is back', async (t) => {
  const fx = await start(t);
  await edit(fx);
  const old = box(fx);
  type(fx, 'Mine.');
  fx.before = down;
  await fx.press('edit-done').catch(() => {});
  await wait(40);
  assert.deepEqual(notSaved(fx), ['Not saved: "Mine."']);
  assert.ok(!box(fx) && old.readOnly && !old.oninput, 'nothing more can be typed in a box that is closed');
  fx.before = null;
  await fx.click(tryAgain(fx));
  await wait(40);
  await done(fx);
  assert.equal(stored(fx, 'diary').note, 'Mine.');
  assert.deepEqual(notSaved(fx), []);
});

test('a second save that fails does not replace the first one', async (t) => {
  const fx = await start(t);
  fx.before = (method) => method === 'PATCH' && down();
  for (const words of ['First.', 'Second.']) {
    await edit(fx);
    type(fx, words);
    await done(fx);
  }
  assert.deepEqual(notSaved(fx), ['Not saved: "First."', 'Not saved: "Second."']);
});

test('words that did reach the server are not shown as a conflict when its answer got lost', async (t) => {
  const fx = await start(t);
  await edit(fx);
  type(fx, 'Mine.');
  fx.afterChange = down;
  await done(fx);
  assert.equal(stored(fx, 'diary').note, 'Mine.');
  assert.deepEqual(notSaved(fx), []);
});

test('words never go into a part that was put in their place', async (t) => {
  const picture = (name) => ({ type: 'image', src: `https://x.example/${name}.png`, alt: name });
  const fx = await start(t);
  elsewhere(fx, { blocks: [picture('a')] });
  await fx.ws.load();
  await edit(fx);
  type(fx, 'Mine.');
  elsewhere(fx, { blocks: [picture('a'), picture('b')] });
  await done(fx);
  assert.deepEqual(stored(fx, 'diary').blocks, [picture('a'), picture('b'), part('Mine.')]);

  await edit(fx);
  type(fx, 'Mine again.');
  elsewhere(fx, { blocks: [part('Theirs, first.'), picture('a'), picture('b'), part('Mine.')] });
  await done(fx);
  assert.deepEqual(stored(fx, 'diary').blocks, [
    part('Theirs, first.'),
    picture('a'),
    picture('b'),
    part('Mine again.'),
  ]);
});

test('words whose part is gone are kept, and trying again adds them at the end', async (t) => {
  const fx = await start(t);
  elsewhere(fx, { blocks: [part('One.'), part('Two.')] });
  await fx.ws.load();
  await edit(fx);
  type(fx, 'One, mine.');
  elsewhere(fx, { blocks: [part('Two.')] });
  await done(fx);
  assert.deepEqual(stored(fx, 'diary').blocks, [part('Two.')]);
  await fx.click(tryAgain(fx));
  await wait(40);
  await done(fx);
  assert.deepEqual(stored(fx, 'diary').blocks, [part('Two.'), part('One, mine.')]);
});

test('content that is not in named parts can not be edited, so it stays as it is', async (t) => {
  const fx = await start(t);
  for (const raw of ['["a","b"]', '"plain words"']) {
    fx.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(raw, 'diary');
    await fx.ws.load();
    await fx.select('diary');
    assert.ok(!fx.byKey('item-edit'), raw);
  }
});

test('while the app changes between private and research, the notes still on the screen are not edited', async (t) => {
  const fx = await start(t);
  await fx.select('diary');
  fx.zone = 'private';
  await fx.press('item-edit');
  assert.ok(!box(fx));
});

test('pressing a button in the box does not close the box first', async (t) => {
  const fx = await start(t);
  await edit(fx);
  let isKept = false;
  const ev = { target: fx.byKey('edit-done'), preventDefault: () => (isKept = true), stopPropagation() {} };
  box(fx).closest('.tk-edit').dispatch('mousedown', ev);
  assert.ok(isKept);
});

test('leaving one box slowly does not take the cursor out of the next one', async (t) => {
  const fx = await start(t);
  fx.repo.createNode({
    id: 'two',
    role: 'element',
    kind: 'note',
    title: 'two',
    topic: 'garden',
    content_json: CONTENT,
  });
  fx.repo.createPlacement({ id: 'g2', parent_id: 'garden', child_id: 'two', order_idx: 9 });
  await fx.ws.load();
  await edit(fx);
  type(fx, 'Mine.');
  fx.before = (method) => method === 'PATCH' && wait(150);
  box(fx).closest('.tk-note-screen').dispatch('keydown', { key: 'Escape' });
  await edit(fx, 'two');
  const next = fx.doc.activeElement;
  await wait(300);
  assert.ok(box(fx) === next, 'the closed box is gone');
  assert.equal(stored(fx, 'diary').note, 'Mine.');
  assert.ok(next.isConnected && fx.doc.activeElement === next);
});

test('a choice between two versions that can not be saved says so', async (t) => {
  const fx = await start(t);
  await edit(fx);
  elsewhere(fx, { ...CONTENT, note: 'Theirs.' });
  type(fx, 'Mine.');
  await wait(950);
  fx.before = down;
  await fx.press('edit-mine');
  await wait();
  assert.ok(line(fx).children.some((el) => /^Not saved/.test(el.textContent)) && fx.byKey('edit-again'));
});

test('opening the same words again waits for the last save, and starts from it', async (t) => {
  const fx = await start(t);
  await edit(fx);
  type(fx, 'Mine.');
  fx.before = (method) => method === 'PATCH' && wait(100);
  box(fx).closest('.tk-note-screen').dispatch('keydown', { key: 'Escape' });
  await fx.press('item-edit');
  await wait(200);
  assert.ok(!box(fx).readOnly);
  assert.equal(box(fx).value, 'Mine.');
  type(fx, 'Mine, and more.');
  await done(fx);
  await wait(150);
  assert.equal(stored(fx, 'diary').note, 'Mine, and more.');
  assert.deepEqual(notSaved(fx), []);
});

test('an item of any kind is edited where its words are drawn', async (t) => {
  const fx = await start(t);
  const node = { id: 'idea', role: 'element', kind: 'items', title: 'idea', topic: 'garden' };
  fx.repo.createNode({ ...node, content_json: { text: 'A pond.', blocks: [] } });
  fx.repo.createPlacement({ id: 'g3', parent_id: 'garden', child_id: 'idea', order_idx: 9 });
  await fx.ws.load();
  const drawn = () => itemOf(fx, 'idea').querySelectorAll('[data-words]');
  assert.equal(drawn().length, 1);
  await edit(fx, 'idea');
  assert.equal(box(fx).value, 'A pond.');
  assert.equal(drawn().length, 0, 'the box is in the place of the words');
});

test('a block with a lock on it is not opened by Edit', async (t) => {
  const fx = await start(t);
  const locked = { ...part('Secret.'), privacy_tier: 'tier1_private' };
  const content = JSON.stringify({ blocks: [locked] });
  fx.db.db.prepare('UPDATE nodes SET content_json = ? WHERE id = ?').run(content, 'diary');
  await fx.ws.load();
  assert.equal(itemOf(fx, 'diary').querySelectorAll('[data-words]').length, 0);
  await edit(fx);
  assert.equal(box(fx).value, '');
});

test('words that are dragged inside the box stay words', async (t) => {
  const fx = await start(t);
  await edit(fx);
  let isTaken = false;
  const dataTransfer = { files: [], types: ['text/plain'], getData: (type) => (type === 'text/plain' ? 'Week' : '') };
  const ev = { target: box(fx), dataTransfer, preventDefault: () => (isTaken = true) };
  const [page] = fx.all().filter((el) => el.classList.contains('tk-note-scroll'));
  for (const el of [itemOf(fx, 'diary').parentElement.closest('[data-node-id]'), page])
    for (const name of ['dragover', 'drop']) el.dispatch(name, ev);
  assert.ok(!isTaken);
  Object.assign(dataTransfer, { types: ['Files'], files: [{ name: 'rose.png', type: 'image/png', size: 9 }] });
  page.dispatch('drop', ev);
  assert.ok(isTaken, 'the browser would open a file, and leave the app');
  await wait(60);
});

test('words that were added are not added twice when the answer got lost', async (t) => {
  const picture = { type: 'image', src: 'https://x.example/a.png', alt: 'a' };
  const fx = await start(t);
  elsewhere(fx, { blocks: [picture] });
  await fx.ws.load();
  await edit(fx);
  type(fx, 'Mine.');
  fx.afterChange = down;
  await done(fx);
  assert.deepEqual(stored(fx, 'diary').blocks, [picture, part('Mine.')]);
});

test('trying again asks first when the words were removed somewhere else', async (t) => {
  const fx = await start(t);
  await edit(fx);
  type(fx, 'Mine.');
  fx.before = down;
  await fx.press('edit-done').catch(() => {});
  await wait(40);
  fx.before = null;
  elsewhere(fx, { ...CONTENT, note: '' });
  await fx.click(tryAgain(fx));
  await wait(40);
  assert.equal(stored(fx, 'diary').note, '');
  assert.ok(fx.byKey('edit-mine'));
});

/** A press on the words of an item, as the page hears of it on the way in. */
const pressWords = (fx, id = 'diary') => {
  const words = itemOf(fx, id).querySelector('[data-words]');
  words.closest('.tk-tree-host').dispatch('click', { target: words });
};
const plain = { ctrlKey: false };

test('letters typed right after a press on the words go in the words, and are no shortcuts', async (t) => {
  const fx = await start(t);
  await fx.select('diary');
  let heard = 0;
  fx.doc.addEventListener('keydown', () => (heard += 1));
  pressWords(fx);
  await fx.pressKey('c', plain);
  assert.equal(box(fx).value, 'Week one.c', 'the first letter opens the box at once');
  assert.equal(heard, 0, 'no shortcut hears of it');
  await done(fx);
  assert.equal(stored(fx, 'diary').note, 'Week one.c');
});

test('a second press lets go of the keys again, and so does a shortcut', async (t) => {
  const fx = await start(t);
  await fx.select('diary');
  let heard = 0;
  fx.doc.addEventListener('keydown', () => (heard += 1));
  pressWords(fx);
  await fx.pressKey('k', { ctrlKey: true });
  fx.byKey('title').closest('.tk-note-screen').querySelector('.tk-tree-host').dispatch('dblclick', {});
  await fx.pressKey('c', plain);
  assert.equal(heard, 2);
  await wait(300);
  assert.ok(!box(fx));
});

test('a press in the box that was just left opens it again after a slow save, with what was typed meanwhile', async (t) => {
  const fx = await start(t);
  await edit(fx);
  type(fx, 'Mine.');
  fx.before = (method) => method === 'PATCH' && wait(100);
  const old = box(fx);
  old.closest('.tk-note-screen').dispatch('keydown', { key: 'Escape' });
  old.closest('.tk-tree-host').dispatch('click', { target: old });
  await fx.pressKey('?', plain);
  for (const name of ['click', 'dblclick']) old.closest('.tk-tree-host').dispatch(name, { target: old });
  for (const key of ['Backspace', '!', 'Enter', 'a']) await fx.pressKey(key, plain);
  await wait(200);
  assert.ok(!box(fx).readOnly);
  assert.equal(box(fx).value, 'Mine.!\na');
  await done(fx);
  await wait(250);
  assert.equal(stored(fx, 'diary').note, 'Mine.!\na');
});

test('Undo right after leaving the words waits for their save, and takes back those words', async (t) => {
  const fx = await start(t);
  fx.byKey('title').textContent = 'Plot';
  fx.byKey('title').onblur();
  await wait();
  await edit(fx);
  type(fx, 'Mine.');
  fx.before = (method) => method === 'PATCH' && wait(100);
  void fx.press('edit-done');
  fx.doc.activeElement = null;
  await fx.pressKey('z');
  await wait(300);
  assert.equal(stored(fx, 'diary').note, 'Week one.');
  assert.equal(fx.repo.getNode('garden').title, 'Plot', 'the change before it stays');
});

test('Undo takes nothing back while the last words could not be saved', async (t) => {
  const fx = await start(t);
  fx.byKey('title').textContent = 'Plot';
  fx.byKey('title').onblur();
  await wait();
  await edit(fx);
  type(fx, 'Mine.');
  fx.before = async (method) => method === 'PATCH' && (await wait(50), down());
  void fx.press('edit-done');
  fx.doc.activeElement = null;
  await fx.pressKey('z');
  await wait(150);
  assert.equal(fx.repo.getNode('garden').title, 'Plot');
  assert.equal(notSaved(fx).length, 1);
});
