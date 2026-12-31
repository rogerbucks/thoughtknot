// Requirements: container_layouts
// Typing on the note screen is never lost: not without a connection, not when the app closes, and not when a save is
// refused (#3497). Each test uses the real vault and the real screen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createField } from '../src/core-repo-fields.mjs';
import { exportCanonicalBundle } from '../src/exit-hatch.mjs';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const wait = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const down = () => {
  throw new TypeError('Failed to fetch');
};
/** An answer, and it is no. */
const refuse = (method) => {
  if (method !== 'GET') throw Object.assign(new Error('The disk is full.'), { status: 507 });
};
const sign = (fx) => fx.byKey('save-sign').getAttribute('aria-label');
const box = (fx) => fx.all().find((el) => el.classList.contains('tk-edit-box'));
const note = (fx) => JSON.parse(fx.repo.getNode('diary').content_json).note;
const shown = (fx) =>
  fx
    .all()
    .map((el) => el._text)
    .join(' ');
const type = (fx, words) => {
  box(fx).value = words;
  box(fx).oninput();
};
/** Waits until something is so, for at most three seconds. */
async function until(is, what) {
  for (let i = 0; i < 150; i += 1) {
    if (is()) return;
    await wait();
  }
  assert.fail(`never: ${what}`);
}

async function start(t, at = 'garden') {
  const fx = await open(t, at);
  fx.repo.updateNode('diary', 1, { content_json: { note: 'Week one.' } });
  await fx.ws.load();
  return fx;
}
async function edit(fx, words) {
  await fx.select('diary');
  await fx.press('item-edit');
  type(fx, words);
}
/** The app closes: nothing that this screen still wants to do reaches the vault. */
async function close(fx) {
  fx.before = down;
  // The browser does this for a window that is gone.
  fx.ws.inner().kept.forget('research');
  await wait(50);
}

test('the connection drops while typing: it says so, and saves by itself when there is one again', async (t) => {
  const fx = await start(t);
  assert.equal(sign(fx), 'Saved');
  await edit(fx, 'Week two.');
  fx.before = down;
  await until(() => sign(fx) === 'Offline', 'it says offline');
  assert.match(shown(fx), /Not saved yet\. ThoughtKnot is not answering\. What you type is kept on this device/);
  type(fx, 'Week two. Rain.');
  assert.equal(note(fx), 'Week one.');
  fx.before = null;
  await until(() => note(fx) === 'Week two. Rain.' && sign(fx) === 'Saved', 'it is saved without a press');
  assert.equal(box(fx).value, 'Week two. Rain.', 'and the user can go on typing');
  await until(() => fx.storage.kept.size === 0, 'nothing is kept that is saved');
});

test('the box is closed without a connection: the words stay, and are saved when there is one again', async (t) => {
  const fx = await start(t);
  await edit(fx, 'Week two.');
  fx.before = down;
  await fx.press('edit-done');
  await until(() => /Not saved: "Week two\."/.test(shown(fx)), 'the words are on the screen');
  fx.before = null;
  await until(() => note(fx) === 'Week two.', 'they are saved');
  await until(() => !/Not saved/.test(shown(fx)) && sign(fx) === 'Saved', 'and nothing says otherwise');
});

test('the app closes before a save: the words are saved when it opens again', async (t) => {
  const fx = await start(t);
  await edit(fx, 'Week two, half a sen');
  await until(() => fx.storage.kept.size === 1, 'they are kept');
  await close(fx);
  assert.equal(note(fx), 'Week one.');
  assert.ok(!/half a sen|Week/.test([...fx.storage.kept].flat().join()), 'nothing readable is left on the disk');
  const again = await open(t, 'garden', { from: fx });
  await until(() => note(again) === 'Week two, half a sen', 'they are saved');
  await until(() => again.storage.kept.size === 0 && sign(again) === 'Saved', 'and let go');
  assert.match(again.said(), /What you typed earlier is saved now/);
});

test('another window that is still typing keeps its own words', async (t) => {
  const fx = await start(t);
  await edit(fx, 'Week two, half a sen');
  await until(() => fx.storage.kept.size === 1, 'they are kept');
  const beside = await open(t, 'garden', { from: fx });
  await wait(100);
  assert.deepEqual([note(beside), beside.storage.kept.size], ['Week one.', 1]);
  type(fx, 'Week two, a sentence.');
  await until(() => note(fx) === 'Week two, a sentence.' && sign(fx) === 'Saved', 'it is saved by its own window');
});

test('a save is refused: the words stay, the reason shows, and they are there when the app opens again', async (t) => {
  const fx = await start(t);
  await edit(fx, 'Week two.');
  fx.before = refuse;
  await until(() => sign(fx) === 'Not saved', 'it says so');
  assert.match(shown(fx), /The disk is full/);
  await fx.press('edit-done');
  await until(() => /Not saved: "Week two\."/.test(shown(fx)), 'the words are on the screen');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => note(again) === 'Week two.', 'they are saved');
});

test('the same words changed elsewhere meanwhile: both are kept, and the user chooses', async (t) => {
  for (const [button, kept] of [
    ['edit-mine', 'Mine.'],
    ['edit-theirs', 'Theirs.'],
  ]) {
    const fx = await start(t);
    await edit(fx, 'Mine.');
    await until(() => fx.storage.kept.size === 1, 'they are kept');
    await close(fx);
    fx.repo.updateNode('diary', fx.repo.getNode('diary').rev, { content_json: { note: 'Theirs.' } });
    const again = await open(t, 'garden', { from: fx });
    await until(() => sign(again) === 'Not saved', 'it says so');
    assert.match(shown(again), /Not saved: "Mine\."/);
    assert.match(shown(again), /also changed somewhere else/);
    assert.equal(note(again), 'Theirs.', 'nothing is written over');
    await again.click(again.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')));
    await until(() => again.byKey(button), 'both are shown');
    await again.press(button);
    await until(() => note(again) === kept && sign(again) === 'Saved', `${button} is what is there`);
    await again.press('edit-done');
    await until(() => again.storage.kept.size === 0, 'and nothing is kept');
  }
});

test('words that are discarded do not come back', async (t) => {
  const fx = await start(t);
  await edit(fx, 'Week two.');
  fx.before = refuse;
  await fx.press('edit-done');
  await until(() => /Not saved: "/.test(shown(fx)), 'the words are on the screen');
  await fx.click(fx.all().find((el) => el.dataset.k?.startsWith('unsaved-drop-')));
  assert.equal(sign(fx), 'Saved');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await wait(100);
  assert.deepEqual([note(again), again.storage.kept.size], ['Week one.', 0]);
});

test('a title that was being typed is saved the next time, unless it was changed elsewhere', async (t) => {
  for (const isChanged of [false, true]) {
    const fx = await start(t);
    const title = fx.byKey('title');
    title.textContent = 'Allotm';
    title.oninput();
    await until(() => fx.storage.kept.size === 1, 'it is kept');
    await close(fx);
    if (isChanged) fx.repo.updateNode('garden', fx.repo.getNode('garden').rev, { title: 'Orchard' });
    const again = await open(t, 'garden', { from: fx });
    if (!isChanged) {
      await until(() => again.repo.getNode('garden').title === 'Allotm', 'it is saved');
      await until(() => again.storage.kept.size === 0, 'and let go');
      continue;
    }
    await until(() => /changed to "Orchard" meanwhile/.test(shown(again)), 'it says what happened');
    assert.equal(again.repo.getNode('garden').title, 'Orchard');
    await again.click(again.all().find((el) => el.dataset.k?.startsWith('unsaved-again-')));
    await until(() => again.repo.getNode('garden').title === 'Allotm', 'the user chose this one');
  }
});

test('a title that could not be saved still waits after its box is pressed and left', async (t) => {
  const fx = await start(t);
  const type_ = (words) => {
    const title = fx.byKey('title');
    title.textContent = words;
    title.oninput();
    title.onblur();
  };
  fx.before = refuse;
  type_('Allotment');
  await until(() => sign(fx) === 'Not saved', 'it is refused');
  const title = fx.byKey('title');
  title.onfocus();
  title.onblur();
  await wait();
  assert.equal(sign(fx), 'Not saved');
  title.textContent = 'Something el';
  title.oninput();
  title.textContent = title.textContent && fx.repo.getNode('garden').title;
  title.onblur();
  await wait(50);
  assert.equal(sign(fx), 'Not saved');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => again.repo.getNode('garden').title === 'Allotment', 'and is saved when the app opens again');
});

test('what was typed for a field is saved the next time, and after a lost connection', async (t) => {
  const fx = await start(t);
  const cost = createField(fx.db, { name: 'Plot', kind: 'text' }, { actorKind: 'human', actorId: 'human' });
  const { rev } = fx.repo.getNode('garden');
  const changes = [{ node_id: 'garden', expected_rev: rev, set: { [cost.id]: 'A1' } }];
  await fx.api('/api/core/research/fields/values', { method: 'POST', body: { changes } });
  await fx.ws.load();
  const value = () => JSON.parse(fx.repo.getNode('garden').properties_json)[cost.key];
  const put = (screen, text) => {
    const el = screen.byKey(`value-${cost.id}`);
    el.value = text;
    el.oninput();
    return el;
  };
  assert.equal(value(), 'A1');
  fx.before = down;
  put(fx, 'B2').onblur();
  await until(() => sign(fx) === 'Offline', 'it says offline');
  fx.before = null;
  await until(() => value() === 'B2' && sign(fx) === 'Saved', 'it is saved');
  await until(() => fx.storage.kept.size === 0, 'and let go');
  put(fx, 'C3');
  await until(() => fx.storage.kept.size === 1, 'it is kept');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => value() === 'C3', 'it is saved the next time');
  await until(() => again.storage.kept.size === 0, 'and let go');
});

test('another window leaves alone a field, a title and a comment that wait in the first one', async (t) => {
  const fx = await start(t);
  const ctx = fx.ws.inner();
  const [diary, plan] = ['diary', 'garden'].map((id) => `/api/core/research/${id}`);
  ctx.local.fieldDrafts.set(`${diary}/cost`, { text: '4' });
  ctx.local.drafts.set(`${plan}/new`, 'Ask Ann');
  ctx.titleIsNotSaved('diary', fx.repo.getNode('diary').title, 'Log', 'Failed to fetch', 'research');
  await until(() => fx.storage.kept.size === 3, 'they are kept');
  const beside = await open(t, 'garden', { from: fx });
  await wait(100);
  const { fieldDrafts, drafts, unsaved } = beside.ws.inner().local;
  assert.deepEqual([fieldDrafts.size, drafts.size, unsaved.size], [0, 0, 0]);
  assert.notEqual(beside.repo.getNode('diary').title, 'Log');
  // (Locks are of the whole browser, so each test here has a field of its own.) The first one closes, and the next look finds them.
  ctx.kept.forget('research');
  await wait();
  await beside.ws.load();
  await until(() => drafts.size === 1 && beside.repo.getNode('diary').title === 'Log', 'they are taken over');
});

test('what can never be saved by itself says why when the app opens again, and is not tried for ever', async (t) => {
  const fx = await start(t);
  const ctx = fx.ws.inner();
  const { id } = createField(fx.db, { name: 'Size', kind: 'number' }, { actorKind: 'human', actorId: 'human' });
  ctx.local.fieldDrafts.set(`/api/core/research/diary/${id}`, { text: 'four', why: 'That is not a number.' });
  await until(() => fx.storage.kept.size === 1, 'it is kept');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });

  await until(() => sign(again) === 'Not saved', 'the sign says so');
  assert.equal(again.ws.inner().saving.why(), 'That is not a number.');

  const gone = await start(t);
  gone.ws.inner().titleIsNotSaved('not-there', 'Old', 'New', 'Failed to fetch', 'research');
  await until(() => gone.storage.kept.size === 1, 'it is kept');
  await close(gone);
  const later = await open(t, 'garden', { from: gone });
  await until(() => sign(later) === 'Not saved', 'a title of a note that is gone too');
  const [one] = later.ws.inner().local.unsaved.values();
  assert.match(one.why, /no longer here|gone/i);
  one.drop();
  assert.equal(sign(later), 'Saved');
});

test('a save that fails after another vault was opened keeps the words in the vault they belong to', async (t) => {
  const fx = await start(t);
  const ctx = fx.ws.inner();
  const kept = [];
  ctx.keep = async (zone, id) => kept.push([zone, id]);
  ctx.unkeep = (zone, id) => kept.push(['drop', zone, id]);
  ctx.getZone = () => 'research';
  ctx.titleIsNotSaved('n', 'Old', 'New', 'Failed to fetch', 'private');
  ctx.local.fieldDrafts.set('/api/core/private/n/f', { text: '4' });
  ctx.local.fieldDrafts.delete('/api/core/private/n/f');
  ctx.local.drafts.set('/api/core/private/new-n', 'Hello');
  assert.deepEqual(kept, [
    ['private', 'title/n'],
    ['private', 'field//api/core/private/n/f'],
    ['drop', 'private', 'field//api/core/private/n/f'],
    ['private', 'comment//api/core/private/new-n'],
  ]);
});

test('a comment that was not sent is still in its box the next time, and is not sent by itself', async (t) => {
  const fx = await start(t);
  const local = (screen) => screen.ws.inner().local;
  fx.ws.inner().openComments('garden');
  const say = fx.byKey('say-new-garden');
  say.value = 'Ask about the gate';
  say.dispatch('input', { target: say });
  await until(() => fx.storage.kept.size === 1, 'it is kept');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => local(again).drafts.size === 1, 'it is back');
  again.ws.inner().openComments('garden');
  assert.equal(again.byKey('say-new-garden').value, 'Ask about the gate');
  assert.equal(local(again).comments.length, 0);

  // While it is being sent it is still kept, in case the app closes before there is an answer.
  let answer;
  again.before = (method) => (method === 'POST' ? new Promise((resolve) => (answer = resolve)) : null);
  again.byKey('send-new-garden').onclick();
  await until(() => answer, 'it is being sent');
  assert.equal(again.storage.kept.size, 1);
  answer();
  await until(() => again.storage.kept.size === 0, 'it arrived');
  assert.equal(local(again).comments.length, 1);
});

test("an assistant can't get the key, and an assistant's window keeps nothing and says so", async (t) => {
  const fx = await start(t);
  await assert.rejects(fx.assistant('/api/core/research/typing-key'));
  const { key } = await fx.api('/api/core/research/typing-key');
  assert.equal(Buffer.from(key, 'base64').length, 32);
  assert.equal((await fx.api('/api/core/research/typing-key')).key, key, 'it is always the same one');
  const beside = await open(t, 'garden', { assistant: true });
  const title = beside.byKey('title');
  title.textContent = 'Allotm';
  title.oninput();
  await wait(50);
  assert.equal(beside.storage.kept.size, 0);
  beside.before = down;
  title.onblur();
  await until(() => sign(beside) === 'Offline', 'it says offline');
  assert.match(beside.byKey('save-sign').title, /Keep this window open/);
  beside.before = null;
  await until(() => beside.repo.getNode('garden').title === 'Allotm', 'it is saved');
});

test('the key stays in the vault: an export leaves it out', async (t) => {
  const fx = await start(t);
  const { key } = await fx.api('/api/core/research/typing-key');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-keep-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  exportCanonicalBundle(fx.db, dir);
  const text = fs.readFileSync(path.join(dir, 'tables', 'vault_meta.jsonl'), 'utf8');
  assert.ok(text.length > 0 && !text.includes(key) && !text.includes('typing_key'));
});

test('the title of an item that is half typed is there after the page starts again', async (t) => {
  const fx = await start(t);
  const card = fx.all().find((el) => el.dataset.nodeId === 'diary' && el.classList.contains('tk-element'));
  const title = card.querySelectorAll('div').find((el) => el.classList.contains('tk-element-title'));
  title.textContent = 'Tulips red';
  title.oninput();
  await wait(50);
  assert.equal(fx.repo.getNode('diary').title, 'diary', 'it is still being typed');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  await until(() => again.repo.getNode('diary').title === 'Tulips red', 'the title is saved');
});

test('a half-written reason is back the next time, and its words can be copied when the note is gone', async (t) => {
  const fx = await start(t);
  const key = '/api/core/research/diary/new';
  fx.ws.inner().local.reasonDrafts.set(key, { noteId: 'diary', id: null, newId: 'own-1', boxes: { why: 'It rains' } });
  await until(() => fx.storage.kept.size === 1, 'it is kept');
  await close(fx);
  const again = await open(t, 'garden', { from: fx });
  const { local, screen } = again.ws.inner();
  await until(() => local.reasonDrafts.size === 1, 'it is back');
  assert.equal(sign(again), 'Not saved yet');
  again.byKey('save-sign').onclick();
  assert.equal(again.byKey('reason-why').value, 'It rains');
  screen.panels.close();
  const { nodes } = local;
  local.nodes = nodes.filter((n) => n.id !== 'diary');
  again.byKey('save-sign').onclick();
  assert.match(again.words(again.hostEl), /It rains.*That note is no longer here/s);
  const other = '/api/core/research/garden/new';
  local.reasonDrafts.set(other, { noteId: 'garden', id: null, newId: 'own-2', boxes: { why: 'It is hot' } });
  again.byKey('save-sign').onclick();
  assert.equal(again.byKey('reason-why').value, 'It is hot', 'the lost one does not stand in its way');
  again.byKey('reason-let-go').onclick();
  screen.panels.close();
  await local.unsaved.get(key).again();
  assert.equal(again.byKey('reason-why').value, 'It rains', 'the note is back, so it can be saved there');
  assert.equal(local.unsaved.size, 0);
  again.byKey('reason-let-go').onclick();
  await until(() => again.storage.kept.size === 0, 'it is let go');
  assert.equal(sign(again), 'Saved');
});
