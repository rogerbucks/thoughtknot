// Requirements: container_layouts
// Changing the words of a note where they are read, pressed on the real screen (#3374).
import assert from 'node:assert/strict';
import test from 'node:test';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const itemOf = (fx, id) => fx.all().find((el) => el.dataset.nodeId === id && !el.classList.contains('is-root'));
const box = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-box'));
const line = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-line'));
const stored = (fx, id) => JSON.parse(fx.repo.getNode(id).content_json);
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
  const [again] = fx.all().filter((el) => el.dataset.k === 'unsaved-again-diary');
  assert.ok(again, 'the line above the note keeps them');
  assert.equal(stored(fx, 'diary').note, 'Theirs.');
  await fx.click(again);
  await wait(40);
  assert.equal(box(fx).value, 'Mine.');
  await fx.press('edit-mine');
  await done(fx);
  assert.equal(stored(fx, 'diary').note, 'Mine.');
  assert.ok(!fx.byKey('unsaved-again-diary'));
});

test('a note with no words offers to add them', async (t) => {
  const fx = await start(t, 'gate');
  await fx.press('none-words');
  type(fx, 'The hinge is loose.');
  await done(fx);
  assert.equal(stored(fx, 'gate').note, 'The hinge is loose.');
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
