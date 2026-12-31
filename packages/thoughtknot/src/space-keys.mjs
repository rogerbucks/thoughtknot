// The app key, and each new workspace's own key wrapped by it (#3553). The first workspace keeps the key that it has
// (src/key-ring.mjs) and is never opened with anything from here.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { quoteSecurityInteractiveArg } from './core-security.mjs';
import { sealBuffer, unsealBuffer } from './crypto-vault.mjs';
import { MacOsKeychainProvider, parseHexKey } from './key-ring.mjs';
import { resolveConfigDir } from './mcp-html.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import {
  assertSpaceCode,
  needsRepair,
  readJsonIfThere,
  resolveSpacesRoot,
  spacePaths,
  syncFolder,
  writeJsonSafely,
} from './space-files.mjs';

const KEY_BYTES = 32;
const KEY_FILE_FORMAT = 'thoughtknot-space-key-v1';
const APP_KEYCHAIN_SERVICE = 'thoughtknot.app';
const APP_KEYCHAIN_ACCOUNT = 'spaces';

const part = (appKey, purpose, bytes = KEY_BYTES) =>
  Buffer.from(crypto.hkdfSync('sha256', appKey, Buffer.alloc(0), `thoughtknot:app:${purpose}:v1`, bytes));

/** A short name for the app key that says nothing about the key. It is in the list and in every wrap. */
export function appKeyId(appKey) {
  return part(appKey, 'id', 8).toString('hex');
}

/** Seals the list, so that a line changed by hand, such as who may use a workspace, is noticed. */
export function sealOfList(appKey, text) {
  const key = part(appKey, 'list');
  try {
    return crypto.createHmac('sha256', key).update(text).digest('hex');
  } finally {
    key.fill(0);
  }
}

/** Keeps the app key in the Keychain. A key that is there is never replaced: `add` runs without `-U`. */
export class KeychainAppKey {
  constructor({ execFileImpl = execFileSync } = {}) {
    this._execFile = execFileImpl;
    this._reader = new MacOsKeychainProvider({
      service: APP_KEYCHAIN_SERVICE,
      account: APP_KEYCHAIN_ACCOUNT,
      execFileImpl,
    });
  }

  find() {
    try {
      return this._reader.findMasterKey();
    } catch {
      throw new Refusal('unavailable', "The app key in the Keychain can't be read.");
    }
  }

  add(key) {
    const arg = (value) => quoteSecurityInteractiveArg(value, 'app key');
    const line = `add-generic-password -a ${arg(APP_KEYCHAIN_ACCOUNT)} -s ${arg(APP_KEYCHAIN_SERVICE)} -w ${arg(key.toString('hex'))}\n`;
    try {
      this._execFile('security', ['-i'], { input: line, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    } catch {
      throw new Refusal('unavailable', "The app key can't be saved in the Keychain.");
    }
  }
}

/** Keeps the app key in a file. For TEST and the automated tests, which have no Keychain. */
export class FileAppKey {
  constructor({ filePath }) {
    this.filePath = filePath;
  }

  find() {
    try {
      return parseHexKey(fs.readFileSync(this.filePath, 'utf8'), 'App key file');
    } catch (err) {
      if (err?.code === 'ENOENT') return null;
      throw new Refusal('unavailable', "The app key file can't be read.");
    }
  }

  add(key) {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Written whole beside it first, so a stop never leaves half a key. A link never replaces a key that is there.
    const made = `${this.filePath}.${crypto.randomUUID()}`;
    try {
      fs.writeFileSync(made, `${key.toString('hex')}\n`, { mode: 0o600, flag: 'wx', flush: true });
      fs.linkSync(made, this.filePath);
      syncFolder(dir);
    } finally {
      fs.rmSync(made, { force: true });
    }
  }
}

export function createAppKeyStore({ configDir, env = process.env, platform = process.platform, execFileImpl } = {}) {
  if (platform === 'darwin' && env.THOUGHTKNOT_DISABLE_KEYCHAIN !== '1') return new KeychainAppKey({ execFileImpl });
  return new FileAppKey({ filePath: path.join(configDir, 'app.key') });
}

/** Where everything about the workspaces is, for each program of the app. `app` in the other files is this. */
export function appPlaces({ homeDir = os.homedir(), env = process.env, platform, configDir: given } = {}) {
  const configDir = given || resolveConfigDir(homeDir, env);
  // A copy of the app with its own settings folder keeps its workspaces in there, away from the real ones.
  const isOwn = env.THOUGHTKNOT_CONFIG_DIR || path.resolve(configDir) !== path.resolve(resolveConfigDir(homeDir, env));
  const spacesRoot = isOwn ? path.join(configDir, 'spaces') : resolveSpacesRoot(homeDir);
  return { configDir, spacesRoot, keyStore: createAppKeyStore({ configDir, env, platform }) };
}

const pluginSecretPath = (configDir) => path.join(configDir, 'plugin-connection.json');

/** Puts the secret of the Antigravity plugin where the installed plugin finds it, so there is nothing to paste. */
export function writePluginSecret(configDir, secret) {
  fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  writeJsonSafely(pluginSecretPath(configDir), { secret });
}

export function readPluginSecret(configDir) {
  try {
    return readJsonIfThere(pluginSecretPath(configDir))?.secret ?? null;
  } catch {
    return null;
  }
}

/** Returns the app key that the list was made with. Another key, or none, is a repair and never a reason for a new one. */
export function requireAppKey(store, expectedId) {
  const key = store.find();
  if (!key) throw needsRepair('app-key', 'The app key is missing. Type its recovery key to open your workspaces.');
  if (appKeyId(key) === expectedId) return key;
  key.fill(0);
  throw needsRepair('app-key', 'This is not the app key that your workspaces were made with.');
}

/** Makes the app key when there is none. Call it inside withListLock, and only when no list exists. */
export function findOrMakeAppKey(store) {
  const found = store.find();
  if (found) return found;
  const fresh = crypto.randomBytes(KEY_BYTES);
  try {
    store.add(fresh);
    const kept = store.find();
    if (!kept || !crypto.timingSafeEqual(kept, fresh)) {
      kept?.fill(0);
      throw new Refusal('unavailable', 'The new app key was not saved. Nothing was made.');
    }
    return kept;
  } finally {
    fresh.fill(0);
  }
}

function sealWith(appKey, purpose, code, buf) {
  const key = part(appKey, purpose);
  try {
    return sealBuffer(buf, key, '_space', `${assertSpaceCode(code)}:${purpose}`);
  } finally {
    key.fill(0);
  }
}

function unsealWith(appKey, purpose, code, envelope) {
  const key = part(appKey, purpose);
  try {
    return unsealBuffer(envelope, key, '_space', `${assertSpaceCode(code)}:${purpose}`);
  } finally {
    key.fill(0);
  }
}

export function sealSpaceName(appKey, code, name) {
  return sealWith(appKey, 'name', code, Buffer.from(name, 'utf8'));
}

export function openSpaceName(appKey, code, sealed) {
  return unsealWith(appKey, 'name', code, sealed).toString('utf8');
}

/** The mail and alert settings of a workspace (space-settings.mjs). */
export function sealSpaceSettings(appKey, code, settings) {
  return sealWith(appKey, 'settings', code, Buffer.from(JSON.stringify(settings), 'utf8'));
}

export function openSpaceSettings(appKey, code, sealed) {
  return JSON.parse(unsealWith(appKey, 'settings', code, sealed).toString('utf8'));
}

/** Keeps the key of a workspace in its folder, wrapped by this app key. */
export function wrapSpaceKey(root, code, appKey, key) {
  writeJsonSafely(spacePaths(root).key, {
    format: KEY_FILE_FORMAT,
    code,
    appKeyId: appKeyId(appKey),
    research: sealWith(appKey, 'research-key', code, key),
  });
}

/** Makes a workspace's research key and keeps it, wrapped, in its folder. Refuses when a key file is there. */
export function makeSpaceKey(root, code, appKey) {
  const { key: filePath } = spacePaths(root);
  if (fs.existsSync(filePath)) throw new Refusal('already_exists', 'This workspace already has a key.');
  const fresh = crypto.randomBytes(KEY_BYTES);
  wrapSpaceKey(root, code, appKey, fresh);
  const kept = readSpaceKey(root, code, appKey);
  const same = crypto.timingSafeEqual(kept, fresh);
  fresh.fill(0);
  if (same) return kept;
  kept.fill(0);
  throw new Refusal('unavailable', 'The key of the new workspace was not saved.');
}

/** The wrap is tied to the code, so a key file from another folder is refused. */
export function readSpaceKey(root, code, appKey) {
  let file;
  try {
    file = readJsonIfThere(spacePaths(root).key);
  } catch {
    throw needsRepair('key', "The key file of this workspace can't be read.");
  }
  if (!file) throw needsRepair('key', 'The key file of this workspace is missing.');
  if (!isPlainObject(file) || file.format !== KEY_FILE_FORMAT || file.code !== code) {
    throw needsRepair('key', 'The key file in this folder is damaged or is from another workspace.');
  }
  if (file.appKeyId !== appKeyId(appKey)) {
    throw needsRepair('app-key', 'This workspace was made with another app key.');
  }
  let key;
  try {
    key = unsealWith(appKey, 'research-key', code, file.research);
  } catch {
    throw needsRepair('key', 'The key file of this workspace is damaged.');
  }
  if (key.length === KEY_BYTES) return key;
  key.fill(0);
  throw needsRepair('key', 'The key file of this workspace is damaged.');
}
