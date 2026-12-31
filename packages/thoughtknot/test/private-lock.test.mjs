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
  const view = { reloads: 0, emptied: 0 };
  view.document = { body: { replaceChildren: () => (view.emptied += 1) } };
  view.location = { reload: () => (view.reloads += 1) };
  view.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
  return view;
}
const rest = () => new Promise((resolve) => setTimeout(resolve, 0));
const watch = (view, more = {}) => keepPrivateIn({ view, isPrivateOpen: () => true, ...more });

test('the page empties and starts again when the vault locks while its notes are open, and says so once', async () => {
  const view = makeView();
  const notes = watch(view, { isInNotes: () => true });
  notes.tell({ unlocked: false });
  notes.tell({ unlocked: true });
  notes.tell({ unlocked: true });
  assert.equal(view.emptied, 0, 'it was not locked while open');
  notes.tell({ unlocked: false });
  notes.ended();
  assert.equal(view.emptied, 1);
  await rest();
  assert.equal(view.reloads, 1);
  const { said, isInNotes } = afterPrivate(view);
  assert.match(said, /locked/);
  assert.equal(isInNotes, true);
  assert.deepEqual(afterPrivate(view), { said: null, isInNotes: false });
});

test('it also does when the session ends, because the server then says nothing about the vault', async () => {
  const view = makeView();
  const notes = watch(view);
  notes.ended();
  assert.equal(view.emptied, 0, 'nothing private was open');
  notes.tell({ unlocked: true });
  notes.ended();
  await rest();
  assert.equal(view.reloads, 1);
  assert.match(afterPrivate(view).said, /signed out/);
});

test('going to Research empties the screen at once, and waits for what was typed to be saved', async () => {
  const view = makeView();
  const notes = watch(view);
  assert.equal(notes.leave(Promise.resolve()), false, 'the vault was never open');
  notes.tell({ unlocked: true });
  let saved;
  assert.equal(notes.leave(new Promise((resolve) => (saved = resolve))), true);
  await rest();
  assert.deepEqual([view.emptied, view.reloads], [1, 0]);
  saved();
  await rest();
  assert.equal(view.reloads, 1);
  assert.equal(afterPrivate(view).said, null);
});

test('notes that were read count as open, also when another window opened the vault', async () => {
  const view = makeView();
  const notes = watch(view);
  notes.tell({ unlocked: false });
  assert.equal(notes.wasRead(), true, 'news, so the page asks for the state');
  assert.equal(notes.wasRead(), false);
  notes.tell({ unlocked: false });
  await rest();
  assert.equal(view.reloads, 1);
});

test('the wait for changes covers one that is sent after another, and has an end', async () => {
  const changes = changesOnTheirWay({ restMs: 40, maxMs: 5000 });
  const done = [];
  const save = (name) => changes.send(new Promise((resolve) => setTimeout(() => resolve(done.push(name)), 60)));
  void save('first').then(() => setTimeout(() => void save('second'), 5));
  await changes.allSaved();
  assert.deepEqual(done, ['first', 'second']);
  const refused = changes.send(Promise.reject(new Error('refused')));
  await assert.rejects(refused, /refused/);
  await changes.allSaved();
  const stuck = changesOnTheirWay({ restMs: 5, maxMs: 60 });
  void stuck.send(new Promise(() => {}));
  await stuck.allSaved();
});

test('notes in Research stay when the private vault locks, and a browser that keeps nothing still starts again', async () => {
  const view = makeView();
  let isPrivate = false;
  const notes = watch(view, { isPrivateOpen: () => isPrivate });
  notes.tell({ unlocked: true });
  notes.tell({ unlocked: false });
  assert.equal(view.emptied, 0);
  isPrivate = true;
  view.sessionStorage.setItem = view.sessionStorage.getItem = () => {
    throw new Error('refused');
  };
  notes.tell({ unlocked: true });
  notes.tell({ unlocked: false });
  await rest();
  assert.equal(view.reloads, 1);
  assert.equal(afterPrivate(view).said, null);
});

test('the browser app tells it of every change, of the end of a session, and of going to Research', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(app, /state\.privateStatus = st\.privateVault;\s+privateNotes\.tell\(st\.privateVault\);/);
  assert.match(app, /data\.code === 'auth'[^}]*privateNotes\.ended\(\);/);
  assert.match(app, /return changes\.send\(answer\);/);
  assert.match(app, /privateNotes\.wasRead\(\)\) void refreshStatus\(\)/);
  assert.match(app, /evs\.onopen = evs\.onerror = \(\) => void refreshStatus\(\)/);
  assert.match(app, /prevZone === 'private' && nextZone !== 'private' && privateNotes\.leave\(changes\.allSaved\(\)\)/);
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
