// Requirements: container_layouts
// Going from one vault to the other, on the real screen with the real routes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { saveField } from '../web/note-fields-data.js';
import { capture } from '../web/note-files.js';
import { isPainting, togglePainter } from '../web/note-theme-painter.js';
import { openRealScreen as open } from './note-screen-fixture.mjs';

const TITLES = /\b(garden|jobs|gate|seeds|diary)\b/i;
const pause = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
/** The other vault is locked here, so nothing of it can be read. */
const goTo = async (fx, zone, given) => {
  await fx.ws.leaveVault(given);
  fx.zone = zone;
  fx.ws.enterVault();
};

const OPENED = {
  nothing: async () => {},
  history: async (fx) => {
    await fx.press('more');
    await fx.press('note-history');
  },
  'still to do': async (fx) => fx.ws.inner().openToDos(),
  comments: async (fx) => fx.ws.inner().openComments('diary'),
  'an item': async (fx) => fx.select('diary'),
  'the painter': async (fx) => togglePainter(fx.ws.inner(), { style: {} }),
  'a message': async (fx) => fx.ws.inner().setStatus('Added "diary".'),
};

for (const [what, prepare] of Object.entries(OPENED)) {
  test(`with ${what} open, the screen is empty as soon as the other vault is chosen`, async (t) => {
    const fx = await open(t);
    await prepare(fx);
    await pause();
    assert.match(fx.words(fx.hostEl), TITLES);
    await goTo(fx, 'private');
    assert.doesNotMatch(fx.words(fx.hostEl), TITLES);
    assert.equal(fx.ws.inner().screen.panels.current(), null);
    assert.equal(isPainting(fx.ws.inner()), false);
    assert.match(fx.words(fx.hostEl), /Opening your notes/);
    await fx.ws.load();
    assert.doesNotMatch(fx.words(fx.hostEl), TITLES);
    assert.ok(fx.byKey('open-again'), 'it says so, with a way to try again');
    await goTo(fx, 'research');
    await fx.ws.load();
    await pause();
    assert.match(fx.words(fx.hostEl), TITLES, 'and the notes are there on the way back');
  });
}

test('what the screen remembers goes too, except words that are not saved', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  Object.assign(local, { selectedNodeId: 'diary', aNewList: ['diary'], searchQuery: 'diary' });
  local.focusFilter = { tags: ['diary'] };
  local.unsaved.set('/api/core/research/diary', { id: 'diary', title: 'Half a word' });
  local.comments = [{ id: 'c1', body: 'Ask about the diary' }];
  await goTo(fx, 'private');
  assert.deepEqual([local.nodes, local.placements, local.selectedNodeId, local.searchQuery], [[], [], null, '']);
  assert.deepEqual(local.comments, []);
  assert.equal('aNewList' in local, false);
  assert.equal(local.focusFilter, null);
  assert.deepEqual(fx.ws.unsavedIn('/api/core/research/'), ['Half a word']);
  assert.deepEqual(fx.ws.unsavedIn('/api/core/private/'), []);
});

test('words that are being typed are saved in the vault they belong to', async (t) => {
  const fx = await open(t);
  const asked = [];
  fx.before = (method, at) => void (method === 'GET' || asked.push(at));
  await fx.ws.inner().editWords('diary');
  const { box } = fx.ws.inner().local.editing;
  box.value = 'Turn the soil.';
  box.oninput?.({});
  await goTo(fx, 'private');
  await pause(80);
  assert.ok(asked.length > 0);
  assert.ok(
    asked.every((at) => !at.includes('/private/') || at.includes('typing-key')),
    asked.join(),
  );
  assert.match(JSON.stringify(fx.repo.getNode('diary').content_json), /Turn the soil/);
  assert.doesNotMatch(fx.words(fx.hostEl), TITLES);
});

test('a value typed just before the change is saved in its own vault, and is not shown in the other', async (t) => {
  const fx = await open(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'Depth', kind: 'text' },
  });
  await fx.ws.load();
  const asked = [];
  fx.before = (method, at) => void (method === 'GET' || asked.push(at));
  const saved = saveField(fx.ws.inner(), 'diary', field, 'two spades');
  await goTo(fx, 'private');
  await saved;
  assert.match(JSON.stringify(fx.repo.getNode('diary').properties_json), /two spades/);
  assert.deepEqual(
    asked.filter((at) => at.includes('/private/') && !at.includes('typing-key')),
    [],
  );
  assert.doesNotMatch(fx.words(fx.hostEl), /two spades/);
});

test('without an answer the change goes on, and what waits is kept for its own vault', async (t) => {
  const fx = await open(t);
  const { field } = await fx.api('/api/core/research/fields', {
    method: 'POST',
    body: { name: 'Depth', kind: 'text' },
  });
  await fx.ws.load();
  const asked = [];
  let answer = null;
  fx.before = (method, at) => {
    if (method === 'GET') return null;
    asked.push(at);
    return at.includes('/research/') && !answer ? new Promise((_, fail) => (answer = fail)) : null;
  };
  const { inner } = fx.ws;
  const [title, value] = [inner().saveTitle('diary', 'Journal'), saveField(inner(), 'diary', field, 'two spades')];
  await goTo(fx, 'private', { maxMs: 60 });
  answer(new Error('Something went wrong.'));
  await Promise.all([title, value]);
  assert.deepEqual(
    asked.filter((at) => at.includes('/private/') && !at.includes('typing-key')),
    [],
  );
  assert.doesNotMatch(fx.words(fx.hostEl), /Journal|two spades/);
  assert.deepEqual(fx.ws.unsavedIn('/api/core/private/'), []);
  assert.deepEqual(fx.ws.unsavedIn('/api/core/research/').sort(), ['Journal', 'two spades']);
  await goTo(fx, 'research');
  await fx.ws.load();
  await pause(60);
  assert.equal(fx.repo.getNode('diary').title, 'Journal');
  assert.match(JSON.stringify(fx.repo.getNode('diary').properties_json), /two spades/);
});

test('a line about unsaved words does not stay, and Undo for the one vault does nothing in the other', async (t) => {
  const fx = await open(t);
  const { local } = fx.ws.inner();
  local.unsaved.set('/api/core/research/diary', { id: 'diary', title: 'Half a word', why: 'It was refused.' });
  await fx.ws.load();
  assert.match(fx.words(fx.hostEl), /Half a word/);
  await fx.ws.inner().saveTitle('jobs', 'Tasks');
  const asked = [];
  let answer;
  fx.before = (method, at) => {
    asked.push(`${method} ${at}`);
    return at.includes('/research/steps') ? new Promise((resolve) => (answer = resolve)) : null;
  };
  void fx.pressKey('z');
  await pause();
  await goTo(fx, 'private', { maxMs: 40 });
  assert.doesNotMatch(fx.words(fx.hostEl), /Half a word/);
  answer();
  await pause();
  assert.deepEqual(
    asked.filter((at) => at.startsWith('POST') && at.includes('/steps/')),
    [],
  );
  assert.equal(fx.repo.getNode('jobs').title, 'Tasks');
});

test('something added just before the change that fails is told without its name', async (t) => {
  const fx = await open(t);
  let answer = null;
  fx.before = (method, at) =>
    method !== 'GET' && at.includes('/nodes') ? new Promise((_, fail) => (answer = fail)) : null;
  const plan = [
    {
      nodePayload: { id: 'bulbs', role: 'element', kind: 'note', title: 'Tulip bulbs', topic: 'garden' },
      placementPayload: { parent_id: 'garden', order_idx: 9 },
    },
  ];
  const adding = capture(fx.ws.inner(), plan);
  await pause();
  await goTo(fx, 'private', { maxMs: 40 });
  answer(new Error('The disk is full.'));
  await adding;
  assert.doesNotMatch(fx.words(fx.hostEl), /Tulip bulbs/);
  assert.match(fx.ws.inner().ui.status?.textContent ?? fx.words(fx.hostEl), /added to your other notes was not saved/);
});
