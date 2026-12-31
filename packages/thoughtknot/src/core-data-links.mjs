// Links from one data table to another (#3542). A column of the kind `link` names its table, and each cell holds the table and
// the number of a row, so it never points into another table. What it says is the name of that row now.
import { asWords as choiceWords, asRead as choiceRead } from './core-data-choices.mjs';
import { goneUpTo, isGoing, liveTables, readable } from './core-data-empty.mjs';
import { asRanges, isInRanges, isShown, namingColumn } from './core-data-store.mjs';
import { Refusal } from './schema.mjs';
import { isRef, readRef, refTo } from '../web/row-links.js';

/** Two names that only differ in capitals are the same name. */
const nameKey = (name) => name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
/** The name of a row can be a link itself, and links can go in a circle. */
const MOST_STEPS = 5;
const HINTS = 2;

export const isLinkTo = (column, table) => column.kind === 'link' && column.settings.table === table;

/** What the rows of other tables are called, read once for a request. `changed` says that one of them was written to. */
export class RowNames {
  constructor(db) {
    Object.assign(this, { db, tables: new Map(), rows: new Map(), lists: new Map() });
  }

  changed(table, cols = null) {
    if (!this.tables.has(table)) return;
    if (cols && !cols.includes(this.tables.get(table)?.first?.col)) return;
    for (const map of [this.tables, this.rows, this.lists]) map.clear();
  }

  table(id) {
    if (!this.tables.has(id)) {
      const node = this.db.prepare('SELECT title, deleted_at FROM nodes WHERE id = ?').get(id);
      const data = node && !isGoing(this.db, id) ? readable(this.db, id) : null;
      const first = data && namingColumn(data.columns);
      const read = data && `SELECT hidden_by, ${first?.col ?? 'NULL'} AS name FROM ${data.table} WHERE row_id = ?`;
      const found = data && { ...data, first, title: node.title, isInBin: node.deleted_at !== null };
      this.tables.set(id, found && { ...found, read: this.db.prepare(read), upTo: goneUpTo(this.db, id) });
    }
    return this.tables.get(id);
  }

  /** The name of a row, and `state` when it is in the Bin or gone for good. A row without a name has null. */
  about(ref, step = 0) {
    if (!this.rows.has(ref)) {
      const { table, row } = readRef(ref);
      const data = this.table(table);
      const there = data?.read.get(row);
      if (!there || (there.hidden_by !== null && there.hidden_by <= data.upTo)) this.rows.set(ref, { state: 'gone' });
      else {
        const isInBin = data.isInBin || there.hidden_by !== null;
        const found = { name: null, ...(isInBin ? { state: 'bin' } : {}) };
        if (step < MOST_STEPS) found.name = this.nameIn(data.first, there.name, step + 1);
        // At the end of a long line of links the name may only be out of reach from there.
        if (step > 0 && found.name === null) return found;
        this.rows.set(ref, found);
      }
    }
    return this.rows.get(ref);
  }

  nameIn(column, value, step) {
    if (value === null || !column) return null;
    if (isRef(value)) return this.about(value, step).name ?? null;
    return choiceWords(column, value).replace(/\s+/g, ' ').trim() || null;
  }

  /** A value in words, for a message, a file or a comparison. */
  words(column, value) {
    if (!isRef(value)) return choiceWords(column, value);
    const { name, state } = this.about(value);
    if (state === 'gone') return 'A row that was removed for good';
    return name ?? `Row ${readRef(value).row}`;
  }

  /** Whether two values say the same. Two rows with one name are still two rows. */
  isSame(column, a, b) {
    return a === b || (!(isRef(a) && isRef(b)) && this.words(column, a) === this.words(column, b));
  }

  /** A value as a reader gets it. What a link says goes beside it, see `linksIn`. */
  read(column, value) {
    return isRef(value) ? value : choiceRead(column, value);
  }

  /** The rows of a table that show, by their name. */
  list(id) {
    if (!this.lists.has(id)) {
      const data = this.table(id);
      const names = new Map();
      if (data?.first && !data.isInBin) {
        const all = this.db.prepare(`SELECT row_id, ${data.first.col} FROM ${data.table} WHERE hidden_by IS NULL`);
        for (const [row, value] of all.raw().iterate()) {
          const name = this.nameIn(data.first, value, 1);
          if (name === null) continue;
          const key = nameKey(name);
          if (names.has(key)) names.get(key).push(row);
          else names.set(key, [row]);
        }
      }
      this.lists.set(id, names);
    }
    return this.lists.get(id);
  }

  /** The rows with this name. Only when there is one of them is it clear which is meant. */
  named(id, name) {
    return this.list(id).get(nameKey(name)) ?? [];
  }

  /**
   * What a value becomes in this column: words that name one row of its table become a link, and a link to anything else
   * becomes words. What has no such row stays as it is, and shows as a value that doesn't fit.
   */
  fitted(column, value) {
    if (value === null) return null;
    const ref = readRef(value);
    if (column.kind !== 'link') return ref ? (this.about(value).name ?? value) : value;
    const { table } = column.settings;
    if (ref?.table === table) return value;
    const name = ref ? this.about(value).name : value;
    if (!name) return value;
    const rows = this.named(table, name);
    return rows.length === 1 ? refTo(table, rows[0]) : name;
  }

  /** What to store for a value that a caller sent. A link has to go to a row that is there. */
  stored(column, value) {
    if (value !== null && column.kind === 'link' && readRef(value)?.table === column.settings.table) {
      if (this.about(value).state === 'gone')
        throw new Refusal('not_found', 'The row that this points to is not there.');
    }
    return this.fitted(column, value);
  }
}

/** The names of all links among these values, for a reader. */
export function linksIn(names, values) {
  const out = {};
  for (const value of values) if (isRef(value)) out[value] ??= names.about(value);
  return Object.keys(out).length > 0 ? { links: out } : {};
}

/** What a link column says of its table. One that was removed for good has no name any more. */
export function targetOf(names, { kind, settings }) {
  if (kind !== 'link') return {};
  const data = names.table(settings.table);
  const state = !data ? { state: 'gone' } : data.isInBin ? { state: 'bin' } : {};
  return { link: { table: settings.table, title: data?.title ?? null, ...state } };
}

/** The table that a new link goes to. It is one of the same vault, and may be the table itself. */
export function targetId(run, raw) {
  const id = typeof raw === 'string' && raw.startsWith('$') ? run.tables.get(raw.slice(1)) : raw;
  const isThere = run.db.prepare(
    'SELECT 1 FROM datasets JOIN nodes ON id = dataset_id WHERE id = ? AND deleted_at IS NULL',
  );
  if (typeof id !== 'string' || !isThere.get(id) || isGoing(run.db, id)) {
    throw new Refusal('not_found', 'A link needs a table of this workspace to point to.');
  }
  if (!isRef(refTo(id, 1))) throw new Refusal('precondition', 'That table has an id that a link can not hold.');
  return id;
}

/**
 * Makes the cells of a column fit its kind, after that has changed: words become links, or links become words. Each is
 * logged, so the step can be taken back. `check` gets how much changes, before anything does.
 */
export function settleLinks(work, column, check = () => {}) {
  const { col } = column;
  const all = work.db
    .prepare(`SELECT row_id, ${col} FROM ${work.table} WHERE hidden_by IS NULL AND ${col} IS NOT NULL`)
    .raw();
  const known = new Map();
  const cells = [];
  let bytes = 0;
  for (const [row, now] of all.iterate()) {
    if (!known.has(now)) known.set(now, work.names.fitted(column, now));
    const to = known.get(now);
    if (to === now) continue;
    cells.push([row, now, to]);
    bytes += now.length + to.length;
  }
  check(cells.length, bytes);
  for (const [row, now, to] of cells) work.setCells(row, [[col, now, to]]);
  return new Set(cells.map(([row]) => row));
}

const need = (names, id) => {
  const data = names.table(id);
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
  const all = db.prepare(
    `SELECT ${col} AS value, COUNT(*) AS n FROM ${data.table} WHERE hidden_by IS NULL AND ${col} IS NOT NULL GROUP BY 1`,
  );
  const out = { match: 0, none: 0, unclear: 0, first_none: null, first_unclear: null };
  for (const { value, n } of all.iterate()) {
    const name = names.words(column, value);
    const rows = names.named(to, name).length;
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
        if (isRef(value) && names.about(value).state === 'bin') count += n;
    }
  }
  return count;
}

const FEW = 5000;
const NAMED = 5;

/**
 * What points to rows of a table, or to any of them: for each column how many cells do, with the first few by name. Rows
 * that would go along with them are left out when `isGoingToo` says so.
 */
export function usersOf(db, { table, rows = null }) {
  const names = new RowNames(db);
  need(names, table);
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
    const where = size <= FEW ? `${col} IN (SELECT value FROM json_each(?))` : `${col} IS NOT NULL`;
    const read = db.prepare(`SELECT row_id AS row, ${col} AS value FROM ${name} WHERE hidden_by IS NULL AND ${where}`);
    let count = 0;
    const first = [];
    for (const { row, value } of read.iterate(...(size <= FEW ? [JSON.stringify(refs)] : []))) {
      const ref = readRef(value);
      if (ref?.table !== table || (ranges && !isInRanges(ranges, ref.row))) continue;
      if (isOwn && isInRanges(ranges, row)) continue;
      count += 1;
      if (first.length < NAMED) first.push(row);
    }
    if (count === 0) continue;
    const of = names.table(id);
    const about = first.map((row) => ({ row, name: names.about(refTo(id, row)).name ?? null }));
    used.push({ table: id, title: of.title, column: col, name: column.header, count, rows: about });
  }
  return { used };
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

/** Reads what the user asked about links, all of it from one moment. */
export function readLinks(studioDb, { what, ...asked }) {
  const read = { rows: findRows, match: matchRows, uses: usersOf, between: linksBetween, tables: tablesToLink };
  if (!Object.hasOwn(read, String(what)))
    throw new Refusal('schema', `what is one of ${Object.keys(read).join(', ')}.`);
  return studioDb.db.transaction(() => read[what](studioDb.db, asked)).deferred();
}
