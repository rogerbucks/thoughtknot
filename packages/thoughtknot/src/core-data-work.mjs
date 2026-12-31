// One request, or one undo, at work on one data table (#3542). It writes the entry in the change log, keeps count of what
// changed, and is the only place that changes the rows and columns of a data table.
import { areFullColumns, columnNumber } from './core-repo-dataset-columns.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { moveNotes } from './core-data-notes.mjs';
import { goneUpTo } from './core-data-empty.mjs';
import { RowNames } from './core-data-links.mjs';
import { LIMITS, binIndex, dataTable, isShown, linkIndex, sizeOf } from './core-data-store.mjs';
import { ChangeWriter, Writers, getSetting, isByUser, isSame, setSetting } from './core-data-log.mjs';
import { logRevision } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';
import { choiceReader } from './core-data-choices.mjs';
import { readValue } from '../web/field-values.js';
import { hasRef, partsOf } from '../web/row-links.js';

/** What the log calls an entry of a data table. */
export const DATA = 'datasets';
export const isDataEntry = (r) => r.table_name === DATA && r.op === 'batch';

/** Two names that only differ in capitals are the same name. */
export const nameKey = (name) => name.normalize('NFC').trim().toLowerCase();

const namesOf = new WeakMap();
/** All tables that one call works on share what the rows are called. */
function namesFor(db, ctx) {
  if (!namesOf.has(ctx)) namesOf.set(ctx, new RowNames(db));
  return namesOf.get(ctx);
}

export class TableWork {
  /**
   * `ctx` says who, when and which entry. The table must be there, and not in the bin. A new one has no store until all
   * its columns are known, because adding them one by one takes long in a vault with many tables.
   */
  constructor(db, ctx, id, { isNew = false } = {}) {
    const data = dataTable(db, id, { rebuildOld: true });
    const node = data && db.prepare('SELECT title, deleted_at FROM nodes WHERE id = ?').get(id);
    if (node?.deleted_at !== null) throw new Refusal('not_found', `Table not found: ${id}`);
    Object.assign(this, { db, ctx, id, title: node.title, ...data, counts: {}, isNew });
    Object.assign(this, {
      changedColumns: new Set(),
      taken: new Map(),
      readers: new Map(),
      rowsNamed: new Set(),
      edits: [],
      twice: false,
    });
    this.names = namesFor(db, ctx);
    if (!isNew) this.names.live.set(id, this.columns);
    this.isUser = isByUser(ctx.actorKind, ctx.actorId);
    this.next = { row: Math.max(data.reg.next_row_id, isNew ? 1 : this._lastRow() + 1), col: data.reg.next_col };
    this.size = { rows: data.reg.row_count, bytes: data.reg.size_bytes };
    // Rows with this mark or an earlier one were removed for good, and are being cleared.
    this.gone = goneUpTo(db, id);
    this.revId = this._log();
    this.writer = new ChangeWriter(db, id, this.revId);
    this.statements = new Map();
  }

  _lastRow() {
    return this.db.prepare(`SELECT COALESCE(MAX(row_id), 0) AS last FROM ${this.table}`).get().last;
  }

  _log() {
    const { ctx, reg } = this;
    return logRevision(this.db, {
      txId: ctx.entry,
      recordRev: reg.schema_rev,
      tableName: DATA,
      recordId: this.id,
      op: 'batch',
      diff: { v: 1 },
      recordedAt: ctx.now,
      source: ctx.source,
      actorKind: ctx.actorKind,
      actorId: ctx.actorId,
    });
  }

  sql(text) {
    if (this.statements.size > 200) this.statements.clear();
    if (!this.statements.has(text)) this.statements.set(text, this.db.prepare(text));
    return this.statements.get(text);
  }

  count(what, by = 1) {
    if (by > 0) this.counts[what] = (this.counts[what] ?? 0) + by;
  }

  /** Whether anything in the table is different now. A value that was not used changes nothing. */
  get changed() {
    return Object.keys(this.counts).some((what) => !['clashes', 'left_out'].includes(what));
  }

  column(col) {
    return this.columns.find((c) => c.col === col) ?? null;
  }

  /** Whether a name is taken by a column that shows. */
  named(name, except = null) {
    return this.columns.find((c) => c !== except && isShown(c) && nameKey(c.header) === nameKey(name)) ?? null;
  }

  /** The name, or the name with a number when a column that shows has it. */
  freeName(name, except = null) {
    let free = name;
    for (let n = 2; this.named(free, except); n += 1) free = `${name} ${n}`;
    return free;
  }

  makeColumn({ name, kind, currency, table, several, choices, place }) {
    const number = Math.max(this.next.col, ...this.columns.map((c) => columnNumber(c.col) + 1));
    if (number > LIMITS.columns)
      throw new Refusal('precondition', `A table can have ${LIMITS.columns} columns in all.`);
    if (this.columns.filter(isShown).length >= LIMITS.shown_columns) {
      throw new Refusal('precondition', `A table can show ${LIMITS.shown_columns} columns at most.`);
    }
    const column = {
      ...{ col: `c_${number}`, header: name, type: 'TEXT', kind, kind_rev: 1, place },
      ...{
        settings: { ...(currency ? { currency } : {}), ...(table ? { table } : {}), ...(several ? { several } : {}) },
        choices,
        hidden_by: null,
      },
    };
    this.next.col = number + 1;
    this.columns.push(column);
    this.needRoom({});
    if (!this.isNew) this.db.exec(`ALTER TABLE ${this.table} ADD COLUMN ${column.col} TEXT`);
    this._ready(column);
    this.statements.clear();
    this.writer.add({ t: 'col', col: column.col, made: true, set: [] });
    this.count('columns_added');
    return column;
  }

  _ready(column) {
    if (column.kind === 'link' && !this.isNew) this.db.exec(linkIndex(this.table, column.col));
    this.names.changed(this.id);
  }

  /** Changes settings of a column, as `[path, value]`. A kind that changes gets a new version, which cells name. */
  setColumn(column, changes, what = 'settings') {
    const set = changes
      .map(([path, after]) => [path, structuredClone(getSetting(column, path)), after])
      .filter(([, before, after]) => !isSame(before, after));
    if (set.length === 0) return;
    for (const [path, , after] of set) setSetting(column, path, after);
    // A link to another table is another kind of value too.
    if (set.some(([path]) => path === 'kind' || path === 'table')) column.kind_rev += 1;
    this._ready(column);
    this.writer.add({ t: 'col', col: column.col, set });
    if (set.some(([path]) => !['name', 'place'].includes(path))) this.taken.delete(column.col);
    this.readers.delete(column.col);
    if (what === null) return;
    if (what !== 'settings') this.count(what);
    // Making room between columns is no change that the user asked for. Several settings of one column are one change of a column.
    else if (!this.changedColumns.has(column)) this.count(what);
    this.changedColumns.add(column);
  }

  row(row) {
    return this._there(this.sql(`SELECT * FROM ${this.table} WHERE row_id = ?`).get(row));
  }

  _there(row) {
    return !row || (row.hidden_by !== null && row.hidden_by <= this.gone) ? null : row;
  }

  /** Some cells of a row, and what hides it. */
  cellsOf(row, cols) {
    const sql = `SELECT hidden_by, ${cols.join(', ')} FROM ${this.table} WHERE row_id = ?`;
    return this._there(this.sql(sql).get(row));
  }

  /** Refuses what would make the table larger than it may be. */
  needRoom({ rows = 0, bytes = 0 }) {
    const all = this.size.rows + rows;
    const inBin = () => {
      const n = this.db.prepare(`SELECT COUNT(*) AS n FROM ${this.table} WHERE hidden_by IS NOT NULL`).get().n;
      return this.isUser && n > 0 ? ` ${n} removed rows still count.` : '';
    };
    const stop = (text) => new Refusal('precondition', this.isUser ? text : 'Limit reached.');
    if (all > LIMITS.rows) throw stop(`A table can have ${LIMITS.rows} rows. This would be ${all}.${inBin()}`);
    const cells = all * this.columns.length;
    if (cells > LIMITS.cells) throw stop(`A table can have ${LIMITS.cells} cells. This would be ${cells}.${inBin()}`);
    if (this.size.bytes + bytes > LIMITS.bytes) throw stop(`A table can hold 100 MB of values.${inBin()}`);
  }

  /** Adds rows. Each is a list of values for `columns`. Returns the first and the last row number. */
  addRows(columns, rows) {
    if (rows.length === 0) return null;
    const bytes = rows.reduce((sum, row) => sum + row.reduce((all, value) => all + sizeOf(value), 0), 0);
    this.needRoom({ rows: rows.length, bytes });
    const names = ['row_id', ...columns.map((c) => c.col)];
    const put = this.sql(`INSERT INTO ${this.table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
    const from = this.next.row;
    for (const row of rows) {
      put.run(this.next.row, ...columns.map((_, i) => row[i] ?? null));
      this.next.row += 1;
    }
    const range = [from, this.next.row - 1];
    this.size.rows += rows.length;
    this.size.bytes += bytes;
    for (const [col, taken] of this.taken) {
      const at = columns.findIndex((c) => c.col === col);
      if (at >= 0) rows.forEach((row, i) => this._take(taken, this.column(col), row[at] ?? null, from + i));
    }
    this.writer.add({ t: 'add', rows: [range] });
    this.count('rows_added', rows.length);
    this.names.changed(this.id);
    return range;
  }

  /** Changes cells of one row, each as `[col, before, after]`. */
  setCells(row, cells) {
    if (cells.length === 0) return;
    const more = cells.reduce((sum, [, before, after]) => sum + sizeOf(after) - sizeOf(before), 0);
    if (more > 0) this.needRoom({ bytes: more });
    const set = cells.map(([col]) => `${col} = ?`).join(', ');
    this.sql(`UPDATE ${this.table} SET ${set}, rev = rev + 1 WHERE row_id = ?`).run(...cells.map((c) => c[2]), row);
    this.size.bytes += more;
    for (const [col, before, after] of cells) {
      const taken = this.taken.get(col);
      if (taken) {
        const key = this.keyOf(this.column(col), before);
        taken.get(key)?.delete(row);
        this._take(taken, this.column(col), after, row);
      }
      this.writer.cell(col, row, before, after);
    }
    this.count('cells', cells.length);
    this.names.changed(this.id, cells.map(([col]) => col)); // prettier-ignore
  }

  /** Which note a row has. */
  setNote(row, before, after) {
    if (before === after) return;
    this.sql(`UPDATE ${this.table} SET note_id = ?, rev = rev + 1 WHERE row_id = ?`).run(after, row);
    this.writer.add({ t: 'note', row, before, after });
    this.count(after === null ? 'notes_off' : 'notes');
  }

  /** Keeps which cells this call was about. Undo must know when one of them was changed twice. */
  edited(rows, cols) {
    const isAgain = (one) => !one.cols.isDisjointFrom(cols) && !one.rows.isDisjointFrom(rows);
    this.twice ||= this.edits.some(isAgain);
    this.edits.push({ rows, cols });
  }

  /** What two values are compared by. 1.50 and 1.5 are the same amount. */
  keyOf(column, value) {
    if (value === null) return null;
    if (hasRef(value) && column.kind === 'link') return partsOf(value).sort().join('\n');
    if (column.kind === 'choice') return this.names.words(column, value).trim().toLowerCase() || null;
    const { kind, settings } = column;
    const read = readValue({ kind, settings }, this.names.words(column, value));
    return read.empty ? null : `${read.fits ? 'v' : 't'}${read.value}`;
  }

  _take(taken, column, value, row) {
    const key = this.keyOf(column, value);
    if (key === null) return;
    if (taken.has(key)) taken.get(key).add(row);
    else taken.set(key, new Set([row]));
  }

  /** The row that shows and has this value already. The column is read once in a call. */
  holderOf(column, value, except = null) {
    if (!this.taken.has(column.col)) {
      const taken = new Map();
      const rows = this.db.prepare(`SELECT row_id, ${column.col} FROM ${this.table} WHERE hidden_by IS NULL`).raw();
      for (const [row, was] of rows.iterate()) this._take(taken, column, was, row);
      this.taken.set(column.col, taken);
    }
    const key = this.keyOf(column, value);
    const rows = key === null ? [] : (this.taken.get(column.col).get(key) ?? []);
    for (const row of rows) if (row !== except) return row;
    return null;
  }

  /** What is stored for a value: the id of a choice, the row that a link goes to, or the value as it was typed. */
  stored(column, value, row = null, was = null) {
    const at = row === null ? null : { table: this.id, row, col: column.col };
    if (column.kind === 'link' || hasRef(value)) return this.names.stored(column, value, at, was);
    if (column.kind !== 'choice') return value;
    if (!this.readers.has(column.col)) this.readers.set(column.col, choiceReader(column));
    return this.readers.get(column.col)(value);
  }

  /** Who gave a cell or a setting its value before this call. */
  writerOf(key, row = null) {
    this.writers ??= new Writers(this.db, this.id, { before: this.revId, rows: this.rowsNamed });
    return this.writers.of(key, row);
  }

  /**
   * Hides rows or shows them. Only rows with the mark `was` change: null for one that shows, or `'any'` for each that is
   * in the bin. Returns how many changed.
   */
  mark(ranges, was, to, what) {
    // An undo can bring back an older mark, and with that one the row would be cleared along with the others.
    const after = to !== null && to <= this.gone ? this.revId : to;
    if (after !== null) this.db.exec(binIndex(this.table));
    if (was !== null && was !== 'any' && was <= this.gone) return 0;
    const where = was === 'any' ? 'hidden_by > ?' : 'hidden_by IS ?';
    const args = was === 'any' ? [this.gone] : [was];
    const find = this.sql(
      `SELECT row_id, hidden_by, note_id FROM ${this.table} WHERE row_id BETWEEN ? AND ? AND ${where} ORDER BY row_id`,
    );
    const set = this.sql(
      `UPDATE ${this.table} SET hidden_by = ?, rev = rev + 1 WHERE row_id BETWEEN ? AND ? AND ${where}`,
    );
    const runs = [];
    const notes = [];
    let changed = 0;
    for (const [from, to] of ranges) {
      for (const { row_id: row, hidden_by: before, note_id: note } of find.all(from, to, ...args)) {
        const last = runs.at(-1);
        const isNext = last && last[1] === row - 1 && last[2] === before;
        if (isNext && row - last[0] < LIMITS.rows) last[1] = row;
        else runs.push([row, row, before, after]);
        changed += 1;
        if (note !== null) notes.push([note, before, after]);
      }
      set.run(after, from, to, ...args);
    }
    moveNotes(this.db, this.ctx, notes);
    this.taken.clear();
    this.names.changed(this.id);
    if (runs.length > 0) this.writer.add({ t: 'marks', rows: runs });
    this.count(what, changed);
    return changed;
  }

  clash(item) {
    this.writer.add({ t: 'clash', ...item });
    this.count('clashes');
  }

  /** Saves the columns, the counts and the entry. An undo that changed nothing leaves no entry. */
  finish({ request = null } = {}) {
    if (!this.changed && !request) {
      this.db.prepare('DELETE FROM data_changes WHERE dataset_id = ? AND rev_id = ?').run(this.id, this.revId);
      this.db.prepare('DELETE FROM revisions WHERE rev_id = ?').run(this.revId);
      return false;
    }
    this.writer.flush();
    if (!areFullColumns(this.columns)) throw new Refusal('schema', 'A setting of a column is not right.');
    this.db
      .prepare(
        `UPDATE datasets SET columns_json = ?, schema_rev = schema_rev + ?, next_row_id = ?, next_col = ?,
           row_count = ?, size_bytes = ? WHERE dataset_id = ?`,
      )
      .run(
        JSON.stringify(this.columns),
        this.changedColumns.size > 0 || this.counts.columns_added > 0 ? 1 : 0,
        ...[this.next.row, this.next.col, this.size.rows, this.size.bytes, this.id],
      );
    // One that changed nothing is not a step of Undo.
    const still = this.changed ? {} : { still: 1 };
    const diff = {
      v: 1,
      counts: this.counts,
      ...still,
      ...(this.twice ? { twice: 1 } : {}),
      ...(request ? { request } : {}),
    };
    this.db.prepare('UPDATE revisions SET diff_json = ? WHERE rev_id = ?').run(canonicalJson(diff), this.revId);
    return true;
  }
}
