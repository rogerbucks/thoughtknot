// The requests that change the rows of a data table (#3542): add, remove, put back and change. Two who change the same cell
// never lose either value: one stands, and the other is kept in the history.
import { needNames } from './core-data-links.mjs';
import { LIMITS, asRanges, isInRanges, sizeOf } from './core-data-store.mjs';
import { entriesBack, isByUser, itemsBack, lastEntry } from './core-data-log.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { cellOf, hasRef, isAllRefs, refsIn } from '../web/row-links.js';

/** `at` says which value it is, such as `Row 3, value 2`. */
export function checkValue(value, at, most = LIMITS.cell) {
  if (value === null) return value;
  if (typeof value !== 'string')
    throw new Refusal('schema', `${at}: a value is text or null, and a number is its digits.`);
  if (value.length > most) {
    throw new Refusal('schema', `${at}: a value can have ${LIMITS.cell} characters, and this one has ${value.length}.`);
  }
  if (value.includes('\0') || !value.isWellFormed())
    throw new Refusal('schema', `${at}: this has a sign that is not text.`);
  return value;
}

/** Rows as lists of values, as long as there are columns at most. */
export function checkRows(rows, width, part = '') {
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Refusal('schema', 'Each row is a list of values.');
  const long = rows.find((row) => row.length > width);
  if (long) throw new Refusal('schema', `A row has ${long.length} values, and ${width} columns were named.`);
  rows.forEach((row, i) => row.forEach((value, x) => checkValue(value, `Row ${i + 1}${part}, value ${x + 1}`)));
  return rows;
}

export function addRows(run, work, { columns, rows, unique }) {
  const cols = run.columnsOf(work, columns);
  const list = checkRows(rows, cols.length).map((row) => row.map((value, i) => work.stored(cols[i], value)));
  if (unique === undefined || unique === null) {
    const range = work.addRows(cols, list);
    return {
      rows: range ? [range] : [],
      already: [],
      ...noRow(
        cols,
        list.flatMap((row) => [...row.entries()]),
      ),
    };
  }
  const only = run.columnOf(work, unique);
  const at = cols.indexOf(only);
  if (at < 0) throw new Refusal('schema', 'The column that must be unique has to be one of the columns.');
  const already = [];
  const inCall = new Set();
  const fresh = list.filter((row, i) => {
    const key = work.keyOf(only, row[at] ?? null);
    if (key === null) return true;
    const holder = work.holderOf(only, row[at]);
    // One that is twice in the same request has no row number yet.
    const isNew = holder === null && !inCall.has(key);
    if (!isNew) already.push([i, holder]);
    inCall.add(key);
    return isNew;
  });
  const range = work.addRows(cols, fresh);
  return { rows: range ? [range] : [], already };
}

/** How many words in columns of links are no name of a row, for the caller to say. */
const noRow = (cols, cells) => {
  const count = cells.filter(([i, value]) => cols[i].kind === 'link' && !isAllRefs(value)).length;
  return count > 0 ? { no_row: count } : {};
};

/** The rows that the user changed after the caller read the table. */
function changedByUser(work, asAt) {
  const rows = new Set();
  for (const entry of entriesBack(work.db, work.id, { after: asAt })) {
    if (!isByUser(entry.actor_kind, entry.actor_id)) continue;
    for (const item of itemsBack(work.db, work.id, entry.rev_id)) {
      if (item.t === 'cells') item.rows.forEach((row) => rows.add(row));
      // A row that the user added since is one that the caller never saw.
      if (['marks', 'add'].includes(item.t))
        for (const [from, to] of item.rows) for (let r = from; r <= to; r += 1) rows.add(r);
    }
  }
  return rows;
}

/** Ranges without some of their rows. Both are in order. */
export function without(ranges, rows) {
  let next = 0;
  return ranges.flatMap(([from, to]) => {
    const out = [];
    let at = from;
    for (; next < rows.length && rows[next] <= to; next += 1) {
      const cut = rows[next];
      if (cut < at) continue;
      if (cut > at) out.push([at, cut - 1]);
      at = cut + 1;
    }
    return at <= to ? [...out, [at, to]] : out;
  });
}

export const needAsAt = (work, asAt) => {
  if (work.isUser) return;
  if (Number.isSafeInteger(asAt) && asAt >= 0 && asAt <= lastEntry(work.db, work.id, work.revId)) return;
  throw new Refusal('schema', 'as_at is required: the version of the table that you read.');
};

export function removeRows(run, work, { rows, as_at: asAt }) {
  needAsAt(work, asAt);
  const ranges = asRanges(rows);
  const theirs = work.isUser ? new Set() : changedByUser(work, asAt);
  const kept = [...theirs].filter((row) => isInRanges(ranges, row) && work.row(row)?.hidden_by === null);
  kept.sort((a, b) => a - b);
  const removed = work.mark(without(ranges, kept), null, work.revId, 'rows_removed');
  return { removed, kept };
}

export function putBackRows(run, work, { rows, removed_by: by }) {
  if (!work.isUser) throw new Refusal('forbidden', 'Only the user puts removed things back.');
  if (by === undefined) return { put_back: work.mark(asRanges(rows), 'any', null, 'rows_back') };
  if (!Number.isSafeInteger(by) || by < 1) throw new Refusal('schema', 'removed_by is the entry that removed them.');
  const ranges = rows === undefined ? [[1, Number.MAX_SAFE_INTEGER]] : asRanges(rows);
  return { put_back: work.mark(ranges, by, null, 'rows_back') };
}

export function readChanges(rows, width = null) {
  const isList = (list) => Array.isArray(list) && (width === null || list.length === width);
  const isRight = (one) => isPlainObject(one) && Number.isSafeInteger(one.row) && isList(one.set) && isList(one.was);
  if (!Array.isArray(rows) || !rows.every(isRight)) {
    throw new Refusal('schema', 'Each row needs its number, and in set and was one value for each column.');
  }
  for (const { row, set, was } of rows) {
    // One that is there can be longer than what may be put in.
    set.forEach((value, x) => checkValue(value, `Row ${row}, value ${x + 1}`));
    was.forEach((value, x) => checkValue(value, `Row ${row}, value ${x + 1}`, Infinity));
  }
  const names = new Set(rows.map((one) => one.row));
  if (names.size < rows.length) throw new Refusal('schema', 'Each row can be in a request once.');
  return rows;
}

/**
 * Settles a cell that says something else now than what the caller started from. The value of the user stands, whichever
 * came first, and between two assistants the first one does. The user on two devices is asked.
 */
function settle(work, { row, column, now, was, set }, canHave) {
  const { col } = column;
  const isOwn = work.edits.some((one) => one.rows.has(row) && one.cols.has(col));
  const writer = work.isUser && !isOwn ? work.writerOf(`${row}/${col}`, row) : null;
  const wins = work.isUser && writer !== null && !writer.isUser && canHave;
  work.clash({ row, col, stands: wins ? set : now, other: wins ? now : set, base: was });
  const result = wins ? 'yours' : work.isUser ? 'ask' : 'theirs';
  return { row, column: col, result, by: whose(work, writer), now: work.names.read(column, wins ? set : now) };
}

/** Where a cell can have several links and two changed them, both are done: what each added is there, and what each took is not. */
function together({ kind, settings }, { now, was, set }) {
  if (kind !== 'link' || !settings.several || ![now, was, set].every(isAllRefs)) return undefined;
  const [is, had, wants] = [now, was, set].map(refsIn);
  const kept = is.filter((ref) => wants.includes(ref) || !had.includes(ref));
  const both = cellOf([...kept, ...wants.filter((ref) => !had.includes(ref))]);
  return both === null || both.length <= LIMITS.cell ? both : undefined;
}

/** Who had changed it, for the question on the screen. */
export function whose({ ctx, isUser }, writer) {
  if (!isUser) return undefined;
  if (writer && !writer.isUser) return 'assistant';
  return !writer || writer.id === ctx.actorId ? 'here' : 'elsewhere';
}

const sizeOfAll = ({ set, was }) => [...set, ...was].reduce((sum, value) => sum + sizeOf(value), 0);

/** Whether a value is left alone. The words in a cell of links can name a row that was made in the same call. */
const isKept = ({ kind }, value, was) => value === was && (kind !== 'link' || isAllRefs(value));

export function changeRows(run, work, { columns, rows, unique }) {
  const cols = run.columnsOf(work, columns);
  const changes = readChanges(rows, cols.length);
  run.changing(
    changes.length * cols.length,
    changes.reduce((sum, one) => sum + sizeOfAll(one), 0),
  );
  const only = unique === undefined || unique === null ? null : run.columnOf(work, unique);
  const named = new Map(cols.map((column) => [column, []]));
  const answer = { changed: 0, clashes: [], merged: [], removed: [], missing: [], already: [] };
  // All of them before the first is saved, so that a table that links to itself is read once.
  const stored = changes.map(({ row, set, was }) =>
    set.map((value, i) => (isKept(cols[i], value, was[i]) ? value : work.stored(cols[i], value, row, was[i]))),
  );
  for (const [at, { row, set: typed, was }] of changes.entries()) {
    const there = work.row(row);
    if (!there) {
      answer.missing.push(row);
      continue;
    }
    const isGone = there.hidden_by !== null;
    if (isGone) answer.removed.push(row);
    const cells = [];
    cols.forEach((column, i) => {
      const { col } = column;
      const now = there[col];
      const set = stored[at][i];
      if ((typed[i] === was[i] && (set === was[i] || now !== was[i])) || set === was[i] || (set === now && !isGone))
        return;
      if (isGone) {
        work.clash({ row, col, stands: now, other: set, base: was[i] });
        return;
      }
      const holder = column === only ? work.holderOf(only, set, row) : null;
      if (holder !== null) answer.already.push([row, holder]);
      if (!work.names.isSame(column, now, was[i])) {
        const both = column === only ? undefined : together(column, { now, was: was[i], set });
        if (both !== undefined) {
          if (both !== now) cells.push([col, now, both]);
          answer.merged.push(row);
          return;
        }
        const clash = settle(work, { row, column, now, was: was[i], set }, holder === null);
        answer.clashes.push(clash);
        if (clash.result === 'yours') cells.push([col, now, set]);
      } else if (holder === null) cells.push([col, now, set]);
    });
    for (const [col, , set] of cells) if (hasRef(set)) named.get(work.column(col)).push({ row });
    work.setCells(row, cells);
    answer.changed += cells.length;
  }
  // Two rows can come to point to each other in one call.
  for (const [column, rows] of named) needNames(work, column, rows);
  work.edited(new Set(changes.map((one) => one.row)), new Set(cols.map((c) => c.col)));
  const typed = changes.flatMap(({ set, was }, at) => [...stored[at].entries()].filter(([i]) => set[i] !== was[i]));
  return { ...answer, ...noRow(cols, typed) };
}

/** The columns that a request names. Each says which version of its kind the caller read. */
export function columnsNamed(work, refs, columnOf) {
  if (!Array.isArray(refs) || refs.length === 0 || refs.length > LIMITS.columns) {
    throw new Refusal('schema', 'columns must be a list of columns.');
  }
  const cols = refs.map((ref) => columnOf(ref));
  if (new Set(cols).size < cols.length) throw new Refusal('schema', 'Each column can be named once.');
  return cols;
}
