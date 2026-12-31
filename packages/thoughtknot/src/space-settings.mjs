// The mail and alert settings of each workspace beside the first one (#3553), in a file that older versions don't know. All
// of it is sealed with the app key, because a mailbox or an address can name a client. What isn't set here is not set at
// all: it never comes from the first workspace, which keeps its settings where they were.
import fs from 'node:fs';
import path from 'node:path';
import { Refusal, isPlainObject } from './schema.mjs';
import { readJsonIfThere, writeJsonSafely } from './space-files.mjs';
import { openSpaceSettings, requireAppKey, sealSpaceSettings } from './space-keys.mjs';
import { requireSpaceList } from './space-list.mjs';
import { withListLock } from './space-locks.mjs';
import { normaliseAlertEmailList } from './watcher-config.mjs';

const FORMAT = 'thoughtknot-space-settings-v1';
const MOST = 500;

const text = (value) => {
  if (typeof value !== 'string' || value.length > MOST)
    throw new Refusal('schema', 'This setting must be a short text.');
  return value.trim();
};
/** What each workspace has of its own, and how it is checked. */
const OWN = Object.freeze({ fastmailMailbox: text, watcherAllowedEmails: normaliseAlertEmailList });
const NONE = Object.freeze({
  fastmailSessionUrl: '',
  fastmailMailbox: '',
  sqlcipherUrl: '',
  vaultRoot: '',
  watcherAllowedEmails: [],
});
const MAIL_KEY = 'fastmailToken';
/** The model on this Mac is the same one for all. */
const SHARED_SECRET = 'omlxApiKey';

export const spaceSettingsPath = (configDir) => path.join(configDir, 'space-settings.json');

const isGoodFile = (file) => isPlainObject(file) && file.format === FORMAT && isPlainObject(file.spaces);

function withAppKey(app, fn) {
  const appKey = requireAppKey(app.keyStore, requireSpaceList(app).appKeyId);
  try {
    return fn(appKey);
  } finally {
    appKey.fill(0);
  }
}

const nothing = () => ({ settings: {}, secrets: {} });

function readOwn(app, code) {
  let file;
  try {
    file = readJsonIfThere(spaceSettingsPath(app.configDir));
  } catch {
    // Not JSON any more, or not to be read at all.
  }
  if (file === null) return nothing();
  if (!isGoodFile(file)) throw new Refusal('unavailable', "The settings of your workspaces can't be read.");
  const sealed = Object.hasOwn(file.spaces, code) ? file.spaces[code] : null;
  if (!sealed) return nothing();
  let own;
  try {
    own = withAppKey(app, (appKey) => openSpaceSettings(appKey, code, sealed));
  } catch (err) {
    if (err?.code === 'needs_repair' || err?.code === 'unavailable') throw err;
    throw new Refusal('unavailable', "The settings of this workspace can't be read.");
  }
  return { settings: { ...own.settings }, secrets: { ...own.secrets } };
}

/** `change` gets what is there now, or nothing when it can't be read any more, because then it can only be set again. */
function changeOwn(app, code, change) {
  return withListLock(app.configDir, () => {
    const filePath = spaceSettingsPath(app.configDir);
    let file = null;
    try {
      file = readJsonIfThere(filePath);
    } catch {
      // Not JSON any more.
    }
    if (!isGoodFile(file)) {
      if (fs.existsSync(filePath)) fs.renameSync(filePath, `${filePath}.damaged-${Date.now()}`);
      file = { format: FORMAT, spaces: {} };
    }
    return withAppKey(app, (appKey) => {
      let own = nothing();
      try {
        if (Object.hasOwn(file.spaces, code)) own = openSpaceSettings(appKey, code, file.spaces[code]);
      } catch {
        // Sealed with a key that is gone.
      }
      const sealed = sealSpaceSettings(appKey, code, change(own));
      writeJsonSafely(filePath, { ...file, spaces: { ...file.spaces, [code]: sealed } });
    });
  });
}

/**
 * The app's settings as one workspace sees them: the shared ones to read, and mail and alerts of its own. It has the
 * functions of AppSettingsStore. With `hidesWords` a notice outside the app doesn't say what it is about.
 */
export function settingsOfSpace(appSettings, app, code) {
  let seen = { mark: null, own: null };
  const own = () => {
    // Opening it asks the Keychain, which is slow.
    const stat = fs.statSync(spaceSettingsPath(app.configDir), { bigint: true, throwIfNoEntry: false });
    const mark = stat ? `${stat.ino}:${stat.size}:${stat.mtimeNs}` : 'none';
    if (seen.mark !== mark) seen = { mark, own: readOwn(app, code) };
    return seen.own;
  };
  const save = (change) => {
    changeOwn(app, code, change);
    seen = { mark: null, own: null };
  };
  const assertOwnSecret = (name) => {
    if (name !== MAIL_KEY) throw new Refusal('unavailable', 'This key is changed in the first workspace.');
  };
  const updateSettings = (patch) => {
    if (!isPlainObject(patch)) throw new Refusal('schema', 'Settings update must be an object.');
    const next = {};
    for (const [key, value] of Object.entries(patch)) {
      // A save from here must never write this workspace's blanks over the settings of the whole app.
      if (!Object.hasOwn(OWN, key)) throw new Refusal('unavailable', 'This setting is changed in the first workspace.');
      next[key] = OWN[key](value);
    }
    save((now) => ({ ...now, settings: { ...now.settings, ...next } }));
    return view.getSettings();
  };
  const view = Object.assign(Object.create(appSettings), {
    hidesWords: true,
    getSettings() {
      let mine = {};
      try {
        mine = own().settings;
      } catch (err) {
        // None, and never the first one's. A key or a change that is asked for says what is wrong.
        if (!(err instanceof Refusal)) throw err;
      }
      return { ...appSettings.getSettings(), ...NONE, ...mine };
    },
    updateSettings,
    getSecret(name) {
      if (name === SHARED_SECRET) return appSettings.getSecret(name);
      return name === MAIL_KEY ? (own().secrets[MAIL_KEY]?.value ?? '') : '';
    },
    setSecret(name, value) {
      assertOwnSecret(name);
      const clean = String(value ?? '').trim();
      if (!clean) throw new Refusal('schema', `Secret "${name}" cannot be empty (use deleteSecret to clear it).`);
      const updatedAt = new Date().toISOString();
      save((now) => ({ ...now, secrets: { ...now.secrets, [name]: { value: clean, updatedAt } } }));
      return { key: name, configured: true, updatedAt };
    },
    deleteSecret(name) {
      assertOwnSecret(name);
      save(({ secrets: { [name]: _gone, ...secrets }, ...now }) => ({ ...now, secrets }));
      return { key: name, configured: false };
    },
    listSecretStatus() {
      const all = appSettings.listSecretStatus();
      let mine = null;
      try {
        mine = own().secrets[MAIL_KEY] ?? null;
      } catch (err) {
        if (!(err instanceof Refusal)) throw err;
      }
      const secrets = {
        [SHARED_SECRET]: all.secrets?.[SHARED_SECRET],
        [MAIL_KEY]: { configured: Boolean(mine), updatedAt: mine?.updatedAt ?? null },
      };
      return { ...all, secrets };
    },
    applyUpdate({ settings = null, secrets = null, clearSecrets = null } = {}) {
      if (settings) updateSettings(settings);
      for (const name of clearSecrets ?? []) view.deleteSecret(String(name));
      for (const [name, value] of Object.entries(secrets ?? {}))
        if (String(value ?? '').trim()) view.setSecret(name, value);
      return view.getPublicSnapshot();
    },
  });
  return view;
}
