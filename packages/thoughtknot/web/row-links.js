// A cell of a data table that points to a row of another table (#3542). It holds the table and the number of the row, so it
// follows when that row gets another name. A column can allow several, and then each has a line of its own in the cell. The
// screen and the server both read it with this.

import { wordsFor } from './words.js';

const say = wordsFor('rowLinks', {
  bin: '{name} (in the Bin)',
  gone: 'A row that was removed for good',
  noName: 'Row {n}, which has no name',
  notRead: 'A row of another table',
});

const REF = /^tk-row:(.{1,200}):([1-9]\d{0,15})$/u;

/** The kind of a link from a note to a row. It says which field of the note it is in. */
export const ROW_LINK = 'row_link';
/** The kind of the link from a table to itself that holds the name of such a field, once for all notes. */
export const LINK_FIELD = 'link_field';

export const refTo = (table, row) => `tk-row:${table}:${row}`;
/** Which row a value points to, or null when it is a value like any other. */
export function readRef(value) {
  const found = typeof value === 'string' && value.startsWith('tk-row:') ? REF.exec(value) : null;
  const row = Number(found?.[2]);
  return found && Number.isSafeInteger(row) ? { table: found[1], row } : null;
}
export const isRef = (value) => readRef(value) !== null;
/** The links in a cell. Words that name no row can stand beside them. */
export const refsIn = (value) =>
  typeof value === 'string' && value.includes('tk-row:') ? value.split('\n').filter(isRef) : [];
export const hasRef = (value) => refsIn(value).length > 0;
/** The parts of a cell: each link, and what else there is. A value without a link is one part. */
export const partsOf = (value) => (hasRef(value) ? value.split('\n') : [value]);
/** A cell with these parts, each link once and the links first. */
export const cellOf = (parts) => {
  const words = parts.filter((one) => !isRef(one));
  return [...new Set(parts.filter(isRef)), ...words].join('\n') || null;
};
/** Whether a cell has links and nothing else, or is empty. */
export const isAllRefs = (value) => value === null || partsOf(value).every(isRef);

/** Several names in one line. When one has a comma in it, they are kept apart by another sign. */
export const joined = (names) => names.join(names.some((name) => /[,،、;]/.test(name)) ? '; ' : ', ');
/** The names in a line of words. */
export const namesIn = (words) =>
  words
    .split(words.includes('\n') ? '\n' : words.includes(';') ? ';' : /[,،、]/)
    .map((one) => one.trim())
    .filter(Boolean);
/** What a cell of links becomes as words. `nameOf` gives the name of a row, and one without a name keeps its number. */
export function asNames(value, nameOf) {
  const parts = partsOf(value);
  if (parts.length === 1) return nameOf(value) ?? value;
  const names = parts.map((one) => (isRef(one) ? (nameOf(one) ?? `#${readRef(one).row}`) : one));
  // With both signs in a name, only a line for each keeps them apart.
  return names.some((name) => name.includes(';')) ? names.join('\n') : joined(names);
}

/** Whether a cell is a link. Outside a column of links, text that only looks like one is what the user typed. */
export const isLinkIn = ({ kind, links }, value) =>
  hasRef(value) && (kind === 'link' || (Boolean(links) && refsIn(value).some((ref) => !links.get(ref)?.no_table)));

/** What such a cell says. `links` is what the server sent along: the name of each row, and whether it is in the Bin. */
export function linkWords(links, value) {
  return joined(partsOf(value).map((one) => (isRef(one) ? wordsOf(links, one) : one)));
}
function wordsOf(links, value) {
  const found = links?.get(value);
  if (!found) return say('notRead');
  if (found.state === 'gone') return say('gone');
  const name = found.name ?? say('noName', { n: readRef(value).row });
  return found.state === 'bin' ? say('bin', { name }) : name;
}
