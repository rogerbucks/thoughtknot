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
import { afterPrivate, changesOnTheirWay, keepPrivateIn } from '../web/private-lock.js';

function makeView() {
  const kept = new Map();
  const view = { reloads: 0 };
  const body = { children: [] };
  const add = (name) => {
    const el = { name, remove: () => (body.children = body.children.filter((one) => one !== el)) };
    el.addEventListener = (type, fn) => (el[type] = fn);
    body.children.push(el);
    return el;
  };
  add('notes');
  view.dialog = add('dialog');
  view.document = { body };
  view.location = { reload: () => (view.reloads += 1) };
  view.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
  view.shown = () => body.children.map(({ name }) => name);
  return view;
}
const rest = () => new Promise((resolve) => setTimeout(resolve, 0));
const watch = (view, more = {}) =>
  keepPrivateIn({ view, isPrivateOpen: () => true, whenSaved: () => assert.fail('Private never waits'), ...more });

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

test('it also does when the session ends, because the server then says nothing about the vault', async () => {
  const view = makeView();
  const notes = watch(view);
  notes.wasRead();
  notes.ended();
  await rest();
  assert.equal(view.reloads, 1);
  assert.match(afterPrivate(view).said, /signed out/);
});

test('in Research it waits until everything is saved, and starts again only once', async () => {
  const view = makeView();
  let saved;
  const whenSaved = () => new Promise((resolve) => (saved = resolve));
  const notes = watch(view, { isPrivateOpen: () => false, whenSaved });
  notes.wasRead();
  notes.tell({ unlocked: false });
  notes.tell({ unlocked: false });
  await rest();
  assert.deepEqual([view.shown().length, view.reloads], [2, 0], 'what is typed in Research stays');
  saved();
  await rest();
  assert.deepEqual([view.shown().length, view.reloads], [0, 1]);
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

test('the wait for changes covers one that is sent after another, and has an end', async () => {
  const changes = changesOnTheirWay({ maxMs: 5000 });
  const done = [];
  const save = (name) => changes.send(new Promise((resolve) => setTimeout(() => resolve(done.push(name)), 60)));
  void save('first').then(() => setTimeout(() => void save('second'), 5));
  await changes.allSent(50);
  assert.deepEqual(done, ['first', 'second']);
  await assert.rejects(changes.send(Promise.reject(new Error('refused'))), /refused/);
  await changes.allSent(0);
  const stuck = changesOnTheirWay({ maxMs: 60 });
  void stuck.send(new Promise(() => {}));
  await stuck.allSent(0);
});

test('the browser app tells it of every read, change and end, and clears Private from the screen in Research', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(app, /state\.privateStatus = st\.privateVault;\s+privateNotes\.tell\(st\.privateVault\);/);
  assert.match(app, /data\.code === 'auth'[^}]*privateNotes\.ended\(\);/);
  assert.match(app, /return changes\.send\(answer\);/);
  assert.match(app, /privateNotes\.wasRead\(\)\) void refreshStatus\(\)/);
  assert.match(app, /evs\.onopen = evs\.onerror = \(\) => void refreshStatus\(\)/);
  assert.match(app, /await changes\.allSent\(0\);\s+await api\('\/api\/host\/vault\/lock'/);
  assert.match(
    app,
    /searchResults\.textContent = '';\s+el\.publisherWrap\?\.replaceChildren\(\);\s+stage2Workspace\?\.load/,
  );
  assert.match(app, /setStatus\('Signed out\.'\);[^}]*window\.location\.reload\(\);/);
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
