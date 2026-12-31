// Reads what the user typed or pasted in their own format, such as `1.234,5` or `31.12.2026`, into the plain form that is
// stored, and writes the plain form the way they would type it (#3468). Only the browser does this. The server, formulas
// and assistants use the plain form alone.

import { dateOf, dayOf, isCurrency, isNumberKind, takesFormula } from './field-values.js';
import { FormulaError, isFormula, shownFormula, storedFormula } from './formula-parse.js';
import { region, wordsIn } from './region.js';
import { wordsFor } from './words.js';

const say = wordsFor('noteTyped', {
  semicolons: 'Put a semicolon between values, as in {example}.',
  decimals: 'Write decimals with a comma, as in 1,5, and leave out thousands.',
  commaIs: 'A comma is for decimals here.',
  semicolon: 'A semicolon or a closing bracket is missing before {sign}.',
  decimalsAs: 'Write decimals as in {example}.',
  readAs: '“{typed}” was read as {how}.',
});

const SPACES = /[\s\u00a0\u2009\u202f]/;
const MINUS = /[\u2212\u2010\u2011\u2013]/g;
const MARKS = /[\u200e\u200f\u061c]/g;

/** Digits of another script become 0 to 9. Those are what `\p{Nd}` holds, always ten in a row. */
export const withPlainDigits = (text) =>
  text.replace(/\p{Nd}/gu, (one) => {
    if (one <= '9') return one;
    let zero = one.codePointAt(0);
    while (/\p{Nd}/u.test(String.fromCodePoint(zero - 1)) && one.codePointAt(0) - zero < 9) zero -= 1;
    return String(one.codePointAt(0) - zero);
  });

/** A space can only stand between thousands, so it is read everywhere. */
const isGroup = (sign, group) => sign === group || SPACES.test(sign) || (/['’]/.test(group) && /['’]/.test(sign));

/** A plain number for one in the user's format, or null. `isUnsure` says that elsewhere it would mean something else. */
function plainNumber(typed, signs) {
  const { group } = signs;
  // Where a full stop never stands between thousands, it can only be the decimal sign, as on many keyboards.
  const isStop = group !== '.' && !typed.includes(signs.point) && typed.includes('.');
  const point = isStop ? '.' : signs.point;
  const [whole, part, ...more] = typed.split(point);
  if (more.length > 0 || (part !== undefined && !/^\d*$/.test(part))) return null;
  const between = [...whole.replace(/\d/g, '')];
  if (!between.every((sign) => isGroup(sign, group))) return null;
  // India writes 12,34,567, so only the last group must have three digits.
  // Nothing starts with a zero and has thousands, so 0.125 is a decimal with the sign of another country.
  if (between.length > 0 && !/^[1-9]\d{0,2}(?:\D\d{2,3})*\D\d{3}$/.test(whole)) return null;
  const digits = whole.replace(/\D/g, '');
  if (!digits && !part) return null;
  return {
    plain: part === undefined ? digits : `${digits}.${part}`,
    isUnsure:
      (between.length === 1 && part === undefined && /[.,]/.test(between[0])) ||
      (signs.point === ',' && isStop && part?.length === 3),
  };
}

/** The number in a text such as `€ 1.234,5` or `25,5 %`, with the rest of the text left as it was. */
function readNumber(typed, signs) {
  const text = withPlainDigits(typed.replace(MARKS, '')).replace(MINUS, '-');
  const run = /(?:\d|[.,٫](?=\d))(?:[\d.,٫٬'’]|[\s\u00a0\u2009\u202f](?=\d))*/.exec(text);
  if (!run) return { text };
  const read = plainNumber(run[0], signs);
  if (!read) return null;
  return { ...read, text: (text.slice(0, run.index) + read.plain + text.slice(run.index + run[0].length)).trim() };
}

export const fullYear = (text) => {
  if (text.length !== 2) return Number(text);
  // 26 is this century, and 87 is the last one.
  const now = new Date().getFullYear();
  const year = Math.floor(now / 100) * 100 + Number(text);
  return year > now + 30 ? year - 100 : year;
};
/** A year with digits missing. Two digits are enough only in our own calendar, and three only in Taiwan's. */
const isPartYear = (r, text) => text.length < 4 && text.length !== { gregory: 2, roc: 3 }[r.calendar];
const plainDay = (y, m, d) => {
  const text = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return dayOf(text) === null ? null : text;
};

/** The years of ours that a year of each calendar can be in. The day itself is looked up near them. */
const YEARS_FROM = Object.freeze({
  gregory: (y) => [y],
  buddhist: (y) => [y - 543],
  roc: (y) => [y + 1911],
  persian: (y) => [y + 621],
  hebrew: (y) => [y - 3760],
  // Reiwa, Heisei and Showa.
  japanese: (y) => [y + 2018, y + 1988, y + 1925],
  'islamic-umalqura': (y) => [Math.floor(y * 0.970224 + 621.57)],
});
const isNear = (year) => year >= 1800 && year <= 2200;

/** What is worked out once for the settings in use, because a pasted table asks for it in every cell. */
const worked = new WeakMap();
const once = (r, key, make) => {
  if (!worked.has(r)) worked.set(r, new Map());
  const known = worked.get(r);
  if (!known.has(key)) known.set(key, make());
  return known.get(key);
};

/** The first day in a year of the user's calendar that is written as `text`, or null. `write` gives the ways to write it. */
function dayWritten(r, y, text, key, write) {
  for (const near of (YEARS_FROM[r.calendar]?.(y) ?? []).filter(isNear)) {
    const days = once(r, `${key}|${near}`, () => {
      const found = new Map();
      const start = dayOf(plainDay(near, 1, 1));
      // A Hebrew year starts in September of the year before, and an Islamic one can end in the summer of the next.
      for (let day = start - 125; day < start + 560; day += 1)
        for (const way of write(dateOf(day))) if (!found.has(way)) found.set(way, dateOf(day));
      return found;
    });
    if (days.has(text)) return days.get(text);
  }
  return null;
}

const dayInCalendar = (r, y, m, d) =>
  dayWritten(r, y, `${y}/${m}/${d}`, 'figures', (iso) => {
    const at = r.dateNumbers(iso);
    return [`${at.year}/${at.month}/${at.day}`];
  });

const sameText = (text) =>
  withPlainDigits(text.replace(MARKS, ''))
    .replace(/[\s\u00a0\u2009\u202f]+/g, ' ')
    .trim()
    .toLowerCase();

/** A date copied from this app, whatever the language does to its words. */
function dayAsShown(r, typed) {
  const text = sameText(typed);
  for (const number of text.match(/\d+/g) ?? []) {
    const day = dayWritten(r, Number(number), text, 'words', (iso) => [
      sameText(r.day(iso, 'long')),
      sameText(r.day(iso, 'medium')),
    ]);
    if (day) return { text: day };
  }
  return null;
}

/** A date with the month in words, such as `3 April 2027` or `3 de abril de 2027`. */
function dayInWords(r, text) {
  const { months, others } = once(r, 'words', r.dateWords);
  const all = wordsIn(text);
  // 10:11:12 is a time, and 10-11 April is more than one day.
  if (all.length === 0 || /[^\p{L}\p{M}\d\s.,/’'()-]|\d\s*-\s*\d/u.test(text)) return null;
  const words = all.filter((word) => months.has(word) || !others.has(word));
  const numbers = text.match(/\d+/g) ?? [];
  if (words.length === 0 && numbers.length === 3) return numbers.join('/');
  if (words.length !== 1 || numbers.length !== 2) return null;
  const [y, d] = numbers[0].length > 2 ? numbers : numbers.toReversed();
  if (isPartYear(r, y) || (y.length === 2 && !/\d\.?$/.test(text))) return null;
  const month = months.get(words[0]);
  if (month) return madeDay(r, fullYear(y), month, Number(d));
  // The month's name on its own can differ, and someone with another calendar also knows the months of ours.
  const names = once(r, 'names', () => ['long', 'short'].map((style) => r.months(style).flatMap(wordsIn)));
  const at = Math.max(...names.map((list) => list.indexOf(words[0])));
  const isOther = r.calendar !== 'gregory' && !isNear(Number(y));
  const made = at < 0 || isOther ? null : plainDay(fullYear(y), at + 1, Number(d));
  return made && { text: made };
}

const FIGURES = /^(\d{1,4})\s*[./\-\s]\s*(\d{1,2})\s*[./\-\s]\s*(\d{1,4})\.?$/;
function readFigures(r, text) {
  const [, a, b, c] = FIGURES.exec(text) ?? [];
  if (!a) return null;
  const isYearFirst = a.length > 2 || (r.dateOrder === 'ymd' && a.length === 2 && c.length < 3);
  const year = isYearFirst ? a : c;
  if (isPartYear(r, year)) return null;
  if (isYearFirst) {
    const made = madeDay(r, fullYear(year), Number(b), Number(c));
    // 31/12/26 is 2031 where the year comes first, and the end of 2026 for whoever copied it from elsewhere.
    return made && { ...made, isUnsure: a.length === 2 };
  }
  const [x, y] = [Number(a), Number(b)];
  if (x > 12 && y > 12) return null;
  const isSure = x > 12 || y > 12 || x === y;
  // A place that writes the year first says nothing about the other two.
  if (r.dateOrder === 'ymd' && !isSure) return null;
  const isDayFirst = isSure ? x > 12 || (x === y && y <= 12) : r.dateOrder === 'dmy';
  const [day, month] = isDayFirst ? [x, y] : [y, x];
  const made = madeDay(r, fullYear(c), month, day);
  const isOtherWay = x !== y && r.dateOrder !== 'ymd' && isDayFirst !== (r.dateOrder === 'dmy');
  return made && { ...made, isUnsure: !isSure, isOtherWay };
}

/** The stored form of a date as the user writes it, or null. `isUnsure` says that elsewhere it would mean another day. */
function readDay(typed, r) {
  const text = withPlainDigits(typed.replace(MARKS, ''))
    .replace(/(\d)\s*[年月년월]\s*(?=\d)/g, '$1/')
    .replace(/[日일]$/, '')
    .trim();
  const isOurs = r.calendar === 'gregory';
  if (dayOf(text) !== null) {
    // 2026-12-31 is always read as it is stored. 2569-12-31 can be a year of the user's own calendar.
    const year = Number(text.slice(0, 4));
    const canBeTheirs = !isOurs && !isNear(year) && (YEARS_FROM[r.calendar]?.(year) ?? []).some(isNear);
    if (!canBeTheirs) return { text };
  }
  if (FIGURES.test(text)) return readFigures(r, text);
  // Another calendar can have a number in the name of a month, so what the app itself writes goes first there.
  const shown = () => (/\d\D+\d/.test(text) ? dayAsShown(r, typed) : null);
  const read = (isOurs ? null : shown()) ?? dayInWords(r, text) ?? (isOurs ? shown() : null);
  return typeof read === 'string' ? readFigures(r, read) : read;
}

function madeDay(r, y, m, d) {
  // Someone with another calendar also types years such as 2026, and only one of the two can be near today.
  const isOurs = r.calendar === 'gregory';
  const text = (isOurs ? null : dayInCalendar(r, y, m, d)) ?? (isOurs || isNear(y) ? plainDay(y, m, d) : null);
  return text && { text };
}

const isDecimalComma = ({ point }) => point === ',';

/** Goes over the parts of a formula that are not a name in brackets or words in quotes. */
const inFormula = (text, change) =>
  text
    .split(/("(?:[^"]|"")*"|\[[^[\]]*\])/)
    .map((part, i) => (i % 2 ? part : change(part, i)))
    .join('');

/** A formula as the user writes it. Where 1,5 is a number, a semicolon stands between the values, as in spreadsheets. */
export function formulaShown(stored, fields) {
  const shown = shownFormula(stored, fields);
  if (!isDecimalComma(region().signs)) return shown;
  return inFormula(shown, (part) => part.replaceAll(',', ';').replace(/(\d*)\.(\d+)/g, '$1,$2'));
}

/** What to know about the signs of a formula, where they differ from the usual ones. */
export const formulaHint = () =>
  isDecimalComma(region().signs) ? say('semicolons', { example: 'ROUND([Cost]; 2)' }) : '';

/** What is stored for a formula as the user typed it. Throws when it can't be read. */
export function formulaTyped(typed, fields) {
  // Arabic has its own digits, decimal sign, comma and semicolon, and none of them can mean anything else.
  const isComma = isDecimalComma(region().signs);
  const arabic = { '٫': '.', '،': ',', '؛': isComma ? ';' : ',' };
  const text = inFormula(typed, (part) => withPlainDigits(part).replace(/[٫،؛]/g, (sign) => arabic[sign]));
  if (!isComma) return storedFormula(text, fields);
  const found = { decimal: false, between: false };
  const plain = inFormula(text, (part, i) => {
    if (region().signs.group === '.' && /\d\.\d/.test(part)) throw new FormulaError(say('decimals'));
    // A comma after a number, a sign or an opening bracket belongs to a number. After a name or `)` it stands between two.
    const commas = part.replace(/,/g, (_, from) => {
      const next = part[from + 1] ?? '[';
      const before = part.slice(0, from).trimEnd().at(-1) ?? (i === 0 ? '=' : ')');
      const isDecimal = /\d/.test(next) && before !== ')';
      if (isDecimal) found.decimal = true;
      else if (next !== ' ') found.between = true;
      return isDecimal ? '.' : ',';
    });
    return commas.replaceAll(';', ',');
  });
  if (found.decimal && found.between) throw new FormulaError(`${say('commaIs')} ${formulaHint()}`);
  try {
    return storedFormula(plain, fields);
  } catch (err) {
    throw err.sign ? new FormulaError(say('semicolon', { sign: err.sign })) : err;
  }
}

/** What stands in a box for a plain number: the user's own decimal sign, and no thousands to get in the way. */
export const numberShown = (plain, { point } = region().signs) => {
  return point !== '.' && /^-?\d*\.\d+$/.test(plain) ? plain.replace('.', point) : plain;
};

const currencyOf = ({ kind, settings }) =>
  kind === 'money' && isCurrency(settings?.currency) ? settings.currency : '';
/** The signs that the numbers of a field are written with. Some places write money with other ones. */
export const signsOf = (field) => (currencyOf(field) ? region().moneySigns(currencyOf(field)) : region().signs);

const EXAMPLE = '1.5';
/**
 * Reads a value of a field. `text` is its plain form, or the text itself where there is nothing to change. `why` says
 * what to do about one that can't be read. `isUnsure` marks one that means something else in another country, and
 * `isOtherWay` a date such as 5/13/2027 where the day comes first.
 */
export function readLocal(field, typed) {
  const r = region();
  if (!typed.trim()) return { text: typed };
  if (field.kind === 'date') return readDay(typed, r) ?? { text: typed, isWrong: true };
  if (!isNumberKind(field.kind)) return { text: typed };
  // The sign can hold letters that differ by country, such as AU$, and what is stored has no sign at all.
  const currency = currencyOf(field);
  const without = currency ? typed.replace(r.currencySign(currency), '') : typed;
  // A$5 without its $ is not an amount any more, so then the whole of it is read.
  const bare = /[\p{L}\p{Sc}]/u.test(without) ? typed : without;
  const signs = signsOf(field);
  const read = readNumber(bare, signs);
  // An amount is also read as the user's other numbers are written, and what could be either shows how it was read.
  const other = currency ? readNumber(bare, r.signs) : read;
  if (read ?? other)
    return { ...(read ?? other), isUnsure: (read ?? other).isUnsure || read?.plain !== (other ?? read).plain };
  const why = signs.point !== '.' ? ` ${say('decimalsAs', { example: numberShown(EXAMPLE, signs) })}` : '';
  return { text: typed, isWrong: true, why };
}

/** How something that could mean two things was read, to show beside it before it is saved. */
export function readingOf(field, typed) {
  if (takesFormula(field) && isFormula(typed.trim())) return '';
  const { text, plain, isUnsure } = readLocal(field, typed);
  if (field.kind === 'date' && text !== typed.trim() && dayOf(text) !== null) return region().day(text, 'long');
  return isUnsure && plain ? numberShown(plain, signsOf(field)) : '';
}

/** The same in words, for the message after a paste. Empty when it could mean only one thing. */
export function howRead(field, typed) {
  const how = readLocal(field, typed).isUnsure ? readingOf(field, typed) : '';
  return how && say('readAs', { typed: typed.trim(), how });
}

/** Whether the browser's own date box may write a date in another way than the app does. */
const isDateSet = () => ['language', 'region', 'dateOrder', 'calendar'].some((key) => region().set[key]);

/** A line beside a box that says how it is read, for a box that could be read in two ways. `show` looks again. */
export function readingLine(doc, field, box) {
  const line = doc.createElement('span');
  line.className = 'tk-reading';
  line.setAttribute('role', 'status');
  const show = () => {
    const isPicker = box.type === 'date';
    const words =
      isPicker && !isDateSet() ? '' : isPicker ? region().day(box.value, 'long') : readingOf(field, box.value);
    line.textContent = words && `= ${words}`;
    line.hidden = !words;
  };
  show();
  return { line, show };
}
