// Requirements: container_layouts
// A new note on the whiteboard is never lost while it is not stored (#3337).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createNewCards } from '../web/new-cards.js';
import { createSaveState } from '../web/save-state.js';
import { makeFakeDoc } from './fake-dom.mjs';

const rest = () => new Promise((resolve) => setTimeout(resolve, 5));

function start() {
  const doc = makeFakeDoc();
  const fx = { zone: 'research', items: [], fails: null, stores: 0, asks: 0 };
  const view = { addEventListener: () => (fx.asks += 1), removeEventListener: () => (fx.asks -= 1) };
  const saving = createSaveState();
  fx.saving = saving;
  fx.cards = createNewCards({
    ...{ doc, view, zoneOf: () => fx.zone, saving: () => saving, tell: () => {}, draw: () => fx.draw() },
    find: (id) => fx.items.find((one) => one.id === id),
    store: async (rec) => {
      fx.stores += 1;
      await fx.slow?.();
      if (fx.fails) throw fx.fails;
      fx.items.push({ ...rec });
    },
    rename: async (now, name) => {
      if (fx.fails) throw fx.fails;
      now.name = name;
    },
  });
  const { names } = fx.cards;
  fx.titles = new Map();
  fx.draw = () =>
    names.during(() => {
      for (const { id } of fx.cards.addTo(fx.items)) {
        const title = doc.createElement('div');
        fx.titles.set(id, title);
        names.place(id, title);
      }
    });
  fx.box = (id) => fx.titles.get(id)?.children[0];
  fx.type = async (id, words) => {
    fx.draw();
    fx.box(id).dispatch('focus', {});
    fx.box(id).value = words;
    fx.box(id).dispatch('blur', {});
    await rest();
  };
  fx.shown = () => fx.cards.addTo(fx.items).map(({ name }) => name);
  return fx;
}
const refusal = () => Object.assign(new Error('Sign in first.'), { status: 403 });

test('a note that could not be stored stays with its words, the sign says so, and closing the page asks', async () => {
  const fx = start();
  fx.fails = refusal();
  void fx.cards.begin({ id: 'a', name: 'New note' });
  await fx.type('a', 'Late peas');
  assert.deepEqual([fx.shown(), fx.saving.state(), fx.asks], [['Late peas'], 'failed', 1]);
  assert.equal(fx.box('a').value, 'Late peas', 'they stand in the box, for the next try');
  fx.fails = null;
  await fx.cards.sendAgain();
  assert.deepEqual([fx.items[0].name, fx.saving.state(), fx.asks], ['Late peas', 'saved', 0]);
});

test('two that could not be stored are both kept, and each gets its box in turn', async () => {
  const fx = start();
  fx.fails = refusal();
  void fx.cards.begin({ id: 'a', name: 'New note' });
  await fx.type('a', 'First');
  void fx.cards.begin({ id: 'b', name: 'New note' });
  await fx.type('b', 'Second');
  assert.deepEqual(fx.shown(), ['First', 'Second']);
  fx.fails = null;
  await fx.cards.sendAgain();
  await rest();
  assert.deepEqual(fx.items.map(({ name }) => name).toSorted(), ['First', 'Second']);
  assert.equal(fx.cards.isBusy(), false);
});

test('a name that is typed while the note is on its way comes after it, and an emptied box lets a lost one go', async () => {
  const fx = start();
  const isStored = fx.cards.begin({ id: 'a', name: 'New note' });
  await fx.type('a', 'Quick');
  await isStored;
  assert.deepEqual([fx.items[0].name, fx.stores], ['Quick', 1]);

  fx.fails = refusal();
  void fx.cards.begin({ id: 'b', name: 'New note' });
  await fx.type('b', 'Not this');
  await fx.type('b', '');
  assert.deepEqual([fx.shown(), fx.saving.state(), fx.asks], [['Quick'], 'saved', 0]);
});

test('one that waits is not shown or sent in the other vault, and a locked vault forgets its own', async () => {
  const fx = start();
  fx.zone = 'private';
  fx.fails = refusal();
  void fx.cards.begin({ id: 'a', name: 'New note' });
  await fx.type('a', 'Secret');
  fx.zone = 'research';
  fx.fails = null;
  await fx.cards.sendAgain();
  assert.deepEqual([fx.shown(), fx.items], [[], []]);
  fx.cards.forget('private');
  fx.zone = 'private';
  assert.deepEqual([fx.shown(), fx.cards.isBusy()], [[], false]);
});

test('before the page starts again it gives the words, and then nothing asks any more', async () => {
  const fx = start();
  fx.fails = refusal();
  void fx.cards.begin({ id: 'a', name: 'New note' });
  await fx.type('a', 'Late peas');
  assert.deepEqual([fx.cards.wordsIn('research'), fx.cards.wordsIn('private'), fx.asks], [['Late peas'], [], 1]);
  fx.cards.forget();
  assert.deepEqual([fx.cards.wordsIn('research'), fx.shown(), fx.asks, fx.saving.state()], [[], [], 0, 'saved']);
});

test('a name that waited for its note when the other vault was chosen is saved when this one is opened again', async () => {
  const fx = start();
  let arrive;
  const isThere = new Promise((resolve) => (arrive = resolve));
  fx.slow = () => isThere;
  void fx.cards.begin({ id: 'a', name: 'New note' });
  await fx.type('a', 'Slow peas');
  fx.zone = 'private';
  arrive();
  await rest();
  fx.zone = 'research';
  await fx.cards.sendAgain();
  assert.deepEqual([fx.items[0].name, fx.cards.isBusy()], ['Slow peas', false]);
});
