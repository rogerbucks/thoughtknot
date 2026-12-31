// What an entry changed in a data table, read for Undo (#3542), and how Undo names what differs.
import { itemsBack } from './core-data-log.mjs';
import { joinRanges } from './core-data-store.mjs';

const CELLS_AT_ONCE = 100_000;

/** One value for each thing that an entry changed more than once: what it was before the first, and after the last. */
function foldIn(map, key, before, after) {
  const known = map.get(key);
  if (known) known[0] = before;
  else map.set(key, [before, after]);
}

/** What one entry changed other than cells. */
export function readEntry(db, id, revId) {
  const marks = new Map();
  const columns = new Map();
  const notes = new Map();
  const added = [];
  let gone = 0;
  for (const item of itemsBack(db, id, revId)) {
    if (item.t === 'add') added.push(...item.rows);
    if (item.t === 'note') foldIn(notes, item.row, item.before, item.after);
    if (item.t === 'gone') gone += item.cells;
    if (item.t === 'marks') {
      for (const [from, to, before, after] of item.rows) {
        for (let row = from; row <= to; row += 1) foldIn(marks, row, before, after);
      }
    }
    if (item.t === 'col') {
      if (!columns.has(item.col)) columns.set(item.col, { made: false, set: new Map() });
      const column = columns.get(item.col);
      column.made ||= Boolean(item.made);
      for (const [path, before, after] of [...item.set].reverse()) foldIn(column.set, path, before, after);
    }
  }
  const isGone = ({ made, set }) => {
    const [before, after] = set.get('hidden_by') ?? [null, null];
    return after === null && (made || before !== null);
  };
  const goes = [...marks].filter(([, [before, after]]) => after === null && before !== null);
  return {
    ...{ marks, columns, notes },
    /** How many of its cells were removed for good since. */
    gone,
    added: joinRanges(added),
    // What goes when this is taken back: the rows and columns that it added or put back.
    goneRows: joinRanges([...added, ...goes.map(([row]) => [row, row])]),
    goneColumns: new Set([...columns].filter(([, one]) => isGone(one)).map(([col]) => col)),
  };
}

/** The cells that an entry changed. Only a call that changed one twice needs them all at once. */
export function* cellsOf(db, id, revId, twice) {
  const all = new Map();
  for (const item of itemsBack(db, id, revId)) {
    if (item.t !== 'cells') continue;
    if (!twice) yield item;
    else {
      if (!all.has(item.col)) all.set(item.col, new Map());
      for (let i = item.rows.length - 1; i >= 0; i -= 1) {
        foldIn(all.get(item.col), item.rows[i], item.before[i], item.after[i]);
      }
    }
  }
  for (const [col, cells] of all) {
    const values = [...cells.values()];
    yield { col, rows: [...cells.keys()], before: values.map((v) => v[0]), after: values.map((v) => v[1]) };
  }
}

/** The same cells by row, some at a time, as maps of a row number to its cells. */
export function* rowsOf(items) {
  let rows = new Map();
  let size = 0;
  for (const { col, rows: numbers, before, after } of items) {
    for (let i = 0; i < numbers.length; i += 1) {
      if (!rows.has(numbers[i])) rows.set(numbers[i], []);
      rows.get(numbers[i]).push([col, before[i], after[i]]);
    }
    size += numbers.length;
    if (size < CELLS_AT_ONCE) continue;
    yield rows;
    rows = new Map();
    size = 0;
  }
  yield rows;
}

export const PARTS = {
  name: 'name',
  kind: 'kind',
  currency: 'currency',
  table: 'table',
  names: 'names the rows',
  several: 'allows several',
  place: 'position',
  choice: 'choice',
};

/** A setting in words. The number that puts a column in its place says nothing to the user. */
export function settingWords(names, path, value, isNow) {
  if (path === 'names' || path === 'several') return value ? 'Yes' : 'No';
  if (path === 'table') return value ? (names.table(value)?.title ?? 'A table that was removed for good') : 'None';
  if (path === 'place') return isNow ? 'Moved since' : 'Where it was';
  if (path.startsWith('choice/')) return value ? value.name : 'No choice';
  return value ?? 'None';
}
