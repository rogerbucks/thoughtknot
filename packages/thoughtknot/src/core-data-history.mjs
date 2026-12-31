// What a step of the history did to the cells, rows and columns of data tables (#3542), read when the user opens it. The
// log itself only says how many, so that a page of it never loads the values. Only the user can see it.
import { RowNames, linksIn } from './core-data-links.mjs';
import { shownColumns } from './core-data-log.mjs';
import { goneUpTo, isGoing, readable } from './core-data-empty.mjs';
import { isEmptied, isShown } from './core-data-store.mjs';
import { noteLinksOfEntry, tablesOfEntry } from './core-data-note-links.mjs';
import { isDataEntry } from './core-data-work.mjs';
import { cellOf, isRef, partsOf, refsIn } from '../web/row-links.js';
import { rowsOfEntry } from './core-repo-steps.mjs';

/** What the user sees of a change. The rest of a long one is only counted. */
const MOST = 30;
const MOST_TABLES = 10;
const LETTERS = 300;
const FEW_LINKS = 5;
const cut = (value) => (typeof value === 'string' && value.length > LETTERS ? `${value.slice(0, LETTERS)}…` : value);
/** Of several links in a cell the first are named, and the words beside them are cut. A link cut in two would leave its code. */
const short = (value) => {
  const refs = refsIn(value);
  if (refs.length > FEW_LINKS) return [...refs.slice(0, FEW_LINKS), '…'].join('\n');
  if (refs.length === 0) return cut(value);
  const words = partsOf(value).filter((one) => !isRef(one)).join('\n'); // prettier-ignore
  return cellOf([...refs, ...(words ? [cut(words)] : [])]);
};

/** What an entry changed, the first first. It stops being read once there is enough to show. */
function* items(db, id, revId) {
  const parts = db.prepare(
    `SELECT part, changes_json FROM data_changes
     WHERE dataset_id = ? AND rev_id = ? AND part > ? AND kind = 'change' ORDER BY part LIMIT 1`,
  );
  for (let one = parts.get(id, revId, -1); one; one = parts.get(id, revId, one.part))
    yield* JSON.parse(one.changes_json);
}

const SAID = new Set(['name', 'kind', 'currency', 'names', 'table', 'several']);

/** One setting that changed, as what it was called before and after. */
function settingOf(column, [path, was, now], titleOf) {
  if (path === 'table') return { column, what: 'table', was: titleOf(was), now: titleOf(now) };
  if (path.startsWith('choice/')) {
    const [before, after] = [was, now].map((one) => one?.name ?? null);
    // One that only has another place in the list says nothing here, as with the place of a column.
    return before === after ? null : { column, what: 'choice', was: before, now: after };
  }
  return SAID.has(path) ? { column, what: path, was: was ?? null, now: now ?? null } : null;
}

function tableOf(db, { record_id: id, rev_id: revId, tx_id: entry, diff_json: diff }) {
  const title = db.prepare('SELECT title FROM nodes WHERE id = ?').pluck().get(id) ?? '';
  const counts = JSON.parse(diff).counts ?? {};
  const data = readable(db, id);
  if (!data) return { table: id, title, counts, notes: [], columns: [], cells: [], settings: [] };
  /** A choice that is gone, or that the column doesn't have now, in words. */
  const links = new RowNames(db);
  const titleOf = (table) => (table ? (links.table(table)?.title ?? '') : null);
  const say = (column, value) => short(links.read(column, value));
  const live = new Map(data.columns.filter((c) => !isEmptied(c)).map((c) => [c.col, c]));
  const first = shownColumns(data.columns).find((c) => c.names);
  const named = live.get(first?.id);
  const cells = [];
  const settings = [];
  // A row that was removed for good says nothing any more, also while its values are still being cleared.
  const upTo = goneUpTo(db, id);
  const rowOf = db.prepare(`SELECT ${first?.id ?? 'NULL'} AS name, hidden_by FROM ${data.table} WHERE row_id = ?`);
  const names = new Map();
  const isThere = (row) => {
    if (!names.has(row)) {
      const found = rowOf.get(row);
      names.set(
        row,
        found && (found.hidden_by === null || found.hidden_by > upTo)
          ? { name: named ? say(named, found.name) : null }
          : null,
      );
    }
    return names.get(row) !== null;
  };
  for (const item of items(db, id, revId)) {
    // The settings can come after thousands of cells, as when a column gets another kind.
    if (settings.length >= MOST || (cells.length >= MOST && !counts.settings)) break;
    // What was removed for good is gone from here too.
    if (!live.has(item.col)) continue;
    const column = live.get(item.col);
    if (item.t === 'cells') {
      for (let i = 0; i < item.rows.length && cells.length < MOST; i += 1)
        if (isThere(item.rows[i]))
          cells.push({
            ...{ row: item.rows[i], column: item.col },
            ...{ was: say(column, item.before[i]), now: say(column, item.after[i]) },
          });
    } else if (item.t === 'col' && !item.made)
      settings.push(...item.set.map((one) => settingOf(item.col, one, titleOf)).filter(Boolean));
  }
  const used = new Set([...cells, ...settings].map(({ column }) => column));
  // A column in the Bin is still named, because the change was about it.
  const columns = shownColumns([...live.values()].map((c) => (isShown(c) ? c : { ...c, hidden_by: null })));
  const notes = noteLinksOfEntry(db, entry, id).map((one) => ({ ...one, was: short(one.was), now: short(one.now) }));
  return {
    ...{ table: id, title, counts, notes },
    first: first?.id ?? null,
    ...linksIn(links, [...[...cells, ...notes].flatMap(({ was, now }) => [was, now]), ...[...names.values()].map((one) => one?.name)]), // prettier-ignore
    columns: columns.filter((c) => used.has(c.id) || c.id === first?.id),
    cells: cells.map((cell) => ({ ...cell, ...names.get(cell.row) })).sort((a, b) => a.row - b.row),
    settings: settings.slice(0, MOST),
  };
}

/** What one step changed in each data table. */
export function dataOfStep(studioDb, step) {
  const { db } = studioDb;
  const read = db.transaction(() => {
    // A table that is being removed for good says nothing any more, also while it is being cleared.
    const isLeft = (row) => isDataEntry(row) && !isGoing(db, row.record_id);
    const entry = String(step ?? '');
    const rows = rowsOfEntry(db, entry).filter(isLeft);
    for (const id of tablesOfEntry(db, entry))
      if (!rows.some((row) => row.record_id === id) && !isGoing(db, id))
        rows.push({ record_id: id, rev_id: 0, tx_id: entry, diff_json: '{}' });
    return {
      tables: rows.slice(0, MOST_TABLES).map((row) => tableOf(db, row)),
      more: Math.max(0, rows.length - MOST_TABLES),
    };
  });
  return read.deferred();
}
