// What the user asks about links between data tables (#3542): rows to pick from, what would match, what points to a row, and
// the lines for a map.
import { isGoing, liveTables } from './core-data-empty.mjs';
import { RowNames, isLinkTo, nameKey } from './core-data-links.mjs';
import { linksFromNotes, linksOfNote, noteLinksTo } from './core-data-note-links.mjs';
import { asRanges, isInRanges, isShown } from './core-data-store.mjs';
import { Refusal } from './schema.mjs';
import { isRef, readRef, refTo, refsIn } from '../web/row-links.js';

const HINTS = 2;

const need = (names, id) => {
  const data = typeof id === 'string' ? names.table(id) : null;
  if (data && !data.isInBin) return data;
  throw new Refusal('not_found', 'That table is not there.');
};

/** What tells a row apart from another one with the same name: what it says in its next columns. */
function hintOf(names, { columns, first, table }, row) {
  const others = columns.filter((c) => isShown(c) && c !== first).sort((a, b) => a.place - b.place).slice(0, 12); // prettier-ignore
  if (others.length === 0) return [];
  const values = names.db.prepare(`SELECT ${others.map((c) => c.col).join(', ')} FROM ${table} WHERE row_id = ?`);
  const there = values.get(row);
  const filled = others.filter((c) => there[c.col] !== null).slice(0, HINTS);
  return filled.map((c) => ({ column: c.header, value: names.words(c, there[c.col]).slice(0, 80) }));
}

/** Rows of a table to pick from, by their name. Those that start with the words come first. */
export function findRows(db, { table, words = '', limit = 20 }) {
  if (typeof words !== 'string' || words.length > 10_000) throw new Refusal('schema', 'words must be text.');
  const names = new RowNames(db);
  const data = need(names, table);
  const wanted = nameKey(words);
  const most = Math.min(50, Math.max(1, Number(limit) || 20));
  const rank = (key) => (key === wanted ? 0 : key.startsWith(wanted) ? 1 : 2);
  const found = [...names.list(table)].filter(([key]) => key.includes(wanted));
  if (wanted) found.sort(([a], [b]) => rank(a) - rank(b) || a.length - b.length);
  const rows = [];
  for (const [, list] of found) for (const row of list) if (rows.length < most) rows.push(row);
  const count = found.reduce((sum, [, list]) => sum + list.length, 0);
  const about = (row) => ({ row, ref: refTo(table, row), name: names.about(refTo(table, row)).name, also: hintOf(names, data, row) }); // prettier-ignore
  const { first } = data;
  const column = first && { id: first.col, kind_rev: first.kind_rev, kind: first.kind };
  return { table, title: data.title, name_column: column, count, exact: names.named(table, words).length, rows: rows.map(about) }; // prettier-ignore
}

/** What would happen if a column pointed to this table: how many cells name one row, none, or more than one. */
export function matchRows(db, { table, column: col, to }) {
  const names = new RowNames(db);
  const data = need(names, table);
  need(names, to);
  const column = data.columns.find((c) => c.col === col && isShown(c));
  if (!column) throw new Refusal('not_found', 'That column is not there.');
  // In the column that names the rows, each cell can be different.
  const by = column === data.first ? '1, 2' : '1';
  const all = db.prepare(
    `SELECT ${col} AS value, ${by === '1' ? 'NULL' : 'row_id'} AS row, COUNT(*) AS n FROM ${data.table}
     WHERE hidden_by IS NULL AND ${col} IS NOT NULL GROUP BY ${by}`,
  );
  const out = { match: 0, none: 0, unclear: 0, first_none: null, first_unclear: null };
  for (const { value, row, n } of all.iterate()) {
    const name = names.words(column, value);
    const [only, ...others] = names.named(to, name);
    const isOwn = only && row !== null && names.isRound(refTo(to, only), { table, row, col });
    const rows = isOwn ? 0 : only ? 1 + others.length : 0;
    const what = rows === 1 ? 'match' : rows === 0 ? 'none' : 'unclear';
    out[what] += n;
    if (what !== 'match') out[`first_${what}`] ??= name.slice(0, 80);
  }
  return out;
}

/** The columns of tables that are not in the Bin which point to this table. */
function* pointing(db, table) {
  for (const data of liveTables(db)) {
    if (isGoing(db, data.id)) continue;
    for (const column of data.columns) if (isShown(column) && isLinkTo(column, table)) yield { ...data, column };
  }
}

/** How many cells point to rows that are in the Bin. Once that is emptied, they can only say that the row is gone. */
export function linksToBin(db) {
  const names = new RowNames(db);
  let count = 0;
  for (const { id, table, columns } of liveTables(db)) {
    if (isGoing(db, id)) continue;
    for (const { col } of columns.filter((c) => isShown(c) && c.kind === 'link')) {
      const read = `SELECT ${col} AS value, COUNT(*) AS n FROM ${table} WHERE hidden_by IS NULL AND ${col} IS NOT NULL GROUP BY 1`;
      for (const { value, n } of db.prepare(read).iterate())
        if (refsIn(value).some((ref) => names.about(ref).state === 'bin')) count += n;
    }
  }
  return count + noteLinksTo(db, (ref) => names.about(ref).state === 'bin');
}

const FEW = 5000;
const NAMED = 5;

/**
 * What points to rows of a table, or to any of them: for each column how many cells do, with the first few by name. Rows
 * that go along with them are left out. `isGone` is for once they are in the Bin, and
 * `counts` picks the cells.
 */
export function usersOf(db, { table, rows = null }, isGone = false, counts = () => true) {
  const names = new RowNames(db);
  if (!isGone) need(names, table);
  const ranges = rows === null ? null : asRanges(rows);
  const size = ranges?.reduce((sum, [from, to]) => sum + to - from + 1, 0) ?? Infinity;
  const refs = [];
  if (size <= FEW)
    for (const [from, to] of ranges) for (let row = from; row <= to; row += 1) refs.push(refTo(table, row));
  const used = [];
  for (const { id, table: name, column } of pointing(db, table)) {
    const { col } = column;
    const isOwn = id === table;
    // A row that goes too is not left with an empty place.
    if (isOwn && ranges === null) continue;
    const some = `SELECT row_id AS row, ${col} AS value FROM ${name} WHERE hidden_by IS NULL AND ${col}`;
    // A cell with several links is not found by the index.
    const few = `${some} IN (SELECT value FROM json_each(?)) UNION ALL ${some} GLOB 'tk-row:*' || char(10) || '*'`;
    const read = db.prepare(size <= FEW ? few : `${some} IS NOT NULL`);
    let count = 0;
    const first = [];
    for (const { row, value } of read.iterate(...(size <= FEW ? [JSON.stringify(refs)] : []))) {
      if (isOwn && isInRanges(ranges, row)) continue;
      const isOne = (ref) => {
        const to = readRef(ref);
        return to.table === table && (!ranges || isInRanges(ranges, to.row)) && counts({ id, row, col, value, ref });
      };
      if (!refsIn(value).some(isOne)) continue;
      count += 1;
      if (first.length < NAMED) first.push(row);
    }
    if (count === 0) continue;
    const of = names.table(id);
    const about = first.map((row) => ({ row, name: names.about(refTo(id, row)).name ?? null }));
    used.push({ table: id, title: of.title, column: col, name: column.header, count, rows: about });
  }
  return { used, ...(isGone ? { notes: [], linked: 0 } : notesThatLink(db, table, ranges)) };
}

/** The notes that link to these rows, for each field of theirs, with the first few by name, and how many there are in all. */
function notesThatLink(db, table, ranges) {
  const all = linksFromNotes(db, table).filter(({ row }) => ranges === null || isInRanges(ranges, row));
  const notes = [...Map.groupBy(all, ({ name }) => name ?? '')].map(([name, links]) => {
    const notes = new Map(links.map(({ note, title }) => [note, { note, title }]));
    return { name, count: notes.size, notes: [...notes.values()].slice(0, NAMED) };
  });
  return { notes, linked: new Set(all.map(({ note }) => note)).size };
}

/** The links between these tables, for a map: one for each column that points to one of them, with how many cells do. */
export function linksBetween(db, { tables }) {
  if (!Array.isArray(tables) || tables.length > 500 || !tables.every((id) => typeof id === 'string')) {
    throw new Refusal('schema', 'tables must be a list of tables.');
  }
  const wanted = new Set(tables);
  const links = [];
  for (const { id, table, columns } of liveTables(db)) {
    if (!wanted.has(id)) continue;
    for (const column of columns) {
      const to = column.settings.table;
      if (!isShown(column) || column.kind !== 'link' || !wanted.has(to)) continue;
      const count = db
        .prepare(`SELECT COUNT(*) FROM ${table} WHERE hidden_by IS NULL AND ${column.col} GLOB 'tk-row:*'`)
        .pluck()
        .get();
      links.push({ from: id, to, column: column.col, name: column.header, count });
    }
  }
  return { links };
}

/** The tables that a link can go to, by name. */
export function tablesToLink(db) {
  const all = db.prepare(
    `SELECT id, title, row_count AS rows FROM datasets JOIN nodes ON id = dataset_id
     WHERE deleted_at IS NULL AND next_row_id IS NOT NULL ORDER BY title COLLATE NOCASE, id`,
  );
  return { tables: all.all().filter(({ id }) => !isGoing(db, id) && isRef(refTo(id, 1))) };
}

const ofNote = (db, asked) => linksOfNote(new RowNames(db), asked);

/** Reads what the user asked about links, all of it from one moment. */
export function readLinks(studioDb, { what, ...asked }) {
  const read = {
    rows: findRows,
    match: matchRows,
    uses: usersOf,
    between: linksBetween,
    tables: tablesToLink,
    note: ofNote,
  };
  if (!Object.hasOwn(read, String(what)))
    throw new Refusal('schema', `what is one of ${Object.keys(read).join(', ')}.`);
  return studioDb.db.transaction(() => read[what](studioDb.db, asked)).deferred();
}
