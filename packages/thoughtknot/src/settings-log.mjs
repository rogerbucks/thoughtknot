// The history of the settings (#3509): which one changed, from what to what. It goes in the change log of the workspace
// that is open, so it is looked up and put back where every other change is. Only the user can read it.
//
// A value is kept only for a setting that is named here with `isShown`. Of any other one the log says only that it changed:
// a key, an address, a folder or the name of a mailbox can say something about the user or a client, and the log is in
// every backup.
import { logRevision } from './core-revisions.mjs';
import { PIN_OWNER, POINTER_OWNER, isOfPlace } from './user-views.mjs';

export const SETTINGS = 'settings';
const shown = (name) => ({ name, isShown: true });
const hidden = (name) => ({ name, isShown: false });

export const NAMED = Object.freeze({
  app: {
    stepInOnDoubleClick: shown('Double-click to step into nested containers'),
    omlxStartupWaitSec: shown('How many seconds to wait for the local AI'),
    vaultRoot: hidden('Folder of your notes'),
    mcpBridgeJsPath: hidden('Folder of the bridge'),
    sqlcipherUrl: hidden('Address of the database'),
    fastmailSessionUrl: hidden('Address of Fastmail'),
    fastmailMailbox: hidden('Fastmail mailbox'),
    omlxUrl: hidden('Address of the local AI'),
    tlsCertPath: hidden('Certificate'),
    tlsKeyPath: hidden('Key of the certificate'),
    tier1Markers: hidden('Words that make a note private'),
    watcherAllowedEmails: hidden('Who alerts can be sent to'),
    settingsKeychainService: hidden('Keychain'),
    settingsKeychainAccount: hidden('Keychain'),
    sqlcipherKeychainService: hidden('Keychain'),
    sqlcipherKeychainAccount: hidden('Keychain'),
  },
  secrets: {
    fastmailToken: hidden('Fastmail key'),
    sqlcipherToken: hidden('Database key'),
    omlxApiKey: hidden('Local AI key'),
  },
  language: {
    language: shown('Language'),
    region: shown('Region'),
    dateOrder: shown('Dates'),
    clock: shown('Clock'),
    firstDay: shown('Week starts'),
    numbers: shown('Numbers'),
    digits: shown('Digits'),
    calendar: shown('Calendar'),
    units: shown('Units'),
    currency: shown('Money for new fields'),
    // Where the user is.
    timeZone: hidden('Time zone'),
    aiOn: shown('Tell AI my language and formats'),
    aiZone: shown('Also tell AI my time zone'),
  },
  reminders: {
    isOn: shown('Reminders'),
    isQuiet: shown('Quiet time'),
    from: shown('Quiet time starts'),
    to: shown('Quiet time ends'),
    zone: hidden('Time zone of quiet time'),
    onMac: shown('Show reminders outside the app'),
  },
  workflow: { value: shown('When changes by assistants show') },
  research: { isOn: shown('Research steps') },
});

const OTHER_KEY = hidden('A key');
const isSame = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** What changed, one line for each name. */
function changesOf(group, was, now) {
  const out = Object.entries(NAMED[group])
    .filter(([key]) => !isSame(was[key], now[key]))
    .map(([key, { name, isShown }]) => ({
      path: `/${key}`,
      name,
      ...(isShown ? { before: was[key] ?? null, after: now[key] ?? null } : { isHidden: true }),
    }));
  return out.filter((one, at) => out.findIndex(({ name }) => name === one.name) === at);
}

const keysChanged = (names) =>
  names.map((key) => {
    const isKnown = Object.hasOwn(NAMED.secrets, key);
    return {
      path: isKnown ? `/${key}` : '/key',
      name: (isKnown ? NAMED.secrets[key] : OTHER_KEY).name,
      isHidden: true,
    };
  });

function write(db, group, diff) {
  if (diff.length === 0) return;
  const { n } = db
    .prepare('SELECT COUNT(*) AS n FROM revisions WHERE table_name = ? AND record_id = ?')
    .get(SETTINGS, group);
  logRevision(db, { tableName: SETTINGS, recordId: group, recordRev: n + 1, op: 'update', diff });
}

/**
 * What the user chose in the window with all workspaces. It is only to read: it can give an assistant more, so it is changed
 * back in that window, which asks who it is. Each one of `choices` has a path, a name, and what it was and became in words.
 */
const ONLY_TO_READ = Object.freeze(['assistants', 'finance_topics']);
export function logChoices(db, group, choices) {
  if (!ONLY_TO_READ.includes(group)) throw new Error(`Unknown choices: ${group}`);
  write(db, group, choices);
}

/**
 * Saves settings and writes in the log what that changed. `read` gives them as they are, `save` saves them and `keys` are
 * the names of the keys that it saves or clears, or with `isFailed` those that it got to before it failed. With no notes open there is no log, and they are saved all the same.
 */
export function savingSettings(studioDb, { group, read, keys = () => [] }, save) {
  if (!studioDb || studioDb.db.readonly) return save();
  // The log is open before anything is saved, so that nothing is saved that it can't write.
  const { result } = studioDb.writeImmediate((db) => {
    const was = read();
    let answer;
    let fault = null;
    try {
      answer = save();
    } catch (err) {
      // Some can be saved already.
      fault = err;
    }
    write(db, group, changesOf(group, was, read()));
    write(db, 'secrets', keysChanged(keys({ isFailed: fault !== null })));
    return { answer, fault };
  });
  if (result.fault) throw result.fault;
  return result.answer;
}

const diffOf = (row) => {
  const diff = JSON.parse(row.diff_json);
  // The way of working was in the log before the other settings were.
  if (row.table_name === 'workflow') return [{ path: '/value', name: NAMED.workflow.value.name, ...diff.value }];
  return diff;
};

export const isSettings = (row) => row?.table_name === SETTINGS || row?.table_name === 'workflow';

const called = (type) => (code) => new Intl.DisplayNames('en', { type }).of(code) ?? code;
/** Values that are kept as a code, in the words that the settings have for them. */
const WORDS = {
  value: { straight: 'Straight away', check: 'After I check' },
  language: called('language'),
  region: called('region'),
  currency: called('currency'),
  calendar: called('calendar'),
  digits: (code) => new Intl.NumberFormat(`en-u-nu-${code}`).format(123),
  dateOrder: { dmy: 'Day first', mdy: 'Month first', ymd: 'Year first' },
  clock: { 12: '12 hours', 24: '24 hours' },
  firstDay: { 1: 'Monday', 6: 'Saturday', 7: 'Sunday' },
  units: { metric: 'Metric', us: 'US', uk: 'UK' },
};
function wordsOf(key, value) {
  if (value === null || value === undefined) return 'Automatic';
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  const words = Object.hasOwn(WORDS, key) ? WORDS[key] : {};
  return String((typeof words === 'function' ? words(value) : words[value]) ?? value);
}

/** The settings of an entry, for the history. */
export const settingParts = (row) =>
  diffOf(row).map(({ path, name, before, after, isHidden = false }) => {
    // Choices are in words already. The end of their path is an id, which can read like the name of a setting.
    const key = ONLY_TO_READ.includes(row.record_id) ? '' : path.slice(1);
    return {
      ...{ name, isLook: false, isHidden, isValue: true },
      was: isHidden ? '' : wordsOf(key, before),
      now: isHidden ? '' : wordsOf(key, after),
    };
  });

export function settingsLabel(rows) {
  const names = rows.filter(isSettings).flatMap((row) => diffOf(row).map(({ name }) => name));
  return `Changed the setting "${names[0]}"${names.length > 1 ? ` and ${names.length - 1} more` : ''}`;
}

/** What each setting was and became, or null when the log has none of that. One that is hidden is left out. */
export function valuesOf(rows) {
  const canGoBack = (row) => isSettings(row) && !ONLY_TO_READ.includes(row.record_id);
  const all = rows.filter(canGoBack).flatMap((row) => {
    const group = row.table_name === SETTINGS ? row.record_id : row.table_name;
    return diffOf(row).map((one) => ({ ...one, group, key: one.path.slice(1) }));
  });
  const kept = all.filter((one) => !one.isHidden);
  return kept.length > 0 ? kept : null;
}

/** What was done when no more is known of it. A pin of the side bar is kept beside a note, and so are its views. */
export function plainWords(rows, readKept) {
  const [{ table_name: table, record_id: id, op }] = rows;
  if (table !== 'view_overrides') return 'Changed';
  const kept = rows.length > 1 ? null : readKept(id);
  const owner = kept?.owner_id;
  // A place in the words that shows another view is no change of a list.
  if (owner === POINTER_OWNER && isOfPlace(kept.deltas_json)) return 'Changed a view in';
  if (owner === POINTER_OWNER) return { insert: 'Saved something in', delete: 'Took something off' }[op] ?? 'Changed';
  if (owner !== PIN_OWNER) return 'Changed a view of';
  return { insert: 'Pinned', delete: 'Took off the side bar' }[op] ?? 'Moved the pin of';
}
