// Links from one data table to another (#3542). A column of the kind `link` names its table, and each cell holds the table and
// the number of a row, so it never points into another table. What it says is the name of that row now.
import { asWords as choiceWords, asRead as choiceRead } from './core-data-choices.mjs';
import { goneUpTo, isGoing, readable } from './core-data-empty.mjs';
import { namingColumn } from './core-data-store.mjs';
import { Refusal } from './schema.mjs';
import { isRef, readRef, refTo } from '../web/row-links.js';

/** Two names that only differ in capitals are the same name. */
export const nameKey = (name) => name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
/** The name of a row can be a link itself, and links can go in a circle. */
const MOST_STEPS = 5;
const ROUND = 'This column names the rows, and a row can not get its name from itself.';

export const isLinkTo = (column, table) => column.kind === 'link' && column.settings.table === table;

/** What the rows of other tables are called, read once for a request. `changed` says that one of them was written to. */
export class RowNames {
  constructor(db) {
    // `live` has the columns of the tables that this request is at work on, which are saved at its end.
    Object.assign(this, { db, tables: new Map(), rows: new Map(), lists: new Map(), live: new Map(), isHeld: false });
  }

  /** While many rows are changed one by one, the names stay as they were before the first of them. */
  hold(isHeld) {
    this.isHeld = isHeld;
    if (!isHeld) for (const map of [this.tables, this.rows, this.lists]) map.clear();
  }

  changed(table, cols = null) {
    if (this.isHeld || !this.tables.has(table)) return;
    if (cols && !cols.includes(this.tables.get(table)?.first?.col)) return;
    for (const map of [this.tables, this.rows, this.lists]) map.clear();
  }

  table(id) {
    if (!this.tables.has(id)) {
      const node = this.db.prepare('SELECT title, deleted_at FROM nodes WHERE id = ?').get(id);
      const data = node && !isGoing(this.db, id) ? readable(this.db, id) : null;
      const columns = this.live.get(id) ?? data?.columns;
      const first = data && namingColumn(columns);
      const read = data && `SELECT hidden_by, ${first?.col ?? 'NULL'} AS name FROM ${data.table} WHERE row_id = ?`;
      const found = data && { ...data, columns, first, title: node.title, isInBin: node.deleted_at !== null };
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

  /** Whether a value points to a row. Outside a column of links, text that only looks like it is what the user typed. */
  isLink(column, value) {
    const ref = readRef(value);
    return ref !== null && (column.kind === 'link' || this.table(ref.table) !== null);
  }

  nameIn(column, value, step) {
    if (value === null || !column) return null;
    if (this.isLink(column, value)) return this.about(value, step).name ?? null;
    return choiceWords(column, value).replace(/\s+/g, ' ').trim() || null;
  }

  /** A value in words, for a message, a file or a comparison. */
  words(column, value) {
    if (!this.isLink(column, value)) return choiceWords(column, value);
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
   * Whether the name of a row would come back to that row itself, if this cell of it had this link. Then no row on the way
   * has a name any more. `at` is the cell, as `{ table, row, col }`.
   */
  isRound(value, at) {
    if (!at || this.table(at.table)?.first?.col !== at.col) return false;
    const seen = new Set();
    for (let ref = readRef(value); ref;) {
      const key = refTo(ref.table, ref.row);
      if ((ref.table === at.table && ref.row === at.row) || seen.has(key)) return true;
      seen.add(key);
      const data = this.table(ref.table);
      ref = data?.first?.kind === 'link' ? readRef(data.read.get(ref.row)?.name ?? null) : null;
    }
    return false;
  }

  /**
   * What a value becomes in this column: words that name one row of its table become a link, and a link to anything else
   * becomes words. What has no such row stays as it is, and shows as a value that doesn't fit. So do the words of a cell
   * `at` which its own row gets its name from by way of that link.
   */
  fitted(column, value, at = null) {
    if (value === null) return null;
    const ref = readRef(value);
    if (column.kind !== 'link') return ref ? (this.about(value).name ?? value) : value;
    const { table } = column.settings;
    if (ref?.table === table) return value;
    const name = ref ? this.about(value).name : choiceWords(column, value);
    if (!name) return value;
    const rows = this.named(table, name);
    const to = rows.length === 1 ? refTo(table, rows[0]) : null;
    return to && !this.isRound(to, at) ? to : ref ? name : value;
  }

  /** What to store for a value that a caller sent. A link has to go to a row that is there. */
  stored(column, value, at = null) {
    if (value !== null && column.kind === 'link' && readRef(value)?.table === column.settings.table) {
      if (this.about(value).state === 'gone')
        throw new Refusal('not_found', 'The row that this points to is not there.');
      if (this.isRound(value, at)) throw new Refusal('precondition', ROUND);
    }
    return this.fitted(column, value, at);
  }
}

/** The names of all links among these values, for a reader. */
export function linksIn(names, values) {
  const out = {};
  for (const value of values) {
    if (!isRef(value) || out[value]) continue;
    // Without a table it may only look like a link, which the kind of its column tells.
    const isLost = names.table(readRef(value).table) === null;
    out[value] = isLost ? { state: 'gone', no_table: true } : names.about(value);
  }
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

/** Where a column of links names the rows: no row may get its name from itself. `rows` are those that changed, or all. */
export function needNames(work, column, rows = null) {
  const { col } = column;
  if (column.kind !== 'link' || work.names.table(work.id)?.first?.col !== col) return;
  const isRound = (row, value) => work.names.isRound(value, { table: work.id, row, col });
  if (rows) {
    if (rows.some(({ row }) => isRound(row, work.cellsOf(row, [col])?.[col] ?? null)))
      throw new Refusal('precondition', ROUND);
    return;
  }
  const all = work.db.prepare(`SELECT row_id, ${col} FROM ${work.table} WHERE ${col} IS NOT NULL`).raw();
  for (const [row, value] of all.iterate()) if (isRound(row, value)) throw new Refusal('precondition', ROUND);
}

/**
 * Makes the cells of a column fit its kind, after that has changed: words become links, or links become words. Rows in
 * the Bin do too, so that they are right when they come back. Each cell is logged, so the step can be taken back. `check`
 * gets how much changes, before anything does.
 */
export function settleLinks(work, column, check = () => {}) {
  const { col } = column;
  const all = work.db
    .prepare(
      `SELECT row_id, ${col} FROM ${work.table} WHERE (hidden_by IS NULL OR hidden_by > ?) AND ${col} IS NOT NULL`,
    )
    .raw();
  const isNaming = work.names.table(work.id)?.first?.col === col;
  const known = new Map();
  const cells = [];
  let bytes = 0;
  for (const [row, now] of all.iterate(work.gone)) {
    if (isNaming || !known.has(now)) known.set(now, work.names.fitted(column, now, { table: work.id, row, col }));
    const to = known.get(now);
    if (to === now) continue;
    cells.push([row, now, to]);
    bytes += now.length + to.length;
  }
  check(cells.length, bytes);
  for (const [row, now, to] of cells) work.setCells(row, [[col, now, to]]);
  return new Set(cells.map(([row]) => row));
}
