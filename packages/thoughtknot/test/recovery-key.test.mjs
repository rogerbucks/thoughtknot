// proves: storage_contract
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runDualTierBackup } from '../src/backup-cli.mjs';
import { EnvKeyProvider, MacOsKeychainProvider } from '../src/key-ring.mjs';
import { askRecoveryKey, showRecoveryKey, storeRecoveryKey } from '../src/recovery-key.mjs';
import { openResearchDb } from '../src/sqlite-engine.mjs';
import { restoreVaultBackup } from '../src/vault-backup.mjs';

const KEY = crypto.randomBytes(32).toString('hex');
const OTHER = crypto.randomBytes(32).toString('hex');
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-recovery-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeVault(t) {
  const vaultRoot = tempDir(t);
  const keyProvider = new EnvKeyProvider({ keyHex: KEY });
  openResearchDb({ dbPath: path.join(vaultRoot, 'research.sqlite'), keyProvider }).close();
  return { vaultRoot, keyProvider };
}

function fakeTerminal(...answers) {
  const shown = [];
  return { shown, write: (text) => shown.push(text), ask: (prompt) => (shown.push(prompt), answers.shift() ?? '') };
}

/** A stand-in for the macOS `security` tool that holds at most one key. */
function fakeKeychain(initial = null) {
  const state = { key: initial, writes: 0 };
  const execFileImpl = (_cmd, args, { input } = {}) => {
    if (args[0] === '-i') {
      state.key = input.match(/[a-f0-9]{64}/)[0];
      state.writes += 1;
      return '';
    }
    if (!state.key) throw Object.assign(new Error('could not be found'), { status: 44 });
    return state.key;
  };
  return { state, keychain: new MacOsKeychainProvider({ execFileImpl }) };
}

test('the key shown on one Mac restores a backup and goes into the Keychain of a clean one', (t) => {
  const { vaultRoot, keyProvider } = makeVault(t);
  const screen = fakeTerminal('SHOW');
  showRecoveryKey({ vaultRoot, keyProvider, terminal: screen });
  const shownKey = screen.shown.join('').match(/([a-f0-9]{8}-){7}[a-f0-9]{8}/)[0];
  assert.equal(shownKey.replaceAll('-', ''), KEY);

  const backupRoot = tempDir(t);
  const out = runDualTierBackup({ vaultRoot, backupRoot, keyProvider });
  assert.equal(out.sameDisk, true);
  const target = tempDir(t);
  const typed = askRecoveryKey(fakeTerminal(shownKey.toUpperCase()));
  restoreVaultBackup(path.join(backupRoot, out.results.research.snapshot), target, { keyProvider: typed });

  const clean = fakeKeychain();
  assert.match(
    storeRecoveryKey({ vaultRoot: target, keychain: clean.keychain, terminal: fakeTerminal(shownKey) }),
    /Stored/,
  );
  openResearchDb({ dbPath: path.join(target, 'research.sqlite'), keyProvider: clean.keychain }).close();
});

test('the key stays hidden unless the person types SHOW, and never reaches a script', (t) => {
  const { vaultRoot, keyProvider } = makeVault(t);
  const screen = fakeTerminal('yes');
  assert.match(showRecoveryKey({ vaultRoot, keyProvider, terminal: screen }), /Cancelled/);
  assert.equal(screen.shown.join('').replaceAll('-', '').includes(KEY), false);

  // `detached` starts the command in a session with no terminal, as a background job or an MCP server has.
  const run = spawnSync(process.execPath, [path.join(SRC, 'recovery-key.mjs'), 'show', '--vault', vaultRoot], {
    detached: true,
    encoding: 'utf8',
    input: 'SHOW\n',
    env: { ...process.env, THOUGHTKNOT_RESEARCH_KEY: KEY, HOME: tempDir(t) },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Run this yourself in a Terminal window/);
  assert.equal(`${run.stdout}${run.stderr}`.replaceAll('-', '').includes(KEY), false);
});

test('a wrong key is refused and a different key already in the Keychain is never replaced', (t) => {
  const { vaultRoot } = makeVault(t);
  const empty = fakeKeychain();
  const store = (keychain, key) => storeRecoveryKey({ vaultRoot, keychain, terminal: fakeTerminal(key) });
  assert.throws(() => store(empty.keychain, OTHER), { code: 'auth' });
  assert.throws(() => store(empty.keychain, 'abc'), /64 hexadecimal/);
  const taken = fakeKeychain(OTHER);
  assert.throws(() => store(taken.keychain, KEY), /different Tier 2 key/);
  assert.equal(empty.state.writes + taken.state.writes, 0);
  assert.equal(taken.state.key, OTHER);
  assert.match(store(fakeKeychain(KEY).keychain, KEY), /already holds/);
});
