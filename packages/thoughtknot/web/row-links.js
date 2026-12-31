// A cell of a data table that points to a row of another table (#3542). It holds the table and the number of the row, so it
// follows when that row gets another name. The screen and the server both read it with this.

import { wordsFor } from './words.js';

const say = wordsFor('rowLinks', {
  bin: '{name} (in the Bin)',
  gone: 'A row that was removed for good',
  noName: 'Row {n}, which has no name',
  notRead: 'A row of another table',
});

const REF = /^tk-row:(.{1,200}):([1-9]\d{0,15})$/u;

export const refTo = (table, row) => `tk-row:${table}:${row}`;
/** Which row a value points to, or null when it is a value like any other. */
export function readRef(value) {
  const found = typeof value === 'string' && value.startsWith('tk-row:') ? REF.exec(value) : null;
  const row = Number(found?.[2]);
  return found && Number.isSafeInteger(row) ? { table: found[1], row } : null;
}
export const isRef = (value) => readRef(value) !== null;
/** Whether a cell is a link. Outside a column of links, text that only looks like one is what the user typed. */
export const isLinkIn = ({ kind, links }, value) =>
  isRef(value) && (kind === 'link' || (Boolean(links) && !links.get(value)?.no_table));

/** What such a cell says. `links` is what the server sent along: the name of each row, and whether it is in the Bin. */
export function linkWords(links, value) {
  const found = links?.get(value);
  if (!found) return say('notRead');
  if (found.state === 'gone') return say('gone');
  const name = found.name ?? say('noName', { n: readRef(value).row });
  return found.state === 'bin' ? say('bin', { name }) : name;
}
