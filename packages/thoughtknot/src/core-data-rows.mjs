// The requests that change the rows of a data table (#3542): add, remove, put back and change. Two who change the same cell
// never lose either value: one stands, and the other is kept in the history.
import { LIMITS, asRanges, isInRanges } from './core-data-store.mjs';
import { entriesAfter, isByUser, itemsBack, lastWriters } from './core-data-log.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { readValue } from '../web/field-values.js';

export function checkValue(value) {
  if (value === null) return value;
  if (typeof value !== 'string') throw new Refusal('schema', 'A value is text or null. Send a number as its digits.');
  if (value.length > LIMITS.cell) {
    throw new Refusal('schema', `A value can have ${LIMITS.cell} characters. This one has ${value.length}.`);
  }
  if (value.includes('\0') || !value.isWellFormed())
    throw new Refusal('schema', 'A value has a sign that is not text.');
  return value;
}

/** Rows as lists of values, as long as there are columns at most. */
export function checkRows(rows, width) {
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Refusal('schema', 'Each row is a list of values.');
  const long = rows.find((row) => row.length > width);
  if (long) throw new Refusal('schema', `A row has ${long.length} values, and ${width} columns were named.`);
  for (const row of rows) row.forEach(checkValue);
  return rows;
}

/** What two values are compared by. 1.50 and 1.5 are the same amount. */
const keyOf = (column, value) => {
  if (value === null) return null;
  const read = readValue({ kind: column.kind, settings: column.settings, choices: column.choices }, value);
  return read.empty ? null : `${read.fits ? 'v' : 't'}${read.value}`;
};

/** The rows that show, by the value that no two may share. */
function takenBy(work, column) {
  const taken = new Map();
  const rows = work.db.prepare(`SELECT row_id, ${column.col} AS value FROM ${work.table} WHERE hidden_by IS NULL`);
  for (const { row_id: row, value } of rows.iterate()) {
    const key = keyOf(column, value);
    if (key !== null && !taken.has(key)) taken.set(key, row);
  }
  return taken;
}

export function addRows(run, work, { columns, rows, unique }) {
  const cols = run.columnsOf(work, columns);
  const list = checkRows(rows, cols.length);
  if (unique === undefined || unique === null) {
    const range = work.addRows(cols, list);
    return { rows: range ? [range] : [], already: [] };
  }
  const at = cols.indexOf(run.columnOf(work, unique));
  if (at < 0) throw new Refusal('schema', 'The column that must be unique has to be one of the columns.');
  const taken = takenBy(work, cols[at]);
  const already = [];
  const fresh = list.filter((row, i) => {
    const key = keyOf(cols[at], row[at] ?? null);
    if (key === null) return true;
    // One that is twice in the same request has no row number yet.
    const isNew = !taken.has(key);
    if (isNew) taken.set(key, null);
    else already.push([i, taken.get(key)]);
    return isNew;
  });
  const range = work.addRows(cols, fresh);
  return { rows: range ? [range] : [], already };
}

/** The rows that the user changed after the caller read the table. */
function changedByUser(work, asAt) {
  const rows = new Set();
  for (const entry of entriesAfter(work.db, work.id, asAt)) {
    if (!isByUser(entry.actor_kind, entry.actor_id)) continue;
    for (const item of itemsBack(work.db, work.id, entry.rev_id)) {
      if (item.t === 'cells') item.rows.forEach((row) => rows.add(row));
      if (item.t === 'marks') for (const [from, to] of item.rows) for (let r = from; r <= to; r += 1) rows.add(r);
    }
  }
  return rows;
}

/** Ranges without some of their rows. */
function without(ranges, rows) {
  const cuts = [...rows].sort((a, b) => a - b);
  return ranges.flatMap(([from, to]) => {
    const out = [];
    let at = from;
    for (const cut of cuts) {
      if (cut < at || cut > to) continue;
      if (cut > at) out.push([at, cut - 1]);
      at = cut + 1;
    }
    return at <= to ? [...out, [at, to]] : out;
  });
}

export const needAsAt = (work, asAt) => {
  if (work.isUser || (Number.isSafeInteger(asAt) && asAt >= 0)) return;
  throw new Refusal('schema', 'as_at is required: the version of the table that you read.');
};

export function removeRows(run, work, { rows, as_at: asAt }) {
  needAsAt(work, asAt);
  const ranges = asRanges(rows);
  const theirs = work.isUser ? new Set() : changedByUser(work, asAt);
  const kept = [...theirs].filter((row) => isInRanges(ranges, row) && work.row(row)?.hidden_by === null);
  const removed = work.mark(without(ranges, kept), null, work.revId, 'rows_removed');
  return { removed, kept: kept.sort((a, b) => a - b) };
}

export function putBackRows(run, work, { rows, removed_by: by }) {
  if (!work.isUser) throw new Refusal('forbidden', 'Only the user puts removed things back.');
  if (by === undefined) return { put_back: work.mark(asRanges(rows), 'any', null, 'rows_back') };
  if (!Number.isSafeInteger(by) || by < 1) throw new Refusal('schema', 'removed_by is the entry that removed them.');
  const ranges = rows === undefined ? [[1, Number.MAX_SAFE_INTEGER]] : asRanges(rows);
  return { put_back: work.mark(ranges, by, null, 'rows_back') };
}

function readChanges(rows, width) {
  const isList = (list) => Array.isArray(list) && list.length === width;
  const isRight = (one) => isPlainObject(one) && Number.isSafeInteger(one.row) && isList(one.set) && isList(one.was);
  if (!Array.isArray(rows) || !rows.every(isRight)) {
    throw new Refusal('schema', 'Each row needs its number, and in set and was one value for each column.');
  }
  for (const { set, was } of rows) [...set, ...was].forEach(checkValue);
  return rows;
}

/**
 * Settles the cells that say something else now than what the caller started from. The value of the user stands, whichever
 * came first, and between two assistants the first one does. The user on two devices is asked.
 */
function settle(work, clashes) {
  const writers = work.isUser
    ? lastWriters(
        work.db,
        work.id,
        clashes.map(({ row, col }) => `${row}/${col}`),
      )
    : new Map();
  return clashes.map(({ row, col, now, was, set }) => {
    const writer = writers.get(`${row}/${col}`);
    const wins = work.isUser && writer !== undefined && !writer.isUser;
    if (wins) work.setCell(col, row, now, set);
    work.clash({ row, col, stands: wins ? set : now, other: wins ? now : set, base: was });
    return { row, column: col, result: wins ? 'yours' : work.isUser ? 'ask' : 'theirs', now: wins ? set : now };
  });
}

export function changeRows(run, work, { columns, rows, unique }) {
  const cols = run.columnsOf(work, columns);
  const changes = readChanges(rows, cols.length);
  const only = unique === undefined || unique === null ? null : run.columnOf(work, unique);
  const taken = only && takenBy(work, only);
  const answer = { changed: 0, clashes: [], removed: [], missing: [], already: [] };
  const clashes = [];
  for (const { row, set, was } of changes) {
    const there = work.row(row);
    if (!there) {
      answer.missing.push(row);
      continue;
    }
    if (there.hidden_by !== null) answer.removed.push(row);
    cols.forEach(({ col }, i) => {
      const now = there[col];
      if (set[i] === was[i] || (set[i] === now && there.hidden_by === null)) return;
      if (there.hidden_by !== null) {
        work.clash({ row, col, stands: now, other: set[i], base: was[i] });
        return;
      }
      if (now !== was[i]) {
        clashes.push({ row, col, now, was: was[i], set: set[i] });
        return;
      }
      if (cols[i] === only) {
        const key = keyOf(only, set[i]);
        if (key !== null && taken.has(key) && taken.get(key) !== row) {
          answer.already.push([row, taken.get(key)]);
          return;
        }
        taken.set(key, row);
      }
      work.setCell(col, row, now, set[i]);
      answer.changed += 1;
    });
  }
  answer.clashes = settle(work, clashes);
  answer.changed += answer.clashes.filter((one) => one.result === 'yours').length;
  return answer;
}

/** The columns that a request names. Each says which version of its kind the caller read. */
export function columnsNamed(work, refs, columnOf) {
  if (!Array.isArray(refs) || refs.length === 0 || refs.length > LIMITS.shown_columns) {
    throw new Refusal('schema', 'columns must be a list of columns.');
  }
  const cols = refs.map((ref) => columnOf(ref));
  if (new Set(cols).size < cols.length) throw new Refusal('schema', 'Each column can be named once.');
  return cols;
}
