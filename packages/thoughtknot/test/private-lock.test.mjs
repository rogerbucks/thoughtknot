// Requirements: vault_encryption
// When the private vault locks, nothing of it stays on the screen (#3503).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SqliteVaultStore } from '../src/sqlite-vault-store.mjs';
import { StudioSqliteCoordinator } from '../src/sqlite-mission-adapter.mjs';
import { VaultStore } from '../src/vault-store.mjs';
import { handleCoreTypingRoutes } from '../src/server-core-typing-routes.mjs';
import { PASS, start } from './folder-load-fixture.mjs';
import { afterPrivate, changesOnTheirWay, keepPrivateIn, watchWork } from '../web/private-lock.js';
import { unsavedIn } from '../web/unsaved-words.js';

/** Just enough of a page: elements with children, listeners and dialogs. */
function makeEl(tag) {
  const el = { tag, children: [], attributes: {}, style: {}, isConnected: true, heard: {} };
  el.append = (...all) => {
    for (const one of all) Object.assign(one, { remove: () => el.children.splice(el.children.indexOf(one), 1) });
    el.children.push(...all);
  };
  el.setAttribute = (name, value) => (el.attributes[name] = value);
  el.addEventListener = (type, fn) => (el.heard[type] = fn);
  el.showModal = () => (el.open = true);
  el.close = () => el.heard.close();
  el.select = () => {};
  return el;
}

function makeView() {
  const kept = new Map();
  const view = { reloads: 0, dialog: makeEl('dialog') };
  const body = makeEl('body');
  body.append(makeEl('main'), view.dialog);
  view.document = { body, createElement: makeEl };
  view.location = { reload: () => (view.reloads += 1) };
  view.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
  view.shown = () => body.children.map(({ tag }) => tag);
  return view;
}
const rest = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const watch = (view, more = {}) =>
  keepPrivateIn({ view, isPrivateOpen: () => true, isAtWork: () => assert.fail('Private never waits'), ...more });

test('the page empties and starts again when the vault locks after its notes were read, and says so once', async () => {
  const view = makeView();
  const notes = watch(view, { next: () => ({ isInNotes: true, area: 'garden' }) });
  notes.tell({ unlocked: true });
  notes.tell({ unlocked: false });
  notes.ended();
  assert.equal(view.shown().length, 2, 'nothing private was read');
  assert.equal(notes.wasRead(), true, 'the first, so the page asks for the state');
  assert.equal(notes.wasRead(), false);
  notes.tell({ unlocked: true });
  assert.equal(view.shown().length, 2);
  notes.tell({ unlocked: false });
  notes.ended();
  assert.deepEqual(view.shown(), []);
  await rest();
  assert.equal(view.reloads, 1);
  const { said, ...open } = afterPrivate(view);
  assert.match(said, /locked/);
  assert.deepEqual(open, { isInNotes: true, area: 'garden' });
  assert.deepEqual(afterPrivate(view), { said: null });
});

test('what else holds private words lets go of them on every lock, and everything before the page starts again', async () => {
  const view = makeView();
  const gone = [];
  const notes = watch(view, { unsaved: () => (gone.push('words'), []), letGo: (zone) => gone.push(zone ?? 'all') });
  notes.tell({ unlocked: true });
  assert.deepEqual(gone, []);
  notes.tell({ unlocked: false });
  assert.deepEqual(gone, ['private'], 'also when no private note was read');
  notes.wasRead();
  notes.ended();
  await rest();
  assert.deepEqual(gone.slice(1), ['private', 'words', 'all'], 'the words are taken down first');
  assert.equal(view.reloads, 1);
});

test('it also does when the session ends, because the server then says nothing about the vault', async () => {
  const view = makeView();
  const notes = watch(view);
  notes.wasRead();
  notes.ended();
  await rest();
  assert.equal(view.reloads, 1);
  assert.match(afterPrivate(view).said, /signed out/);
});

test('signing out empties the page at once, also when only Research was open and the user was busy', async () => {
  const view = makeView();
  const notes = watch(view, { isPrivateOpen: () => false, unsaved: () => ['Water the beans'] });
  notes.signedOut();
  assert.deepEqual(view.shown(), ['dialog'], 'only the words that could not be saved');
  const [title] = view.document.body.children[0].children;
  assert.equal(title.textContent, 'You are signed out');
  view.document.body.children[0].close();
  await rest();
  assert.equal(view.reloads, 1);
  assert.match(afterPrivate(view).said, /your notes are closed/);
});

test('words from Research that could not be saved are shown before the page starts again', async () => {
  const view = makeView();
  const notes = watch(view, { unsaved: () => ['Water the beans', 'Order seeds'] });
  notes.wasRead();
  notes.tell({ unlocked: false });
  await rest();
  assert.deepEqual([view.shown(), view.reloads], [['dialog'], 0], 'nothing private is left');
  const [dialog] = view.document.body.children;
  assert.equal(dialog.open, true);
  assert.equal(dialog.children.find(({ tag }) => tag === 'textarea').value, 'Water the beans\n\nOrder seeds');
  let stopped = 0;
  dialog.heard.cancel({ preventDefault: () => (stopped += 1) });
  dialog.heard.keydown({ key: 'Escape', preventDefault: () => (stopped += 1) });
  assert.equal(stopped, 2, 'Escape does not throw the words away');
  dialog.children.at(-1).children[0].onclick();
  await rest();
  assert.equal(view.reloads, 1);
});

test('in Research it waits until the user is done, and opening the vault again calls it off', async () => {
  const view = makeView();
  let isPrivate = false;
  let isBusy = true;
  const notes = watch(view, { isPrivateOpen: () => isPrivate, isAtWork: () => isBusy, waitMs: 5 });
  notes.wasRead();
  notes.tell({ unlocked: false });
  await rest(30);
  assert.deepEqual([view.shown().length, view.reloads], [2, 0], 'what is typed in Research stays');
  notes.tell({ unlocked: true });
  isBusy = false;
  await rest(20);
  assert.equal(view.reloads, 0, 'the vault is open again');
  isBusy = true;
  notes.ended();
  notes.tell({ unlocked: true });
  isBusy = false;
  await rest(20);
  assert.equal(view.reloads, 0, 'signed in again, with the vault open');
  isPrivate = true;
  notes.tell({ unlocked: false });
  await rest();
  assert.equal(view.reloads, 1, 'a second lock counts as the first did');

  const other = makeView();
  isPrivate = false;
  const again = watch(other, { isPrivateOpen: () => isPrivate, isAtWork: () => isBusy, waitMs: 5 });
  again.wasRead();
  again.tell({ unlocked: false });
  again.tell({ unlocked: false });
  await rest(30);
  assert.equal(other.reloads, 1);
});

test('what counts as being at work: a save, the panel, words that are not saved, a box and a dialog', async () => {
  const panel = makeEl('aside');
  const doc = { activeElement: null, querySelector: () => null };
  let words = [];
  const changes = changesOnTheirWay({ quietMs: 20 });
  const isAtWork = watchWork({ doc, panel, changes, unsaved: () => words });
  assert.equal(isAtWork(), false);
  await changes.send(Promise.resolve());
  assert.equal(isAtWork(), true, 'the next one can be waiting behind it');
  await rest(30);
  assert.equal(isAtWork(), false);
  const field = makeEl('input');
  panel.heard.input({ target: field });
  assert.equal(isAtWork(), true, 'typed and left, but not saved');
  Object.assign(field, { type: 'text', value: 'Order seeds' });
  const box = Object.assign(makeEl('input'), { type: 'checkbox', value: 'on' });
  panel.heard.input({ target: box });
  assert.deepEqual(isAtWork.typedWords(), ['Order seeds'], 'signing out shows these to copy');
  for (const el of [field, box]) el.isConnected = false;
  assert.equal(isAtWork(), false, 'the panel was drawn again');
  assert.deepEqual(isAtWork.typedWords(), []);
  words = ['Water the beans'];
  assert.equal(isAtWork(), true);
  words = [];
  doc.activeElement = { matches: () => true };
  assert.equal(isAtWork(), true);
  doc.activeElement = { matches: () => false };
  doc.querySelector = () => ({});
  assert.equal(isAtWork(), true);
});

test('words not saved in one vault are never listed with those of the other', () => {
  const [research, own] = ['/api/core/research/', '/api/core/private/'];
  const local = {
    unsaved: new Map([
      [`${research}diary`, { title: 'Digging' }],
      [`${own}diary`, { title: 'Private title' }],
    ]),
    fieldDrafts: new Map([
      [`${research}diary/cost`, { text: '12 or so' }],
      [`${own}diary/cost`, { text: 'Private cost' }],
    ]),
    formulaDrafts: new Map([
      [`${research}diary/total`, '=cost *'],
      [`${research}diary/none`, '='],
    ]),
  };
  assert.deepEqual(unsavedIn(local, research), ['Digging', '12 or so', '=cost *']);
  local.drafts = new Map([
    [`${research}new-diary`, 'How deep?'],
    [`${research}answer-c1`, ' '],
    [`${own}new-diary`, 'Private comment'],
  ]);
  assert.deepEqual(unsavedIn(local, research).at(-1), 'How deep?');
  assert.deepEqual(unsavedIn(local, own), ['Private title', 'Private cost', 'Private comment']);
  // One line for a new to-do, and the cells of a table: refused, on its way, and in a row that is gone.
  local.toDoDrafts = new Map([
    [`${research}jobs`, 'Buy string'],
    [`${own}jobs`, 'Private job'],
  ]);
  const cell = (value) => ({ field: { id: 'c', kind: 'text' }, value });
  const table = (words) => ({
    drafts: new Map([['1/c', cell(`${words} refused`)]]),
    pending: new Map([['2/c', cell(`${words} sent`)]]),
    lost: [cell(`${words} gone`)],
  });
  local.dataTables = new Map([
    [`${research}prices`, table('Open')],
    [`${own}prices`, table('Private')],
  ]);
  const shown = unsavedIn(local, research).slice(4);
  assert.deepEqual(shown.sort(), ['Buy string', 'Open gone', 'Open refused', 'Open sent']);
  assert.ok(!unsavedIn(local, own).some((words) => /Open|string/.test(words)));
});

test('the recovery key stays until its dialog is closed, and a browser that keeps nothing still starts again', async () => {
  const view = makeView();
  const notes = watch(view, { stays: () => view.dialog });
  view.sessionStorage.setItem = view.sessionStorage.getItem = () => {
    throw new Error('refused');
  };
  notes.wasRead();
  notes.tell({ unlocked: false });
  await rest();
  assert.deepEqual([view.shown(), view.reloads], [['dialog'], 0]);
  view.dialog.close();
  await rest();
  assert.equal(view.reloads, 1);
  assert.deepEqual(afterPrivate(view), { said: null });
});

test('waiting for changes on their way has an end, also when one is refused', async () => {
  const changes = changesOnTheirWay({ maxMs: 60 });
  let isSaved = false;
  void changes.send(rest(20).then(() => (isSaved = true)));
  await changes.allSent();
  assert.equal(isSaved, true);
  await assert.rejects(changes.send(Promise.reject(new Error('refused'))), /refused/);
  await changes.allSent();
  void changes.send(new Promise(() => {}));
  await changes.allSent();
});

test('the browser app tells it of every read, change and end, and clears Private from the screen in Research', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(app, /state\.privateStatus = st\.privateVault;\s+privateNotes\.tell\(st\.privateVault\);/);
  assert.match(app, /data\.code === 'auth'[^}]*privateNotes\.ended\(\);/);
  assert.match(app, /return changes\.send\(answer\);/);
  assert.match(app, /privateNotes\.wasRead\(\)\) void refreshStatus\(\)/);
  assert.match(app, /evs\.onopen = evs\.onerror = \(\) => void refreshStatus\(\)/);
  assert.match(app, /await changes\.allSent\(\);\s+await api\('\/api\/host\/vault\/lock'/);
  // Whatever is open, and not only Private.
  assert.match(app, /unsent\.cover\(document, 'signOut'\);\s+await stage2Workspace\?\.leaveVault\(\);/);
  assert.match(app, /await changes\.allSent\(\);\s+try \{\s+await api\('\/api\/auth\/logout'/);
  assert.match(app, /privateNotes\.signedOut\(\);\s+uncover\(\);/);
  assert.match(app, /letGo: \(zone\) => \{[^}]*if \(zone\) keeping\?\.forget\(zone\);/);
  assert.match(app, /if \(state\.authenticated\) \{\s+setStatus\(err\.message\);\s+return void uncover\.failed\(/);
  assert.match(app, /if \(prevZone === nextZone\) return;\s+closeRecordPage\(\);\s+closePalette\(\);/);
  assert.match(
    app,
    /publisherWrap\?\.replaceChildren\(\);\s+void Promise\.allSettled\(\[isLoaded, stage2Workspace\?\.load\(\)\]\)/,
  );
});

test('open pages hear of it once, by a press and when the vault locks by itself', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-lock-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: path.join(root, 'a'), keyHex: 'd4'.repeat(32) });
  const stores = [
    new SqliteVaultStore(path.join(root, 'a'), { coordinator, autoLockMs: 150 }),
    new VaultStore(path.join(root, 'b'), { autoLockMs: 150 }),
  ];
  t.after(() => {
    for (const store of stores) store.close();
    coordinator.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const store of stores) {
    const heard = [];
    store.onChange((evt) => evt.type === 'vault_locked' && heard.push(evt.zone));
    const pass = crypto.randomBytes(24).toString('hex');
    await store.keyRing.initAsync(pass);
    for (let i = 0; i < 100 && store.keyRing.status().unlocked; i += 1) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(heard, ['private'], 'by itself');
    await store.keyRing.unlockWithPassphraseAsync(pass);
    store.lockPrivate();
    store.lockPrivate();
    assert.equal(heard.length, 2, 'by a press');
  }
});

test('Private stays open while its typing key is asked for, as a recording does, and locks after that', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-awake-'));
  const coordinator = new StudioSqliteCoordinator({ vaultRoot: root, keyHex: 'd4'.repeat(32) });
  const store = new SqliteVaultStore(root, { coordinator, autoLockMs: 1500 });
  t.after(() => {
    store.close();
    coordinator.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await store.keyRing.initAsync(crypto.randomBytes(24).toString('hex'));
  const studioDb = coordinator.openPrivate(store.keyRing);
  const res = { writeHead: () => res, end() {} };
  const asked = { req: {}, res, method: 'GET', rest: '/typing-key', store, studioDb };
  const ask = (zone) => handleCoreTypingRoutes({ ...asked, zone, actorCtxFrom: () => ({ actorKind: 'human' }) });
  // Together longer than the time that it locks after, with room for a slow machine in each of them.
  for (let i = 0; i < 8; i += 1) {
    await rest(250);
    await ask('private');
  }
  assert.equal(store.keyRing.isUnlocked(), true);
  for (let i = 0; i < 40 && store.keyRing.isUnlocked(); i += 1) await rest(50);
  await assert.rejects(ask('private'), /locked/);
});

test('Private locks by itself while an assistant keeps saving in Research and a page is open, and not while the user works in it', async (t) => {
  const app = await start(t, 'private');
  const ring = app.srv.store.keyRing;
  ring.autoLockMs = 600;
  const page = async () => {
    for (const at of ['/api/status', '/api/host/confirms', '/api/core/private/reminders']) await app.ask(at);
  };
  await ring.initAsync(PASS);
  const node = { role: 'element', kind: 'items', topic: 'garden' };
  for (let i = 0; i < 10; i += 1) {
    assert.equal((await app.send('/nodes', { ...node, id: `mine-${i}`, title: 'Mine' })).status, 201);
    await rest(100);
  }
  assert.equal(ring.isUnlocked(), true, 'the user works in it');
  const from = Date.now();
  for (let i = 0; ring.isUnlocked() && Date.now() - from < 5000; i += 1) {
    await app.send('/nodes', { ...node, id: `note-${i}`, title: 'Note' }, 'research');
    await page();
    await rest(50);
  }
  assert.equal(ring.isUnlocked(), false);
});

test('words that are not saved are shown before the page waits for a recording', async () => {
  const view = makeView();
  let isStored = null;
  const files = () => new Promise((resolve) => (isStored = resolve));
  const notes = watch(view, { unsaved: () => ['Buy string'], files });
  notes.wasRead();
  notes.tell({ unlocked: false });
  await rest();
  const [dialog] = view.document.body.children;
  assert.equal(dialog.open, true);
  dialog.close();
  await rest();
  assert.equal(view.reloads, 0);
  isStored();
  await rest();
  assert.equal(view.reloads, 1);
});

test('when the user stays on the emptied page, a button on it starts it again', async () => {
  const view = makeView();
  watch(view, { waitMs: 1 }).signedOut();
  await rest(30);
  const [button] = view.document.body.children;
  assert.deepEqual([view.shown(), button.textContent, view.reloads], [['button'], 'Reload the page', 1]);
  button.onclick();
  assert.equal(view.reloads, 2);
});

test('the typed and not added to-dos of one vault can be asked for alone', () => {
  const local = {
    unsaved: new Map([['/api/core/private/a', { title: 'A title' }]]),
    toDoDrafts: new Map([['/api/core/research/b', 'Dig']]),
  };
  const toDos = () => unsavedIn(local, '/api/core/private/', 'toDoDrafts');
  assert.deepEqual(toDos(), []);
  local.toDoDrafts.set('/api/core/private/c', 'Ring the bank');
  assert.deepEqual(toDos(), ['Ring the bank']);
});
