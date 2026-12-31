// The table and column names that a data table may have in a command (#3542). Names that a person or a file gives are only
// ever values. What goes into a command comes from here, and is refused when it is anything else.
import { Refusal } from './schema.mjs';

export const DATASET_TABLE_RE = /^ds_[a-z0-9_]{1,48}$/;
export const DATASET_COLUMN_TYPES = new Set(['TEXT', 'INTEGER', 'REAL', 'BLOB', 'NUMERIC']);
const COLUMN_RE = /^c_[1-9]\d{0,3}$/;

/** The columns of a data table, from its row in `datasets`. Each keeps its own number, also when an earlier one is gone. */
export function readDatasetColumns({ table_name: table, columns_json: json }) {
  if (typeof table !== 'string' || !DATASET_TABLE_RE.test(table)) {
    throw new Refusal('schema', `Unsafe dataset table: ${String(table)}`);
  }
  const columns = JSON.parse(json);
  const isSafe = (c) => typeof c?.col === 'string' && COLUMN_RE.test(c.col) && DATASET_COLUMN_TYPES.has(c.type);
  if (!Array.isArray(columns) || !columns.every(isSafe) || new Set(columns.map((c) => c.col)).size < columns.length) {
    throw new Refusal('schema', `Unsafe column in dataset table ${table}.`);
  }
  return columns;
}
