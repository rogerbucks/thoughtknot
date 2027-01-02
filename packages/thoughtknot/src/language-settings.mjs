// The user's language and formats, and whether AI is told about them (#3467, #3469). Kept in a file of its own beside
// the app's other settings, so the Antigravity app and the browser app on one computer share it. Only the user's own
// window or signed-in page may read or change it.
import fs from 'node:fs';
import path from 'node:path';
import { cleanRegion, makeRegion } from '../web/region.js';
import { Refusal, isPlainObject } from './schema.mjs';
import { atomicWriteJson, ensureDir } from './intake-validate.mjs';
import { storedNames, translationFor } from './translations.mjs';

export const LANGUAGE_TOOL = 'thoughtknot_app_language';
const FILE = 'language.json';

/** A file that is missing or damaged means everything is automatic, and nothing is told to AI. */
function readFile(configDir) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(path.join(configDir, FILE), 'utf8')) ?? {};
  } catch {
    // As if nothing was ever set.
  }
  const on = saved.ai?.on === true;
  return {
    region: cleanRegion(saved.region),
    ai: { on, zone: on && saved.ai.zone === true },
    device: cleanRegion(saved.device),
  };
}

const englishName = (locale) => new Intl.DisplayNames('en', { type: 'language' }).of(locale);
/** Hidden direction marks would jumble an Arabic date inside an English sentence. */
const seen = (text) => text.replace(/[\u200e\u200f\u061c]/g, '');

/** What AI is told, word for word. It holds no name, address or note, and the time zone only when `zone` is true. */
export function styleNote(region, { zone = false } = {}) {
  const { baseName } = new Intl.Locale(region.locale);
  // Written with the time zone set to UTC, so that the example does not give the real one away.
  const example = makeRegion({ ...region.set, timeZone: 'UTC' }, { languages: [baseName] });
  const monday = makeRegion({ firstDay: String(region.firstDay) }, { languages: ['en-GB'] });
  const money = region.currency ? ` and money as ${region.money(1234.5, region.currency)} (${region.currency})` : '';
  // A year such as 1405 or 2569 would else be taken for an ordinary one.
  const calendar =
    region.calendar === 'gregory' ? '' : ` (${region.nameOf('calendar', region.calendar, 'en')}, for 2026-12-31)`;
  const units = { metric: 'metric', us: 'US', uk: 'UK' }[region.units];
  return seen(
    [
      `How the user writes: ${englishName(baseName)}, unless they use another language.`,
      `In text, write dates as ${region.day('2026-12-31', 'figures')}${calendar}, times as ${example.time('2026-12-31T17:05:00Z')}, numbers as ${region.number(1234.5)}${money}.`,
      `Use ${units} units. Weeks start on ${monday.weekdays()[0]}.`,
      ...(zone ? [`Their time zone is ${region.timeZone}.`] : []),
      'In tool fields, keep dates as 2026-12-31 and numbers plain.',
    ].join(' '),
  );
}

/** The device's language and time zone come from the user's screen: this server may run with other ones. */
function regionFor({ region, device }) {
  return makeRegion(
    { ...region, ...(!region.timeZone && device.timeZone && { timeZone: device.timeZone }) },
    { languages: [device.language ?? 'en-GB'] },
  );
}

const shown = (now) => ({
  region: now.region,
  ai: now.ai,
  note: styleNote(regionFor(now), { zone: now.ai.zone }),
});

/** Only what the user changed is changed, because the other app may have changed the rest. `null` is automatic again. */
function regionAfter(was, change) {
  const now = { ...was, ...cleanRegion(change) };
  for (const [key, value] of Object.entries(change)) if (value === null) delete now[key];
  return now;
}

/**
 * Reads the settings, after changing what `change` holds. `device` is what the user's screen says about itself, and
 * `words` is a language to give the app's words in.
 */
export function languageSettings(configDir, change = {}) {
  if (!isPlainObject(change)) throw new Refusal('schema', 'Language settings must be an object.');
  for (const key of ['region', 'ai']) {
    if (change[key] !== undefined && !isPlainObject(change[key]))
      throw new Refusal('schema', `${key} must be an object.`);
  }
  if (
    change.region &&
    Object.hasOwn(change.region, 'financeCurrency') &&
    change.region.financeCurrency !== null &&
    (typeof change.region.financeCurrency !== 'string' || !/^[A-Z]{3}$/.test(change.region.financeCurrency))
  ) {
    throw new Refusal('schema', 'Primary finance currency must be a 3-letter uppercase ISO currency code.');
  }
  const was = readFile(configDir);
  const ai = { ...was.ai, ...change.ai };
  const on = ai.on === true;
  const device = isPlainObject(change.device) ? cleanRegion(change.device) : was.device;
  const now = {
    region: regionAfter(was.region, change.region ?? {}),
    ai: { on, zone: on && ai.zone === true },
    // Kept only while AI is told, because nothing else needs it here. A device that moved is kept on a read as well, or
    // the words in Settings would not be the words that are sent.
    device: on ? device : {},
  };
  if (JSON.stringify(now) !== JSON.stringify(was)) {
    ensureDir(configDir, 0o700);
    atomicWriteJson(path.join(configDir, FILE), now, 0o600);
  }
  const answer = shown({ ...now, device });
  // The app asks for the words of one language, once it knows which.
  if (typeof change.words !== 'string') return answer;
  return { ...answer, words: translationFor(change.words), names: storedNames() };
}

/** Reads `language.json` safely and returns the primary finance currency and region currency fallback. */
export function primaryFinanceCurrency(appSettings) {
  if (!appSettings?.configDir) return { currency: null, fallback: 'AUD' };
  try {
    const { region } = readFile(appSettings.configDir);
    return { currency: region.financeCurrency || null, fallback: region.currency || 'AUD' };
  } catch {
    return { currency: null, fallback: 'AUD' };
  }
}

/** What to tell AI now, or nothing. A setting that can't be read must never stop an answer. */
export function noteForAi(appSettings) {
  if (!appSettings?.configDir) return '';
  try {
    const now = readFile(appSettings.configDir);
    return now.ai.on ? styleNote(regionFor(now), { zone: now.ai.zone }) : '';
  } catch {
    return '';
  }
}

/** The local AI's messages, with the note first when the user turned it on. */
export function withStyleNote(messages, appSettings) {
  const note = noteForAi(appSettings);
  if (!note) return messages;
  // Some local models take only one system message, so the note joins the one that is there.
  const [first, ...rest] = messages;
  if (first?.role === 'system' && typeof first.content === 'string') {
    return [{ ...first, content: `${note}\n\n${first.content}` }, ...rest];
  }
  return [{ role: 'system', content: note }, ...messages];
}

/** An assistant's answer, with the note after it when the user turned it on. An error stays as it is. */
export function tellStyle(answer, appSettings) {
  const content = answer?.result?.content;
  const note = Array.isArray(content) && !answer.result.isError ? noteForAi(appSettings) : '';
  return note
    ? { ...answer, result: { ...answer.result, content: [...content, { type: 'text', text: note }] } }
    : answer;
}
