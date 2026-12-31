// Reads what the user typed or pasted in their own format, such as `1.234,5` or `31.12.2026`, into the plain form that is
// stored, and writes the plain form the way they would type it (#3468). Only the browser does this. The server, formulas
// and assistants use the plain form alone.

import { dateOf, dayOf, isCurrency, isNumberKind, takesFormula } from './field-values.js';
import { FormulaError, isFormula, shownFormula, storedFormula } from './formula-parse.js';
import { region, wordsIn } from './region.js';

const SPACES = /[\s\u00a0\u2009\u202f]/;
const MINUS = /[\u2212\u2010\u2011\u2013]/g;
const MARKS = /[\u200e\u200f\u061c]/g;

/** Digits of another script become 0 to 9. Those are what `\p{Nd}` holds, always ten in a row. */
const withPlainDigits = (text) =>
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
  if (between.length > 0 && !/^\d{1,3}(?:\D\d{2,3})*\D\d{3}$/.test(whole)) return null;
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

const fullYear = (text) => {
  if (text.length !== 2) return Number(text);
  // 26 is this century, and 87 is the last one.
  const now = new Date().getFullYear();
  const year = Math.floor(now / 100) * 100 + Number(text);
  return year > now + 30 ? year - 100 : year;
};
/** Two digits say a century only in our own calendar. */
const isShortYear = (r, text) => text.length < 3 && r.calendar !== 'gregory';
const plainDay = (y, m, d) => {
  const text = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return dayOf(text) === null ? null : text;
};

/** How far each calendar's years are from ours. The day itself is looked up near there. */
const YEARS_FROM = Object.freeze({
  buddhist: (y) => y - 543,
  roc: (y) => y + 1911,
  persian: (y) => y + 621,
  'islamic-umalqura': (y) => Math.floor(y * 0.970224 + 621.57),
});
function dayInCalendar(r, y, m, d) {
  const near = YEARS_FROM[r.calendar]?.(y);
  if (near === undefined || near < 1800 || near > 2200) return null;
  const start = dayOf(plainDay(near, 1, 1));
  for (let day = start - 40; day < start + 430; day += 1) {
    const at = r.dateNumbers(dateOf(day));
    if (at.day === d && at.month === m && at.year === y) return dateOf(day);
  }
  return null;
}

/** A date with the month in words, such as `3 April 2027` or `3 de abril de 2027`. */
function dayInWords(r, text) {
  const { months, others } = r.dateWords();
  const words = wordsIn(text).filter((word) => months.has(word) || !others.has(word));
  const numbers = text.match(/\d+/g) ?? [];
  if (words.length === 0 && numbers.length === 3) return numbers.join('/');
  if (words.length !== 1 || numbers.length !== 2) return null;
  const [y, d] = numbers[0].length > 2 ? numbers : numbers.toReversed();
  if (isShortYear(r, y)) return null;
  const month = months.get(words[0]);
  if (month) return madeDay(r, fullYear(y), month, Number(d));
  // The month's name on its own can differ, and someone with another calendar also knows the months of ours.
  const names = ['long', 'short'].map((style) => r.months(style).flatMap(wordsIn));
  const at = Math.max(...names.map((list) => list.indexOf(words[0])));
  const made = at < 0 ? null : plainDay(fullYear(y), at + 1, Number(d));
  return made && { text: made };
}

const FIGURES = /^(\d{1,4})\s*[./\-\s]\s*(\d{1,2})\s*[./\-\s]\s*(\d{1,4})\.?$/;
function readFigures(r, text) {
  const [, a, b, c] = FIGURES.exec(text) ?? [];
  if (!a) return null;
  if (isShortYear(r, a) && isShortYear(r, c)) return null;
  if (a.length > 2) return madeDay(r, Number(a), Number(b), Number(c));
  if (c.length === 3 || (c.length === 1 && r.dateOrder !== 'ymd')) return null;
  if (r.dateOrder === 'ymd' && c.length < 4) return madeDay(r, fullYear(a.padStart(2, '0')), Number(b), Number(c));
  const [x, y] = [Number(a), Number(b)];
  if (x > 12 && y > 12) return null;
  const isSure = x > 12 || y > 12 || x === y;
  // A place that writes the year first says nothing about the other two.
  if (r.dateOrder === 'ymd' && !isSure) return null;
  const isDayFirst = isSure ? x > 12 || (x === y && y <= 12) : r.dateOrder === 'dmy';
  const [day, month] = isDayFirst ? [x, y] : [y, x];
  const made = madeDay(r, fullYear(c), month, day);
  return made && { ...made, isUnsure: !isSure };
}

/** The stored form of a date as the user writes it, or null. `isUnsure` says that elsewhere it would mean another day. */
function readDay(typed, r) {
  const text = withPlainDigits(typed.replace(MARKS, ''))
    .replace(/(\d)\s*[年月년월]\s*(?=\d)/g, '$1/')
    .replace(/[日일]$/, '')
    .trim();
  if (dayOf(text) !== null) return { text };
  if (FIGURES.test(text)) return readFigures(r, text);
  const read = dayInWords(r, text);
  return typeof read === 'string' ? readFigures(r, read) : read;
}

function madeDay(r, y, m, d) {
  // Someone with another calendar also types years such as 2026, and only one of the two can be near today.
  const text = dayInCalendar(r, y, m, d) ?? plainDay(y, m, d);
  return text && { text };
}

const isDecimalComma = ({ point }) => point !== '.';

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

/** What is stored for a formula as the user typed it. Throws when it can't be read. */
export function formulaTyped(typed, fields) {
  if (!isDecimalComma(region().signs)) return storedFormula(typed, fields);
  const plain = inFormula(typed, (part, i) => {
    if (region().signs.group === '.' && /\d\.\d/.test(part))
      throw new FormulaError('Write decimals with a comma, as in 1,5, and leave out thousands.');
    // A comma after a number, a sign or an opening bracket belongs to a number. After a name or `)` it stands between two.
    const commas = part.replace(/,(?=\d)/g, (_, from) => {
      const before = part.slice(0, from).trimEnd().at(-1) ?? (i === 0 ? '=' : ')');
      return before === ')' ? ',' : '.';
    });
    return commas.replaceAll(';', ',');
  });
  try {
    return storedFormula(plain, fields);
  } catch (err) {
    throw new FormulaError(err.message.replace('A comma', 'A semicolon'));
  }
}

/** What stands in a box for a plain number: the user's own decimal sign, and no thousands to get in the way. */
export const numberShown = (plain) => {
  const { point } = region().signs;
  return point !== '.' && /^-?\d*\.\d+$/.test(plain) ? plain.replace('.', point) : plain;
};

const EXAMPLE = '1.5';
/**
 * Reads a value of a field. `text` is its plain form, or the text itself where there is nothing to change. `why` says
 * what to do about one that can't be read. `isUnsure` marks one that means something else in another country.
 */
export function readLocal(field, typed) {
  const r = region();
  if (!typed.trim()) return { text: typed };
  if (field.kind === 'date') return readDay(typed, r) ?? { text: typed, isWrong: true };
  if (!isNumberKind(field.kind)) return { text: typed };
  // The sign can hold letters that differ by country, such as AU$, and what is stored has no sign at all.
  const currency = field.kind === 'money' && isCurrency(field.settings?.currency) ? field.settings.currency : '';
  const without = currency ? typed.replace(r.currencySign(currency), '') : typed;
  // A$5 without its $ is not an amount any more, so then the whole of it is read.
  const bare = /[\p{L}\p{Sc}]/u.test(without) ? typed : without;
  const signs = currency ? r.moneySigns(currency) : r.signs;
  const read = readNumber(bare, signs);
  if (read) return read;
  const why = isDecimalComma(signs) ? ` Write decimals as in ${numberShown(EXAMPLE)}.` : '';
  return { text: typed, isWrong: true, why };
}

/** How something that could mean two things was read, to show beside it before it is saved. */
export function readingOf(field, typed) {
  if (takesFormula(field) && isFormula(typed.trim())) return '';
  const { text, plain, isUnsure } = readLocal(field, typed);
  if (field.kind === 'date' && text !== typed.trim() && dayOf(text) !== null) return region().day(text, 'long');
  return isUnsure && plain ? numberShown(plain) : '';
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
