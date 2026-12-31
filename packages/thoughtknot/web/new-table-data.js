// What a new table is made of (#3541): which tables have a name like it, and what kind each pasted column is. Used by the
// screen and by the tool for assistants, so both find the same tables.

import { FIELD_KINDS, guessKind, isEmptyValue, readValue } from './field-values.js';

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

export const isKind = (kind) => Object.hasOwn(FIELD_KINDS, kind);
