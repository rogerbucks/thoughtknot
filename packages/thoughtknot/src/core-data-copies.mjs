// Dated copies of a data table (#3542), for a place that is frozen. A copy is a whole one, packed, with the rows and columns
// that showed then, what its links said and the choices of then. So nothing that happens to the table later can change or
// empty what the place shows, in this app or in an older one. It is kept with the history of the table and goes with it.
import { createHash } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { copiesOf, keptCopies, numbersGoing } from './core-data-copies-kept.mjs';
import { liveTables, readable } from './core-data-empty.mjs';
import { RowNames, linksIn, targetOf } from './core-data-links.mjs';
import { lastEntry, shownColumns } from './core-data-log.mjs';
import { dataTable, isShown } from './core-data-store.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { isPlainObject } from './schema.mjs';
import { readRef, refsIn } from '../web/row-links.js';

/** Bytes of one part before it is packed. */
const PART = 1024 * 1024;
/** A part ends after the row that fills it, and a row can be long. What unpacks to more than this is not one of ours. */
const MOST_UNPACKED = 256 * PART;
/** Up to here it is looked at value by value whether something is newer. A longer table goes by its last change. */
const FEW_ROWS = 5000;
const MOST_OPEN = 2;
const MOST_EXAMPLES = 8;

/** What the rows of other tables were called when the copy was made. */
class NamesOfThen extends RowNames {
  constructor(db, links) {
    super(db);
    this.links = links;
  }
  /** A table that is gone for good since was there, and the copy has what its rows were called. */
  table(id) {
    this.linked ??= new Set([...this.links.keys()].map((ref) => readRef(ref)?.table));
    return super.table(id) ?? (this.linked.has(id) ? {} : null);
  }
  about(ref) {
    return this.links.get(ref) ?? { state: 'gone' };
  }
  isLink(column, value) {
    return readRef(value) !== null && (column.kind === 'link' || this.links.has(value));
  }
}

const pack = (text) => deflateSync(text, { level: 3 }).toString('base64');
const unpack = (text) => inflateSync(Buffer.from(text, 'base64'), { maxOutputLength: MOST_UNPACKED }).toString();

/** A column without what only matters for changing it. */
const bare = ({ col, header, kind, place, settings, choices }) => ({ col, header, kind, place, settings, choices });

/** A copy of a table as it is now, ready to be kept. Packing a long table takes a while, and changes nothing. */
export function makeCopy(db, id) {
  // Before the rows, so that a change by another program meanwhile makes this an old one.
  const asAt = lastEntry(db, id);
  const data = dataTable(db, id);
  if (!data) return null;
  const names = new RowNames(db);
  const columns = data.columns.filter(isShown);
  const shown = shownColumns(data.columns).map(({ kind_rev: _rev, ...c }) => ({
    ...c,
    ...targetOf(names, { kind: c.kind, settings: c }),
  }));
  const hash = createHash('sha256');
  const parts = [];
  const add = (part) => {
    const text = JSON.stringify(part);
    hash.update(text);
    parts.push(pack(text));
  };
  // In a set order, as Undo can put back a setting in another place.
  add(JSON.parse(canonicalJson({ columns: columns.map(bare), shown })));
  let [rows, size, count, linked] = [[], 0, 0, new Set()];
  const flush = () => {
    if (rows.length === 0) return;
    const { links = {} } = linksIn(names, rows.flat());
    add({ rows, links: Object.fromEntries(Object.entries(links).filter(([, one]) => !one.no_table)) });
    [rows, size, linked] = [[], 0, new Set()];
  };
  const read = db.prepare(
    `SELECT ${['row_id', ...columns.map((c) => c.col)].join(', ')} FROM ${data.table} WHERE hidden_by IS NULL ORDER BY row_id`,
  );
  for (const row of read.raw().iterate()) {
    rows.push(row);
    count += 1;
    for (const value of row) {
      size += typeof value === 'string' ? value.length + 3 : 8;
      // What a link says goes along, and can be longer than the link.
      for (const ref of refsIn(value)) {
        if (linked.has(ref)) continue;
        linked.add(ref);
        size += ref.length + (names.about(ref).name?.length ?? 0);
      }
    }
    if (size > PART) flush();
  }
  flush();
  return { as_at: asAt, rows: count, hash: hash.digest('hex'), parts };
}

const hasParts = (db, id, number) =>
  Boolean(db.prepare('SELECT 1 FROM data_changes WHERE dataset_id = ? AND rev_id = ? LIMIT 1').get(id, number));

/**
 * Keeps a copy, and gives what the frozen place has to know of it. `ready` is one that was made just before. A table that
 * was the same the last time shares that copy. Copies have numbers below zero, so that none is an entry of the change log.
 */
export function keepCopy(db, id, ready = null) {
  const { parts, ...about } = ready?.as_at === lastEntry(db, id) ? ready : makeCopy(db, id);
  const same = copiesOf(db, id).find(
    (one) => one.hash === about.hash && readParts(db, id, { copy: one.number, hash: one.hash }),
  );
  if (same) return { ...about, copy: same.number };
  const least = db.prepare('SELECT MIN(rev_id) FROM data_changes WHERE dataset_id = ?').pluck().get(id);
  // One that is still being cleared keeps its number until then.
  const copy = Math.min(0, least ?? 0, ...numbersGoing(db, id)) - 1;
  const put = db.prepare(
    "INSERT INTO data_changes (dataset_id, rev_id, part, kind, changes_json) VALUES (?, ?, ?, 'checkpoint', ?)",
  );
  for (const [i, z] of parts.entries()) put.run(id, copy, i, JSON.stringify([{ t: 'copy', z }]));
  return { ...about, copy };
}

/** The fingerprint of each table that was asked for since the last change to the vault, as many places can show one table.
 * Ask before writing: a change that is rolled back would leave the one of the change. */
const hashes = new WeakMap();
function hashNow(db, id) {
  const now = `${db.prepare('SELECT total_changes()').pluck().get()}/${db.pragma('data_version', { simple: true })}`;
  if (hashes.get(db)?.now !== now) hashes.set(db, { now, of: new Map() });
  const { of } = hashes.get(db);
  if (!of.has(id)) of.set(id, makeCopy(db, id)?.hash);
  return of.get(id);
}

/** What is known of a table as it is now, to hold next to a copy. The whole of it is only read when that is asked. */
export const dataNow = (db, id) => ({
  as_at: lastEntry(db, id),
  isLong: (db.prepare('SELECT row_count FROM datasets WHERE dataset_id = ?').pluck().get(id) ?? 0) > FEW_ROWS,
  get hash() {
    return hashNow(db, id);
  },
});

/** Whether a copy and a table, or two copies, say the same. A change that was undone since is no change. */
export function sameData(a, b) {
  if (!a || !b) return !a && !b;
  // Another table can have given a row another name meanwhile, which only the whole of a short table tells.
  return b.isLong ? a.as_at === b.as_at : a.hash === b.hash;
}

/** The last few copies that were read, for each open vault, so that the next page needs no unpacking. */
const opened = new WeakMap();

/** A copy as `readData` needs a table, or null when it is gone. */
export function openCopy(studioDb, id, snapshotId) {
  const { db } = studioDb;
  const found = db.prepare('SELECT payload_json, recorded_at FROM snapshots WHERE id = ? AND root_node_id = ?');
  const copy = found.get(snapshotId, id);
  const { nodes, data } = copy ? JSON.parse(copy.payload_json) : {};
  if (!Number.isSafeInteger(data?.copy) || !hasParts(db, id, data.copy)) return null;
  if (!opened.has(studioDb)) opened.set(studioDb, new Map());
  const kept = opened.get(studioDb);
  const key = `${id}/${data.copy}/${data.hash}`;
  const read = kept.get(key) ?? readParts(db, id, data);
  if (!read) return null;
  kept.delete(key);
  kept.set(key, read);
  if (kept.size > MOST_OPEN) kept.delete(kept.keys().next().value);
  const title = nodes?.[0]?.title ?? '';
  return {
    ...read,
    id,
    title,
    asAt: data.as_at,
    at: copy.recorded_at,
    options: data.options ?? null,
    names: new NamesOfThen(db, read.links),
  };
}

/** What a copy holds, or null when it isn't what was kept, such as after damage to the file. */
function readParts(db, id, { copy: number, hash: kept }) {
  const parts = db
    .prepare('SELECT changes_json FROM data_changes WHERE dataset_id = ? AND rev_id = ? ORDER BY part')
    .pluck();
  const out = { columns: [], shown: [], rows: new Map(), links: new Map() };
  const hash = createHash('sha256');
  const texts = [];
  try {
    for (const part of parts.iterate(id, number)) texts.push(unpack(JSON.parse(part)[0].z));
    for (const text of texts) hash.update(text);
    if (hash.digest('hex') !== kept) return null;
    for (const text of texts) {
      const { columns, shown, rows = [], links = {} } = JSON.parse(text);
      if (columns) Object.assign(out, { columns, shown });
      for (const [row, ...values] of rows) out.rows.set(row, values);
      for (const [ref, about] of Object.entries(links))
        if (readRef(ref) && isPlainObject(about)) out.links.set(ref, about);
    }
  } catch {
    return null;
  }
  return Array.isArray(out.columns) && Array.isArray(out.shown) ? out : null;
}

/** Reads the rows of a copy, as far as asked, each as `{ row, c_1: … }`. */
export function* rowsOfCopy({ columns, rows }, cols, ids = rows.keys()) {
  const at = cols.map((col) => [col, columns.findIndex((c) => c.col === col)]);
  for (const row of ids) {
    const values = rows.get(row);
    if (values) yield { row, ...Object.fromEntries(at.map(([col, i]) => [col, values[i]])) };
  }
}

const count = (n) => n.toLocaleString('en');

const KINDS = {
  ...{ text: 'Text', number: 'Number', percent: 'Percentage', money: 'Money', date: 'Date', time: 'Time' },
  ...{ datetime: 'Date and time', duration: 'Length of time', choice: 'Choice', link: 'Link' },
};
const kindIn = ({ kind, settings }) =>
  [KINDS[kind] ?? kind, kind === 'money' && settings?.currency].filter(Boolean).join(', ');
const lookOf = ({ place, settings, choices }) => canonicalJson([place, settings, choices]);

/**
 * What is different in the table now, in words: how many rows and values, which columns, and the first few values. `rest`
 * is how many columns only moved, or have other choices or settings.
 */
export function changesInData(studioDb, id, snapshotId) {
  const { db } = studioDb;
  const was = openCopy(studioDb, id, snapshotId);
  const data = dataTable(db, id);
  if (!was || !data) return { parts: [], rest: 0 };
  const names = new RowNames(db);
  const columns = data.columns.filter(isShown);
  const then = new Map(was.columns.map((c, i) => [c.col, { ...c, i }]));
  const first = was.shown.find((c) => c.names)?.id;
  const both = columns.filter((c) => then.has(c.col));
  const [parts, examples] = [[], []];
  let [added, changed, left] = [0, 0, was.rows.size];
  const all = db.prepare(
    `SELECT ${['row_id', ...columns.map((c) => c.col)].join(', ')} FROM ${data.table} WHERE hidden_by IS NULL ORDER BY row_id`,
  );
  for (const row of all.iterate()) {
    const old = was.rows.get(row.row_id);
    if (!old) {
      added += 1;
      continue;
    }
    left -= 1;
    for (const c of both) {
      const before = then.get(c.col);
      const [a, b] = [old[before.i], row[c.col]];
      if (a === b && c.choices.length === 0 && refsIn(b).length === 0) continue;
      const [x, y] = [was.names.words(before, a) ?? '', names.words(c, b) ?? ''];
      if (x === y) continue;
      changed += 1;
      if (examples.length >= MOST_EXAMPLES) continue;
      const title = was.names.nameIn(then.get(first), old[then.get(first)?.i], 1) || `Row ${row.row_id}`;
      examples.push({ name: `${c.header}: ${title}`, was: x, now: y });
    }
  }
  const say = (name, now, before = '') => parts.push({ name, was: before, now });
  let rest = 0;
  for (const c of columns) {
    const before = then.get(c.col);
    if (!before) {
      say('New column', c.header);
      continue;
    }
    if (before.header !== c.header) say('Column', c.header, before.header);
    if (kindIn(before) !== kindIn(c)) say(`Kind of ${c.header}`, kindIn(c), kindIn(before));
    else if (lookOf(before) !== lookOf(c)) rest += 1;
  }
  for (const c of was.columns) if (!columns.some((one) => one.col === c.col)) say('Column', '', c.header);
  if (added > 0) say('Rows added', count(added));
  if (left > 0) say('Rows removed', count(left));
  if (changed > 0) say('Values changed', count(changed));
  return { parts: [...parts, ...examples], rest };
}

/** What is in the Bin of a table that other tables link to: all of it, or some rows. */
function inBinOf(db) {
  const tables = new Map();
  return (ref) => {
    const { table: id, row } = readRef(ref);
    if (!tables.has(id)) {
      // One that is gone for good is not in the Bin.
      const isAway = Boolean(db.prepare('SELECT deleted_at FROM nodes WHERE id = ?').pluck().get(id));
      const table = isAway ? null : readable(db, id)?.table;
      tables.set(id, table ? new Set(db.prepare(`SELECT row_id FROM ${table} WHERE hidden_by IS NOT NULL`).pluck().all()) : isAway); // prettier-ignore
    }
    const gone = tables.get(id);
    return gone instanceof Set ? gone.has(row) : gone;
  };
}

/** How many copies hold something that is in the Bin now, also the name of a linked row. They keep it when it is emptied. */
export function copiesOfBin(studioDb) {
  const { db } = studioDb;
  const named = keptCopies(db);
  const isInBin = inBinOf(db);
  let found = 0;
  for (const { id, table, columns } of liveTables(db)) {
    const copies = copiesOf(db, id).filter((one) => named.has(one.id));
    if (copies.length === 0) continue;
    const rows = db.prepare(`SELECT row_id FROM ${table} WHERE hidden_by IS NOT NULL`).pluck().all();
    const gone = new Set(columns.filter((c) => !isShown(c)).map((c) => c.col));
    for (const one of copies) {
      const copy = openCopy(studioDb, id, one.id);
      if (!copy) continue;
      const holds = rows.some((row) => copy.rows.has(row)) || copy.columns.some((c) => gone.has(c.col));
      if (holds || [...copy.links.keys()].some(isInBin)) found += 1;
    }
  }
  return found;
}
