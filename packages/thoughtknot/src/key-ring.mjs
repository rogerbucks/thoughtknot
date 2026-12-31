// HKDF subkey derivation, instant Tier 1 passphrase rotation, and pluggable Tier 2 key providers.
// Keeps Tier 1 DEKs wrapped in PrivateKeyRing and isolates db_key, blob_key, and blob_id_key.

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { quoteSecurityInteractiveArg, validateKeychainAccount, validateKeychainIdentifier } from './core-security.mjs';
import { PrivateKeyRing, deriveKeyAsync, sealBuffer, unsealBuffer } from './crypto-vault.mjs';
import { Refusal } from './schema.mjs';

const KEY_BYTES = 32;
const SALT_BYTES = 32;
const MIN_PASSPHRASE_LENGTH = 14;
const VERIFY_TEXT = 'thoughtknot-vault-key-check-v1';
const SCRYPT_PARAMS = Object.freeze({ N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const VALID_TIERS = new Set(['tier1_private', 'tier2_research']);
const HEX64_RE = /^[a-fA-F0-9]{64}$/;

/** Validates and normalises a 64-hex (32-byte) key string. */
export function parseHexKey(raw, label = 'key') {
  const clean = String(raw ?? '').trim();
  if (!HEX64_RE.test(clean)) {
    throw new Refusal('auth', `${label} must be 64 hexadecimal characters (32 bytes).`);
  }
  return Buffer.from(clean, 'hex');
}

/** Derives three isolated 32-byte subkeys (dbKey, blobKey, blobIdKey) from a 32-byte master DEK through RFC 5869 HKDF. */
export function deriveSubkeys(masterDek, tier = 'tier1_private') {
  if (!Buffer.isBuffer(masterDek) || masterDek.length !== KEY_BYTES) {
    throw new Refusal('auth', 'Master DEK must be a 32-byte Buffer.');
  }
  if (!VALID_TIERS.has(tier)) {
    throw new Refusal('schema', `Unknown privacy tier for key derivation: ${String(tier)}`);
  }
  const emptySalt = Buffer.alloc(0);
  const derive = (purpose) =>
    Buffer.from(
      crypto.hkdfSync('sha256', masterDek, emptySalt, Buffer.from(`thoughtknot:${tier}:${purpose}:v1`), KEY_BYTES),
    );

  const dbKey = derive('db_key');
  const blobKey = derive('blob_key');
  const blobIdKey = derive('blob_id_key');
  const dbKeyHex = dbKey.toString('hex');

  return {
    tier,
    dbKey,
    dbKeyHex,
    blobKey,
    blobIdKey,
    zeroize() {
      dbKey.fill(0);
      blobKey.fill(0);
      blobIdKey.fill(0);
    },
  };
}

/** Re-wraps the existing Tier 1 master DEK under a new passphrase without re-encrypting the DB or blobs. */
export function rotatePrivatePassphrase(privateRoot, { currentPassphrase, recoveryKey, newPassphrase } = {}) {
  if (typeof newPassphrase !== 'string' || newPassphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Refusal('auth', `New passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const metaPath = path.join(path.resolve(privateRoot), '.vault-key.json');
  if (!fs.existsSync(metaPath)) {
    throw new Refusal('not_initialised', 'Private vault has not been initialised yet.');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  let masterKey = null;

  try {
    if (typeof currentPassphrase === 'string' && currentPassphrase.length > 0) {
      const oldSalt = Buffer.from(meta.salt, 'base64');
      const params = meta.params || SCRYPT_PARAMS;
      const oldPassKey = crypto.scryptSync(currentPassphrase, oldSalt, KEY_BYTES, {
        N: params.N,
        r: params.r,
        p: params.p,
        maxmem: params.maxmem || 64 * 1024 * 1024,
      });
      try {
        masterKey = unsealBuffer(meta.wrappedMaster, oldPassKey, '_vault', 'master');
      } finally {
        oldPassKey.fill(0);
      }
    } else if (typeof recoveryKey === 'string' && recoveryKey.length > 0) {
      const cleanHex = recoveryKey.replace(/[^a-fA-F0-9]/g, '');
      masterKey = parseHexKey(cleanHex, 'Recovery key');
    } else {
      throw new Refusal('auth', 'Provide currentPassphrase or recoveryKey to rotate the passphrase.');
    }

    const verified = unsealBuffer(meta.check, masterKey, '_vault', 'verify').toString('utf8');
    if (verified !== VERIFY_TEXT) throw new Error('check mismatch');

    const newSalt = crypto.randomBytes(SALT_BYTES);
    const newPassKey = crypto.scryptSync(newPassphrase, newSalt, KEY_BYTES, SCRYPT_PARAMS);
    let wrappedMaster;
    try {
      wrappedMaster = sealBuffer(masterKey, newPassKey, '_vault', 'master');
    } finally {
      newPassKey.fill(0);
    }

    const updated = {
      ...meta,
      params: { N: SCRYPT_PARAMS.N, r: SCRYPT_PARAMS.r, p: SCRYPT_PARAMS.p },
      salt: newSalt.toString('base64'),
      wrappedMaster,
      rotatedAt: new Date().toISOString(),
    };
    const tmpPath = `${metaPath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    fs.writeFileSync(tmpPath, `${JSON.stringify(updated, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmpPath, metaPath);
    return { rotatedAt: updated.rotatedAt };
  } catch (err) {
    if (err instanceof Refusal) throw err;
    throw new Refusal('auth', 'Could not verify existing credentials for passphrase rotation.');
  } finally {
    if (masterKey) masterKey.fill(0);
  }
}

/** Asks for the passphrase again while the notes are open. A wrong one counts as it does when they are opened. */
export const checkPassphrase = (ring, passphrase) =>
  ring._serializeAsync(async () => {
    ring._checkBackoff();
    if (!ring.isUnlocked()) throw new Refusal('locked', 'Private notes are locked.');
    const meta = JSON.parse(fs.readFileSync(ring.metaPath, 'utf8'));
    const passKey = await deriveKeyAsync(passphrase, Buffer.from(meta.salt, 'base64'), meta.params || SCRYPT_PARAMS);
    try {
      unsealBuffer(meta.wrappedMaster, passKey, '_vault', 'master').fill(0);
    } catch {
      ring._recordFailure();
      throw new Refusal('auth', 'Incorrect passphrase.');
    } finally {
      passKey.fill(0);
    }
    ring._failures = 0;
  });

/** Key provider for CI and automated tests: reads a 64-hex key from an environment variable or explicit testKey. */
export class EnvKeyProvider {
  constructor({ envVar = 'THOUGHTKNOT_RESEARCH_KEY', keyHex = null, env = process.env } = {}) {
    this.kind = 'env';
    this.envVar = envVar;
    this._keyHex = keyHex;
    this._env = env;
  }

  getMasterKey() {
    const raw = this._keyHex ?? this._env[this.envVar];
    if (!raw) {
      throw new Refusal('auth', `Tier 2 key not found in ${this.envVar}.`);
    }
    return parseHexKey(raw, this.envVar);
  }
}

export const LEGACY_RESEARCH_KEYCHAIN_SERVICE = 'thoughtknot.studio.research';

/** Key provider for macOS production hosts: stores and retrieves the Tier 2 key in the macOS Keychain. */
export class MacOsKeychainProvider {
  constructor({ service = 'thoughtknot.research', account = 'default', execFileImpl = execFileSync } = {}) {
    this.kind = 'macos-keychain';
    this.service = validateKeychainIdentifier(service, { label: 'Keychain service' });
    this.account = validateKeychainAccount(account, { label: 'Keychain account' });
    this._execFile = execFileImpl;
  }

  /** Returns the stored key, or null when the Keychain has no such item. Any other failure is refused. */
  findMasterKey() {
    try {
      const stdout = this._execFile(
        'security',
        ['find-generic-password', '-a', this.account, '-s', this.service, '-w'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      return parseHexKey(stdout, `macOS Keychain (${this.service})`);
    } catch (err) {
      const stderr = String(err?.stderr || err?.message || '');
      if (err?.status === 44 || /could not be found/i.test(stderr)) return null;
      throw new Refusal('auth', `Could not read Tier 2 key from macOS Keychain (${this.service}).`);
    }
  }

  storeMasterKey(key) {
    try {
      const cmd = `add-generic-password -U -a ${quoteSecurityInteractiveArg(this.account, 'Keychain account')} -s ${quoteSecurityInteractiveArg(this.service, 'Keychain service')} -w ${quoteSecurityInteractiveArg(key.toString('hex'), 'master key')}\n`;
      this._execFile('security', ['-i'], {
        input: cmd,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch {
      throw new Refusal('auth', `Could not store Tier 2 key in macOS Keychain (${this.service}).`);
    }
  }

  getMasterKey({ createIfMissing = true } = {}) {
    const found = this.findMasterKey();
    if (found) return found;
    if (!createIfMissing) {
      throw new Refusal('auth', `Could not read Tier 2 key from macOS Keychain (${this.service}).`);
    }
    const fresh = crypto.randomBytes(KEY_BYTES);
    try {
      this.storeMasterKey(fresh);
    } catch (err) {
      fresh.fill(0);
      throw err;
    }
    return fresh;
  }
}

/** Selects the Tier 2 key provider: macos-keychain on macOS by default, or env/test-key in CI and tests. */
export function createResearchKeyProvider({ kind = null, ...opts } = {}) {
  const chosen =
    kind ||
    (opts.keyHex || (opts.env || process.env)[opts.envVar || 'THOUGHTKNOT_RESEARCH_KEY']
      ? 'env'
      : process.platform === 'darwin' && (opts.env || process.env).THOUGHTKNOT_DISABLE_KEYCHAIN !== '1'
        ? 'macos-keychain'
        : 'env');
  if (chosen === 'env' || chosen === 'test-key') return new EnvKeyProvider(opts);
  if (chosen === 'macos-keychain') return new MacOsKeychainProvider(opts);
  throw new Refusal('schema', `Unknown Tier 2 key provider kind: ${String(chosen)}`);
}

export { PrivateKeyRing };
