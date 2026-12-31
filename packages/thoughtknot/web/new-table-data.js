// What a new table is made of (#3541): which tables have a name like it, and what kind each pasted column is. Used by the
// screen and by the tool for assistants, so both find the same tables.

import {
  FIELD_KINDS,
  dateOf,
  dayOf,
  formulaOf,
  guessKind,
  isEmptyValue,
  isNumberKind,
  readValue,
} from './field-values.js';

const EXTRA = new Set(['a', 'an', 'the', 'my', 'our', 'of', 'for', 'and', 'table', 'tables', 'list', 'lists', 'new']);
const single = (word) => (word.length > 3 ? word.replace(/ies$/, 'y').replace(/([^s])s$/, '$1') : word);
const wordsOf = (title) => {
  const all = String(title ?? '')
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu);
  return new Set((all ?? []).filter((word) => !EXTRA.has(word)).map(single));
};

/** Whether two names say the same thing, such as "Suppliers" and "Supplier list". One can say more than the other. */
export function isAlike(one, other) {
  const [a, b] = [wordsOf(one), wordsOf(other)].sort((x, y) => x.size - y.size);
  return a.size > 0 && [...a].every((word) => b.has(word));
}

const DATE_LIKE = /^\s*\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\.?\s*$/;
/** A phone number or a code, such as 0412, +61 4 or 3E2. As a number it would lose a part of itself. */
export const isCode = (raw) =>
  typeof raw === 'string' && /^\s*(?:0\d|\+|[\d.]+e[+-]?\d+\s*$)/i.test(raw) && !DATE_LIKE.test(raw);

/** The kind of a column, from stored values such as an assistant sends: numbers, ISO dates, and yes or no. */
export function kindOf(values) {
  const some = values.filter((raw) => !isEmptyValue(raw));
  if (some.some(isCode)) return 'text';
  const count = (kind) => some.filter((raw) => readValue({ kind }, raw).fits).length;
  // 1 and 0 can be read as yes and no, but a column of them is a column of numbers.
  return guessKind({ total: some.length, numbers: count('number'), yesnos: count('yesno'), dates: count('date') });
}

/** A date as it is written in the user's region, such as 31/12/2026, as the one that is stored. Null when it is none. */
export function localDate(text, order) {
  const parts = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})\.?$/.exec(String(text).trim())?.slice(1);
  if (!parts) return null;
  const by = parts[0].length === 4 ? ['year', 'month', 'day'] : order;
  const at = Object.fromEntries(by.map((name, i) => [name, parts[i]]));
  if (at.year.length !== 4 && at.year.length !== 2) return null;
  const year = at.year.length === 2 ? `20${at.year}` : at.year;
  const date = `${year}-${at.month.padStart(2, '0')}-${at.day.padStart(2, '0')}`;
  const day = dayOf(date);
  return day !== null && dateOf(day) === date ? date : null;
}

const THOUSANDS = /\d{1,3}(?:,\d{3})+(?![\d,])/;
export const withoutThousands = (text) => text.replace(THOUSANDS, (n) => n.replaceAll(',', ''));

/** Reads a copied cell as one kind. Gives null when it isn't that. */
function readAs(kind, text, { currency, order }) {
  if (kind === 'date') return localDate(text, order) ?? (dayOf(text.trim()) === null ? null : text.trim());
  const { fits, value } = readValue(
    { kind, settings: { currency } },
    isNumberKind(kind) ? withoutThousands(text) : text,
  );
  return fits ? value : null;
}

const isBlank = (text) => text.trim() === '';
const readAll = (kind, texts, how) => texts.map((text) => (isBlank(text) ? '' : readAs(kind, text, how)));

/** Money and percentages need their sign, because without one it is a plain number. */
const NEEDS = { money: /[^\s\d.,-]/, percent: /%\s*$/ };

/** The kind of a copied column, with each of its cells as what is stored. The first kind that fits all of them is it. */
export function readColumn(texts, how) {
  const some = texts.filter((text) => !isBlank(text));
  for (const kind of some.length > 0 && !some.some(isCode) ? ['number', 'percent', 'money', 'date', 'yesno'] : []) {
    if (!some.every((text) => (NEEDS[kind] ?? /./).test(text))) continue;
    const values = readAll(kind, texts, how);
    if (values.every((value) => value !== null)) return { kind, values };
  }
  return { kind: 'text', values: texts.map((text) => text.trim()) };
}

/** Copied cells as values of a field that is there already, or null when one of them doesn't fit it. */
export function readFor(field, texts, { order }) {
  if (formulaOf(field) || (isNumberKind(field.kind) && texts.some(isCode))) return null;
  const values =
    field.kind === 'choice'
      ? texts.map((text) =>
          isBlank(text) ? '' : (readValue(field, text).fits && readValue(field, text).value) || null,
        )
      : readAll(field.kind, texts, { order, currency: field.settings?.currency });
  return values.every((value) => value !== null) ? values : null;
}

export const isKind = (kind) => Object.hasOwn(FIELD_KINDS, kind);
