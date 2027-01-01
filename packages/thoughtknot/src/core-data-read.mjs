// Reads a data table (#3542): the columns that show, filters, sorting, groups, totals and a page. A request names columns of
// this table and is never database code. Values are compared and added with the same code as fields on notes, so a filter or
// a total says the same in both, with exact decimals.
import { RowNames, linksIn, targetOf } from './core-data-links.mjs';
import { openCopy, rowsOfCopy } from './core-data-copies.mjs';
import { lastEntry, shownColumns } from './core-data-log.mjs';
import { dataTable } from './core-data-store.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { groupsOf } from '../web/note-groups.js';
import { currencyDigits, exactNumber, isNumberKind } from '../web/field-values.js';
import { inWords } from '../web/note-fields-data.js';
import { keyFor, opsFor, partsOf, testOf } from '../web/note-rules.js';
import { withPlainDigits } from '../web/note-typed.js';
import { compareKeys } from '../web/note-sort.js';
import { totalOf, totalsFor } from '../web/note-totals.js';
import { hasRef } from '../web/row-links.js';
import { cleanRegion, inRegion } from '../web/region.js';

const MOST_MS = 5000;
const MOST = Object.freeze({
  page: 1000,
  words: 200,
  filters: 20,
  sort: 5,
  totals: 128,
  groups: 1000,
  kept: 4,
  asked: 100_000,
});

const list = (raw, most, what) => {
  if (raw === undefined || raw === null) return [];
  if (Array.isArray(raw) && raw.length <= most && raw.every(isPlainObject)) return raw;
  throw new Refusal('schema', `${what} must be a list of ${most} at most.`);
};
const place = (raw, what) => {
  if (raw === undefined || raw === null) return null;
  const n = Number(raw);
  if (Number.isSafeInteger(n) && n >= 0) return n;
  throw new Refusal('schema', `${what} must be a whole number.`);
};

/** A column as the code for fields knows it. */
/** A link is sorted, filtered and searched by what it says. */
const asField = ({ id, name, kind, currency, choices }) => ({
  id,
  key: id,
  name,
  kind: kind === 'link' ? 'text' : kind,
  settings: { currency },
  choices,
});

const ASKED = new Set('columns filters match sort group totals after from limit region words kept'.split(' '));

const plainWords = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase();
/** The words that the user looks for in every column that shows, or null. */
function readWords(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string' && raw.length <= MOST.words) return plainWords(raw) || null;
  throw new Refusal('schema', `words must be a text of ${MOST.words} characters at most.`);
}

/** What was asked, checked against the columns of this table that show. */
function readQuery(raw, columns) {
  if (!isPlainObject(raw)) throw new Refusal('schema', 'The request must be a JSON object.');
  const unknown = Object.keys(raw).find((key) => !ASKED.has(key));
  if (unknown !== undefined) throw new Refusal('schema', `This can not be asked: ${unknown.slice(0, 100)}`);
  const show = Array.isArray(raw.columns) ? raw.columns : columns.map((c) => c.id);
  if (show.length > columns.length || new Set(show).size < show.length) {
    throw new Refusal('schema', 'Name each column once.');
  }
  const fields = new Map(columns.map((c) => [c.id, asField(c)]));
  const fieldOf = (id) => {
    if (typeof id === 'string' && fields.has(id)) return fields.get(id);
    throw new Refusal('not_found', `Column not found: ${typeof id === 'string' ? id.slice(0, 100) : typeof id}`);
  };
  const partOf = (field, part = null) => {
    if (part === null || partsOf(field.kind).some(([one]) => one === part)) return part;
    throw new Refusal('schema', `"${field.name}" has no such part.`);
  };
  const by = (one) => {
    const field = fieldOf(one.column);
    return { field, part: partOf(field, one.part), isDown: one.down === true };
  };
  const filters = list(raw.filters, MOST.filters, 'filters').map((one) => {
    const { field, part } = by(one);
    if (opsFor(field, part).some(([op]) => op === one.op))
      return { field, part, op: one.op, value: one.value, to: one.to };
    const known = opsFor(field, part).map(([op]) => op);
    throw new Refusal('schema', `The filter on "${field.name}" must be one of ${known.join(', ')}.`);
  });
  const totals = list(raw.totals, MOST.totals, 'totals').map(({ column, total }) => {
    const field = fieldOf(column);
    if (typeof total === 'string' && Object.hasOwn(totalsFor(field), total)) return { field, total };
    throw new Refusal(
      'schema',
      `The total of "${field.name}" must be one of ${Object.keys(totalsFor(field)).join(', ')}.`,
    );
  });
  if (![undefined, 'all', 'any'].includes(raw.match)) throw new Refusal('schema', 'match must be all or any.');
  if (raw.group !== undefined && raw.group !== null && !isPlainObject(raw.group)) {
    throw new Refusal('schema', 'group must name a column.');
  }
  return {
    filters,
    totals,
    sort: list(raw.sort, MOST.sort, 'sort').map(by),
    group: raw.group ? by(raw.group) : null,
    isAny: raw.match === 'any',
    words: readWords(raw.words),
    show: show.map((id) => fieldOf(id).id),
    after: place(raw.after, 'after'),
    from: place(raw.from, 'from'),
    limit: Math.min(Math.max(1, place(raw.limit, 'limit') ?? 100), MOST.page),
  };
}

function clockOf() {
  const end = Date.now() + MOST_MS;
  let n = 0;
  return (isLong = false) => {
    n += 1;
    if ((!isLong && n % 2048 > 0) || Date.now() < end) return;
    throw new Refusal(
      'unavailable',
      'This takes too long to work out. Filter on fewer columns, or ask for fewer totals.',
    );
  };
}

/** The note of a row, unless that is in the Bin. */
const NOTE = '(SELECT id FROM nodes WHERE id = note_id AND deleted_at IS NULL) AS note';
const cells = (ids) => ['row_id AS row', ...ids].join(', ');

/** Every row that shows, with only the values that are needed to work something out. */
function rowsFor(data, ids, tick) {
  const { names } = data;
  const wanted = data.columns.filter((c) => ids.has(c.col));
  const rows = [];
  for (const values of data.all(wanted.map((c) => c.col))) {
    tick();
    for (const c of wanted) {
      const value = values[c.col];
      if (hasRef(value)) values[c.col] = names.words(c, value);
      else if (c.choices.length > 0) values[c.col] = names.read(c, value);
    }
    // As a note, which is what the code for fields works with.
    rows.push({ id: values.row, role: 'element', kind: 'row', properties_json: values });
  }
  return rows;
}

function filtered(rows, { filters, isAny }, tick) {
  if (filters.length === 0) return rows;
  const tests = filters.map((rule) => {
    const test = testOf(rule, []);
    if (test) return test;
    throw new Refusal('schema', `The filter on "${rule.field.name}" has no value that fits.`);
  });
  const passes = isAny ? (row) => tests.some((test) => test(row)) : (row) => tests.every((test) => test(row));
  return rows.filter((row) => (tick(), passes(row)));
}

/**
 * Whether a number, as it shows, can have the words at all. Writing 200,000 of them out takes seconds, and most are ruled
 * out by their digits. What shows has the digits of what is stored, and at most more zeros at the end.
 */
function canHave(field, words) {
  if (!isNumberKind(field.kind)) return () => true;
  const digits = withPlainDigits(words).replace(/\D/g, '').replace(/0+$/, '');
  const most = field.kind === 'money' ? currencyDigits(field.settings.currency) : 2;
  if (digits) {
    const isRounded = (value) => value.includes('.') && value.length - value.indexOf('.') - 1 > most;
    const plain = (value) => String(exactNumber(value.replace('%', '').trim()) ?? value).replace(/\D/g, '');
    return (value) => plain(value).includes(digits) || isRounded(value);
  }
  // Signs alone, such as a comma, stand in some of them.
  if (/^[\p{P}\s]+$/u.test(words)) return () => true;
  // Without a digit it is a sign, a currency or the word for days, which all of them have or none.
  const isIn = ['1', '2', '-2'].some((one) => plainWords(inWords(field, one)).includes(words));
  return () => isIn || /\d/.test(withPlainDigits(words));
}

/** Whether a value has the words: as it shows, or as it is stored. One value is often in many rows, and is looked at once. */
function hasWords(field, words) {
  const known = new Map();
  const isPossible = canHave(field, words);
  return (value) => {
    if (value === null || value === undefined) return false;
    if (field.kind === 'text') return plainWords(value).includes(words);
    if (!known.has(value)) {
      if (known.size >= MOST.asked) known.clear();
      const isStored = field.kind !== 'choice' && plainWords(value).includes(words);
      known.set(value, isStored || (isPossible(value) && plainWords(inWords(field, value)).includes(words)));
    }
    return known.get(value);
  };
}

/** The rows with the words in any column. */
function searched(rows, words, columns, tick) {
  if (!words) return rows;
  const tests = columns.map((c) => [c.id, hasWords(asField(c), words)]);
  return rows.filter(({ properties_json: values }) => (tick(), tests.some(([id, test]) => test(values[id]))));
}

function sorted(rows, sort, tick) {
  if (sort.length === 0) return rows;
  const keyed = rows.map((row) => (tick(), [row, sort.map(({ field, part }) => keyFor(row, field, part))]));
  keyed.sort(([a, x], [b, y]) => {
    tick();
    for (let i = 0; i < sort.length; i += 1) {
      const by = compareKeys(x[i], y[i], sort[i].isDown);
      if (by !== 0) return by;
    }
    return a.id - b.id;
  });
  return keyed.map(([row]) => row);
}

const totalsOf = (rows, totals, tick) =>
  totals.map(({ field, total }) => {
    tick(true);
    const { text, leftOut, size } = totalOf(field, total, rows);
    return { column: field.id, total, text, left_out: leftOut, ...(size === undefined ? {} : { size }) };
  });

/** Works out which rows show in which order, and what they come to. It keeps row numbers, totals and the names of groups. */
function workOut(data, query) {
  const tick = clockOf();
  const { filters, sort, totals, group, words } = query;
  const columns = data.shown;
  const needed = new Set([...filters, ...sort, ...totals, ...(group ? [group] : [])].map(({ field }) => field.id));
  if (words) for (const { id } of columns) needed.add(id);
  const all = rowsFor(data, needed, tick);
  const rows = sorted(searched(filtered(all, query, tick), words, columns, tick), sort, tick);
  const out = { all: all.length, count: rows.length, totals: totalsOf(rows, totals, tick), groups: null };
  if (!group) return { ...out, order: Float64Array.from(rows, (row) => row.id) };
  tick(true);
  const groups = groupsOf(group, rows, { isDown: group.isDown });
  if (groups.length > MOST.groups) {
    throw new Refusal('precondition', `"${group.field.name}" makes ${groups.length} groups. It can be ${MOST.groups}.`);
  }
  let from = 0;
  out.groups = groups.map(({ key, name, value, nodes }) => {
    const one = { key, name, value, from, count: nodes.length, totals: totalsOf(nodes, totals, tick) };
    from += nodes.length;
    return one;
  });
  return { ...out, order: Float64Array.from(groups.flatMap(({ nodes }) => nodes), (row) => row.id) }; // prettier-ignore
}

/** The last few orders of each open vault, so that the next page isn't worked out from the start. They go when it closes. */
const orders = new WeakMap();

function workedOut(studioDb, data, query, asked) {
  if (!orders.has(studioDb)) orders.set(studioDb, new Map());
  const kept = orders.get(studioDb);
  // Only what counts of what was asked, so that this stays small.
  const plain = JSON.stringify(
    [query.filters, query.sort, query.group, query.totals, query.isAny, query.words],
    (key, value) => (key === 'field' ? value.id : value),
  );
  if (plain.length > MOST.asked) throw new Refusal('schema', 'The filters are too long.');
  const region = isPlainObject(asked.region) ? cleanRegion(asked.region) : null;
  // The number goes up with every change of the vault, by any program. Some filters go by the day.
  const key = JSON.stringify([
    data.id,
    asked.kept ?? null,
    studioDb.changeSeq(),
    new Date().toDateString(),
    region,
    plain,
  ]);
  const found = kept.get(key) ?? workOut(data, query);
  kept.delete(key);
  kept.set(key, found);
  if (kept.size > MOST.kept) kept.delete(kept.keys().next().value);
  return found;
}

/** Where the page starts: after the last row that was seen, or at a place. A row that has gone since says no place. */
function startOf({ order }, { after, from }) {
  if (after === null) return from ?? 0;
  const at = order.indexOf(after);
  return at < 0 ? (from ?? 0) : at + 1;
}

function pageOf(data, show, ids) {
  const { names } = data;
  const wanted = data.columns.filter((c) => show.includes(c.col));
  const rows = data.some(show, ids);
  for (const row of rows) for (const c of wanted) row[c.col] = names.read(c, row[c.col]);
  for (const row of rows) if (row.note === null) delete row.note;
  const byId = new Map(rows.map((row) => [row.row, row]));
  const links = linksIn(names, rows.flatMap((row) => wanted.map((c) => row[c.col]))); // prettier-ignore
  return { rows: ids.map((id) => byId.get(id)), ...links };
}

/** The table as it is now, for reading. */
function tableNow(db, id, title) {
  const data = dataTable(db, id);
  const names = new RowNames(db);
  const shown = shownColumns(data.columns).map((c) => ({ ...c, ...targetOf(names, { kind: c.kind, settings: c }) }));
  const all = (cols) =>
    db.prepare(`SELECT ${cells(cols)} FROM ${data.table} WHERE hidden_by IS NULL ORDER BY row_id`).iterate();
  const some = (cols, ids) =>
    db
      .prepare(`SELECT ${cells(cols)}, ${NOTE} FROM ${data.table} WHERE row_id IN (SELECT value FROM json_each(?))`)
      .all(JSON.stringify(ids));
  return { id, title, names, shown, columns: data.columns, asAt: lastEntry(db, id), all, some };
}

/** The table as a frozen place shows it. Its rows have no note here, because a note is not held. */
function tableThen(studioDb, id, kept) {
  const copy = typeof kept === 'string' ? openCopy(studioDb, id, kept) : null;
  if (!copy) throw new Refusal('not_found', 'That dated copy is gone.');
  return { ...copy, all: (cols) => rowsOfCopy(copy, cols), some: (cols, ids) => [...rowsOfCopy(copy, cols, ids)] };
}

function readNow(studioDb, id, asked) {
  const { db } = studioDb;
  const node = db
    .prepare('SELECT title, deleted_at FROM nodes JOIN datasets ON dataset_id = id WHERE dataset_id = ?')
    .get(id);
  if (node?.deleted_at !== null) throw new Refusal('not_found', `Table not found: ${id}`);
  const { kept = null } = isPlainObject(asked) ? asked : {};
  const data = kept === null ? tableNow(db, id, node.title) : tableThen(studioDb, id, kept);
  const query = readQuery(asked, data.shown);
  const found = workedOut(studioDb, data, query, asked);
  const from = startOf(found, query);
  const ids = [...found.order.subarray(from, from + query.limit)];
  const { all, count, groups, totals } = found;
  return {
    ...{ table: id, title: data.title, as_at: data.asAt, columns: data.shown },
    ...(data.options ? { options: data.options } : {}),
    ...(data.at ? { frozen_at: data.at } : {}),
    ...{ all, count, from, totals, ...(groups ? { groups } : {}) },
    ...pageOf(data, query.show, ids),
  };
}

/**
 * A page of the rows that show. `all` is how many the table has, `count` how many pass the filters, and `from` the place of
 * the first one on this page. All of it is from one moment, and with `kept` from the dated copy of a frozen place. `region` is how the user writes dates and numbers, and sorts.
 */
export function readData(studioDb, id, asked = {}) {
  const read = () => studioDb.db.transaction(() => readNow(studioDb, id, asked)).deferred();
  return isPlainObject(asked?.region) ? inRegion(cleanRegion(asked.region), read) : read();
}
