// WebAuthn Passkeys storage, AAGUID provider lookup, and host/RP ID context resolution.
// Persists ONLY public keys and metadata in <configDir>/passkeys.json (mode 0600, atomic write).
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { atomicWriteJson } from './intake-validate.mjs';
import { Refusal } from './schema.mjs';

export const PASSKEYS_FILENAME = 'passkeys.json';
export const RP_NAME = 'ThoughtKnot';
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const ZERO_AAGUID = '00000000-0000-0000-0000-000000000000';

export const AAGUID_LABELS = Object.freeze({
  'bada5566-a7aa-401f-bd96-45619a55120d': '1Password',
  'fbfc3007-154e-4ecc-8c0b-6e020557d7bd': 'iCloud Keychain',
  'dd4ec289-e01d-41c9-bb89-70fa845d4bf2': 'Apple Passwords',
  'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4': 'Google Password Manager',
  'd548826e-79b4-db40-a3d8-11116f7e8349': 'Bitwarden',
});

export function isValidBase64Url(value) {
  return typeof value === 'string' && value.length > 0 && value.length % 4 !== 1 && /^[A-Za-z0-9_-]+$/.test(value);
}

export function lookupProviderLabel(aaguid) {
  const key = String(aaguid || '').toLowerCase();
  if (!key || key === ZERO_AAGUID) return 'Unknown passkey provider';
  return AAGUID_LABELS[key] || 'Unknown passkey provider';
}

export function defaultPasskeyName(aaguid) {
  const key = String(aaguid || '').toLowerCase();
  if (!key || key === ZERO_AAGUID) return 'Passkey';
  return AAGUID_LABELS[key] || 'Unknown passkey provider';
}

function isRequestHttps(req) {
  return Boolean(req.socket?.encrypted) || req.headers['x-forwarded-proto'] === 'https';
}

export function resolveWebAuthnContext(req) {
  const isHttps = isRequestHttps(req);
  const rawHost = String(req.headers.host || '').trim();
  if (!rawHost) {
    return { supported: false, reason: 'Missing Host header; open http://localhost:8787 for Passkeys.' };
  }
  const proto = isHttps ? 'https' : 'http';
  let parsed;
  try {
    parsed = new URL(`${proto}://${rawHost}`);
  } catch {
    return { supported: false, reason: 'Invalid Host header; open http://localhost:8787 for Passkeys.' };
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const portSuffix = parsed.port ? `:${parsed.port}` : '';
  if (net.isIP(hostname) !== 0) {
    return {
      supported: false,
      reason: `Passkeys cannot use IP address ${hostname}. Open http://localhost${portSuffix || ':8787'} for Passkeys.`,
    };
  }
  if (hostname === 'localhost') {
    return { supported: true, rpId: 'localhost', origin: parsed.origin };
  }
  if (hostname.endsWith('.ts.net')) {
    if (!isHttps) {
      return {
        supported: false,
        reason: `Passkeys on ${hostname} require HTTPS. Open https://${hostname}${portSuffix} or http://localhost${portSuffix || ':8787'}.`,
      };
    }
    return { supported: true, rpId: hostname, origin: parsed.origin };
  }
  return {
    supported: false,
    reason: `Passkeys are supported only on localhost or HTTPS *.ts.net hosts (got ${hostname}).`,
  };
}

function createInitialState() {
  return {
    userId: crypto.randomBytes(32).toString('base64url'),
    userName: 'owner',
    userDisplayName: 'ThoughtKnot Owner',
    credentials: [],
  };
}

export class PasskeyStore {
  constructor(configDir) {
    this.configDir = path.resolve(configDir);
    this.filePath = path.join(this.configDir, PASSKEYS_FILENAME);
    this._state = null;
  }

  _load() {
    if (this._state) return this._state;
    if (!fs.existsSync(this.filePath)) {
      this._state = createInitialState();
      return this._state;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      const userId = isValidBase64Url(parsed?.userId) ? parsed.userId : crypto.randomBytes(32).toString('base64url');
      this._state = {
        userId,
        userName: typeof parsed?.userName === 'string' && parsed.userName.trim() ? parsed.userName.trim() : 'owner',
        userDisplayName:
          typeof parsed?.userDisplayName === 'string' && parsed.userDisplayName.trim()
            ? parsed.userDisplayName.trim()
            : 'ThoughtKnot Owner',
        credentials: Array.isArray(parsed?.credentials) ? parsed.credentials : [],
      };
      return this._state;
    } catch {
      throw new Refusal('unavailable', 'Unable to read passkeys.json.');
    }
  }

  _save() {
    atomicWriteJson(this.filePath, this._load(), 0o600);
  }

  getState() {
    return this._load();
  }

  toPublicCredential(cred) {
    return {
      id: cred.id,
      passkeyUserId: cred.passkeyUserId,
      credentialType: cred.credentialType || 'public-key',
      credentialDeviceType: cred.credentialDeviceType || 'singleDevice',
      credentialBackedUp: Boolean(cred.credentialBackedUp),
      aaguid: cred.aaguid || ZERO_AAGUID,
      providerLabel: lookupProviderLabel(cred.aaguid),
      name: cred.name || defaultPasskeyName(cred.aaguid),
      transports: Array.isArray(cred.transports) ? cred.transports : [],
      registeredAt: cred.registeredAt || 0,
      lastUsedAt: cred.lastUsedAt ?? null,
      counter: Number(cred.counter || 0),
    };
  }

  listPublic() {
    return this._load().credentials.map((c) => this.toPublicCredential(c));
  }

  count() {
    return this._load().credentials.length;
  }

  hasPasskeys() {
    return this.count() > 0;
  }

  findById(id) {
    return this._load().credentials.find((c) => c.id === id) || null;
  }

  add(credential) {
    const state = this._load();
    if (state.credentials.some((c) => c.id === credential.id)) {
      throw new Refusal('already_exists', 'This passkey is already registered.');
    }
    state.credentials.push(credential);
    this._save();
    return this.toPublicCredential(credential);
  }

  rename(id, name) {
    const clean = String(name || '')
      .trim()
      .slice(0, 80);
    if (!clean) throw new Refusal('schema', 'Passkey name cannot be empty.');
    const cred = this.findById(id);
    if (!cred) throw new Refusal('not_found', 'Passkey not found.');
    cred.name = clean;
    this._save();
    return this.toPublicCredential(cred);
  }

  remove(id) {
    const state = this._load();
    const idx = state.credentials.findIndex((c) => c.id === id);
    if (idx < 0) throw new Refusal('not_found', 'Passkey not found.');
    state.credentials.splice(idx, 1);
    this._save();
    return state.credentials.map((c) => c.id);
  }

  recordUse(id, newCounter) {
    const cred = this.findById(id);
    if (!cred) throw new Refusal('not_found', 'Passkey not found.');
    if (typeof newCounter === 'number' && Number.isFinite(newCounter)) cred.counter = newCounter;
    cred.lastUsedAt = Date.now();
    this._save();
  }
}
