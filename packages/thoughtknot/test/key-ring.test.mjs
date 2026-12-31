// proves: storage_contract
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  EnvKeyProvider,
  MacOsKeychainProvider,
  PrivateKeyRing,
  createResearchKeyProvider,
  deriveSubkeys,
  parseHexKey,
  rotatePrivatePassphrase,
} from '../src/key-ring.mjs';

test('deriveSubkeys produces isolated 32-byte HKDF subkeys per tier and zeroizes cleanly', () => {
  const dek = crypto.randomBytes(32);
  const t1 = deriveSubkeys(dek, 'tier1_private');
  const t1Repeat = deriveSubkeys(dek, 'tier1_private');
  const t2 = deriveSubkeys(dek, 'tier2_research');

  assert.equal(t1.dbKey.length, 32);
  assert.equal(t1.blobKey.length, 32);
  assert.equal(t1.blobIdKey.length, 32);
  assert.equal(t1.dbKeyHex.length, 64);

  // Deterministic for same DEK + tier.
  assert.deepEqual(t1.dbKey, t1Repeat.dbKey);
  assert.deepEqual(t1.blobKey, t1Repeat.blobKey);
  assert.deepEqual(t1.blobIdKey, t1Repeat.blobIdKey);

  // Domain-separated across purposes and tiers.
  assert.notDeepEqual(t1.dbKey, t1.blobKey);
  assert.notDeepEqual(t1.dbKey, t1.blobIdKey);
  assert.notDeepEqual(t1.blobKey, t1.blobIdKey);
  assert.notDeepEqual(t1.dbKey, t2.dbKey);

  t1.zeroize();
  assert.ok(t1.dbKey.every((b) => b === 0));
  assert.ok(t1.blobKey.every((b) => b === 0));
  assert.ok(t1.blobIdKey.every((b) => b === 0));

  assert.throws(() => deriveSubkeys(Buffer.alloc(16), 'tier1_private'), /32-byte Buffer/);
  assert.throws(() => deriveSubkeys(dek, 'tier99'), /Unknown privacy tier/);
  assert.throws(() => parseHexKey('not-hex', 'test'), /64 hexadecimal/);
});

test('rotatePrivatePassphrase re-wraps DEK without changing derived subkeys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-keyring-rot-'));
  try {
    const ring = new PrivateKeyRing(dir);
    const { recoveryKey } = ring.init('initial-passphrase-1234');
    const before = deriveSubkeys(ring.requireKey(), 'tier1_private');
    ring.lock();

    // Rotate using current passphrase.
    rotatePrivatePassphrase(dir, {
      currentPassphrase: 'initial-passphrase-1234',
      newPassphrase: 'rotated-passphrase-5678',
    });
    assert.throws(() => ring.unlockWithPassphrase('initial-passphrase-1234'), /Incorrect passphrase/);
    ring.unlockWithPassphrase('rotated-passphrase-5678');
    const afterPass = deriveSubkeys(ring.requireKey(), 'tier1_private');
    assert.equal(afterPass.dbKeyHex, before.dbKeyHex);
    assert.deepEqual(afterPass.blobKey, before.blobKey);
    assert.deepEqual(afterPass.blobIdKey, before.blobIdKey);
    ring.lock();

    // Rotate using recoveryKey.
    rotatePrivatePassphrase(dir, {
      recoveryKey,
      newPassphrase: 'recovery-rotated-pass-9012',
    });
    ring.unlockWithPassphrase('recovery-rotated-pass-9012');
    const afterRec = deriveSubkeys(ring.requireKey(), 'tier1_private');
    assert.equal(afterRec.dbKeyHex, before.dbKeyHex);
    ring.lock();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('EnvKeyProvider and MacOsKeychainProvider supply and persist 32-byte Tier 2 keys', () => {
  const hex = crypto.randomBytes(32).toString('hex');
  const envProv = createResearchKeyProvider({ kind: 'env', env: { THOUGHTKNOT_RESEARCH_KEY: hex } });
  assert.ok(envProv instanceof EnvKeyProvider);
  assert.equal(envProv.getMasterKey().toString('hex'), hex);

  const missingProv = new EnvKeyProvider({ envVar: 'MISSING_KEY', env: {} });
  assert.throws(() => missingProv.getMasterKey(), /not found/);

  // Simulated macOS Keychain: first call misses (status 44) and stores a new key via `security -i` stdin; second call reads it back.
  let stored = null;
  let lastStoreArgs = null;
  const fakeExec = (_bin, args, opts) => {
    if (args[0] === 'find-generic-password') {
      if (!stored) {
        const err = new Error('could not be found');
        err.status = 44;
        throw err;
      }
      return `${stored}\n`;
    }
    if (args.length === 1 && args[0] === '-i') {
      lastStoreArgs = args;
      const m = /-w "([^"]+)"/.exec(String(opts?.input || ''));
      if (!m) throw new Error(`missing -w in stdin: ${opts?.input}`);
      stored = m[1];
      return '';
    }
    throw new Error(`unexpected command: ${args.join(' ')}`);
  };

  const kc = createResearchKeyProvider({ kind: 'macos-keychain', execFileImpl: fakeExec });
  assert.ok(kc instanceof MacOsKeychainProvider);
  const created = kc.getMasterKey();
  assert.equal(created.length, 32);
  assert.deepEqual(lastStoreArgs, ['-i']);
  assert.equal(stored, created.toString('hex'));

  const fetched = kc.getMasterKey();
  assert.deepEqual(fetched, created);
});

test('with the Keychain turned off, a Mac does not use it either', (t) => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', real));
  Object.defineProperty(process, 'platform', { ...real, value: 'darwin' });
  assert.equal(createResearchKeyProvider({ env: {} }).kind, 'macos-keychain');
  assert.equal(createResearchKeyProvider({ env: { THOUGHTKNOT_DISABLE_KEYCHAIN: '1' } }).kind, 'env');
});

test('a missing key file is said, and never replaced by a new one while there are private notes', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-key-missing-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ring = new PrivateKeyRing(path.join(root, 'private'), { autoLockMs: 0 });
  const { recoveryKey } = ring.init('a long passphrase');
  ring.lock();
  fs.writeFileSync(path.join(root, 'private.sqlite'), 'sealed');
  const kept = fs.readFileSync(ring.metaPath);
  fs.rmSync(ring.metaPath);

  const isSaid = { code: 'precondition', message: /key file is missing/ };
  assert.throws(() => ring.init('another passphrase'), isSaid);
  await assert.rejects(ring.initAsync('another passphrase'), isSaid);
  assert.equal(ring.isInitialised(), false);
  assert.match(ring.status().keyMissing, isSaid.message);
  // An older vault keeps each private note in a file of its own.
  fs.rmSync(path.join(root, 'private.sqlite'));
  assert.equal(ring.status().keyMissing, null);
  fs.mkdirSync(path.join(root, 'private', 'items'));
  fs.writeFileSync(path.join(root, 'private', 'items', 'one.sealed.json'), '{}');
  assert.throws(() => ring.init('another passphrase'), isSaid);
  fs.writeFileSync(ring.metaPath, kept);
  assert.equal(ring.status().keyMissing, null);
  assert.equal(ring.unlockWithRecoveryKey(recoveryKey).unlocked, true);
});
