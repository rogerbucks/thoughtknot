// Removes for good what is in the Bin of data tables (#3542): single rows and columns, and whole tables. What goes is marked
// first, in the same transaction for all of it, and from then on nothing brings it back. Then the values go from the table
// and from its history, a little at a time, so that the vault is never held for long. That carries on after a restart.
import { isEmptied, isShown, dataTable } from './core-data-store.mjs';
import { oldPastes } from './core-data-paste.mjs';
import { areFullColumns, tableSql } from './core-repo-dataset-columns.mjs';
import { logRevision } from './core-revisions.mjs';

/** What is still to do. It is kept with the vault. */
const TO_DO = 'data_emptying';
const STEP_MS = 200;
const PAUSE_MS = 30;
/** After another program held the vault. */
const LATER_MS = 5000;
const ROWS_AT_ONCE = 250;
/** A table with less than this goes at once, with its note. */
const SMALL = Object.freeze({ rows: 5000, bytes: 1024 * 1024, parts: 4 });

const jobsIn = (db) =>
  JSON.parse(db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(TO_DO) ?? '{"tables":[]}');

function keepJobs(db, jobs) {
  if (jobs.tables.length === 0 && !jobs.pastes)
    return void db.prepare('DELETE FROM vault_meta WHERE key = ?').run(TO_DO);
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(TO_DO, JSON.stringify(jobs));
}

/** Whether a whole table is being removed for good. Its note is still there until the last of it is gone. */
export const isGoing = (db, id) => jobsIn(db).tables.some((job) => job.whole && job.id === id);
/** The rows with this mark or an earlier one are gone, also while their values are still being cleared. */
export const goneUpTo = (db, id) => jobsIn(db).tables.find((job) => !job.whole && job.id === id)?.up_to ?? 0;
export const isEmptying = (db) => Boolean(db.prepare('SELECT 1 FROM vault_meta WHERE key = ?').get(TO_DO));

/** Data tables that are not in the Bin themselves. One that this app can't read has nothing to offer here. */
function* liveTables(db) {
  const ids = db.prepare(
    `SELECT dataset_id FROM datasets JOIN nodes ON id = dataset_id
     WHERE deleted_at IS NULL AND next_row_id IS NOT NULL ORDER BY title, id`,
  );
  for (const id of ids.pluck().all()) yield dataTable(db, id);
}

/** The rows and columns that are in the Bin, one entry for all rows that one change removed. The last removed comes first. */
export function partsInBin(db) {
  const parts = [];
  const entry = db.prepare('SELECT recorded_at, actor_kind, actor_id FROM revisions WHERE rev_id = ?');
  const title = db.prepare('SELECT title FROM nodes WHERE id = ?').pluck();
  for (const { id, table, columns } of liveTables(db)) {
    const of = { table: id, title: title.get(id) };
    const add = (removedBy, part) => {
      const { recorded_at: at = null, ...by } = entry.get(removedBy) ?? {};
      parts.push({ ...of, ...part, removed_by: removedBy, removed_at: at, ...by });
    };
    const rows = db.prepare(
      `SELECT hidden_by AS mark, COUNT(*) AS count, COUNT(note_id) AS notes, MIN(row_id) AS first FROM ${table}
       WHERE hidden_by > ? GROUP BY hidden_by`,
    );
    for (const { mark, ...found } of rows.all(goneUpTo(db, id))) add(mark, { kind: 'rows', ...found });
    for (const c of columns) {
      if (!isShown(c) && !isEmptied(c)) add(c.hidden_by, { kind: 'column', column: c.col, name: c.header });
    }
  }
  return parts.sort((a, b) => b.removed_by - a.removed_by);
}

/** Whether a table takes too long to remove in one go. */
export function isLarge(db, id) {
  const reg = db.prepare('SELECT * FROM datasets WHERE dataset_id = ?').get(id);
  // One that this app can't read is only removed as it is.
  if (!reg || reg.next_row_id === null || !areFullColumns(JSON.parse(reg.columns_json))) return false;
  const parts = db.prepare('SELECT COUNT(*) FROM data_changes WHERE dataset_id = ?').pluck().get(id);
  return reg.row_count > SMALL.rows || reg.size_bytes > SMALL.bytes || parts > SMALL.parts;
}

const BLANK = Object.freeze({ header: '', settings: {}, choices: [], hidden_by: 0 });

/**
 * Whether something in the table was removed after the user opened the Bin. An undo can hide a row with an older mark, so
 * the marks alone don't tell. Those tables stay as they are until the next time.
 */
function removedSince(db, id, asAt) {
  const since = db
    .prepare("SELECT diff_json FROM revisions WHERE table_name = 'datasets' AND record_id = ? AND rev_id > ?")
    .pluck()
    .all(id, asAt);
  return since.map((diff) => JSON.parse(diff).counts ?? {}).some((c) => c.rows_removed > 0 || c.columns_removed > 0);
}

/** Marks the rows and columns that were in the Bin at `asAt`, and these whole tables. Returns how many rows and columns go. */
export function markGoing(db, { asAt, whole = [] }, log) {
  const jobs = jobsIn(db);
  const out = { rows: 0, columns: 0, tables_kept: 0 };
  for (const id of whole) {
    jobs.tables = jobs.tables.filter((job) => job.id !== id);
    jobs.tables.push({ id, whole: true, up_to: asAt, by: log.actorId });
  }
  for (const { id, table, columns, reg } of liveTables(db)) {
    const gone = goneUpTo(db, id);
    const rows = db
      .prepare(`SELECT COUNT(*) FROM ${table} WHERE hidden_by > ? AND hidden_by <= ?`)
      .pluck()
      .get(gone, asAt);
    const goes = columns.filter((c) => !isShown(c) && !isEmptied(c) && c.hidden_by <= asAt);
    if (rows + goes.length === 0) continue;
    if (removedSince(db, id, asAt)) {
      out.tables_kept += 1;
      continue;
    }
    // The number of a column stays taken. Its name and its choices are gone from here on.
    for (const column of goes) Object.assign(column, structuredClone(BLANK));
    db.prepare('UPDATE datasets SET columns_json = ?, schema_rev = schema_rev + 1 WHERE dataset_id = ?').run(
      JSON.stringify(columns),
      id,
    );
    const was = jobs.tables.find((job) => job.id === id);
    const cols = [...new Set([...(was?.columns ?? []), ...goes.map((c) => c.col)])];
    jobs.tables = jobs.tables.filter((job) => job !== was);
    jobs.tables.push({ id, up_to: Math.max(was?.up_to ?? 0, asAt), columns: cols, row: 0, at: null });
    const diff = { purged: true, rows, columns: goes.length };
    logRevision(db, { ...log, recordRev: reg.schema_rev + 1, tableName: 'datasets', recordId: id, op: 'purge', diff });
    out.rows += rows;
    out.columns += goes.length;
  }
  jobs.pastes = log.recordedAt;
  keepJobs(db, jobs);
  return out;
}

const sizeSql = (cols) => cols.map((col) => `COALESCE(LENGTH(CAST(${col} AS BLOB)), 0)`).join(' + ') || '0';

/** Each of these does a little, and says whether there is more. */
function dropRows(db, job, { table, columns }) {
  const where = job.whole ? '' : 'WHERE hidden_by <= ?';
  const found = db
    .prepare(
      `SELECT row_id, ${sizeSql(columns.map((c) => c.col))} AS size FROM ${table} ${where} LIMIT ${ROWS_AT_ONCE}`,
    )
    .all(...(job.whole ? [] : [job.up_to]));
  if (found.length === 0) return false;
  const drop = db.prepare(`DELETE FROM ${table} WHERE row_id = ?`);
  for (const { row_id: row } of found) drop.run(row);
  const size = found.reduce((sum, one) => sum + one.size, 0);
  db.prepare(
    'UPDATE datasets SET row_count = MAX(0, row_count - ?), size_bytes = MAX(0, size_bytes - ?) WHERE dataset_id = ?',
  ).run(found.length, size, job.id);
  return true;
}

function blankColumns(db, job, { table }) {
  if (!job.columns?.length) return false;
  const found = db
    .prepare(
      `SELECT row_id, ${sizeSql(job.columns)} AS size FROM ${table} WHERE row_id > ? ORDER BY row_id LIMIT ${ROWS_AT_ONCE}`,
    )
    .all(job.row);
  if (found.length === 0) return false;
  const blank = db.prepare(
    `UPDATE ${table} SET ${job.columns.map((col) => `${col} = NULL`).join(', ')} WHERE row_id = ?`,
  );
  for (const { row_id: row, size } of found) if (size > 0) blank.run(row);
  const size = found.reduce((sum, one) => sum + one.size, 0);
  db.prepare('UPDATE datasets SET size_bytes = MAX(0, size_bytes - ?) WHERE dataset_id = ?').run(size, job.id);
  job.row = found.at(-1).row_id;
  return true;
}

/** Settings of a column that say nothing of what was in it. */
const STAYS = new Set(['hidden_by', 'kind', 'place']);

/** One part of the history without what is gone. How many cells went is kept, so that Undo can say that some are gone. */
export function withoutGone(items, isRow, cols) {
  const gone = new Set(cols);
  let cells = 0;
  const left = items.flatMap((item) => {
    if (item.t === 'gone') {
      cells += item.cells;
      return [];
    }
    if (item.t === 'answer' && gone.has(item.answer.column)) {
      const { name: _name, ...answer } = item.answer;
      return [{ ...item, answer }];
    }
    if (item.t === 'clash') return gone.has(item.col) || (item.row !== undefined && !isRow(item.row)) ? [] : [item];
    if (item.t === 'col' && gone.has(item.col)) return [{ ...item, set: item.set.filter(([path]) => STAYS.has(path)) }];
    if (item.t !== 'cells') return [item];
    const keep = gone.has(item.col) ? [] : item.rows.flatMap((row, i) => (isRow(row) ? [i] : []));
    cells += item.rows.length - keep.length;
    if (keep.length === 0) return [];
    if (keep.length === item.rows.length) return [item];
    const [rows, before, after] = [item.rows, item.before, item.after].map((list) => keep.map((i) => list[i]));
    return [{ ...item, rows, before, after }];
  });
  return cells > 0 ? [{ t: 'gone', cells }, ...left] : left;
}

function cleanHistory(db, job, isRow) {
  const [rev, part] = job.at ?? [0, -1];
  const found = db
    .prepare(
      `SELECT rowid AS id, rev_id, part, changes_json FROM data_changes
       WHERE dataset_id = ? AND (rev_id, part) > (?, ?) ORDER BY rev_id, part LIMIT 1`,
    )
    .get(job.id, rev, part);
  if (!found) return false;
  const next = JSON.stringify(withoutGone(JSON.parse(found.changes_json), isRow, job.columns ?? []));
  if (next !== found.changes_json)
    db.prepare('UPDATE data_changes SET changes_json = ? WHERE rowid = ?').run(next, found.id);
  job.at = [found.rev_id, found.part];
  return true;
}

const dropHistory = (db, job) =>
  db
    .prepare('DELETE FROM data_changes WHERE rowid IN (SELECT rowid FROM data_changes WHERE dataset_id = ? LIMIT 2)')
    .run(job.id).changes > 0;

/** Works on the first job for a short while. A whole table that is empty is left for `finish`. Returns what is left. */
function work(db) {
  const end = Date.now() + STEP_MS;
  const jobs = jobsIn(db);
  const [job] = jobs.tables;
  const isTime = () => Date.now() < end;
  let more = true;
  if (!job) {
    while (more && isTime()) more = jobs.pastes ? oldPastes(db, jobs.pastes) : false;
    if (!more) delete jobs.pastes;
  } else {
    const data = dataTable(db, job.id);
    const node = data && db.prepare('SELECT deleted_at FROM nodes WHERE id = ?').get(job.id);
    if (!node) more = false;
    else if (job.whole) while (more && isTime()) more = dropRows(db, job, data) || dropHistory(db, job);
    else {
      const has = db.prepare(`SELECT 1 FROM ${tableSql(data.table)} WHERE row_id = ?`);
      const isRow = (row) => Boolean(has.get(row));
      while (more && isTime()) {
        more = dropRows(db, job, data) || blankColumns(db, job, data) || cleanHistory(db, job, isRow);
      }
    }
    if (!more && job.whole && node) return { finish: job };
    if (!more) jobs.tables.shift();
  }
  keepJobs(db, jobs);
  return { more: jobs.tables.length > 0 || Boolean(jobs.pastes) };
}

/** What was removed must not stay on the disk, so what is freed is overwritten, and the database's journal is cleared. */
export function wiping(studioDb, fn) {
  const secure = studioDb.db.pragma('secure_delete', { simple: true });
  studioDb.db.pragma('secure_delete = ON');
  try {
    return fn();
  } finally {
    studioDb.db.pragma(`secure_delete = ${Number(secure)}`);
  }
}

/** Clears the database's own journal, which still holds what was removed. If another program is reading, it clears later. */
export function clearLog(db) {
  const wait = db.pragma('busy_timeout', { simple: true });
  db.pragma('busy_timeout = 250');
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    db.pragma(`busy_timeout = ${Number(wait)}`);
  }
}

/** Does a little of what is left. `finish` removes a table that is empty now, with its note. Returns whether there is more. */
function doSome(studioDb, finish) {
  const { finish: job, more } = wiping(studioDb, () => studioDb.writeImmediate(work).result);
  if (!job) {
    if (!more) clearLog(studioDb.db);
    return more;
  }
  finish(job);
  studioDb.writeImmediate((db) => {
    const jobs = jobsIn(db);
    keepJobs(db, { ...jobs, tables: jobs.tables.filter((one) => one.id !== job.id) });
  });
  return true;
}

/** Does all that is left, for a backup or an export, which must not hold what the user removed for good. */
export function finishEmptying(studioDb, finish) {
  if (studioDb.db.readonly) return;
  while (isEmptying(studioDb.db)) doSome(studioDb, finish);
}

/** A short while now, so that what is small is all done when the user's request ends. */
export function startEmptying(studioDb, finish) {
  try {
    const end = Date.now() + STEP_MS;
    while (Date.now() < end && isEmptying(studioDb.db)) doSome(studioDb, finish);
  } catch {
    // Another program has the vault. It is marked, so the background does it.
  }
}

const busy = new WeakSet();

/** Goes on in the background until all of it is done, with a pause between the steps so that others can save. */
export function carryOnEmptying(studioDb, finish) {
  if (busy.has(studioDb) || studioDb.db.readonly || !isEmptying(studioDb.db)) return;
  busy.add(studioDb);
  const go = () => {
    if (!studioDb.isOpen()) return;
    let wait = PAUSE_MS;
    try {
      if (isEmptying(studioDb.db)) doSome(studioDb, finish);
      if (!isEmptying(studioDb.db)) return void busy.delete(studioDb);
    } catch {
      // Another program has the vault. What is left stays marked, so nothing is lost by waiting.
      wait = LATER_MS;
    }
    setTimeout(go, wait).unref();
  };
  setTimeout(go, PAUSE_MS).unref();
}
