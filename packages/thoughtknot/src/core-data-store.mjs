// The stored form of a data table (#3542): a table of its own with a number for each row, and every value as the text that
// it is. Tables in the form from before are made again here, before anything reads them.
import { areFullColumns, columnNumber, readDatasetColumns, tableSql } from './core-repo-dataset-columns.mjs';
import { Refusal } from './schema.mjs';
import { exactNumber } from '../web/field-values.js';

export const LIMITS = Object.freeze({
  rows: 200_000,
  cells: 5_000_000,
  bytes: 100 * 1024 * 1024,
  shown_columns: 128,
  columns: 500,
  cell: 10_000,
  call_rows: 5000,
  call_cells: 1_000_000,
  call_changes: 25 * 1024 * 1024,
  call_bytes: 2 * 1024 * 1024,
  tables: 500,
});

const LAST_ROW = 2 ** 52;

export const sizeOf = (value) => (value === null ? 0 : Buffer.byteLength(value));
/** The kind of the note of a row. Assistants see none of them, as with the tables (`leave-out-views.mjs`). */
export const ROW_NOTE = 'row_note';
export const isShown = (column) => column.hidden_by === null;
/** A column that was removed for good. Only its number is left, because a number is never used again. */
export const isEmptied = (column) => column.hidden_by === 0;

/** The column whose values name the rows: the one that the user picked, or else the first that shows. */
export function namingColumn(columns) {
  const shown = columns.filter(isShown).sort((a, b) => a.place - b.place || a.col.localeCompare(b.col));
  return shown.find((c) => c.settings.names === true) ?? shown[0] ?? null;
}

/** The Bin asks every table what is in it, and the rows that show are most of them. */
export const binIndex = (name) =>
  `CREATE INDEX IF NOT EXISTS idx_${name}_bin ON ${name}(hidden_by) WHERE hidden_by IS NOT NULL`;

/** What points to a row is looked up by the value of a link column. */
export const linkIndex = (name, col) =>
  `CREATE INDEX IF NOT EXISTS idx_${name}_${col} ON ${name}(${col}) WHERE ${col} IS NOT NULL`;

/** Makes the table for the rows. Its columns come from `readDatasetColumns`, so each name is one of ours. */
export function createStore(db, table, columns) {
  const name = tableSql(table);
  const cells = columns.map(({ col }) => `, ${col} TEXT`).join('');
  db.exec(`CREATE TABLE ${name} (
    row_id INTEGER PRIMARY KEY, rev INTEGER NOT NULL DEFAULT 1, hidden_by INTEGER,
    note_id TEXT REFERENCES nodes(id) ON DELETE SET NULL${cells});
    CREATE INDEX idx_${name}_shown ON ${name}(row_id) WHERE hidden_by IS NULL;
    ${binIndex(name)};
    CREATE INDEX idx_${name}_note ON ${name}(note_id) WHERE note_id IS NOT NULL;`);
  for (const { col, kind } of columns) if (kind === 'link') db.exec(linkIndex(name, col));
}

/** A column as it was in the form from before, with all that one says now. */
export const asFullColumn = (column, i) => ({
  col: column.col,
  header: String(column.header ?? column.col),
  type: 'TEXT',
  kind: ['INTEGER', 'REAL', 'NUMERIC'].includes(column.type) ? 'number' : 'text',
  kind_rev: 1,
  place: i + 1,
  settings: {},
  choices: [],
  hidden_by: null,
});

/** A value from the form before, as text. A number keeps all its digits. */
export function asText(value) {
  if (value === null || value === undefined || typeof value === 'string') return value ?? null;
  if (Buffer.isBuffer(value)) return `base64:${value.toString('base64')}`;
  return typeof value === 'number' ? (exactNumber(value) ?? String(value)) : String(value);
}

/** Counts what is in a table, and sets the numbers for the next row and column above all that were ever used. */
export function countAgain(db, id) {
  const reg = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(id);
  const columns = readDatasetColumns(reg);
  const size = columns.map(({ col }) => `COALESCE(SUM(LENGTH(CAST(${col} AS BLOB))), 0)`).join(' + ') || '0';
  const now = db
    .prepare(
      `SELECT COUNT(*) AS rows, COALESCE(MAX(row_id), 0) AS last, ${size} AS size FROM ${tableSql(reg.table_name)}`,
    )
    .get();
  const { was } = db
    .prepare(
      `SELECT MAX(json_extract(diff_json, '$.last_row_id')) AS was FROM revisions
       WHERE table_name IN ('datasets', ?) AND record_id = ? AND op = 'batch'`,
    )
    .get(reg.table_name, id);
  // Past this, two row numbers can no longer be told apart.
  if (now.last > LAST_ROW || (reg.next_row_id ?? 1) > LAST_ROW)
    throw new Refusal('corrupt', 'A row has too high a number.');
  const nextRow = Math.max(now.last + 1, (Number(was) || 0) + 1, reg.next_row_id ?? 1);
  const nextCol = Math.max(0, ...columns.map(({ col }) => columnNumber(col))) + 1;
  db.prepare(
    'UPDATE datasets SET row_count = ?, size_bytes = ?, next_row_id = ?, next_col = ? WHERE dataset_id = ?',
  ).run(now.rows, now.size, nextRow, Math.max(nextCol, reg.next_col ?? 1), id);
}

/** The columns, with those that the table has and its list leaves out, so that none of their values are lost. */
function withUnlisted(db, table, columns) {
  const listed = new Set(['row_id', ...columns.map((c) => c.col)]);
  const names = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).pluck().all();
  const more = names.filter((name) => !listed.has(name)).map((col) => ({ col, header: col, type: 'TEXT' }));
  return readDatasetColumns({ table_name: table, columns_json: JSON.stringify([...columns, ...more]) });
}

function freeTable(db, name) {
  const isTaken = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?");
  let free = name;
  for (let n = 2; isTaken.get(free); n += 1) free = `${name}_${n}`;
  return tableSql(free);
}

/** Makes a table from before again in the form of now. The caller has the transaction open. */
function rebuild(db, reg) {
  const table = tableSql(reg.table_name);
  const columns = withUnlisted(db, table, readDatasetColumns(reg));
  const old = freeTable(db, `ds_old_${table.slice(3, 35)}`);
  db.exec(`ALTER TABLE ${table} RENAME TO ${old}`);
  createStore(db, table, columns);
  const names = ['row_id', ...columns.map(({ col }) => col)];
  const put = db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
  const next = db
    .prepare(`SELECT ${names.join(', ')} FROM ${old} WHERE row_id > ? ORDER BY row_id LIMIT 1000`)
    .raw()
    .safeIntegers();
  const odd = [];
  for (let rows = next.all(-(2n ** 63n)); rows.length > 0; rows = next.all(rows.at(-1)[0])) {
    for (const [row, ...values] of rows) {
      if (row > 0n) put.run(row, ...values.map(asText));
      else odd.push(values.map(asText));
    }
  }
  // Rows are numbered from 1, so the ones below that get a new number after the last.
  for (const values of odd) put.run(null, ...values);
  db.exec(`DROP TABLE ${old}`);
  const json = JSON.stringify(columns.map(asFullColumn));
  db.prepare('UPDATE datasets SET columns_json = ? WHERE dataset_id = ?').run(json, reg.dataset_id);
  countAgain(db, reg.dataset_id);
}

/** Makes the tables from before again, each in a transaction of its own. One that can't be is left as it is. */
export function rebuildOldTables(db) {
  const old = db.prepare('SELECT * FROM datasets WHERE next_row_id IS NULL');
  for (const { dataset_id: id } of old.all()) {
    try {
      db.exec('BEGIN IMMEDIATE');
      const reg = old.all().find((one) => one.dataset_id === id);
      if (reg) rebuild(db, reg);
      db.exec('COMMIT');
    } catch {
      // It must not keep the user out of the vault. Whatever uses this table says what is wrong with it.
      if (db.inTransaction) db.exec('ROLLBACK');
    }
  }
}

/** A data table, ready to use, or null. One from before is only made again when the caller may write. */
export function dataTable(db, id, { rebuildOld = false } = {}) {
  const read = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?');
  let reg = read.get(id);
  if (!reg) return null;
  let columns = readDatasetColumns(reg);
  if (reg.next_row_id === null && rebuildOld) {
    rebuild(db, reg);
    reg = read.get(id);
    columns = readDatasetColumns(reg);
  }
  if (reg.next_row_id === null || !areFullColumns(columns)) {
    throw new Refusal('corrupt', `The data table ${reg.table_name} is not in the form that this app reads.`);
  }
  return { id, table: tableSql(reg.table_name), columns, reg };
}

/** Row numbers as ranges, in order and without doubles. Takes numbers and pairs of a first and a last. */
export function asRanges(raw) {
  const isNumber = (n) => Number.isSafeInteger(n) && n > 0;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > LIMITS.rows) {
    throw new Refusal('schema', 'rows must be a list of row numbers.');
  }
  const pairs = raw.map((one) => (Array.isArray(one) ? one : [one, one]));
  if (!pairs.every((p) => p.length === 2 && p.every(isNumber) && p[0] <= p[1])) {
    throw new Refusal('schema', 'Each row is a number, or a first and a last number.');
  }
  return joinRanges(pairs);
}

export function joinRanges(pairs) {
  const out = [];
  for (const [from, to] of [...pairs].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** Whether a row is in ranges that are in order, as `joinRanges` gives them. */
export function isInRanges(ranges, row) {
  let [low, high] = [0, ranges.length - 1];
  while (low <= high) {
    const at = (low + high) >> 1;
    if (row < ranges[at][0]) high = at - 1;
    else if (row > ranges[at][1]) low = at + 1;
    else return true;
  }
  return false;
}
