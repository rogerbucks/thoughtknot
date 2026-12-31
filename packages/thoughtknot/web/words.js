// The words of the app, kept by key and ready to translate (#3470). Each screen lists its own words beside it, so two
// builds never edit one long list. UK English is the source. Rules: docs/design/language-and-region.md.
//
//   const say = wordsFor('feeds', { updated: 'Updated {when}', found: { one: '{count} item', other: '{count} items' } });
//   say('found', { count: 3 })
import { languageSteps, region } from './region.js';

const SOURCE = 'en-GB';
const HOLE = /\{([a-z][a-zA-Z0-9]*)\}/g;
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];

const held = ((globalThis.window ?? globalThis).__TK_WORDS__ ??= { source: new Map(), translations: new Map() });

const holesIn = (entry) => {
  const texts = typeof entry === 'string' ? [entry] : Object.values(entry);
  return [...new Set(texts.flatMap((text) => [...String(text).matchAll(HOLE)].map((m) => m[1])))].sort().join(', ');
};

/** Two made-up languages (`en-XA`, and `ar-XB` from the right). They show words that are not in a list, and tight boxes. */
const TEST_LANGUAGES = ['en-XA', 'ar-XB'];
const PLAIN = 'aceinosuyACEINOSUY';
const MARKED = [...'áçéíñóšúýÁÇÉÍÑÓŠÚÝ'];
function testWords(text, language) {
  const said = text
    .split(/(\{[a-z][a-zA-Z0-9]*\})/)
    .map((part, i) => (i % 2 ? part : [...part].map((c) => MARKED[PLAIN.indexOf(c)] ?? c).join('')))
    .join('');
  const wide = `[${said} ${'·'.repeat(Math.ceil(text.length * 0.4))}]`;
  return language === 'ar-XB' ? `\u200f${wide}\u200f` : wide;
}

/** A short mark of the English that a translation was made from. */
export function stampOf(entry) {
  let mark = 0x811c9dc5;
  for (const sign of JSON.stringify(entry)) mark = Math.imul(mark ^ sign.codePointAt(0), 0x01000193);
  return (mark >>> 0).toString(36);
}

/** What a kept translation says for a key. One whose English has changed since is out of date, and doesn't count. */
const stamps = new Map();
function translated(words, key) {
  const kept = words?.[key];
  if (!Array.isArray(kept)) return kept;
  const source = held.source.get(key);
  if (source === undefined) return undefined;
  if (stamps.get(key)?.source !== source) stamps.set(key, { source, stamp: stampOf(source) });
  return stamps.get(key).stamp === kept[0] ? kept[1] : undefined;
}

/** The words for a key, with the language they are in: the user's, else its parent such as `pt`, else English. */
function find(key) {
  const { language } = region();
  const source = held.source.get(key);
  if (TEST_LANGUAGES.includes(language)) return { entry: source, language: SOURCE, test: language };
  for (const tag of languageSteps(language)) {
    const entry = translated(held.translations.get(tag), key);
    if (entry !== undefined) return { entry, language: tag };
  }
  return { entry: source, language: SOURCE };
}

/** One screen's words. Returns `say(key, values)`, and `say.has(key)`. A number is written the user's way, and `count` picks the plural. */
export function wordsFor(screen, words) {
  for (const [key, entry] of Object.entries(words)) held.source.set(`${screen}.${key}`, entry);
  const has = (key) => Object.hasOwn(words, key);
  const say = (key, values = {}) => {
    if (!has(key)) throw new Error(`The words of ${screen} have no "${key}".`);
    const { entry, language, test } = find(`${screen}.${key}`);
    let text = entry;
    if (typeof entry !== 'string') {
      text = entry[new Intl.PluralRules(language).select(Number(values.count ?? 0))] ?? entry.other;
    }
    if (test) text = testWords(text, test);
    return text.replace(HOLE, (hole, name) => {
      const value = values[name];
      if (value === undefined) return hole;
      return typeof value === 'number' ? region().number(value) : String(value);
    });
  };
  /** The words of a key in every language that is here, English first, to know something that was named in another one. */
  const everywhere = (key) => [
    words[key],
    ...[...held.translations.values()].map((t) => translated(t, `${screen}.${key}`)),
    ...(held.names?.[`${screen}.${key}`] ?? []),
  ];
  return Object.assign(say, { has, everywhere, keys: Object.keys(words) });
}

/* eslint-disable thoughtknot/words-in-a-list -- for whoever adds a translation, never shown in the app */
/** What is wrong with a translation, one line each. A key that it leaves out is fine: that one stays in English. */
export function translationFaults(translation) {
  const faults = [];
  for (const [key, entry] of Object.entries(translation)) {
    const source = held.source.get(key);
    if (source === undefined) {
      faults.push(`${key}: English has no such words`);
      continue;
    }
    const isForms = typeof entry === 'object' && entry !== null && typeof entry.other === 'string';
    // English says '{count} unread' for every number, and Arabic has a form for two.
    const canCount = isForms && typeof source === 'string' && source.includes('{count}');
    if (typeof entry !== 'string' && !isForms) faults.push(`${key}: needs words, or plural forms with "other"`);
    else if ((typeof entry === 'string') !== (typeof source === 'string') && !canCount) {
      faults.push(`${key}: ${typeof source === 'string' ? 'has no count' : 'changes with a count'} in English`);
    } else if (isForms && Object.keys(entry).some((form) => !FORMS.includes(form))) {
      faults.push(`${key}: has a plural form that does not exist`);
    } else if (holesIn(entry) !== holesIn(source)) {
      faults.push(`${key}: has {${holesIn(entry)}}, and English has {${holesIn(source)}}`);
    }
  }
  return faults;
}

/* eslint-enable thoughtknot/words-in-a-list */

/** Adds a translation, such as `{ 'feeds.updated': 'Aktualisiert: {when}' }`. One with a fault is refused whole. */
export function addTranslation(language, translation) {
  const faults = translationFaults(translation);
  if (faults.length) throw new Error(`The ${language} words were not added:\n${faults.join('\n')}`);
  held.translations.set(language, { ...translation });
}

/**
 * Adds the words of a file in `translations/`, each with the mark of its English: `{ 'feeds.updated': ['k3x', '…'] }`.
 * The tests check those files, and not every screen has listed its words when they arrive.
 */
export const holdWords = (language, words) => void held.translations.set(language, words);

/** Adds the few names that the app stores in every language, such as `{ 'newTitles.note': ['Neue Notiz', …] }`. */
export const holdNames = (names) => void (held.names = names);

/** The language that most of the screen is in, for the page's `lang`: a language with no words yet shows English. */
export function shownLanguage() {
  const { language } = region();
  const known = languageSteps(language).find((tag) => held.translations.has(tag));
  if (known) return known;
  return language.split('-')[0] === 'en' && !TEST_LANGUAGES.includes(language) ? language : SOURCE;
}

/** The side that the page starts from, for its `dir`. A language with no words yet shows English, so the page stays as it is. */
export const shownDirection = () =>
  held.translations.has(shownLanguage()) || TEST_LANGUAGES.includes(region().language) ? region().direction : 'ltr';

held.wordsFor ??= wordsFor;
