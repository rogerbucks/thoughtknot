// The table and column names that a data table may have in a command (#3542). Names that a person or a file gives are only
// ever values. What goes into a command comes from here, and is refused when it is anything else.
import { Refusal, isPlainObject } from './schema.mjs';

export const DATASET_TABLE_RE = /^ds_[a-z0-9_]{1,48}$/;
export const DATASET_COLUMN_TYPES = new Set(['TEXT', 'INTEGER', 'REAL', 'BLOB', 'NUMERIC']);
const COLUMN_RE = /^c_[1-9]\d{0,3}$/;

export const columnNumber = (col) => Number(col.slice(2));

/** The columns of a data table, from its row in `datasets`. Each keeps its own number, also when an earlier one is gone. */
export function readDatasetColumns({ table_name: table, columns_json: json }) {
  tableSql(table);
  const columns = JSON.parse(json);
  const isSafe = (c) => typeof c?.col === 'string' && COLUMN_RE.test(c.col) && DATASET_COLUMN_TYPES.has(c.type);
  if (!Array.isArray(columns) || !columns.every(isSafe) || new Set(columns.map((c) => c.col)).size < columns.length) {
    throw new Refusal('schema', `Unsafe column in dataset table ${table}.`);
  }
  return columns;
}

/** The name of a data table, once it is known to be one of ours. */
export function tableSql(table) {
  if (typeof table === 'string' && DATASET_TABLE_RE.test(table)) return table;
  throw new Refusal('schema', `Unsafe dataset table: ${String(table)}`);
}

/** Whether these columns say everything that a data table of this format says of a column. */
export const areFullColumns = (columns) =>
  columns.every(
    (c) =>
      c.type === 'TEXT' &&
      typeof c.header === 'string' &&
      typeof c.kind === 'string' &&
      Number.isInteger(c.kind_rev) &&
      Number.isFinite(c.place) &&
      isPlainObject(c.settings) &&
      (c.kind !== 'link' || c.hidden_by === 0 || typeof c.settings.table === 'string') &&
      Array.isArray(c.choices) &&
      c.choices.every((one) => isPlainObject(one) && typeof one.id === 'string' && typeof one.name === 'string') &&
      (c.hidden_by === null || Number.isSafeInteger(c.hidden_by)),
  );
