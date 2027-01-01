// What is in the Bin of data tables (#3542): single rows and columns, and whole tables. Emptying marks all that goes in one
// transaction, and from then on nothing brings it back. `core-data-clean.mjs` then takes the values away.
export { dropUnusedFields } from './core-data-note-links.mjs';
import { dropOldCopies as dropOld, dropUnusedCopies, hasOldCopies } from './core-data-copies-kept.mjs';
import { dataTable, isEmptied, isShown } from './core-data-store.mjs';
import { logRevision } from './core-revisions.mjs';
import { isPlainObject } from './schema.mjs';

/** What is still to do. It is kept with the vault. */
const TO_DO = 'data_emptying';
/** Tables with less than this, all of them together, go at once with their notes. */
const SMALL = Object.freeze({ rows: 5000, bytes: 1024 * 1024, history: 4 * 1024 * 1024, tables: 20 });

/** An import can bring anything, so what isn't a job is left out. `aside` is for tables that can't be read. */
export function jobsIn(db) {
  const text = db.prepare('SELECT value FROM vault_meta WHERE key = ?').pluck().get(TO_DO);
  let kept = {};
  try {
    kept = JSON.parse(text ?? '{}') ?? {};
  } catch {
    // Then there is nothing to do.
  }
  const isJob = (job) => isPlainObject(job) && typeof job.id === 'string' && Number.isSafeInteger(job.up_to);
  const list = (raw) => (Array.isArray(raw) ? raw.filter(isJob) : []);
  const isTime = typeof kept.pastes === 'string' && !Number.isNaN(Date.parse(kept.pastes));
  const isCopy = (one) => isPlainObject(one) && typeof one.id === 'string' && Number.isSafeInteger(one.number);
  const copies = Array.isArray(kept.copies) ? kept.copies.filter(isCopy) : [];
  return { tables: list(kept.tables), aside: list(kept.aside), copies, pastes: isTime ? kept.pastes : null };
}

const allJobs = ({ tables, aside }) => [...tables, ...aside];
export const isMore = ({ tables, copies, pastes }) => tables.length + copies.length > 0 || pastes !== null;

export function keepJobs(db, jobs) {
  if (allJobs(jobs).length + jobs.copies.length === 0 && jobs.pastes === null) {
    db.prepare('DELETE FROM vault_meta WHERE key = ?').run(TO_DO);
    return;
  }
  db.prepare(
    'INSERT INTO vault_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(TO_DO, JSON.stringify(jobs));
}

/** Copies of tables that no place has shown for a day. They go when the user looks in the Bin, as it may have nothing else. */
export function dropOldCopies(studioDb) {
  try {
    // Most times there are none, and then nothing is written.
    if (!hasOldCopies(studioDb.db)) return;
    studioDb.writeImmediate((db) => keepJobs(db, { ...jobsIn(db), copies: dropOld(db) }));
  } catch {
    // Another program has the vault. Then it is for the next time.
  }
}

/** The whole tables that are being removed for good. Their notes are still there until the last of them is gone. */
export const goingTables = (db) =>
  allJobs(jobsIn(db))
    .filter((job) => job.whole)
    .map((job) => job.id);
export const isGoing = (db, id) => goingTables(db).includes(id);
/** The rows with this mark or an earlier one are gone, also while their values are still being cleared. */
export const goneUpTo = (db, id) => allJobs(jobsIn(db)).find((job) => !job.whole && job.id === id)?.up_to ?? 0;
export const isEmptying = (db) => isMore(jobsIn(db));
/** Whether this is the last whole table that is waiting. */
export const isLastWhole = (db) => jobsIn(db).tables.filter((job) => job.whole).length <= 1;

/**
 * Whether an error says that something is wrong with a table, and not with the vault as a whole or for now. A connection
 * where something may not be touched says so with a refusal of its own.
 */
export const isDamage = (err) => !/^(?:not_found$|SQLITE_(?!ERROR|CORRUPT|CONSTRAINT))/.test(String(err?.code));

/** A data table, or null when it is damaged. One that is must not keep the others from being emptied. */
export function readable(db, id) {
  try {
    const data = dataTable(db, id);
    // The table itself can be missing, or a column of it.
    if (data)
      db.prepare(`SELECT ${['row_id', 'hidden_by', ...data.columns.map((c) => c.col)].join(', ')} FROM ${data.table}`);
    return data;
  } catch (err) {
    if (isDamage(err)) return null;
    throw err;
  }
}

/** Data tables that are not in the Bin themselves. One that this app can't read has nothing to offer here. */
export function* liveTables(db) {
  const ids = db.prepare(
    `SELECT dataset_id FROM datasets JOIN nodes ON id = dataset_id
     WHERE deleted_at IS NULL AND next_row_id IS NOT NULL ORDER BY title, id`,
  );
  for (const id of ids.pluck().all()) {
    const data = readable(db, id);
    if (data) yield data;
  }
}

/** The notes of the rows of a table that show, for when the table goes to the Bin, or comes back. */
export function notesOfTable(db, { id, kind }, isInBin) {
  const data = kind === 'dataset' ? readable(db, id) : null;
  if (!data) return [];
  return db
    .prepare(
      `SELECT n.* FROM ${data.table} JOIN nodes n ON n.id = note_id
       WHERE hidden_by IS NULL AND n.deleted_at IS ${isInBin ? 'NOT ' : ''}NULL ORDER BY row_id`,
    )
    .all();
}

/** Which of these notes are data tables that take too long to remove now. The small ones go at once, until that is enough. */
export function largeOf(db, ids) {
  const read = db.prepare(
    `SELECT row_count AS rows, size_bytes AS bytes, 1 AS tables, next_row_id IS NULL AS is_old,
       (SELECT COALESCE(SUM(octet_length(changes_json)), 0) FROM data_changes c
         WHERE c.dataset_id = d.dataset_id) AS history
     FROM datasets d WHERE dataset_id = ?`,
  );
  const kinds = Object.keys(SMALL);
  const all = Object.fromEntries(kinds.map((kind) => [kind, 0]));
  return ids.filter((id) => {
    const size = read.get(id);
    // One that this app can't read is only removed as it is.
    if (!size || size.is_old || !readable(db, id)) return false;
    if (kinds.some((kind) => all[kind] + size[kind] > SMALL[kind])) return true;
    for (const kind of kinds) all[kind] += size[kind];
    return false;
  });
}

/**
 * Whether the user could not have seen this in the Bin: something was removed after they opened it, or the whole table was
 * put back since. An undo can hide a row with an older mark, so the marks alone don't tell. Those tables stay as they are
 * until the next time.
 */
export function changedSince(db, id, asAt) {
  const wasBack = db.prepare(
    `SELECT 1 FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND rev_id > ? AND instr(diff_json, '"/deleted_at"')`,
  );
  if (wasBack.get(id, asAt)) return true;
  const since = db
    .prepare("SELECT diff_json FROM revisions WHERE table_name = 'datasets' AND record_id = ? AND rev_id > ?")
    .pluck()
    .all(id, asAt);
  return since.map((diff) => JSON.parse(diff).counts ?? {}).some((c) => c.rows_removed > 0 || c.columns_removed > 0);
}

/** Without the rules, such as those of a filter, that are about one of these columns. Kept JSON can be text in JSON. */
function withoutRules(value, cols) {
  if (typeof value === 'string' && /^[[{]/.test(value)) {
    try {
      return JSON.stringify(withoutRules(JSON.parse(value), cols));
    } catch {
      return value;
    }
  }
  if (Array.isArray(value))
    return value.filter((one) => !(isPlainObject(one) && cols.has(one.field))).map((one) => withoutRules(one, cols));
  // What another rule looks for is the user's own words, also when they look like JSON.
  if (!isPlainObject(value) || Object.hasOwn(value, 'field')) return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, withoutRules(one, cols)]));
}

/** What the user filtered a column by can be a value of it, so it goes with the column, from the change log too. */
function dropRules(db, id, cols) {
  const gone = new Set(cols);
  const of = '(SELECT id FROM view_overrides WHERE target_container_id = ?)';
  const clean = (read, save) => {
    for (const { key, text } of db.prepare(read).all(id)) {
      const next = withoutRules(text, gone);
      if (next !== JSON.stringify(JSON.parse(text))) db.prepare(save).run(next, key);
    }
  };
  clean(
    'SELECT id AS key, deltas_json AS text FROM view_overrides WHERE target_container_id = ?',
    'UPDATE view_overrides SET deltas_json = ?, rev = rev + 1 WHERE id = ?',
  );
  clean(
    `SELECT rev_id AS key, diff_json AS text FROM revisions WHERE table_name = 'view_overrides' AND record_id IN ${of}`,
    'UPDATE revisions SET diff_json = ? WHERE rev_id = ?',
  );
}

const BLANK = Object.freeze({ header: '', settings: {}, choices: [], hidden_by: 0 });

/** Marks the rows and columns that were in the Bin at `asAt`, and these whole tables. Returns how many rows and columns go. */
export function markGoing(db, { asAt: said, whole = [] }, log) {
  const jobs = jobsIn(db);
  // What is removed after this is not part of it, whatever number the caller gives.
  const asAt = Math.min(said, db.prepare('SELECT COALESCE(MAX(rev_id), 0) FROM revisions').pluck().get());
  const out = { rows: 0, columns: 0, tables_kept: 0 };
  // Those that could not be read get another try.
  jobs.tables.push(...jobs.aside.splice(0));
  for (const id of whole) {
    jobs.tables = jobs.tables.filter((job) => job.id !== id);
    jobs.tables.push({ id, whole: true, up_to: asAt, by: log.actorId, step: 0 });
  }
  for (const { id, table, columns, reg } of liveTables(db)) {
    const rows = db
      .prepare(`SELECT COUNT(*) FROM ${table} WHERE hidden_by > ? AND hidden_by <= ?`)
      .pluck()
      .get(goneUpTo(db, id), asAt);
    const goes = columns.filter((c) => !isShown(c) && !isEmptied(c) && c.hidden_by <= asAt);
    if (rows + goes.length === 0) continue;
    if (changedSince(db, id, asAt)) {
      out.tables_kept += 1;
      continue;
    }
    // The number of a column stays taken. Its name and its choices are gone from here on.
    for (const column of goes) Object.assign(column, structuredClone(BLANK));
    db.prepare('UPDATE datasets SET columns_json = ?, schema_rev = schema_rev + 1 WHERE dataset_id = ?').run(
      JSON.stringify(columns),
      id,
    );
    if (goes.length > 0) dropRules(db, id, goes.map((c) => c.col)); // prettier-ignore
    const was = jobs.tables.find((job) => job.id === id);
    const cols = [...new Set([...(was?.columns ?? []), ...goes.map((c) => c.col)])];
    jobs.tables = jobs.tables.filter((job) => job !== was);
    jobs.tables.push({ id, up_to: Math.max(was?.up_to ?? 0, asAt), columns: cols, row: 0, at: null, step: 0 });
    const diff = { purged: true, rows, columns: goes.length };
    logRevision(db, { ...log, recordRev: reg.schema_rev + 1, tableName: 'datasets', recordId: id, op: 'purge', diff });
    out.rows += rows;
    out.columns += goes.length;
  }
  jobs.copies = dropUnusedCopies(db);
  jobs.pastes = log.recordedAt;
  keepJobs(db, jobs);
  return out;
}
