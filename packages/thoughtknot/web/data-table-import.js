// Reads a large paste or a file into a data table (#3542): what stands between the values, whether the first row has the
// headings, and what kind each column is. It works in short turns, so that the screen never stands still. Nothing is
// guessed away: what doesn't fit its column is kept as it was, and marked.

import { LIMITS, bigSend } from './data-table-big.js';
import { dateOrderOf, kindOf, ordersSaid, readerOf } from './data-table-kinds.js';
import { usualCurrency } from './note-field-add.js';
import { readLocal, withPlainDigits } from './note-typed.js';
import { withoutMark } from './table-text.js';
import { untitled } from './common-words.js';
import { wordsFor } from './words.js';

const say = wordsFor('dataImport', {
  tooBig: 'That is too much for one table. A table takes up to {rows} rows and {columns} columns.',
  tooLong: 'Row {row} has a value of {count} characters. A cell takes up to {most}.',
  notText: 'That file is not text. In the spreadsheet, choose to save it as CSV, and then choose that file.',
  none: 'There are no rows in that.',
  noneIn: 'There are no rows in "{name}".',
  column: 'Column {n}',
  misfits: { one: '{count} value does not fit, and is marked.', other: '{count} values do not fit, and are marked.' },
});

const TURN_MS = 30;
const LONGEST_NAME = 80;

/** Gives the screen a turn whenever this has worked for a moment. */
function turns() {
  let since = Date.now();
  return async () => {
    if (Date.now() - since < TURN_MS) return;
    await new Promise((resolve) => setTimeout(resolve));
    since = Date.now();
  };
}

/** The words of a file. Excel on Windows writes files in the older letters of its country, or in two bytes for each letter. */
export function textOf(bytes) {
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.subarray(0, 4096).includes(0)) throw new Error(say('notText'));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const MARKS = ['\t', ';', ',', '|'];

/** What stands between the values: the sign that is there equally often in each of the first lines. */
export function separatorOf(text) {
  // Excel can say it in the first line.
  const [, told] = /^sep=(.)\r?\n/i.exec(text) ?? [];
  if (told) return told;
  const lines = text.slice(0, 50_000).replace(/"(?:[^"]|"")*"/g, '').split(/\r\n?|\n/).filter(Boolean).slice(0, 30); // prettier-ignore
  const score = (mark) => {
    const counts = lines.map((line) => line.split(mark).length - 1);
    const usual = [...counts].sort((x, y) => x - y)[Math.floor(counts.length / 2)] ?? 0;
    return usual === 0 ? 0 : (counts.filter((n) => n === usual).length / counts.length) * 1000 + usual;
  };
  const best = MARKS.map((mark) => [score(mark), mark]).sort((x, y) => y[0] - x[0])[0];
  return best[0] > 0 ? best[1] : '\t';
}

/** The rows of a text, without the empty ones. A value in quotes can hold the separator and new lines. */
export async function rowsOf(text, mark) {
  const rest = turns();
  const all = text.replace(/^\ufeff/, '').replace(/^sep=.\r?\n/i, '');
  const rows = [];
  let row = [];
  let at = 0;
  const endRow = () => {
    // The mark that this app and others put before words like a formula isn't part of them.
    row = row.map(withoutMark);
    if (row.some((cell) => cell.trim())) rows.push(row);
    row = [];
  };
  while (at < all.length) {
    let cell;
    const close = all[at] === '"' ? endOfQuote(all, at, mark) : -1;
    if (close > 0) {
      cell = all.slice(at + 1, close).replaceAll('""', '"');
      at = close + 1;
    } else {
      let end = at;
      while (end < all.length && all[end] !== mark && all[end] !== '\n' && all[end] !== '\r') end += 1;
      cell = all.slice(at, end).trim();
      at = end;
    }
    row.push(cell);
    if (all[at] === mark) {
      at += 1;
      // A separator at the very end has an empty value after it.
      if (at === all.length) row.push('');
      continue;
    }
    at += all[at] === '\r' && all[at + 1] === '\n' ? 2 : 1;
    endRow();
    if (rows.length > LIMITS.rows + 1) throw new Error(say('tooBig', LIMITS));
    if (rows.length % 500 === 0) await rest();
  }
  endRow();
  return rows;
}

/** Where a value in quotes ends, or -1 when the quote is only the first sign of an ordinary value. */
function endOfQuote(all, from, mark) {
  for (let at = from + 1; ; at += 2) {
    at = all.indexOf('"', at);
    if (at < 0) return -1;
    if (all[at + 1] !== '"') return at + 1 === all.length || [mark, '\n', '\r'].includes(all[at + 1]) ? at : -1;
  }
}

const isWord = (text) => {
  const typed = text.trim();
  if (!typed || /^[\d\s.,%$€£¥+-]+$/.test(withPlainDigits(typed))) return false;
  return readLocal({ kind: 'date' }, typed).isWrong === true;
};

/** Whether the first row says what the columns are: words, with none of them twice. */
export function hasHeadings([first, ...rows]) {
  const names = first.map((name) => name.trim().toLowerCase()).filter(Boolean);
  if (rows.length === 0 || names.length < first.length / 2) return false;
  return new Set(names).size === names.length && first.every((name) => !name.trim() || isWord(name));
}

function nameColumns(heads, count) {
  const taken = new Set();
  return Array.from({ length: count }, (_, i) => {
    const name = ((heads?.[i] ?? '').replace(/\s+/g, ' ').trim() || say('column', { n: i + 1 })).slice(0, LONGEST_NAME);
    let free = name;
    for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${name} ${n}`;
    taken.add(free.toLowerCase());
    return free;
  });
}

/** What there is to say about the rows before they are read, for the panel. `rows` still has the headings in it. */
export function lookAt(rows, name = '') {
  if (rows.length === 0) throw new Error(name ? say('noneIn', { name }) : say('none'));
  const wide = rows.reduce((most, row) => Math.max(most, row.length), 0);
  const isHeaded = hasHeadings(rows);
  if (rows.length - (isHeaded ? 1 : 0) > LIMITS.rows || wide > LIMITS.columns || wide * rows.length > LIMITS.cells)
    throw new Error(say('tooBig', LIMITS));
  const body = isHeaded ? rows.slice(1) : rows;
  const orders = [];
  for (let x = 0; x < wide; x += 1) {
    if (kindOf(body, x, 'AUD') === 'date') orders.push(dateOrderOf(body.map((row) => row[x] ?? '')));
  }
  const open = orders.filter(({ isSure, hasAny }) => hasAny && !isSure);
  // A column that says nothing by itself is most likely written like the others in the file.
  const { order = null } = orders.find(({ isSure }) => isSure) ?? open[0] ?? {};
  // Columns that settle their own order can differ, and then no one order is ticked until the user picks one.
  const own = orders.filter(({ hasAny }) => hasAny).map((one) => (one.isSure || one.isMost ? one.order : order));
  return { rows, name, wide, isHeaded, order, isMixed: new Set(own).size > 1, isOpen: open.length > 0 };
}

/** Reads all values. `isHeaded` and `order` are what the user settled, or what was found. */
export async function readRows(ctx, { rows, wide, isHeaded, order, isChosen }) {
  const rest = turns();
  const currency = usualCurrency(ctx.local.fields);
  const body = isHeaded ? rows.slice(1) : rows;
  const names = nameColumns(isHeaded ? rows[0] : null, wide);
  const columns = [];
  for (const [x, name] of names.entries()) {
    const kind = kindOf(body, x, currency);
    columns.push({ name, kind, ...(kind === 'money' ? { currency } : {}) });
    await rest();
  }
  const fields = columns.map(({ kind, currency: own }) => ({ kind, choices: [], settings: { currency: own } }));
  const readers = fields.map((field, x) =>
    readerOf(field, { texts: field.kind === 'date' ? body.map((row) => row[x] ?? '') : [], order, isChosen }),
  );
  const orders = readers.map((one, x) => ({ name: names[x], order: one.order })).filter((one) => one.order);
  const values = [];
  let misfits = 0;
  let unsure = '';
  for (const [y, row] of body.entries()) {
    const out = [];
    for (const [x, field] of fields.entries()) {
      const text = row[x] ?? '';
      if (text.length > LIMITS.cell)
        throw new Error(say('tooLong', { row: y + 1, count: text.length, most: LIMITS.cell }));
      if (!text.trim()) out.push(null);
      else if (field.kind === 'text') out.push(text);
      else {
        const { value, isMisfit, unsure: how } = readers[x].read(text);
        if (isMisfit) misfits += 1;
        unsure ||= how ?? '';
        out.push(value);
      }
    }
    values.push(out);
    if (y % 200 === 0) await rest();
  }
  return { columns, values, misfits, unsure, orders };
}

/** What was understood, as one line. */
export function saidOf({ orders, misfits, unsure }) {
  const words = [ordersSaid(orders), unsure].filter(Boolean);
  if (misfits > 0) words.push(say('misfits', { count: misfits }));
  return words.join(' ');
}

/** A table on its way to the server. After a failure, `hold` and `make` can be called again. */
export async function makeJob(ctx, found, { title, onPart }) {
  const read = await readRows(ctx, found);
  const { columns, values } = read;
  const name = title || found.name || untitled();
  const named = columns.map((_, i) => ({ id: `c_${i + 1}`, kind_rev: 1 }));
  const job = bigSend(ctx, ctx.coreBase(), { rows: values, about: name.slice(0, 200), onPart });
  return {
    ...{ hold: job.hold, drop: job.drop },
    async make({ into, topic }) {
      const { answers, entry } = await job.use((from) => [
        { op: 'create_table', as: 'new', title: name, columns, ...(into ? { in: into } : { topic }) },
        { op: 'add_rows', table: '$new', columns: named, ...from },
      ]);
      return { table: { id: answers[0].table, title: name }, entry, unsure: saidOf(read) };
    },
  };
}
