// Takes away the values of what was removed for good from data tables (#3542): from the tables and from their history, a
// little at a time, so that the vault is never held for long. It carries on after a restart.
import { clearCopy } from './core-data-copies-kept.mjs';
import { isDamage, isEmptying, isMore, jobsIn, keepJobs, readable } from './core-data-empty.mjs';
import { oldPastes } from './core-data-paste.mjs';
import { isEmptied, isInRanges, joinRanges } from './core-data-store.mjs';

const STEP_MS = 120;
const PAUSE_MS = 30;
/** After another program held the vault. */
const LATER_MS = 5000;
const LATER_TIMES = 20;
const ROWS_AT_ONCE = 250;
const BYTES_AT_ONCE = 2 * 1024 * 1024;

const sizeSql = (cols) => cols.map((col) => `COALESCE(octet_length(${col}), 0)`).join(' + ') || '0';
/** Only a column that is marked as gone, whatever the job says. */
const goneOf = (job, { columns }) =>
  columns.filter((c) => isEmptied(c) && job.columns?.includes(c.col)).map((c) => c.col);

/** The next rows, with their sizes: some hundreds, or fewer when they are long. */
function someRows(statement, ...args) {
  const rows = [];
  let bytes = 0;
  let written = 0;
  for (const row of statement.iterate(...args)) {
    rows.push(row);
    bytes += row.size;
    // A row is written again as a whole, however short the column is that goes.
    written += row.whole ?? row.size;
    if (written >= BYTES_AT_ONCE) break;
  }
  return { rows, bytes };
}

/** Each of these gives a function that does a little, and says whether there may be more. */
function droppingRows(db, job, { table, columns }) {
  const size = sizeSql(columns.map((c) => c.col));
  const where = job.whole ? '' : 'WHERE hidden_by <= ?';
  const next = db.prepare(`SELECT row_id, ${size} AS size FROM ${table} ${where} LIMIT ${ROWS_AT_ONCE}`);
  const drop = db.prepare(`DELETE FROM ${table} WHERE row_id = ?`);
  const count = db.prepare(
    'UPDATE datasets SET row_count = MAX(0, row_count - ?), size_bytes = MAX(0, size_bytes - ?) WHERE dataset_id = ?',
  );
  return () => {
    const { rows, bytes } = someRows(next, ...(job.whole ? [] : [job.up_to]));
    for (const { row_id: row } of rows) drop.run(row);
    if (rows.length > 0) count.run(rows.length, bytes, job.id);
    return rows.length > 0;
  };
}

function blankingColumns(db, job, data) {
  const cols = goneOf(job, data);
  if (cols.length === 0) return () => false;
  const next = db.prepare(
    `SELECT row_id, ${sizeSql(cols)} AS size, COALESCE(${[...cols, 'NULL'].join(', ')}) IS NOT NULL AS has_value,
       ${sizeSql(data.columns.map((c) => c.col))} AS whole
     FROM ${data.table} WHERE row_id > ? ORDER BY row_id LIMIT ${ROWS_AT_ONCE}`,
  );
  const blank = db.prepare(
    `UPDATE ${data.table} SET ${cols.map((col) => `${col} = NULL`).join(', ')} WHERE row_id = ?`,
  );
  const count = db.prepare('UPDATE datasets SET size_bytes = MAX(0, size_bytes - ?) WHERE dataset_id = ?');
  return () => {
    const { rows, bytes } = someRows(next, Number(job.row) || 0);
    if (rows.length === 0) return false;
    for (const { row_id: row, has_value: has } of rows) if (has) blank.run(row);
    count.run(bytes, job.id);
    job.row = rows.at(-1).row_id;
    return true;
  };
}

/** Settings of a column that say nothing of what was in it. */
const STAYS = new Set(['hidden_by', 'kind', 'place']);

const isNew = (item) => item.t === 'add' || (item.t === 'col' && item.made);
/** The columns and rows that came with an entry. */
const madeIn = (items) => ({
  made: new Set(items.filter((item) => item.t === 'col' && item.made).map((item) => item.col)),
  added: joinRanges(items.flatMap((item) => (item.t === 'add' ? item.rows : []))),
});

/**
 * One part of the history without what is gone. How many cells went is kept, so that Undo can say that some are gone. Those
 * of rows and columns that came with the same entry don't count, because Undo takes those away in any case.
 */
export function withoutGone(items, isRow, cols, { made, added } = madeIn(items)) {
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
    if (item.t === 'note') return isRow(item.row) ? [item] : [];
    if (item.t !== 'cells') return [item];
    const stays = item.rows.map((row) => !gone.has(item.col) && isRow(row));
    if (stays.every(Boolean)) return [item];
    if (!made.has(item.col)) cells += item.rows.filter((row, i) => !stays[i] && !isInRanges(added, row)).length;
    if (!stays.some(Boolean)) return [];
    const [rows, before, after] = [item.rows, item.before, item.after].map((list) => list.filter((_, i) => stays[i]));
    return [{ ...item, rows, before, after }];
  });
  return cells > 0 ? [{ t: 'gone', cells }, ...left] : left;
}

function cleaningHistory(db, job, data) {
  const cols = goneOf(job, data);
  const has = db.prepare(`SELECT 1 FROM ${data.table} WHERE row_id = ?`);
  const next = db.prepare(
    `SELECT rowid AS id, rev_id, part, changes_json FROM data_changes
     WHERE dataset_id = ? AND (rev_id, part) > (?, ?) ORDER BY rev_id, part LIMIT 1`,
  );
  const save = db.prepare('UPDATE data_changes SET changes_json = ? WHERE rowid = ?');
  const isRow = (row) => Boolean(has.get(row));
  const count = db.prepare('SELECT COUNT(*) FROM data_changes WHERE dataset_id = ? AND rev_id = ?').pluck();
  const parts = db
    .prepare(
      `SELECT changes_json FROM data_changes WHERE dataset_id = ? AND rev_id = ?
         AND (instr(changes_json, '"t":"add"') OR instr(changes_json, '"made":true'))`,
    )
    .pluck();
  /** Rows can be added in one part of an entry, and changed in the next. A long entry takes many steps, so this is kept. */
  const madeBy = (rev, items) => {
    if (count.get(job.id, rev) === 1) return madeIn(items);
    if (job.of?.rev !== rev) {
      const all = [];
      for (const text of parts.iterate(job.id, rev)) all.push(...JSON.parse(text).filter(isNew));
      const { made, added } = madeIn(all);
      job.of = { rev, made: [...made], added };
    }
    return { made: new Set(job.of.made), added: job.of.added };
  };
  return () => {
    const [rev, part] = Array.isArray(job.at) ? job.at.map(Number) : [0, -1];
    const found = next.get(job.id, rev, part);
    if (!found) return false;
    const items = JSON.parse(found.changes_json);
    const text = JSON.stringify(withoutGone(items, isRow, cols, madeBy(found.rev_id, items)));
    if (text !== found.changes_json) save.run(text, found.id);
    job.at = [found.rev_id, found.part];
    return true;
  };
}

function droppingHistory(db, job) {
  const drop = db.prepare(
    'DELETE FROM data_changes WHERE rowid IN (SELECT rowid FROM data_changes WHERE dataset_id = ? LIMIT 2)',
  );
  return () => drop.run(job.id).changes > 0;
}

/** What a job does, in this order. One that is done isn't looked at again, because no row gets an old mark any more. */
const stepsOf = ({ whole }) =>
  whole ? [droppingRows, droppingHistory] : [droppingRows, blankingColumns, cleaningHistory];

/** Does steps of a job while there is time. Returns whether all are done. */
function workOn(db, job, data, isTime) {
  const steps = stepsOf(job);
  job.step = Number.isInteger(job.step) && job.step >= 0 ? job.step : 0;
  while (job.step < steps.length && isTime()) {
    const doSome = steps[job.step](db, job, data);
    let more = true;
    while (more && isTime()) more = doSome();
    if (!more) job.step += 1;
  }
  return job.step >= steps.length;
}

/** Works on the first job for a short while. A whole table that is empty is left for `finish`. Returns what is left. */
function work(db) {
  const end = Date.now() + STEP_MS;
  const isTime = () => Date.now() < end;
  const jobs = jobsIn(db);
  const [job] = jobs.tables;
  while (jobs.copies.length > 0 && isTime()) {
    const [{ id, number }] = jobs.copies;
    if (!clearCopy(db, { id, number }))
      jobs.copies = jobs.copies.filter((one) => one.id !== id || one.number !== number);
  }
  if (jobs.copies.length > 0) {
    keepJobs(db, jobs);
    return { more: true };
  }
  if (!job) {
    while (jobs.pastes !== null && isTime()) if (!oldPastes(db, jobs.pastes)) jobs.pastes = null;
  } else {
    const node = db.prepare('SELECT deleted_at FROM nodes WHERE id = ?').get(job.id);
    const data = node && readable(db, job.id);
    // A whole table goes only while it is in the Bin.
    if (!node || (job.whole && node.deleted_at === null)) jobs.tables.shift();
    else if (!data) jobs.aside.push(jobs.tables.shift());
    else if (workOn(db, job, data, isTime)) {
      if (job.whole) return { finish: job };
      jobs.tables.shift();
    }
  }
  keepJobs(db, jobs);
  return { more: isMore(jobs) };
}

/** What was removed must not stay on the disk, so what is freed is overwritten. */
export function wiping(studioDb, fn) {
  const secure = studioDb.db.pragma('secure_delete', { simple: true });
  studioDb.db.pragma('secure_delete = ON');
  try {
    return fn();
  } finally {
    studioDb.db.pragma(`secure_delete = ${Number(secure)}`);
  }
}

/** Vaults with a journal that another program was reading, so that it could not be cleared yet. */
const uncleared = new WeakSet();

/** Clears the database's own journal, which still holds what was removed. */
export function clearLog(db) {
  const wait = db.pragma('busy_timeout', { simple: true });
  db.pragma('busy_timeout = 250');
  try {
    const [state] = db.pragma('wal_checkpoint(TRUNCATE)');
    if (state?.busy) uncleared.add(db);
    else uncleared.delete(db);
  } finally {
    db.pragma(`busy_timeout = ${Number(wait)}`);
  }
}

/** Does a little of what is left. `finish` removes a table that is empty now, with its note. */
function doSome(studioDb, finish) {
  const [first] = jobsIn(studioDb.db).tables;
  const takeOut = (id, isDone) =>
    studioDb.writeImmediate((db) => {
      const jobs = jobsIn(db);
      const [mine, tables] = [true, false].map((is) => jobs.tables.filter((one) => (one.id === id) === is));
      keepJobs(db, { ...jobs, tables, aside: isDone ? jobs.aside : [...jobs.aside, ...mine] });
    });
  try {
    const { finish: done, more } = wiping(studioDb, () => studioDb.writeImmediate(work).result);
    if (done) {
      finish(done);
      takeOut(done.id, true);
    } else if (!more) clearLog(studioDb.db);
  } catch (err) {
    if (!first || !isDamage(err)) throw err;
    // Its history is damaged. It waits until the Bin is emptied again, so that it holds up no other table and no backup.
    takeOut(first.id, false);
  }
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
  const { db } = studioDb;
  if (busy.has(studioDb) || db.readonly || !(isEmptying(db) || uncleared.has(db))) return;
  busy.add(studioDb);
  let tries = 0;
  const go = () => {
    if (!studioDb.isOpen()) return;
    let wait = PAUSE_MS;
    try {
      if (isEmptying(db)) doSome(studioDb, finish);
      else if (uncleared.has(db)) clearLog(db);
      if (!isEmptying(db)) {
        if (!uncleared.has(db) || tries >= LATER_TIMES) return void busy.delete(studioDb);
        tries += 1;
        wait = LATER_MS;
      }
    } catch {
      // Another program has the vault. What is left stays marked, so nothing is lost by waiting.
      wait = LATER_MS;
    }
    setTimeout(go, wait).unref();
  };
  setTimeout(go, PAUSE_MS).unref();
}
