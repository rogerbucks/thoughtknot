// What a request changed in a data table (#3542). The change log has one small entry for each request and table. The values
// are in `data_changes`, in parts, so that nothing that reads the log loads them. Everything that goes back in time reads
// them here.
//
// A part is a list of these, in the order in which they were made:
//   { t: 'add', rows: [[from, to]] }                              rows that are new
//   { t: 'marks', rows: [[from, to, before, after]] }             what had hidden these rows, and what does now
//   { t: 'cells', col, rows: [], before: [], after: [] }          the values of one column
//   { t: 'col', col, made, set: [[path, before, after]] }         a new column, or settings of one
//   { t: 'note', row, before, after }                             the note of a row
//   { t: 'clash', row, col, path, stands, other, base }           a value that was not used
//   { t: 'gone', cells }                                          how many cells were removed for good since
//   { t: 'answer', at, answer }                                   what the caller was told, without values
import { liveChoices } from './core-data-choices.mjs';
import { LIMITS, isEmptied, isShown, namingColumn } from './core-data-store.mjs';
import { isByAppWindow } from './core-revisions.mjs';
import { Refusal } from './schema.mjs';

const PART_BYTES = 900_000;
const RANGES_AT_ONCE = 10_000;
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));

/** Whether a change is the user's own, on a device of theirs or in their window in Antigravity. */
export const isByUser = (kind, id) => kind === 'human' || isByAppWindow(id);

export class ChangeWriter {
  constructor(db, datasetId, revId) {
    this.put = db.prepare('INSERT INTO data_changes (dataset_id, rev_id, part, changes_json) VALUES (?, ?, ?, ?)');
    Object.assign(this, { datasetId, revId, part: 0, items: [], size: 0, cells: null });
  }

  add(item) {
    this.cells = null;
    if (Array.isArray(item.rows) && item.rows.length > RANGES_AT_ONCE) {
      for (let i = 0; i < item.rows.length; i += RANGES_AT_ONCE) {
        this.add({ ...item, rows: item.rows.slice(i, i + RANGES_AT_ONCE) });
      }
      return;
    }
    this._grow(bytes(item));
    this.items.push(item);
  }

  /** The values of one column stay together, also when a request goes row by row. */
  cell(col, row, before, after) {
    this._grow(bytes(before) + bytes(after) + 16);
    this.cells ??= new Map();
    if (!this.cells.has(col)) {
      const item = { t: 'cells', col, rows: [], before: [], after: [] };
      this.cells.set(col, item);
      this.items.push(item);
      this.size += 60;
    }
    const cells = this.cells.get(col);
    cells.rows.push(row);
    cells.before.push(before);
    cells.after.push(after);
  }

  /** An answer can be long, so its lists are kept in pieces. */
  answer(at, answer) {
    const lists = Object.entries(answer).filter(([, value]) => Array.isArray(value) && value.length > RANGES_AT_ONCE);
    const short = Object.fromEntries(Object.entries(answer).filter(([key]) => !lists.some(([one]) => one === key)));
    this.add({ t: 'answer', at, answer: short });
    for (const [key, list] of lists) {
      for (let i = 0; i < list.length; i += RANGES_AT_ONCE) {
        this.add({ t: 'answer', at, answer: { [key]: list.slice(i, i + RANGES_AT_ONCE) } });
      }
    }
  }

  _grow(by) {
    if (this.size > 0 && this.size + by > PART_BYTES) this.flush();
    this.size += by;
  }

  flush() {
    if (this.items.length > 0) {
      this.put.run(this.datasetId, this.revId, this.part, JSON.stringify(this.items));
      this.part += 1;
    }
    Object.assign(this, { items: [], size: 0, cells: null });
  }
}

const prepared = new WeakMap();
/** Preparing a command again for each entry of a long history takes more time and memory than reading it. */
function ready(db, sql) {
  if (!prepared.has(db)) prepared.set(db, new Map());
  const all = prepared.get(db);
  if (!all.has(sql)) all.set(sql, db.prepare(sql));
  return all.get(sql);
}

/** A false range in an import would keep the app busy for ever. */
function checkRange([from, to]) {
  if (from > 0 && to >= from && to - from < LIMITS.rows) return;
  throw new Refusal('corrupt', 'The history of this table has rows that it can not have.');
}

/** What one entry changed, the last first. Reads one part at a time. */
export function* itemsBack(db, datasetId, revId) {
  const read = ready(
    db,
    `SELECT part, changes_json FROM data_changes
     WHERE dataset_id = ? AND rev_id = ? AND part < ? AND kind = 'change' ORDER BY part DESC LIMIT 1`,
  );
  let found = read.get(datasetId, revId, Number.MAX_SAFE_INTEGER);
  for (; found; found = read.get(datasetId, revId, found.part)) {
    for (const item of JSON.parse(found.changes_json).reverse()) {
      if (['add', 'marks'].includes(item.t)) item.rows.forEach(checkRange);
      yield item;
    }
  }
}

/** The entries of a table between two points in the log, the last first, each with who made it. */
export function* entriesBack(db, datasetId, { after = 0, before = Number.MAX_SAFE_INTEGER } = {}) {
  const read = ready(
    db,
    `SELECT rev_id, tx_id, actor_kind, actor_id FROM revisions
     WHERE table_name = 'datasets' AND record_id = ? AND op = 'batch' AND rev_id > ? AND rev_id < ?
     ORDER BY rev_id DESC LIMIT 200`,
  );
  let page = read.all(datasetId, after, before);
  for (; page.length > 0; page = read.all(datasetId, after, page.at(-1).rev_id)) yield* page;
}

/** The last entry of a table before a point. What the caller has read is known by this. */
export function lastEntry(db, datasetId, before = undefined) {
  for (const entry of entriesBack(db, datasetId, { before })) return entry.rev_id;
  return 0;
}

/** The table of a link, and whether the column names the rows, are settings as the currency is. */
const IN_SETTINGS = new Set(['currency', 'table', 'names', 'several']);

/** One setting of a column, by its path: `name`, `kind`, `place`, `hidden_by`, one of those, or `choice/<id>`. */
export function getSetting(column, path) {
  if (path === 'name') return column.header;
  if (IN_SETTINGS.has(path)) return column.settings[path] ?? null;
  if (!path.startsWith('choice/')) return column[path] ?? null;
  const found = column.choices.find((one) => one.id === path.slice(7));
  return found && !found.gone ? { name: found.name, place: found.place } : null;
}

const byPlace = (a, b) => a.place - b.place || (a.id < b.id ? -1 : 1);

export function setSetting(column, path, value) {
  if (path === 'name') column.header = value;
  else if (IN_SETTINGS.has(path)) {
    const { [path]: _was, ...rest } = column.settings;
    column.settings = value === null ? rest : { ...rest, [path]: value };
  } else if (path.startsWith('choice/')) {
    const id = path.slice(7);
    const was = column.choices.find((one) => one.id === id);
    const rest = column.choices.filter((one) => one !== was);
    // Cells can still have one that is removed, so its name stays.
    const now = value === null ? was && { ...was, gone: true } : { id, ...value };
    column.choices = (now ? [...rest, now] : rest).sort(byPlace);
  } else if (['kind', 'place', 'hidden_by'].includes(path)) column[path] = value;
}

export const isSame = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * How a table was just after an entry, as what differs from now: the rows that came later, what had hidden a row, values
 * by column and row, and all columns.
 */
export function stateAfter(db, { id, columns: now }, revId, before = undefined) {
  const columns = new Map(structuredClone(now).map((c) => [c.col, c]));
  const state = { columns, added: [], marks: new Map(), cells: new Map(), later: 0 };
  // What was removed for good is gone from every earlier state too, also before its values are all cleared.
  const gone = new Set(now.filter(isEmptied).map((c) => c.col));
  for (const entry of entriesBack(db, id, { after: revId, before })) {
    state.later += 1;
    for (const item of itemsBack(db, id, entry.rev_id)) {
      if (item.t === 'add') state.added.push(...item.rows);
      else if (item.t === 'marks') state.marks = goBackOverMarks(state.marks, item.rows);
      else if (item.t === 'cells') {
        if (gone.has(item.col)) continue;
        if (!state.cells.has(item.col)) state.cells.set(item.col, new Map());
        const cells = state.cells.get(item.col);
        for (let i = item.rows.length - 1; i >= 0; i -= 1) cells.set(item.rows[i], item.before[i]);
      } else if (item.t === 'col') {
        for (const [path, before] of [...item.set].reverse()) {
          if (gone.has(item.col) && !['kind', 'place', 'hidden_by'].includes(path)) continue;
          if (columns.has(item.col)) setSetting(columns.get(item.col), path, before);
        }
        if (item.made) columns.delete(item.col);
      }
    }
  }
  return state;
}

function goBackOverMarks(marks, rows) {
  for (const [from, to, before] of rows) for (let row = from; row <= to; row += 1) marks.set(row, before);
  return marks;
}

/** The rows of a table as they were just after an entry, those in the bin too, as `{ row, hidden_by, values }`. */
export function* rowsAfter(db, data, revId) {
  const state = stateAfter(db, data, revId);
  const cols = [...state.columns.keys()];
  const added = new Set(state.added.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i)));
  const next = db.prepare(
    `SELECT ${['row_id', 'hidden_by', ...cols].join(', ')} FROM ${data.table} WHERE row_id > ? ORDER BY row_id LIMIT 1000`,
  );
  for (let rows = next.all(0); rows.length > 0; rows = next.all(rows.at(-1).row_id)) {
    for (const { row_id: row, hidden_by: mark, ...values } of rows) {
      if (added.has(row)) continue;
      for (const { col } of data.columns.filter(isEmptied)) if (col in values) values[col] = null;
      for (const col of cols) if (state.cells.get(col)?.has(row)) values[col] = state.cells.get(col).get(row);
      yield { row, hidden_by: state.marks.has(row) ? state.marks.get(row) : mark, values };
    }
  }
}

/**
 * Who gave a cell or a setting the value it has. It reads the history back only as far as needed, and once for a whole
 * call. `rows` are the rows that the call names. Keys are `row/col`, or `col/path` for a setting.
 */
export class Writers {
  constructor(db, datasetId, { before, rows }) {
    this.known = new Map();
    // A value that an undo brought back was written by whoever gave it first.
    this.sought = new Map();
    this.rows = rows;
    this.db = db;
    this.id = datasetId;
    this.entries = entriesBack(db, datasetId, { before });
    this.adders = [];
  }

  of(key, row = null) {
    // The last rows have the highest numbers, so going back, each one is added below those that are known.
    const isAdded = () => row !== null && this.adders.length > 0 && row >= this.adders.at(-1).from;
    while (!this.known.has(key) && !isAdded()) {
      const { value: entry, done } = this.entries.next();
      if (done) break;
      this._read(entry);
    }
    return this.known.get(key) ?? (isAdded() ? this._adder(row) : null);
  }

  _adder(row) {
    let [low, high] = [0, this.adders.length - 1];
    while (low < high) {
      const at = (low + high) >> 1;
      if (this.adders[at].from <= row) high = at;
      else low = at + 1;
    }
    return this.adders[low].by;
  }

  _read(entry) {
    const by = { isUser: isByUser(entry.actor_kind, entry.actor_id), kind: entry.actor_kind, id: entry.actor_id };
    const isBack = entry.tx_id.startsWith('undo/');
    const see = (key, value) => {
      if (this.known.has(key)) return;
      const text = JSON.stringify(value);
      if (this.sought.has(key) && this.sought.get(key) !== text) return;
      if (isBack) this.sought.set(key, text);
      else this.known.set(key, by);
    };
    for (const item of itemsBack(this.db, this.id, entry.rev_id)) {
      if (item.t === 'cells') {
        for (let i = item.rows.length - 1; i >= 0; i -= 1) {
          if (this.rows.has(item.rows[i])) see(`${item.rows[i]}/${item.col}`, item.after[i]);
        }
      } else if (item.t === 'col')
        [...item.set].reverse().forEach(([path, , after]) => see(`${item.col}/${path}`, after));
      else if (item.t === 'add') for (const [from] of [...item.rows].reverse()) this.adders.push({ from, by });
    }
  }
}

/** The columns that show, in their order, as a reader gets them. */
export const shownColumns = (columns) => {
  const first = namingColumn(columns);
  return columns
    .filter(isShown)
    .sort((a, b) => a.place - b.place || a.col.localeCompare(b.col))
    .map(({ col, header, kind, kind_rev, place, settings, choices }) => ({
      ...(col === first?.col ? { names: true } : {}),
      ...(kind === 'link' ? { table: settings.table, ...(settings.several ? { several: true } : {}) } : {}),
      id: col,
      name: header,
      kind,
      kind_rev,
      place,
      currency: settings.currency ?? null,
      choices: liveChoices({ choices }),
    }));
};
