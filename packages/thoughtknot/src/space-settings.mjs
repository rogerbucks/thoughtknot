// The settings of the app as each workspace beside the first one sees them (#3553). Roger decided on 2 January 2027 that mail
// and alerts are set once, for all workspaces (#3967). Which mailbox a watcher reads is set in that watcher, in its own
// workspace. Ship 4 could keep a mail key for one workspace in `space-settings.json`. Nothing reads that file any more.
import { Refusal } from './schema.mjs';

/** Where the first workspace is, and the door to its database. */
const NONE = Object.freeze({ sqlcipherUrl: '', vaultRoot: '' });
/** What a workspace uses. Any other key belongs to the first one. */
const SHARED_SECRETS = ['omlxApiKey', 'fastmailToken'];

const refuse = () => {
  throw new Refusal('unavailable', 'This is changed in Settings, for all workspaces.');
};

/**
 * It has the functions of AppSettingsStore, to read. With `hidesWords` a notice outside the app doesn't say what it is
 * about.
 */
export function settingsOfSpace(appSettings) {
  return Object.assign(Object.create(appSettings), {
    hidesWords: true,
    getSettings: () => ({ ...appSettings.getSettings(), ...NONE }),
    getSecret: (name) => (SHARED_SECRETS.includes(name) ? appSettings.getSecret(name) : ''),
    listSecretStatus() {
      const all = appSettings.listSecretStatus();
      return { ...all, secrets: Object.fromEntries(SHARED_SECRETS.map((name) => [name, all.secrets?.[name]])) };
    },
    /** What a screen or an assistant here is told. The name of a mailbox and an address can name a client. */
    getPublicSnapshot() {
      const told = Object.getPrototypeOf(appSettings).getPublicSnapshot.call(this);
      const blank = { fastmailMailbox: '', fastmailSessionUrl: '', watcherAllowedEmails: [] };
      return { ...told, settings: { ...told.settings, ...blank } };
    },
    updateSettings: refuse,
    setSecret: refuse,
    deleteSecret: refuse,
    applyUpdate: refuse,
  });
}
