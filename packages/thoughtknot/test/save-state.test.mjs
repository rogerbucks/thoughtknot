// Requirements: container_layouts
// What the screen says about saving, and what is kept of typing that is not saved yet (#3497).
import assert from 'node:assert/strict';
import test from 'node:test';
import { createKeptTyping } from '../web/kept-typing.js';
import { createOwnTyping } from '../web/own-typing.js';
import { createSaveSign, explain } from '../web/save-sign.js';
import { createSaveState, isOffline } from '../web/save-state.js';
import { makeFakeDoc } from './fake-dom.mjs';
import { makeStorage } from './note-screen-fixture.mjs';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const noAnswer = () => Promise.reject(new TypeError('Failed to fetch'));

/** A clock that only moves when it is told to. */
function makeClock() {
  let at = 0;
  let waiting = [];
  return {
    later: (fn, ms) => {
      const one = { fn, at: at + ms };
      waiting.push(one);
      return one;
    },
    cancel: (one) => (waiting = waiting.filter((it) => it !== one)),
    async pass(ms) {
      at += ms;
      const due = waiting.filter((one) => one.at <= at);
      waiting = waiting.filter((one) => one.at > at);
      for (const one of due) one.fn();
      await settle();
    },
  };
}

const newKey = () => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString('base64');

test('only a request with no answer counts as offline', () => {
  assert.ok(isOffline(new TypeError('Failed to fetch')) && isOffline(new TypeError('Load failed')));
  assert.ok(isOffline(new TypeError('NetworkError when attempting to fetch resource.')));
  assert.ok(!isOffline(Object.assign(new Error('Failed to fetch the page you asked for'), { status: 400 })));
  assert.ok(!isOffline(new Error('This note was changed')) && !isOffline(null));
});

test('a quick save does not make the sign flicker, and a slow one shows', async () => {
  const clock = makeClock();
  const saving = createSaveState(clock);
  const said = [];
  saving.watch((state) => said.push(state));
  saving.typed('a');
  await clock.pass(100);
  saving.saved('a');
  await clock.pass(1000);
  assert.deepEqual(said, []);
  saving.typed('a');
  await clock.pass(400);
  saving.typed('b');
  saving.saved('b');
  assert.deepEqual([said, saving.state()], [['saving'], 'saving'], 'one of the two is still on its way');
  saving.saved('a');
  assert.deepEqual(said, ['saving', 'saved']);
});

test('without an answer it says offline, asks less and less often, and goes on when there is one', async () => {
  const clock = makeClock();
  let isUp = false;
  let asked = 0;
  const saving = createSaveState({ ...clock, ping: () => ((asked += 1), isUp ? Promise.resolve() : noAnswer()) });
  let caughtUp = 0;
  saving.onBack(() => (caughtUp += 1));
  await assert.rejects(saving.listen(noAnswer)('/x'));
  assert.equal(saving.state(), 'offline');
  for (let i = 0; i < 40; i += 1) await clock.pass(1500);
  assert.ok(asked > 3 && asked < 12, `asked ${asked} times in a minute`);
  isUp = true;
  await clock.pass(30_000);
  assert.deepEqual([saving.state(), caughtUp], ['saved', 1]);
  const before = asked;
  await clock.pass(60_000);
  assert.equal(asked, before, 'and it stops asking');
});

test('a refusal is an answer, so the app is not offline, and the words say why', async () => {
  const saving = createSaveState();
  await assert.rejects(saving.listen(() => Promise.reject(Object.assign(new Error('No.'), { status: 409 })))('/x'));
  assert.equal(saving.state(), 'saved');
  saving.refused('a', 'It was changed somewhere else.');
  assert.equal(saving.state(), 'failed');
  assert.match(explain(saving), /not saved.*changed somewhere else/i);
  saving.typed('a');
  saving.saved('a');
  assert.equal(saving.state(), 'saved');
});

test('the sign has a word and a shape for each state, and only trouble is spoken', async () => {
  const saving = createSaveState();
  const told = [];
  const el = createSaveSign({ doc: makeFakeDoc(), saving, tell: (words) => told.push(words) });
  const [button, spoken] = el.children;
  const look = () => [button.children[1].textContent, button.getAttribute('aria-label'), spoken.textContent];
  const shapes = new Set();
  const shape = () => shapes.add(button.children[0].children.map((path) => path.getAttribute('d')).join());
  assert.deepEqual(look(), ['Saved', 'Saved', '']);
  shape();
  saving.typed('a', { isSlow: true });
  assert.deepEqual(look(), ['Saving', 'Saving', ''], 'every pause in the typing would be read out otherwise');
  shape();
  saving.refused('a', 'Too long.');
  assert.deepEqual(look().slice(0, 2), ['Not saved', 'Not saved']);
  assert.match(spoken.textContent, /Too long/);
  shape();
  await assert.rejects(saving.listen(noAnswer)('/x'));
  assert.equal(look()[0], 'Offline');
  assert.match(spoken.textContent, /Keep this window open/, 'nothing says it is kept when it is not');
  shape();
  assert.equal(shapes.size, 4);
  saving.setKept(true);
  button.onclick();
  assert.match(told[0], /kept on this device/);
});

test('typing is kept locked, and read again only with the key of its own vault', async () => {
  const storage = makeStorage();
  const keys = { research: newKey(), private: newKey() };
  const open = (readKey) => createKeptTyping({ storage, readKey, locks: null });
  const kept = open((zone) => keys[zone]);
  assert.ok(await kept.put('private', 'words/1', { words: 'Zanzibar' }));
  await kept.put('research', 'words/2', { words: 'Tulips' });
  const onDisk = [...storage.kept].flat().join();
  assert.ok(
    !/Zanzibar|Tulips/.test(onDisk) && !onDisk.includes(Buffer.from('Zanzibar').toString('base64').slice(0, 8)),
  );
  assert.deepEqual(await open((zone) => keys[zone]).all('private'), [{ id: 'words/1', data: { words: 'Zanzibar' } }]);
  const locked = open((zone) => (zone === 'private' ? Promise.reject(new Error('locked')) : keys[zone]));
  assert.deepEqual(await locked.all('private'), []);
  assert.equal(await locked.put('private', 'words/3', {}), false, 'and it says that it is not kept');
  assert.equal(storage.kept.size, 2, 'what can not be read is left alone');
  assert.deepEqual(await open(() => newKey()).all('research'), [], 'another vault at the same address');
  assert.equal(storage.kept.size, 2);
  const later = createKeptTyping({ storage, readKey: newKey, locks: null, now: () => Date.now() + 31 * 86_400_000 });
  await later.all('research');
  assert.equal(storage.kept.size, 1, 'until it is a month old');
});

test('a removal comes after the write that was still going on', async () => {
  const storage = makeStorage();
  const key = newKey();
  const kept = createKeptTyping({ storage, readKey: () => key, locks: null });
  void kept.put('research', 'a', { words: 'one' });
  void kept.put('research', 'a', { words: 'two' });
  await kept.drop('research', 'a');
  assert.equal(storage.kept.size, 0);
});

test('what waits in one workspace is never written over by another', async (t) => {
  const storage = makeStorage();
  const [mine, other] = [newKey(), newKey()];
  const at = (code, key) => {
    globalThis.__TK_SPACE__ = code ? { key: (name) => `${name}@${code}` } : undefined;
    return createKeptTyping({ storage, readKey: () => key, locks: null });
  };
  t.after(() => delete globalThis.__TK_SPACE__);
  // From before the address had a code in it.
  await at('', mine).put('research', 'new', { words: 'before' });
  const elsewhere = at('bbb', other);
  assert.deepEqual(await elsewhere.all('research'), []);
  await elsewhere.put('research', 'new', { words: 'theirs' });
  const here = at('aaa', mine);
  assert.deepEqual(await here.all('research'), [{ id: 'new', data: { words: 'before' } }]);
  assert.equal(storage.kept.size, 2, 'it moved, and there is no second one');
  await here.drop('research', 'new');
  assert.deepEqual(await at('bbb', other).all('research'), [{ id: 'new', data: { words: 'theirs' } }]);
});

test('a full or missing storage is not an error', async () => {
  const full = { ...makeStorage(), setItem: () => assert.fail('QuotaExceededError') };
  assert.equal(await createKeptTyping({ storage: full, readKey: newKey, locks: null }).put('research', 'a', {}), false);
  const none = createKeptTyping({ storage: null, readKey: newKey, locks: null });
  assert.deepEqual([await none.put('research', 'a', {}), await none.all('research')], [false, []]);
  assert.equal(await none.drop('research', 'a'), true);
});

test('words that turn out to be saved after a lock are not kept and offered again', async () => {
  const has = new Map();
  const own = createOwnTyping({
    ready: async () => true,
    hold: () => () => {},
    put: async (zone, id, data) => has.set(id, data),
    drop: async (zone, id) => has.delete(id),
    forget() {},
  });
  await own.put('private', 'note/a', 'words');
  own.forget('private');
  assert.equal(has.size, 1, 'until it is known, they stay');
  await own.drop('private', 'note/a');
  assert.equal(has.size, 0);
});
