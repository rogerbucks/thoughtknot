// Zero-dependency per-record AES-256-GCM encryption for the Tier 1 private vault.
// Keys live only in RAM while unlocked; the vault always boots locked.
// Uses async scrypt on network paths plus failed-unlock backoff to resist brute-force/DoS.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Refusal } from './schema.mjs';

const SEAL_FORMAT = 'thoughtknot-seal-v1';
const KDF_NAME = 'scrypt';
const SCRYPT_PARAMS = Object.freeze({ N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const KEY_BYTES = 32;
const IV_BYTES = 12;
const SALT_BYTES = 32;
const MIN_PASSPHRASE_LENGTH = 14;
const VERIFY_TEXT = 'thoughtknot-vault-key-check-v1';

function validatePassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Refusal('auth', `Passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
}

function deriveKeySync(passphrase, saltBuf, params = SCRYPT_PARAMS) {
  validatePassphrase(passphrase);
  return crypto.scryptSync(passphrase, saltBuf, KEY_BYTES, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: params.maxmem || 64 * 1024 * 1024,
  });
}

function deriveKeyAsync(passphrase, saltBuf, params = SCRYPT_PARAMS) {
  validatePassphrase(passphrase);
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      passphrase,
      saltBuf,
      KEY_BYTES,
      { N: params.N, r: params.r, p: params.p, maxmem: params.maxmem || 64 * 1024 * 1024 },
      (err, derived) => (err ? reject(err) : resolve(derived)),
    );
  });
}

function aadFor(collection, id) {
  return Buffer.from(`thoughtknot:${collection}:${id}`, 'utf8');
}

export function sealBuffer(plaintextBuf, keyBuf, collection, id) {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  cipher.setAAD(aadFor(collection, id));
  const ciphertext = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    format: SEAL_FORMAT,
    alg: 'aes-256-gcm',
    collection,
    id,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ciphertext.toString('base64'),
  };
}

export function unsealBuffer(envelope, keyBuf, expectedCollection, expectedId) {
  if (!envelope || envelope.format !== SEAL_FORMAT || envelope.alg !== 'aes-256-gcm') {
    throw new Refusal('sealed_invalid', `File for ${expectedCollection}/${expectedId} is not a valid sealed record.`);
  }
  if (envelope.collection !== expectedCollection || envelope.id !== expectedId) {
    throw new Refusal('sealed_tampered', `Sealed record moved from ${envelope.collection}/${envelope.id}.`);
  }
  try {
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ct = Buffer.from(envelope.ct, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
    decipher.setAAD(aadFor(expectedCollection, expectedId));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]);
  } catch {
    throw new Refusal('sealed_tampered', `Could not decrypt ${expectedCollection}/${expectedId} with the active key.`);
  }
}

const KEY_MISSING =
  'You have private notes, but their key file is missing. Use the recovery key, or put private/.vault-key.json back from a backup. Nothing was changed.';

/** Whether there are private notes but no key file. Older vaults keep each note in a sealed file instead of a database. */
export function isPrivateKeyMissing(vaultRoot) {
  const dir = path.join(vaultRoot, 'private');
  if (fs.existsSync(path.join(dir, '.vault-key.json'))) return false;
  if (fs.existsSync(path.join(vaultRoot, 'private.sqlite'))) return true;
  return fs.existsSync(dir) && fs.readdirSync(dir, { recursive: true }).some((name) => name.endsWith('.sealed.json'));
}

export class PrivateKeyRing {
  constructor(privateRoot, { autoLockMs = 30 * 60 * 1000, maxFailures = 5, baseCooldownMs = 2000 } = {}) {
    this.privateRoot = path.resolve(privateRoot);
    this.metaPath = path.join(this.privateRoot, '.vault-key.json');
    this.autoLockMs = autoLockMs;
    this.maxFailures = maxFailures;
    this.baseCooldownMs = baseCooldownMs;
    this._key = null;
    this._timer = null;
    this._unlockedAt = null;
    this._lastTouchedAt = null;
    this._failures = 0;
    this._lockedUntilMs = 0;
    this._asyncQueue = Promise.resolve();
  }

  _serializeAsync(fn) {
    const run = this._asyncQueue.then(fn, fn);
    this._asyncQueue = run.then(
      () => {},
      () => {},
    );
    return run;
  }

  isInitialised() {
    return fs.existsSync(this.metaPath);
  }

  _isKeyMissing() {
    return !this.isInitialised() && isPrivateKeyMissing(path.dirname(this.privateRoot));
  }

  isUnlocked() {
    return this._key !== null;
  }

  status() {
    return {
      initialised: this.isInitialised(),
      // What to tell the user, or null.
      keyMissing: this._isKeyMissing() ? KEY_MISSING : null,
      unlocked: this.isUnlocked(),
      unlockedAt: this._unlockedAt,
      lastTouchedAt: this._lastTouchedAt,
      autoLockMs: this.autoLockMs,
    };
  }

  _checkBackoff() {
    const remaining = this._lockedUntilMs - Date.now();
    if (remaining > 0) {
      throw new Refusal(
        'rate_limited',
        `Too many failed unlock attempts. Try again in ${Math.ceil(remaining / 1000)}s.`,
      );
    }
  }

  _recordFailure() {
    this._failures += 1;
    if (this._failures >= this.maxFailures) {
      const exp = Math.min(this._failures - this.maxFailures, 6);
      this._lockedUntilMs = Date.now() + this.baseCooldownMs * 2 ** exp;
    }
  }

  _clearFailures() {
    this._failures = 0;
    this._lockedUntilMs = 0;
    this._asyncQueue = Promise.resolve();
  }

  _resetTimer() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._key && this.autoLockMs > 0) {
      this._timer = setTimeout(() => this.lock(), this.autoLockMs);
      this._timer.unref?.();
    }
  }

  _setKey(keyBuf) {
    this.lock();
    this._key = Buffer.from(keyBuf);
    const now = new Date().toISOString();
    this._unlockedAt = now;
    this._lastTouchedAt = now;
    this._clearFailures();
    this._resetTimer();
  }

  /** A new key can't open private notes that are there already, and it would take the place of the old one in backups. */
  _assertCanInit() {
    if (this.isInitialised()) throw new Refusal('already_exists', 'Private vault key is already initialised.');
    if (this._isKeyMissing()) throw new Refusal('precondition', KEY_MISSING);
  }

  /** With `isNew`, never over a key file that is there. Otherwise in its place, in one step. Leaves `masterKey` to the caller. */
  _writeKeyFile(masterKey, passKey, salt, { isNew = true } = {}) {
    const wrappedMaster = sealBuffer(masterKey, passKey, '_vault', 'master');
    const check = sealBuffer(Buffer.from(VERIFY_TEXT, 'utf8'), masterKey, '_vault', 'verify');
    passKey.fill(0);

    const meta = {
      format: SEAL_FORMAT,
      kdf: KDF_NAME,
      params: { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
      salt: salt.toString('base64'),
      wrappedMaster,
      check,
      createdAt: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(this.metaPath), { recursive: true, mode: 0o700 });
    // Never half of a file in its place: the whole file is written beside it first.
    const target = isNew
      ? this.metaPath
      : `${this.metaPath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    try {
      fs.writeFileSync(target, `${JSON.stringify(meta, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      if (!isNew) fs.renameSync(target, this.metaPath);
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      throw new Refusal('already_exists', 'Private vault key is already initialised.');
    }
  }

  _finishInit(passKey, salt) {
    if (this.isInitialised()) {
      passKey.fill(0);
      throw new Refusal('already_exists', 'Private vault key is already initialised.');
    }
    const masterKey = crypto.randomBytes(KEY_BYTES);
    try {
      this._writeKeyFile(masterKey, passKey, salt);
    } catch (err) {
      masterKey.fill(0);
      throw err;
    }
    this._setKey(masterKey);

    const recoveryHex = masterKey.toString('hex');
    masterKey.fill(0);
    return { recoveryKey: recoveryHex.match(/.{1,8}/g).join('-') };
  }

  init(passphrase) {
    this._assertCanInit();
    const salt = crypto.randomBytes(SALT_BYTES);
    const passKey = deriveKeySync(passphrase, salt, SCRYPT_PARAMS);
    return this._finishInit(passKey, salt);
  }

  async initAsync(passphrase) {
    return this._serializeAsync(async () => {
      this._assertCanInit();
      const salt = crypto.randomBytes(SALT_BYTES);
      const passKey = await deriveKeyAsync(passphrase, salt, SCRYPT_PARAMS);
      return this._finishInit(passKey, salt);
    });
  }

  _finishUnlock(meta, passKey) {
    let masterKey;
    try {
      masterKey = unsealBuffer(meta.wrappedMaster, passKey, '_vault', 'master');
      const verified = unsealBuffer(meta.check, masterKey, '_vault', 'verify').toString('utf8');
      if (verified !== VERIFY_TEXT) throw new Error('check mismatch');
    } catch {
      passKey.fill(0);
      this._recordFailure();
      throw new Refusal('auth', 'Incorrect passphrase.');
    }
    passKey.fill(0);
    this._setKey(masterKey);
    masterKey.fill(0);
    return this.status();
  }

  unlockWithPassphrase(passphrase) {
    this._checkBackoff();
    if (!this.isInitialised()) throw new Refusal('not_initialised', 'Private vault has not been initialised yet.');
    const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
    const salt = Buffer.from(meta.salt, 'base64');
    const passKey = deriveKeySync(passphrase, salt, meta.params || SCRYPT_PARAMS);
    return this._finishUnlock(meta, passKey);
  }

  async unlockWithPassphraseAsync(passphrase) {
    return this._serializeAsync(async () => {
      this._checkBackoff();
      if (!this.isInitialised()) throw new Refusal('not_initialised', 'Private vault has not been initialised yet.');
      const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
      const salt = Buffer.from(meta.salt, 'base64');
      const passKey = await deriveKeyAsync(passphrase, salt, meta.params || SCRYPT_PARAMS);
      return this._finishUnlock(meta, passKey);
    });
  }

  /** Asks for the passphrase again while the notes are open. A wrong one counts as it does when they are opened. */
  async checkPassphraseAsync(passphrase) {
    return this._serializeAsync(async () => {
      this._checkBackoff();
      if (!this.isUnlocked()) throw new Refusal('locked', 'Private notes are locked.');
      const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
      const params = meta.params || SCRYPT_PARAMS;
      const passKey = await deriveKeyAsync(passphrase, Buffer.from(meta.salt, 'base64'), params);
      try {
        unsealBuffer(meta.wrappedMaster, passKey, '_vault', 'master').fill(0);
      } catch {
        this._recordFailure();
        throw new Refusal('auth', 'Incorrect passphrase.');
      } finally {
        passKey.fill(0);
      }
      this._failures = 0;
    });
  }

  unlockWithRecoveryKey(recoveryKey) {
    this._checkBackoff();
    if (!this.isInitialised()) throw new Refusal('not_initialised', 'Private vault has not been initialised yet.');
    const cleanHex = String(recoveryKey || '').replace(/[^a-fA-F0-9]/g, '');
    if (cleanHex.length !== KEY_BYTES * 2) {
      this._recordFailure();
      throw new Refusal('auth', 'Recovery key must be 64 hexadecimal characters.');
    }
    const candidate = Buffer.from(cleanHex, 'hex');
    const meta = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
    try {
      const verified = unsealBuffer(meta.check, candidate, '_vault', 'verify').toString('utf8');
      if (verified !== VERIFY_TEXT) throw new Error('check mismatch');
    } catch {
      candidate.fill(0);
      this._recordFailure();
      throw new Refusal('auth', 'Incorrect recovery key.');
    }
    this._setKey(candidate);
    candidate.fill(0);
    return this.status();
  }

  /** Whether the key file that is there belongs to this key. */
  _isKeyFileOf(masterKey) {
    try {
      const { check } = JSON.parse(fs.readFileSync(this.metaPath, 'utf8'));
      return unsealBuffer(check, masterKey, '_vault', 'verify').toString('utf8') === VERIFY_TEXT;
    } catch {
      return false;
    }
  }

  /**
   * Opens private notes with the recovery key, and writes a key file for a new passphrase. `opens` says whether the key
   * opens the notes, or null when there are none, before anything is written. Another key file is kept beside the new one.
   */
  async recoverAsync(recoveryKey, newPassphrase, opens) {
    return this._serializeAsync(async () => {
      this._checkBackoff();
      validatePassphrase(newPassphrase);
      const masterKey = Buffer.from(String(recoveryKey || '').replace(/[^a-fA-F0-9]/g, ''), 'hex');
      try {
        const isSame = masterKey.length === KEY_BYTES && this._isKeyFileOf(masterKey);
        if (masterKey.length !== KEY_BYTES || !(opens(masterKey) ?? isSame)) {
          this._recordFailure();
          throw new Refusal('auth', 'This recovery key does not open your private notes. Nothing was changed.');
        }
        const salt = crypto.randomBytes(SALT_BYTES);
        const passKey = await deriveKeyAsync(newPassphrase, salt, SCRYPT_PARAMS);
        if (this.isInitialised() && !isSame) {
          const aside = path.join(this.privateRoot, `.vault-key.replaced-${Date.now()}.json`);
          fs.copyFileSync(this.metaPath, aside, fs.constants.COPYFILE_EXCL);
        }
        this._writeKeyFile(masterKey, passKey, salt, { isNew: false });
        return this.unlockWithRecoveryKey(masterKey.toString('hex'));
      } finally {
        masterKey.fill(0);
      }
    });
  }

  requireKey() {
    if (!this._key) {
      throw new Refusal('locked', 'Private vault is locked. Unlock it from the host bar first.');
    }
    this._lastTouchedAt = new Date().toISOString();
    this._resetTimer();
    return this._key;
  }

  lock() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    if (this._key) {
      this._key.fill(0);
      this._key = null;
    }
    this._unlockedAt = null;
    return this.status();
  }
}
