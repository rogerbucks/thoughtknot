// What the values of a field mean, by its kind (#3346). The screen and the server both read values with this, so a value
// is never right on one and wrong on the other. A value that doesn't fit its kind is kept, and shown as text.

import { wordsFor } from './words.js';

const say = wordsFor('linkedDates', {
  endFirst: 'The end can not be before the start.',
  tooLong: 'A duration can be {most} days at most.',
  tooFar: 'That date is too far away.',
});

/* eslint-disable thoughtknot/words-in-a-list -- for the server and assistants, in English. `field-words.js` has what the user reads */
export const FIELD_KINDS = Object.freeze({
  text: 'Text',
  number: 'Number',
  money: 'Money',
  percent: 'Percent',
  yesno: 'Yes or no',
  choice: 'Choices',
  date: 'Date',
  duration: 'Duration',
});

/** The kinds of a column in a data table. One of them points to the rows of a table. */
export const DATA_KINDS = Object.freeze({ ...FIELD_KINDS, link: 'Row from another table' });

/** What to say after a value that doesn't fit, such as `"abc" is not a number`. */
export const NOT_A = Object.freeze({
  text: 'is not text',
  number: 'is not a number',
  money: 'is not an amount in this currency',
  percent: 'is not a percentage',
  yesno: 'is not yes or no',
  choice: 'is not one of the choices',
  date: 'is not a date',
  duration: 'is not a number of days, from 1',
  link: 'is not a row of that table',
});
/* eslint-enable thoughtknot/words-in-a-list */

const DAY_MS = 86_400_000;
const MAX_DAYS = 100_000;
const MAX_DIGITS = 60;
const YES = new Set(['yes', 'y', 'true']);
const NO = new Set(['no', 'n', 'false']);

/** Records of the app's own. What they hold is not a field of the user. */
export const APP_KINDS = Object.freeze(['ink', 'altitude_band', 'grouping', 'watchers', 'proposals']);
export const canHaveFields = ({ role, kind }) => role !== 'lens' && kind !== 'journal' && !APP_KINDS.includes(kind);

export const isEmptyValue = (raw) => raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim());

/** A number as its own digits, such as `0.335`, with no rounding. Null when it is not a plain number. */
export function exactNumber(raw) {
  if (typeof raw === 'number' && !Number.isFinite(raw)) return null;
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  const text = String(raw).trim().replace('\u2212', '-');
  const grouped = /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text) ? text.replaceAll(',', '') : text;
  const m = /^([-+]?)(\d*)(?:\.(\d*))?(?:e([-+]?\d{1,3}))?$/i.exec(grouped);
  if (!m || !(m[2] || m[3])) return null;
  const [, sign, whole, part = '', power = '0'] = m;
  const digits = whole + part;
  const point = whole.length + Number(power);
  const wide = digits.padEnd(point, '0').padStart(digits.length - Math.min(0, point), '0');
  const at = Math.max(0, point);
  const left = wide.slice(0, at).replace(/^0+/, '') || '0';
  const right = wide.slice(at).replace(/0+$/, '');
  if (typeof raw === 'string' && left.length + right.length > MAX_DIGITS) return null;
  const out = right ? `${left}.${right}` : left;
  return sign === '-' && out !== '0' ? `-${out}` : out;
}

/** How a number is kept: as a plain number where that has the same digits, and otherwise as text. */
export const storedNumber = (exact) => (exactNumber(Number(exact)) === exact ? Number(exact) : exact);

/** Days since 1970 of a plain date, or null. There is no time in it, so no time zone can move it. */
export function dayOf(date) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(typeof date === 'string' ? date.trim() : '');
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return dateOf(at / DAY_MS) === m[0] ? at / DAY_MS : null;
}

export const dateOf = (day) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** Asking the browser about a currency is slow, and each one is asked for once in every cell of a table. */
export function once(fn) {
  const known = new Map();
  return (code) => {
    if (!known.has(code)) known.set(code, fn(code));
    return known.get(code);
  };
}

/** The signs that may stand beside an amount in this currency. An amount in another one is not converted. */
const signsOf = once((currency) => {
  const signs = ['symbol', 'narrowSymbol', 'code'].map(
    (currencyDisplay) =>
      new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay })
        .formatToParts(1)
        .find((p) => p.type === 'currency').value,
  );
  return [...new Set(signs)].sort((a, b) => b.length - a.length);
});

export function isCurrency(code) {
  return typeof code === 'string' && /^[A-Z]{3}$/.test(code);
}

export const isCurrencyFromItem = (field) => field?.kind === 'money' && field.settings?.currencyFromItem === true;

/** How many digits a currency has after the point: 2 for dollars, and none for yen. */
export const currencyDigits = once((currency) => {
  if (!isCurrency(currency)) return 2;
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;
});

function amountOf(raw, currency) {
  if (typeof raw !== 'string' || !isCurrency(currency)) return exactNumber(raw);
  const minus = /^\s*[-\u2212]/.test(raw);
  let text = raw.trim().replace(/^[-\u2212]\s*/, '');
  const low = text.toLowerCase();
  const sign = signsOf(currency).find((s) => low.startsWith(s.toLowerCase()) || low.endsWith(s.toLowerCase()));
  if (sign) text = low.replace(sign.toLowerCase(), '').trim();
  return exactNumber(minus ? `-${text}` : text);
}

const READ = {
  text: (raw) => (typeof raw === 'object' ? null : String(raw)),
  number: exactNumber,
  money: (raw, { settings }) => amountOf(raw, settings?.currency),
  percent: (raw) => exactNumber(typeof raw === 'string' ? raw.trim().replace(/%$/, '') : raw),
  yesno: (raw) => {
    if (typeof raw === 'boolean') return raw;
    const word = String(raw).trim().toLowerCase();
    return YES.has(word) || (NO.has(word) ? false : null);
  },
  choice: (raw, { choices = [] }) => {
    const word = String(raw).trim();
    const found =
      choices.find((c) => c.id === String(raw)) ||
      choices.find((c) => c.name.toLowerCase() === word.toLowerCase()) ||
      // Two spellings of one word became one choice, and it can have been renamed since.
      choices.find((c) => c.id.toLowerCase() === word.toLowerCase());
    return found?.id ?? null;
  },
  date: (raw) => (dayOf(raw) === null ? null : raw.trim()),
  duration: (raw) => {
    const days = exactNumber(typeof raw === 'string' ? raw.trim().replace(/days?$/i, '') : raw);
    return days !== null && /^\d+$/.test(days) && Number(days) >= 1 && Number(days) <= MAX_DAYS ? days : null;
  },
};

/** What stands in the place of an answer when a formula can't be worked out. It never counts as zero. */
export class Mistake {
  constructor(why, { isLoop = false } = {}) {
    this.why = why;
    this.isLoop = isLoop;
  }

  toString() {
    return this.why;
  }
}

/** The fields that a formula can fill in on one note. Text that starts with `=` is only text. */
export const takesFormula = ({ kind, isFact }) =>
  !isFact && (isNumberKind(kind) || kind === 'date' || kind === 'yesno');

/** The formula of a field that is worked out on every note, or null. Nothing is stored on the notes for such a field. */
export const formulaOf = ({ settings }) => settings?.formula ?? null;

/** Reads what is stored, or what was typed. `value` is exact digits for a number and an id for a choice. */
export function readValue(field, raw) {
  if (isEmptyValue(raw)) return { empty: true, fits: true, value: null };
  if (raw instanceof Mistake) return { empty: false, fits: false, value: raw.why };
  // A kind from a newer app is shown as text here.
  const value = (READ[field.kind] ?? READ.text)(raw, field);
  if (value !== null) return { empty: false, fits: true, value };
  return { empty: false, fits: false, value: typeof raw === 'object' ? JSON.stringify(raw) : String(raw) };
}

const NUMBERS = new Set(['number', 'money', 'percent', 'duration']);
export const isNumberKind = (kind) => NUMBERS.has(kind);

/** What to store for a value that fits. */
export const storedValue = (field, { value }) => (isNumberKind(field.kind) ? storedNumber(value) : value);

/** A first guess at the kind of a key that has no field yet, from what is stored under it. */
export function guessKind({ total, numbers, yesnos, dates }) {
  if (total > 0 && numbers === total) return 'number';
  if (total > 0 && yesnos === total) return 'yesno';
  return total > 0 && dates === total ? 'date' : 'text';
}

/**
 * Start, End and Duration, after some of them were changed. A duration counts both ends, so Monday for one day ends on
 * Monday. `was` and `set` hold stored values, and only the ones in `set` were changed by the user.
 * Returns the three to store, or `error` when the End would be before the Start.
 */
export function linkDates(was, set) {
  const has = (k) => Object.hasOwn(set, k);
  const next = { ...was, ...set };
  let [start, end] = [dayOf(next.start), dayOf(next.end)];
  let days = isEmptyValue(next.duration) ? null : Number(next.duration);
  // An older app can change one of them alone. Then the two dates are what counts.
  const [wasStart, wasEnd] = [dayOf(was.start), dayOf(was.end)];
  if (!has('duration') && wasStart !== null && wasEnd !== null && wasEnd >= wasStart) days = wasEnd - wasStart + 1;
  const isCleared = (k) => has(k) && isEmptyValue(set[k]);
  if (isCleared('duration')) {
    // Without a duration, only one of the two dates can stay unless both were given.
    if (!has('end') && start !== null) end = null;
  } else if (isCleared('start') || isCleared('end')) {
    if (!has('duration')) days = null;
  } else if (end !== null && has('end') && has('duration') && !has('start') && days !== null) {
    start = end - days + 1;
  } else if (start !== null && days !== null && !has('end')) {
    end = start + days - 1;
  } else if (start === null && end !== null && days !== null) {
    start = end - days + 1;
  }
  if (start !== null && end !== null) {
    if (end < start) return { error: say('endFirst') };
    days = end - start + 1;
    if (days > MAX_DAYS) return { error: say('tooLong', { most: MAX_DAYS }) };
  }
  const put = (day) => (day === null ? null : dateOf(day));
  if ([start, end].some((day) => day !== null && dayOf(put(day)) === null)) return { error: say('tooFar') };
  return { start: put(start), end: put(end), duration: days };
}

/** Whether this field was made as `word`, whatever it is called now. Its key never changes. */
export const isKnownAs = ({ key }, word) => key?.toLowerCase() === word.toLowerCase();
