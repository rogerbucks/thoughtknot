// A table as text for a file that any spreadsheet opens (#3346). The copy of one table and the copy of everything (#3590)
// are both made with this.

import { Mistake, canHaveFields, isEmptyValue, readValue } from './field-values.js';
import { rawOf } from './note-fields-data.js';
import { CHECKED, NAME } from './note-rules.js';
import { asNames, isLinkIn } from './row-links.js';
import { wordsFor } from './words.js';

const say = wordsFor('tableText', { yes: 'Yes', no: 'No', untitled: 'Untitled' });

/** Marks the text as UTF-8, or some spreadsheets show wrong letters. */
const UTF8 = '\uFEFF';

/** With the marks that it has itself, so that reading it again takes only one of them away. */
const LIKE_FORMULA = /^'*(?:\s*[=+\-@]|[\t\r\n])/;
/** Text that starts like this would be run as a formula by a spreadsheet, so it gets the mark that says it is text. */
export const asText = (text) => (LIKE_FORMULA.test(text) && !/^-\d+(?:\.\d+)?$/.test(text) ? `'${text}` : text);
/** The same words without that mark. */
export const withoutMark = (text) => (/^'+(?:\s*[=+\-@]|[\t\r\n])/.test(text) ? text.slice(1) : text);
const quoted = (text) => (/[",;\r\n\t]/.test(text) || text.trim() !== text ? `"${text.replaceAll('"', '""')}"` : text);

export function headOf({ name, kind, settings }) {
  if (kind === 'money') return `${name} (${settings.currency})`;
  if (kind === 'percent') return `${name} (%)`;
  if (kind === 'duration') return `${name} (days)`;
  return name;
}

/** The value of a field on a note, and whether it is words, which a spreadsheet must not run. Null when it has none. */
export function valueIn(node, field) {
  return canHaveFields(node) ? wordsOf(field, rawOf(node, field)) : null;
}

/** The same for a value by itself. */
export function wordsOf(field, raw) {
  if (raw instanceof Mistake || isEmptyValue(raw)) return null;
  if (isLinkIn(field, raw)) return { text: asNames(raw, (ref) => field.links?.get(ref)?.name ?? ''), isWords: true };
  const { fits, value } = readValue(field, raw);
  if (!fits) return { text: String(raw), isWords: true };
  if (field.kind === 'yesno') return { text: value ? say('yes') : say('no'), isWords: false };
  if (field.kind === 'choice') return { text: field.choices.find((c) => c.id === value).name, isWords: true };
  return { text: String(value), isWords: field.kind === 'text' || field.kind === 'link' };
}

/** The value itself and not how it is shown, so that a spreadsheet can go on working with it. */
export function cellText(node, col) {
  if (col === NAME) return asText(node.title || say('untitled'));
  if (col === CHECKED) return node.trust_status === 'official' ? say('yes') : say('no');
  const { text = '', isWords } = valueIn(node, col) ?? {};
  return isWords ? asText(text) : text;
}

/** Rows of cells as the text of a file. */
export const csvText = (rows) => `${UTF8}${rows.map((row) => row.map(quoted).join(',')).join('\r\n')}\r\n`;

export const tableText = ({ cols, nodes }) =>
  csvText([cols.map((col) => asText(headOf(col))), ...nodes.map((node) => cols.map((col) => cellText(node, col)))]);
