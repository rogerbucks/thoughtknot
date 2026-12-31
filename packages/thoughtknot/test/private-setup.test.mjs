// Requirements: privacy_tiers
// Setting up private notes: the passphrase is typed twice, and the recovery key stays until the user has saved it (#3730).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createPrivateSetup, faultInNew } from '../web/private-setup.js';
import { makeFakeDoc } from './fake-dom.mjs';

const PASS = 'made-up words in a row';
const KEY = Array(8).fill('0123abcd').join('-');

const find = (el, isIt) => (isIt(el) ? el : (el.children ?? []).map((c) => find(c, isIt)).find(Boolean));
const words = (el) => [el.textContent, ...(el.children ?? []).map(words)].join(' ');

function start(answer, more = {}) {
  const doc = makeFakeDoc();
  const make = doc.createElement;
  const heard = new Map();
  doc.createElement = (tag) => {
    const el = make.call(doc, tag);
    Object.assign(el, { showModal() {}, focus() {} });
    if (tag !== 'dialog') return el;
    const listen = (name, run) => heard.set(name, [...(heard.get(name) ?? []), run]);
    return Object.assign(el, {
      addEventListener: listen,
      replaceChildren: (...next) => {
        el.children.length = 0;
        el.append(...next);
      },
      close: () => (heard.get('close') ?? []).forEach((run) => run()),
    });
  };
  doc.body = doc.createElement('body');
  const [calls, events] = [[], []];
  const api = async (url, opts) => (calls.push([url, opts]), answer());
  const onOpened = () => events.push('opened');
  const setup = createPrivateSetup({ doc, api, onOpened, tell: (text) => events.push(text), ...more });
  const dialog = setup.open();
  const field = (id) => find(dialog, (el) => el.id === id);
  const type = (passphrase, again) => {
    field('tk-setup-pass').value = passphrase;
    field('tk-setup-again').value = again;
    return find(dialog, (el) => el.tagName === 'FORM').onsubmit({ preventDefault() {} });
  };
  const press = (label) => find(dialog, (el) => el.tagName === 'BUTTON' && el.textContent === label).onclick();
  return { setup, dialog, heard, calls, events, type, press };
}

test('a short passphrase, or two that differ, is caught before anything is made', async () => {
  assert.equal(faultInNew({ passphrase: PASS, again: PASS }), null);
  const { dialog, calls, type } = start(() => ({ recoveryKey: KEY }));
  await type('short', 'short');
  assert.match(words(dialog), /at least 14 characters\. This has 5/);
  await type(PASS, `${PASS}x`);
  assert.match(words(dialog), /not the same/);
  assert.deepEqual(calls, []);
});

test('the recovery key stays, and says what it is for, until the user has saved it', async () => {
  const { setup, dialog, heard, calls, events, type, press } = start(() => ({ recoveryKey: KEY }));
  assert.equal(setup.showsKey(), null);
  await type(PASS, PASS);
  assert.deepEqual(calls, [['/api/host/vault/init', { method: 'POST', body: { passphrase: PASS } }]]);
  assert.equal(events[0], 'opened');
  assert.match(words(dialog), /If you forget the passphrase, only this key opens your private notes/);
  assert.ok(words(dialog).includes(KEY));
  assert.doesNotMatch(words(dialog), /Cancel|Set up/);
  assert.equal(setup.showsKey(), dialog, 'a lock leaves this window');
  let stopped = 0;
  const ev = { key: 'Escape', preventDefault: () => (stopped += 1), stopPropagation() {} };
  for (const name of ['cancel', 'keydown']) for (const run of heard.get(name)) run(ev);
  assert.equal(stopped, 2, 'Escape does not close it');
  assert.match(words(dialog), /Save the key first/);
  press('I have saved it');
  assert.equal(setup.showsKey(), null);
  assert.ok(!words(dialog).includes(KEY), 'the key is gone from the page');
});

test('the key is shown all the same when the window was closed while the server was busy', async () => {
  let answer;
  const { setup, dialog, type } = start(() => new Promise((resolve) => (answer = resolve)));
  let shown = 0;
  dialog.showModal = () => (shown += 1);
  const done = type(PASS, PASS);
  dialog.close();
  assert.equal(dialog.isConnected, false);
  answer({ recoveryKey: KEY });
  await done;
  assert.equal(shown, 1);
  assert.equal(setup.showsKey(), dialog);
  assert.ok(words(dialog).includes(KEY));
});

test('what the server refuses is said, and can be tried again', async () => {
  const { dialog, events, type } = start(() => {
    throw new Error('The disk is full.');
  });
  await type(PASS, PASS);
  assert.match(words(dialog), /The disk is full/);
  assert.deepEqual(events, []);
});

test('both apps set up with this window, and not with the one that unlocks', () => {
  for (const file of ['app.js', 'mcp-app.js']) {
    const source = fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
    assert.match(source, /privateStatus\.initialised\) return void privateSetup\??\.open\(\)/, file);
    assert.doesNotMatch(source, /vault\/init/, file);
  }
  // A lock clears the page, and leaves the window with the key.
  const page = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(page, /stays: \(\) => privateSetup\.showsKey\(\)/);
});

test('the main page goes to Private after the set-up, and the page without private notes says where they are', async () => {
  const read = (file) => fs.readFileSync(new URL(`../web/${file}`, import.meta.url), 'utf8');
  assert.match(read('app.js'), /createPrivateSetup\(\{[^}]*onOpened: \(\) => openNewPrivate\(\)/);
  assert.match(
    read('app.js'),
    /openNewPrivate\(\) \{[^}]*zoneSelect\.value = 'private';\s+await el\.zoneSelect\.onchange\(\);[^}]*await zoneLoaded;/,
  );
  assert.match(read('mcp-app.js'), /createPrivateSetup\(\{[^}]*isResearchOnly: true/);
  for (const isResearchOnly of [true, false]) {
    const { dialog, events, type } = start(() => ({ recoveryKey: KEY }), { isResearchOnly });
    await type(PASS, PASS);
    assert.equal(/on the main page of ThoughtKnot/.test(words(dialog)), isResearchOnly);
    assert.equal(/You are in Private now/.test(events.at(-1)), !isResearchOnly);
  }
});
