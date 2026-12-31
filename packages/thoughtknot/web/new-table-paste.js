// Reads the copied cells of a new table (#3541) the way the user writes numbers and dates (#3468). Only the browser does this.

import { formulaOf, isEmptyValue, isNumberKind, readValue } from './field-values.js';
import { isCode } from './new-table-data.js';
import { howRead, readLocal, withPlainDigits } from './note-typed.js';

const isBlank = (text) => text.trim() === '';
const isDate = (text) => !readLocal({ kind: 'date' }, text).isWrong;
/** 01 April 2027 and 01/04/2027 start with a 0 too, and are no codes. 01 02 03 is one. */
export const hasCode = (texts) =>
  texts.some((text) => isCode(withPlainDigits(text)) && (/^[\d\s]+$/.test(withPlainDigits(text)) || !isDate(text)));

/** Reads copied cells as one kind. Gives null when one of them isn't that. `unsure` says how the first unclear one was read. */
function readAll(field, texts) {
  const values = [];
  let unsure = '';
  for (const text of texts) {
    if (isBlank(text)) {
      values.push('');
      continue;
    }
    const read = readLocal(field, text);
    const { fits, value } = readValue(field, read.text);
    // One 5/13/2027 among days that come first says that the others are the other way round too.
    if (read.isWrong || read.isOtherWay || !fits || isEmptyValue(value)) return null;
    values.push(value);
    unsure ||= howRead(field, text);
  }
  return { values, unsure };
}

/** Money and percentages need their sign, because without one it is a plain number. */
const NEEDS = { money: /[^\s\d.,-]/, percent: /%\s*$/ };

/** The kind of a copied column, with each of its cells as what is stored. The first kind that fits all of them is it. */
export function readColumn(texts, { currency }) {
  const some = texts.filter((text) => !isBlank(text));
  for (const kind of some.length > 0 && !hasCode(some) ? ['number', 'percent', 'money', 'date', 'yesno'] : []) {
    if (!some.every((text) => (NEEDS[kind] ?? /./).test(text))) continue;
    const read = readAll({ kind, choices: [], settings: { currency } }, texts);
    if (read) return { kind, ...read };
  }
  return { kind: 'text', values: texts.map((text) => text.trim()), unsure: '' };
}

/** Copied cells as values of a field that is there already, or null when one of them doesn't fit it. */
export function readFor(field, texts) {
  if (formulaOf(field) || (isNumberKind(field.kind) && hasCode(texts))) return null;
  return readAll(field, texts);
}
