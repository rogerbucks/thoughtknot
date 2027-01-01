// Saving the settings of the user, with a line in the history for what that changed, and putting an old one back (#3509).
import { rowsOfEntry } from './core-repo-steps.mjs';
import { LANGUAGE_TOOL, languageSettings } from './language-settings.mjs';
import { readSettings, saveSettings } from './reminders.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { isSettings, savingSettings, settingParts, valuesOf } from './settings-log.mjs';
import { hasSteps, setSteps } from './research-steps.mjs';
import { readWorkflow, setWorkflow } from './workflow.mjs';

const readApp = (appSettings) => () => appSettings.getSettings();

/** The keys can be what made the save fail. Then the history still says which settings changed. */
function statusOf(appSettings) {
  try {
    return appSettings.listSecretStatus();
  } catch {
    return { locked: true };
  }
}

export function saveAppSettings(studioDb, appSettings, body) {
  const { secrets, clearSecrets } = body;
  const sent = isPlainObject(secrets) ? Object.keys(secrets).filter((key) => String(secrets[key] ?? '').trim()) : [];
  const cleared = Array.isArray(clearSecrets) ? clearSecrets.map(String) : [];
  const start = new Date().toISOString();
  const keys = ({ isFailed }) => {
    const all = [...new Set([...sent, ...cleared])];
    if (!isFailed || all.length === 0) return all;
    const { locked, secrets: now } = statusOf(appSettings);
    const isGone = (key) => cleared.includes(key) && now[key]?.configured === false;
    return locked ? [] : all.filter((key) => isGone(key) || now[key]?.updatedAt >= start);
  };
  return savingSettings(studioDb, { group: 'app', read: readApp(appSettings), keys }, () =>
    appSettings.applyUpdate(body),
  );
}

const readLanguage = (appSettings) => () => {
  const { region, ai } = languageSettings(appSettings.configDir);
  return { ...region, aiOn: ai.on, aiZone: ai.zone };
};

/** The window reads its settings with the same call, and then there is nothing to log. */
export function saveLanguage(studioDb, appSettings, change) {
  const save = () => languageSettings(appSettings.configDir, change);
  if (!change?.region && !change?.ai) return save();
  return savingSettings(studioDb, { group: 'language', read: readLanguage(appSettings) }, save);
}

export const saveReminderSettings = (studioDb, change) =>
  savingSettings(studioDb, { group: 'reminders', read: () => readSettings(studioDb.db) }, () =>
    saveSettings(studioDb.db, change),
  );

/** How each kind is read and saved. `set` has only what is put back. */
const KINDS = {
  app: {
    read: ({ appSettings }) => appSettings.getSettings(),
    save: ({ studioDb, appSettings }, set) => saveAppSettings(studioDb, appSettings, { settings: set }),
  },
  language: {
    read: ({ appSettings }) => readLanguage(appSettings)(),
    save({ studioDb, appSettings }, { aiOn, aiZone, ...region }) {
      const ai = { ...(aiOn !== undefined && { on: aiOn }), ...(aiZone !== undefined && { zone: aiZone }) };
      saveLanguage(studioDb, appSettings, { region, ai });
    },
  },
  reminders: {
    read: ({ studioDb }) => readSettings(studioDb.db),
    save: ({ studioDb }, set) => saveReminderSettings(studioDb, set),
  },
  research: {
    read: ({ studioDb }) => ({ isOn: hasSteps(studioDb) }),
    save: ({ studioDb }, { isOn }) => setSteps(studioDb, isOn),
  },
  workflow: {
    read: ({ studioDb }) => ({ value: readWorkflow(studioDb) }),
    save({ studioDb }, { value }) {
      // This lets changes by assistants show unchecked, so the window for it asks who it is (space-screens.mjs).
      if (value !== 'check') {
        throw new Refusal('precondition', 'Change this in Workspaces: press the name at the top, then Change.');
      }
      setWorkflow(studioDb, value);
    },
  },
};

/**
 * Puts the settings of one entry of the history back. That is a new change, so it is in the history as well. One that was
 * changed again since stays, because nothing would say what is lost.
 */
export function putSettingBack(at, { step }) {
  if (typeof step !== 'string' || !step) throw new Refusal('schema', 'step is required.');
  const rows = rowsOfEntry(at.studioDb.db, step).filter(isSettings);
  const values = valuesOf(rows);
  if (!values) throw new Refusal('not_found', "The old value of this setting isn't kept. Change it in Settings.");
  const [{ group }] = values;
  if (!at.appSettings && ['app', 'language'].includes(group))
    throw new Refusal('unavailable', 'The settings are not open here.');
  const { read, save } = KINDS[group];
  const now = read(at);
  if (values.some(({ key, after }) => (now[key] ?? null) !== after)) {
    throw new Refusal(
      'conflict',
      'It was changed again since. Put the later change back first, or change it in Settings.',
    );
  }
  save(at, Object.fromEntries(values.map(({ key, before }) => [key, before])));
  // The value of any other one of that entry isn't kept.
  return { ok: true, left: rows.flatMap(settingParts).some((one) => one.isHidden) };
}

/** The same for the Antigravity window. */
export function handleLanguageTool(id, toolName, args, ctx) {
  if (toolName !== LANGUAGE_TOOL) return null;
  if (!ctx.isAppWindow || !ctx.appSettings) {
    throw new Refusal('auth', 'Only the user can see or change the language settings, in ThoughtKnot’s Settings.');
  }
  const now = saveLanguage(ctx.coordinator?.researchDb, ctx.appSettings, args);
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: 'Language settings.' }], structuredContent: now },
  };
}
