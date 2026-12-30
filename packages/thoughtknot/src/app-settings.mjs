#!/usr/bin/env node
// Unified App Settings store for ThoughtKnot.
// Non-secret settings live in `<configDir>/thoughtknot.json` (0600).
// Connector secrets live in `<configDir>/secrets.sealed.json` (0600), sealed with AES-256-GCM.
// One macOS Keychain master key seals them, kept separate from Tier 1 `private/`.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quoteSecurityInteractiveArg, validateKeychainAccount, validateKeychainIdentifier } from './core-security.mjs';
import { sealBuffer, unsealBuffer } from './crypto-vault.mjs';
import { atomicWriteJson, ensureDir } from './intake-validate.mjs';
import { expandHome } from './mcp-html.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { normaliseAlertEmailList } from './watcher-config.mjs';

export const DEFAULT_SETTINGS_KEYCHAIN_SERVICE = 'thoughtknot-settings';
export const LEGACY_SETTINGS_KEYCHAIN_SERVICE = 'thoughtknot-studio-settings';
export const DEFAULT_SETTINGS_KEYCHAIN_ACCOUNT = 'master-key';
export const BUILTIN_SECRET_KEYS = Object.freeze(['fastmailToken', 'sqlcipherToken', 'omlxApiKey']);

const SAFE_SECRET_KEY_RE = /^[A-Za-z][A-Za-z0-9_.-]{1,63}$/;
const SETTINGS_AAD_COLLECTION = '_app_settings';
const SETTINGS_AAD_ID = 'secrets';

const DEFAULT_SETTINGS = Object.freeze({
  vaultRoot: '',
  mcpBridgeJsPath: '',
  sqlcipherUrl: '',
  fastmailSessionUrl: 'https://api.fastmail.com/jmap/session',
  fastmailMailbox: 'References',
  omlxUrl: 'http://127.0.0.1:8080/v1',
  omlxStartupWaitSec: 30,
  tlsCertPath: '',
  tlsKeyPath: '',
  stepInOnDoubleClick: false,
  tier1Markers: [],
  watcherAllowedEmails: [],
  settingsKeychainService: DEFAULT_SETTINGS_KEYCHAIN_SERVICE,
  settingsKeychainAccount: DEFAULT_SETTINGS_KEYCHAIN_ACCOUNT,
  sqlcipherKeychainService: '',
  sqlcipherKeychainAccount: '',
});

const ALLOWED_SETTING_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));

function createMacKeychainProvider(service, account) {
  const safeService = validateKeychainIdentifier(service, { label: 'settingsKeychainService' });
  const safeAccount = validateKeychainAccount(account, { label: 'settingsKeychainAccount' });
  return {
    getKey() {
      if (process.platform !== 'darwin') return null;
      try {
        const b64 = execFileSync('security', ['find-generic-password', '-s', safeService, '-a', safeAccount, '-w'], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
        if (!b64) return null;
        const buf = Buffer.from(b64, 'base64');
        return buf.length === 32 ? buf : null;
      } catch {
        return null;
      }
    },
    setKey(keyBuf) {
      if (process.platform !== 'darwin') {
        throw new Refusal(
          'unavailable',
          'Encrypted app secrets require macOS Keychain (or a configured keyProvider) to store the master key.',
        );
      }
      if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
        throw new Refusal('schema', 'Settings master key must be 32 bytes.');
      }
      const cmd = `add-generic-password -U -s ${quoteSecurityInteractiveArg(safeService, 'settingsKeychainService')} -a ${quoteSecurityInteractiveArg(safeAccount, 'settingsKeychainAccount')} -w ${quoteSecurityInteractiveArg(keyBuf.toString('base64'), 'master key')}\n`;
      execFileSync('security', ['-i'], { input: cmd, stdio: ['pipe', 'ignore', 'pipe'] });
    },
  };
}

function normaliseSettingValue(key, value) {
  if (key === 'stepInOnDoubleClick') {
    if (typeof value !== 'boolean') throw new Refusal('schema', 'stepInOnDoubleClick must be a boolean.');
    return value;
  }
  if (key === 'tier1Markers') {
    if (!Array.isArray(value)) throw new Refusal('schema', 'tier1Markers must be a list of strings.');
    return [...new Set(value.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 100);
  }
  if (key === 'watcherAllowedEmails') return normaliseAlertEmailList(value);
  if (key === 'omlxStartupWaitSec') {
    const n = typeof value === 'string' ? (value.trim() === '' ? NaN : Number(value.trim())) : Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 120) {
      throw new Refusal('schema', 'omlxStartupWaitSec must be a whole number between 0 and 120 seconds.');
    }
    return n;
  }
  if (key === 'settingsKeychainService') return validateKeychainIdentifier(value, { label: key });
  if (key === 'sqlcipherKeychainService') return validateKeychainIdentifier(value, { label: key, allowEmpty: true });
  if (key === 'settingsKeychainAccount') return validateKeychainAccount(value, { label: key });
  if (key === 'sqlcipherKeychainAccount') return validateKeychainAccount(value, { label: key, allowEmpty: true });
  if (typeof value !== 'string') throw new Refusal('schema', `Setting "${key}" must be text.`);
  return value.trim();
}

export class AppSettingsStore {
  constructor({
    configDir = path.join(os.homedir(), '.config', 'thoughtknot'),
    homeDir = os.homedir(),
    keyProvider = null,
  } = {}) {
    this.homeDir = homeDir;
    this.configDir = path.resolve(expandHome(configDir, homeDir));
    this.settingsPath = path.join(this.configDir, 'thoughtknot.json');
    this.secretsPath = path.join(this.configDir, 'secrets.sealed.json');
    this._customKeyProvider = keyProvider;
  }

  _provider() {
    if (this._customKeyProvider) return this._customKeyProvider;
    const cfg = this.getSettings();
    return createMacKeychainProvider(
      cfg.settingsKeychainService || DEFAULT_SETTINGS_KEYCHAIN_SERVICE,
      cfg.settingsKeychainAccount || DEFAULT_SETTINGS_KEYCHAIN_ACCOUNT,
    );
  }

  _getExistingMasterKey() {
    const key = this._provider().getKey();
    if (!key) return null;
    if (!Buffer.isBuffer(key) || key.length !== 32) {
      throw new Refusal('crypto', 'App settings master key must be a 32-byte Buffer.');
    }
    return key;
  }

  _ensureMasterKey() {
    const existing = this._getExistingMasterKey();
    if (existing) return existing;
    const fresh = crypto.randomBytes(32);
    this._provider().setKey(fresh);
    return fresh;
  }

  getSettings() {
    let raw = {};
    if (fs.existsSync(this.settingsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
        if (isPlainObject(parsed)) raw = parsed;
      } catch (err) {
        if (err instanceof SyntaxError) {
          throw new Refusal('unavailable', `Corrupt JSON in ${this.settingsPath}.`);
        }
        throw err;
      }
    }
    const merged = { ...DEFAULT_SETTINGS };
    for (const key of ALLOWED_SETTING_KEYS) {
      if (raw[key] !== undefined) merged[key] = raw[key];
    }
    for (const k of [
      'settingsKeychainService',
      'settingsKeychainAccount',
      'sqlcipherKeychainService',
      'sqlcipherKeychainAccount',
    ]) {
      merged[k] = normaliseSettingValue(k, merged[k]);
    }
    return {
      ...merged,
      resolvedVaultRoot: merged.vaultRoot ? expandHome(merged.vaultRoot, this.homeDir) : '',
      resolvedMcpBridgeJsPath: merged.mcpBridgeJsPath ? expandHome(merged.mcpBridgeJsPath, this.homeDir) : '',
      resolvedTlsCertPath: merged.tlsCertPath ? expandHome(merged.tlsCertPath, this.homeDir) : '',
      resolvedTlsKeyPath: merged.tlsKeyPath ? expandHome(merged.tlsKeyPath, this.homeDir) : '',
    };
  }

  updateSettings(patch) {
    if (!isPlainObject(patch)) throw new Refusal('schema', 'Settings update must be an object.');
    const cur = this.getSettings();
    const next = {};
    for (const key of ALLOWED_SETTING_KEYS) next[key] = cur[key];
    for (const [key, value] of Object.entries(patch)) {
      if (!ALLOWED_SETTING_KEYS.has(key)) {
        throw new Refusal('schema', `Unknown non-secret setting key: ${key}`);
      }
      if (value === undefined || value === null) continue;
      next[key] = normaliseSettingValue(key, value);
    }
    ensureDir(this.configDir, 0o700);
    atomicWriteJson(this.settingsPath, next, 0o600);
    return this.getSettings();
  }

  _readSecretsMap() {
    if (!fs.existsSync(this.secretsPath)) return {};
    const key = this._getExistingMasterKey();
    if (!key) {
      throw new Refusal('locked', 'Encrypted app secrets exist, but the master key is unavailable in Keychain.');
    }
    let env;
    try {
      env = JSON.parse(fs.readFileSync(this.secretsPath, 'utf8'));
    } catch (err) {
      if (err instanceof SyntaxError) throw new Refusal('unavailable', 'Corrupt encrypted app secrets file.');
      throw err;
    }
    const plain = unsealBuffer(env, key, SETTINGS_AAD_COLLECTION, SETTINGS_AAD_ID);
    const parsed = JSON.parse(plain.toString('utf8'));
    return isPlainObject(parsed?.entries) ? parsed.entries : {};
  }

  _writeSecretsMap(entries) {
    const key = this._ensureMasterKey();
    const payload = { version: 1, updatedAt: new Date().toISOString(), entries };
    const env = sealBuffer(Buffer.from(JSON.stringify(payload), 'utf8'), key, SETTINGS_AAD_COLLECTION, SETTINGS_AAD_ID);
    ensureDir(this.configDir, 0o700);
    atomicWriteJson(this.secretsPath, env, 0o600);
  }

  getSecret(name) {
    if (!SAFE_SECRET_KEY_RE.test(String(name || ''))) {
      throw new Refusal('schema', `Invalid secret key name: ${String(name)}`);
    }
    if (!fs.existsSync(this.secretsPath)) return '';
    const entries = this._readSecretsMap();
    const hit = entries[name];
    return typeof hit?.value === 'string' ? hit.value : '';
  }

  setSecret(name, value) {
    if (!SAFE_SECRET_KEY_RE.test(String(name || ''))) {
      throw new Refusal('schema', `Invalid secret key name: ${String(name)}`);
    }
    const clean = String(value ?? '').trim();
    if (!clean) throw new Refusal('schema', `Secret "${name}" cannot be empty (use deleteSecret to clear it).`);
    const entries = fs.existsSync(this.secretsPath) ? this._readSecretsMap() : {};
    entries[name] = { value: clean, updatedAt: new Date().toISOString() };
    this._writeSecretsMap(entries);
    return { key: name, configured: true, updatedAt: entries[name].updatedAt };
  }

  deleteSecret(name) {
    if (!SAFE_SECRET_KEY_RE.test(String(name || ''))) {
      throw new Refusal('schema', `Invalid secret key name: ${String(name)}`);
    }
    if (!fs.existsSync(this.secretsPath)) return { key: name, configured: false };
    const entries = this._readSecretsMap();
    if (!Object.prototype.hasOwnProperty.call(entries, name)) return { key: name, configured: false };
    delete entries[name];
    this._writeSecretsMap(entries);
    return { key: name, configured: false };
  }

  listSecretStatus() {
    let entries = {};
    let locked = false;
    if (fs.existsSync(this.secretsPath)) {
      try {
        entries = this._readSecretsMap();
      } catch (err) {
        if (err instanceof Refusal && err.code === 'locked') locked = true;
        else throw err;
      }
    }
    const names = [...new Set([...BUILTIN_SECRET_KEYS, ...Object.keys(entries)])];
    const secrets = {};
    for (const k of names) {
      const hit = entries[k];
      secrets[k] = {
        configured: Boolean(hit && typeof hit.value === 'string' && hit.value.length > 0),
        updatedAt: hit?.updatedAt || null,
      };
    }
    return { locked, hasSealedFile: fs.existsSync(this.secretsPath), secrets };
  }

  getPublicSnapshot() {
    const settings = this.getSettings();
    const secretState = this.listSecretStatus();
    return {
      storage: 'sealed_app_settings',
      settingsFile: this.settingsPath,
      secretsFile: this.secretsPath,
      keychainService: settings.settingsKeychainService,
      keychainAccount: settings.settingsKeychainAccount,
      locked: secretState.locked,
      hasSealedFile: secretState.hasSealedFile,
      settings,
      secrets: secretState.secrets,
    };
  }

  applyUpdate({ settings = null, secrets = null, clearSecrets = null } = {}) {
    if (settings !== null && settings !== undefined) this.updateSettings(settings);
    if (Array.isArray(clearSecrets)) {
      for (const key of clearSecrets) this.deleteSecret(String(key));
    }
    if (isPlainObject(secrets)) {
      for (const [key, val] of Object.entries(secrets)) {
        const clean = String(val ?? '').trim();
        if (clean) this.setSecret(key, clean);
      }
    }
    return this.getPublicSnapshot();
  }
}

export function buildAppSettingsStatus(appSettings) {
  if (!appSettings) return null;
  try {
    const pub = appSettings.getPublicSnapshot();
    return {
      storage: pub.storage,
      locked: pub.locked,
      hasSealedFile: Boolean(pub.hasSealedFile),
      tlsConfigured: Boolean(pub.settings.tlsCertPath && pub.settings.tlsKeyPath),
      stepInOnDoubleClick: Boolean(pub.settings.stepInOnDoubleClick),
      fastmailMailbox: pub.settings.fastmailMailbox,
      fastmailSessionUrl: pub.settings.fastmailSessionUrl,
      sqlcipherUrl: pub.settings.sqlcipherUrl,
      omlxUrl: pub.settings.omlxUrl,
      omlxStartupWaitSec: pub.settings.omlxStartupWaitSec,
      fastmailConfigured: Boolean(pub.secrets?.fastmailToken?.configured),
      sqlcipherConfigured: Boolean(pub.secrets?.sqlcipherToken?.configured),
      omlxConfigured: Boolean(pub.secrets?.omlxApiKey?.configured),
    };
  } catch {
    return null;
  }
}

export async function runAppSettingsCli(argv) {
  const cmd = argv[0] || 'show';
  let configDir = path.join(os.homedir(), '.config', 'thoughtknot');
  let useStdin = false;
  let keyName = '';
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--config-dir') configDir = argv[++i];
    else if (argv[i] === '--stdin') useStdin = true;
    else if (!keyName && !argv[i].startsWith('-')) keyName = argv[i];
  }
  const store = new AppSettingsStore({ configDir });
  if (cmd === 'show') {
    console.log(JSON.stringify(store.getPublicSnapshot(), null, 2));
    return 0;
  }
  if (cmd === 'set-secret') {
    if (!keyName || !useStdin) {
      console.error('Usage: printf "%s" "<secret>" | node src/app-settings.mjs set-secret <name> --stdin');
      return 2;
    }
    const raw = fs.readFileSync(0, 'utf8').trim();
    const res = store.setSecret(keyName, raw);
    console.log(JSON.stringify(res, null, 2));
    return 0;
  }
  if (cmd === 'delete-secret') {
    if (!keyName) {
      console.error('Usage: node src/app-settings.mjs delete-secret <name>');
      return 2;
    }
    console.log(JSON.stringify(store.deleteSecret(keyName), null, 2));
    return 0;
  }
  console.error('Usage: node src/app-settings.mjs [show | set-secret <name> --stdin | delete-secret <name>]');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runAppSettingsCli(process.argv.slice(2))
    .then((code) => {
      if (code) process.exit(code);
    })
    .catch((err) => {
      console.error(
        err instanceof Refusal ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err),
      );
      process.exit(1);
    });
}
