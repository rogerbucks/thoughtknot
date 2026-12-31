// What a request changed in a data table (#3542). The change log has one small entry for each request and table. The values
// are in `data_changes`, in parts, so that nothing that reads the log loads them. Everything that goes back in time reads
// them here.
//
// A part is a list of these, in the order in which they were made:
//   { t: 'add', rows: [[from, to]] }                              rows that are new
//   { t: 'marks', rows: [[from, to, before, after]] }             what had hidden these rows, and what does now
//   { t: 'cells', col, rows: [], before: [], after: [] }          the values of one column
//   { t: 'col', col, made, set: [[path, before, after]] }         a new column, or settings of one
//   { t: 'clash', row, col, path, stands, other, base }           a value that was not used
//   { t: 'answer', at, answer }                                   what the caller was told, without values
import { isShown } from './core-data-store.mjs';
import { isByAppWindow } from './core-revisions.mjs';

const PART_BYTES = 900_000;
const RANGES_AT_ONCE = 10_000;
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));

/** Whether a change is the user's own, on a device of theirs or in their window in Antigravity. */
export const isByUser = (kind, id) => kind === 'human' || isByAppWindow(id);

export class ChangeWriter {
  constructor(db, datasetId, revId) {
    this.put = db.prepare('INSERT INTO data_changes (dataset_id, rev_id, part, changes_json) VALUES (?, ?, ?, ?)');
    Object.assign(this, { datasetId, revId, part: 0, items: [], size: 0, cells: null });
  }

  add(item) {
    this.cells = null;
    if (Array.isArray(item.rows) && item.rows.length > RANGES_AT_ONCE) {
      for (let i = 0; i < item.rows.length; i += RANGES_AT_ONCE) {
        this.add({ ...item, rows: item.rows.slice(i, i + RANGES_AT_ONCE) });
      }
      return;
    }
    this._grow(bytes(item));
    this.items.push(item);
  }

  cell(col, row, before, after) {
    this._grow(bytes(before) + bytes(after) + 16);
    if (this.cells?.col !== col) {
      this.cells = { t: 'cells', col, rows: [], before: [], after: [] };
      this.items.push(this.cells);
      this.size += 60;
    }
    this.cells.rows.push(row);
    this.cells.before.push(before);
    this.cells.after.push(after);
  }

  _grow(by) {
    if (this.size > 0 && this.size + by > PART_BYTES) this.flush();
    this.size += by;
  }

  flush() {
    if (this.items.length > 0) {
      this.put.run(this.datasetId, this.revId, this.part, JSON.stringify(this.items));
      this.part += 1;
    }
    Object.assign(this, { items: [], size: 0, cells: null });
  }
}

/** What one entry changed, the last first. Reads one part at a time. */
export function* itemsBack(db, datasetId, revId) {
  const parts = db
    .prepare("SELECT part FROM data_changes WHERE dataset_id = ? AND rev_id = ? AND kind = 'change' ORDER BY part DESC")
    .pluck()
    .all(datasetId, revId);
  const read = db
    .prepare('SELECT changes_json FROM data_changes WHERE dataset_id = ? AND rev_id = ? AND part = ?')
    .pluck();
  for (const part of parts) yield* JSON.parse(read.get(datasetId, revId, part)).reverse();
}

/** The entries of a table after a point in the log, the last first, each with who made it. */
export const entriesAfter = (db, datasetId, revId) =>
  db
    .prepare(
      `SELECT r.rev_id, r.tx_id, r.actor_kind, r.actor_id FROM revisions r
       WHERE r.table_name = 'datasets' AND r.record_id = ? AND r.op = 'batch' AND r.rev_id > ? ORDER BY r.rev_id DESC`,
    )
    .all(datasetId, revId);

/** The last entry of a table. What the caller has read is known by this. */
export const lastEntry = (db, datasetId) => entriesAfter(db, datasetId, 0)[0]?.rev_id ?? 0;

/** One setting of a column, by its path: `name`, `kind`, `place`, `hidden_by`, `currency` or `choice/<id>`. */
export function getSetting(column, path) {
  if (path === 'name') return column.header;
  if (path === 'currency') return column.settings.currency ?? null;
  if (!path.startsWith('choice/')) return column[path] ?? null;
  const found = column.choices.find((one) => one.id === path.slice(7));
  return found ? { name: found.name, place: found.place } : null;
}

export function setSetting(column, path, value) {
  if (path === 'name') column.header = value;
  else if (path === 'currency') {
    const { currency: _was, ...rest } = column.settings;
    column.settings = value === null ? rest : { ...rest, currency: value };
  } else if (path.startsWith('choice/')) {
    const id = path.slice(7);
    const rest = column.choices.filter((one) => one.id !== id);
    column.choices = (value === null ? rest : [...rest, { id, ...value }]).sort((a, b) => a.place - b.place);
  } else if (['kind', 'place', 'hidden_by'].includes(path)) column[path] = value;
}

export const isSame = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * How a table was just after an entry, as what differs from now: the rows that came later, what had hidden a row, values
 * by column and row, and all columns.
 */
export function stateAfter(db, { id, columns: now }, revId) {
  const columns = new Map(structuredClone(now).map((c) => [c.col, c]));
  const state = { columns, added: [], marks: new Map(), cells: new Map(), entries: entriesAfter(db, id, revId) };
  for (const entry of state.entries) {
    for (const item of itemsBack(db, id, entry.rev_id)) {
      if (item.t === 'add') state.added.push(...item.rows);
      else if (item.t === 'marks') state.marks = goBackOverMarks(state.marks, item.rows);
      else if (item.t === 'cells') {
        if (!state.cells.has(item.col)) state.cells.set(item.col, new Map());
        const cells = state.cells.get(item.col);
        for (let i = item.rows.length - 1; i >= 0; i -= 1) cells.set(item.rows[i], item.before[i]);
      } else if (item.t === 'col') {
        for (const [path, before] of [...item.set].reverse()) {
          if (columns.has(item.col)) setSetting(columns.get(item.col), path, before);
        }
        if (item.made) columns.delete(item.col);
      }
    }
  }
  return state;
}

function goBackOverMarks(marks, rows) {
  for (const [from, to, before] of rows) for (let row = from; row <= to; row += 1) marks.set(row, before);
  return marks;
}

/** The rows of a table as they were just after an entry, those in the bin too, as `{ row, hidden_by, values }`. */
export function* rowsAfter(db, data, revId) {
  const state = stateAfter(db, data, revId);
  const cols = [...state.columns.keys()];
  const added = new Set(state.added.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i)));
  const next = db.prepare(
    `SELECT ${['row_id', 'hidden_by', ...cols].join(', ')} FROM ${data.table} WHERE row_id > ? ORDER BY row_id LIMIT 1000`,
  );
  for (let rows = next.all(0); rows.length > 0; rows = next.all(rows.at(-1).row_id)) {
    for (const { row_id: row, hidden_by: mark, ...values } of rows) {
      if (added.has(row)) continue;
      for (const col of cols) if (state.cells.get(col)?.has(row)) values[col] = state.cells.get(col).get(row);
      yield { row, hidden_by: state.marks.has(row) ? state.marks.get(row) : mark, values };
    }
  }
}

/** Who gave each of these cells or settings the value it has. The keys are `row/col`, or `col/path` for a setting. */
export function lastWriters(db, datasetId, wanted) {
  const left = new Set(wanted);
  const found = new Map();
  const by = (entry, key) => {
    if (!left.delete(key)) return;
    found.set(key, { isUser: isByUser(entry.actor_kind, entry.actor_id), id: entry.actor_id, kind: entry.actor_kind });
  };
  for (const entry of entriesAfter(db, datasetId, 0)) {
    if (left.size === 0) break;
    for (const item of itemsBack(db, datasetId, entry.rev_id)) {
      if (item.t === 'cells') item.rows.forEach((row) => by(entry, `${row}/${item.col}`));
      else if (item.t === 'col') item.set.forEach(([path]) => by(entry, `${item.col}/${path}`));
      else if (item.t === 'add') {
        const from = [...left].filter((key) => {
          const row = Number(key.split('/')[0]);
          return item.rows.some(([a, b]) => row >= a && row <= b);
        });
        from.forEach((key) => by(entry, key));
      }
    }
  }
  return found;
}

/** The columns that show, in their order, as a reader gets them. */
export const shownColumns = (columns) =>
  columns
    .filter(isShown)
    .sort((a, b) => a.place - b.place || a.col.localeCompare(b.col))
    .map(({ col, header, kind, kind_rev, place, settings, choices }) => ({
      id: col,
      name: header,
      kind,
      kind_rev,
      place,
      currency: settings.currency ?? null,
      choices,
    }));
