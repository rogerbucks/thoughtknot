// The rows of a data table in an export (#3542). The first line names the columns, and each line after it is one row, with
// its number, version, what hid it and its note. Exports from before format 10 have files with commas, which are read too.
import fs from 'node:fs';
import { parseCsvRows, readLines } from './bundle-lines.mjs';
import { exactNumber } from '../web/field-values.js';
import { asFullColumn, countAgain, createStore, dataTable } from './core-data-store.mjs';
import { readDatasetColumns, tableSql } from './core-repo-dataset-columns.mjs';
import { buildDatasetSchema } from './core-repo-helpers.mjs';
import { Refusal } from './schema.mjs';

const OWN = ['row_id', 'rev', 'hidden_by', 'note_id'];

export function linesOfData(db, id) {
  const { table, columns } = dataTable(db, id);
  const names = [...OWN, ...columns.map((c) => c.col)];
  const rows = db.prepare(`SELECT ${names.join(', ')} FROM ${table} ORDER BY row_id`).raw();
  const lines = function* lines() {
    yield JSON.stringify(names);
    for (const row of rows.iterate()) yield JSON.stringify(row);
  };
  return { table, lines: lines() };
}

const isCount = (n) => Number.isSafeInteger(n) && n > 0;
const isRow = ([row, rev, mark, note, ...values], width) =>
  isCount(row) &&
  isCount(rev) &&
  (mark === null || isCount(mark)) &&
  (note === null || typeof note === 'string') &&
  values.length === width &&
  values.every((value) => value === null || typeof value === 'string');

function loadRows(db, { table_name: table }, columns, from) {
  const wrong = () => new Refusal('corrupt', `Unexpected row or column in datasets/${table}.jsonl.`);
  const names = [...OWN, ...columns.map((c) => c.col)];
  const put = db.prepare(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`);
  let head = null;
  for (const line of readLines(from.file, from)) {
    const row = JSON.parse(line);
    if (!head) {
      head = row;
      if (JSON.stringify(head) !== JSON.stringify(names)) throw wrong();
    } else {
      if (!Array.isArray(row) || !isRow(row, columns.length)) throw wrong();
      put.run(...row);
    }
  }
  if (!head) throw wrong();
}

/** The columns in an older export. Their names must be the ones ThoughtKnot gives: c_1, c_2 and so on. */
function olderColumns(reg) {
  const stored = JSON.parse(reg.columns_json);
  const cols = buildDatasetSchema(reg.table_name, stored);
  if (cols.every((col, i) => stored[i].col === col.col)) return cols;
  throw new Refusal('corrupt', `Unexpected column name for the data table ${reg.table_name}.`);
}

function olderValue(raw, type) {
  if (raw === '') return null;
  // Text in a column of numbers stays as it is, also when it looks a little like a number.
  if (type === 'TEXT' || type === 'BLOB' || !/^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(raw)) return raw;
  return exactNumber(raw) ?? raw;
}

function loadOlderRows(db, { table_name: table }, columns, from) {
  const [head = [], ...rows] = parseCsvRows(fs.readFileSync(from.file, 'utf8'));
  const types = new Map([['row_id', 'INTEGER'], ...columns.map((c) => [c.col, c.type])]);
  const odd = head.find((name, i) => !types.has(name) || head.indexOf(name) !== i);
  if (odd !== undefined) {
    throw new Refusal('corrupt', `Unsafe or unexpected CSV header column "${odd}" in dataset ${table}.`);
  }
  if (rows.length === 0) return;
  const put = db.prepare(`INSERT INTO ${table} (${head.join(', ')}) VALUES (${head.map(() => '?').join(', ')})`);
  const at = head.indexOf('row_id');
  const read = (row) =>
    head.map((name, i) => (i === at ? Number(row[i]) || null : olderValue(row[i] ?? '', types.get(name))));
  const isOdd = (row) => at >= 0 && !(Number(row[at]) > 0);
  for (const row of rows) if (!isOdd(row)) put.run(...read(row));
  // Rows are numbered from 1, so the ones below that get a new number after the last.
  for (const row of rows.filter(isOdd)) put.run(...read(row).map((value, i) => (i === at ? null : value)));
}

/** Makes one data table and fills it from its file, once its row in `datasets` is there. */
export function loadData(db, id, files) {
  const reg = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(id);
  const table = tableSql(reg.table_name);
  const from = files.get(table);
  const isOlder = reg.next_row_id === null;
  if (!from) throw new Refusal('corrupt', `Missing dataset file: datasets/${table}`);
  if (isOlder) {
    const columns = olderColumns(reg);
    createStore(db, table, columns);
    db.prepare('UPDATE datasets SET columns_json = ? WHERE dataset_id = ?').run(
      JSON.stringify(columns.map(asFullColumn)),
      id,
    );
    loadOlderRows(db, reg, columns, from);
  } else {
    const columns = readDatasetColumns(reg);
    createStore(db, table, columns);
    loadRows(db, reg, columns, from);
  }
  countAgain(db, id);
  dataTable(db, id);
}
