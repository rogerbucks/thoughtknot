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
import { saidLocked, watchLock } from '../web/private-lock.js';

function makeView() {
  const kept = new Map();
  const view = { reloads: 0, document: { documentElement: { hidden: false } } };
  view.location = { reload: () => (view.reloads += 1) };
  view.sessionStorage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => kept.set(key, value),
    removeItem: (key) => kept.delete(key),
  };
  return view;
}

test('the page hides and starts again when the vault locks while its notes are open, and says so once', () => {
  const view = makeView();
  const tell = watchLock({ view, isPrivateOpen: () => true });
  tell({ unlocked: false });
  tell({ unlocked: true });
  tell({ unlocked: true });
  assert.equal(view.reloads, 0, 'it was not locked while open');
  tell({ unlocked: false });
  assert.deepEqual([view.reloads, view.document.documentElement.hidden], [1, true]);
  assert.match(saidLocked(view), /locked/);
  assert.equal(saidLocked(view), null);
});

test('notes in Research stay when the private vault locks, and a browser that keeps nothing still starts again', () => {
  const view = makeView();
  let isPrivate = false;
  const tell = watchLock({ view, isPrivateOpen: () => isPrivate });
  tell({ unlocked: true });
  tell({ unlocked: false });
  assert.equal(view.reloads, 0);
  isPrivate = true;
  view.sessionStorage.setItem = view.sessionStorage.getItem = () => {
    throw new Error('refused');
  };
  tell({ unlocked: true });
  tell({ unlocked: false });
  assert.equal(view.reloads, 1);
  assert.equal(saidLocked(view), null);
});

test('the browser app asks after every change of state, after a lost connection, and starts again on signing out', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(app, /state\.privateStatus = st\.privateVault;\s+onVaultState\(st\.privateVault\);/);
  assert.match(app, /evs\.onopen = \(\) => void refreshStatus\(\)/);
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
