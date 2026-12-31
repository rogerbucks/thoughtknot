// The note of a row of a data table (#3542). A row can have one, for words, comments and files. The values stay in the row,
// and the note reads them from there. It goes to the Bin with its row, and the two come back together.
import { changedSince, goneUpTo, isGoing, readable } from './core-data-empty.mjs';
import { RowNames, linksIn } from './core-data-links.mjs';
import { shownColumns } from './core-data-log.mjs';
import { ROW_NOTE, asRanges, dataTable, isInRanges, isShown, namingColumn } from './core-data-store.mjs';
import { DELETED, PUT_BACK, bringBack, hideNode, lastRevision, wentWithRow } from './core-repo-bin.mjs';
import { onItemFinder } from './core-repo-bin-versions.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { rowsOn } from './core-repo-undo-rows.mjs';
import { Refusal } from './schema.mjs';

const MAX_TITLE = 300;
const nodeOf = (db, id) => (id === null ? null : db.prepare('SELECT * FROM nodes WHERE id = ?').get(id)) || null;

/** Gives a row a note, named after the row. Asked again, by anyone, it gives the one that is there. */
export function noteForRow(run, work, { row }, i) {
  if (!Number.isSafeInteger(row) || row < 1) throw new Refusal('schema', 'row is the number of a row.');
  const there = work.row(row);
  if (!there || there.hidden_by !== null) {
    throw new Refusal('not_found', 'That row is not there. Read the table again.');
  }
  const had = nodeOf(work.db, there.note_id);
  if (had?.deleted_at === null) return { row, note: had.id, is_new: false };
  const first = namingColumn(work.columns);
  const name = first ? work.names.words(first, there[first.col]) : null;
  const title = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE) || `${work.title} ${row}`;
  const { topic } = nodeOf(work.db, work.id);
  const id = `row-${run.ctx.entry.slice(5, 29)}-${i}`;
  const ctx = { ...run.ctx, txId: run.ctx.entry };
  joinedTo(run.repo, work.db).createNode({ id, role: 'element', kind: ROW_NOTE, title, topic }, ctx);
  work.setNote(row, there.note_id, id);
  return { row, note: id, is_new: true };
}

/** A note that went with its row, when that shows again. One that the user deleted by itself stays in the Bin. */
function comeBack(db, ctx, id) {
  if (nodeOf(db, id)?.deleted_at && wentWithRow(lastRevision(db, 'nodes', id), id)) {
    bringBack(db, id, { ...ctx, withRow: true });
  }
}

function goAlong(db, ctx, id) {
  const node = nodeOf(db, id);
  if (node?.deleted_at === null) hideNode(db, node, { ...ctx, withRow: true });
}

/** Rows that go or come take their notes along. Each is `[note, before, after]`, with what hid the row. */
export function moveNotes(db, ctx, rows) {
  const going = rows.filter(([, before, after]) => before === null && after !== null);
  const together = going.length > 1 ? { ...ctx, onItem: onItemFinder(db) } : ctx;
  for (const [id] of going) goAlong(db, together, id);
  for (const [id, before, after] of [...rows].reverse()) if (before !== null && after === null) comeBack(db, ctx, id);
}

/**
 * Undo puts back which note a row had: the one that it has now goes to the Bin, and the one from before comes back when it
 * went the same way. A row that was added in the same step keeps its note, and they go together. Returns how many can't.
 */
export function takeBackNotes(work, { notes, added }) {
  const { db, ctx } = work;
  let left = 0;
  for (const [row, [before, after]] of notes) {
    if (before === after || isInRanges(added, row)) continue;
    const now = work.row(row);
    if (!now || now.note_id !== after) {
      if (now?.note_id !== before) left += 1;
      continue;
    }
    if (after !== null) goAlong(db, ctx, after);
    const back = nodeOf(db, before)?.id ?? null;
    work.setNote(row, after, back);
    if (back !== null && now.hidden_by === null) comeBack(db, ctx, back);
  }
  return left;
}

/** The newest change to a note or to what is on it, other than the going and coming, and not from the entry `except`. */
function newestOn(db, node, except) {
  const newest = db
    .prepare(
      `SELECT MAX(rev_id) FROM revisions WHERE table_name = ? AND record_id = ? AND tx_id <> ?
         AND tx_id NOT GLOB '${DELETED}*' AND tx_id NOT GLOB '${PUT_BACK}*'`,
    )
    .pluck();
  const drawn = db.prepare("SELECT from_id FROM edges WHERE to_id = ? AND kind = 'annotates' AND deleted_at IS NULL");
  const lines = drawn.pluck().all(node.id).flatMap((id) => [{ table: 'nodes', key: id }, { table: 'ink_strokes', key: id }, ...rowsOn(db, { id })]); // prettier-ignore
  const all = [{ table: 'nodes', key: node.id }, ...rowsOn(db, node), ...lines];
  return Math.max(...all.map(({ table, key }) => newest.get(table, key, except) ?? 0));
}

/** The notes of these rows, and these notes, that something was written in or put on since an entry. */
export function notesSince(db, table, { ranges = [], ids = [], revId }) {
  const read = db.prepare(
    `SELECT note_id FROM ${table} JOIN nodes ON id = note_id
     WHERE hidden_by IS NULL AND deleted_at IS NULL AND row_id BETWEEN ? AND ?`,
  );
  const own = db.prepare('SELECT tx_id FROM revisions WHERE rev_id = ?').pluck().get(revId) ?? '';
  return [...new Set([...ranges.flatMap((range) => read.pluck().all(...range)), ...ids])]
    .map((id) => nodeOf(db, id))
    .filter((node) => node?.deleted_at === null)
    .map((node) => [node.id, newestOn(db, node, own)])
    .filter(([, newest]) => newest > revId);
}

const SHOWN_IN_WORDS = /\(tk:note\/([A-Za-z0-9_.:-]+)\?as=/g;

/** The notes that a note shows in its words, for all notes that are not in the Bin: the id of each, and who shows it. */
function shownInWords(db) {
  const out = new Map();
  const all = db.prepare(
    "SELECT id, content_json AS text FROM nodes WHERE deleted_at IS NULL AND instr(content_json, '(tk:note/row-') > 0",
  );
  for (const { id, text } of all.iterate()) for (const [, note] of text.matchAll(SHOWN_IN_WORDS)) out.set(note, id);
  return out;
}

/**
 * What the user is told before rows go to the Bin, or the whole table: how many of their notes show in other notes too,
 * with the first of them, and how many items are in those notes and stay.
 */
export function notesThatGo(studioDb, table, rows = null) {
  const read = () => {
    const { db } = studioDb;
    const data = !isGoing(db, table) && readable(db, table);
    if (!data) throw new Refusal('not_found', 'That table is not there.');
    const notes = db.prepare(
      `SELECT n.id, n.title FROM ${data.table} JOIN nodes n ON n.id = note_id
       WHERE hidden_by IS NULL AND n.deleted_at IS NULL AND row_id BETWEEN ? AND ? ORDER BY row_id`,
    );
    const going = (rows ? asRanges(rows) : [[1, Number.MAX_SAFE_INTEGER]]).flatMap((range) => notes.all(...range));
    if (going.length === 0) return { elsewhere: 0, holds: 0 };
    const place = db
      .prepare(
        `SELECT h.title FROM placements p JOIN nodes h ON h.id = p.parent_id
         WHERE p.child_id = ? AND p.deleted_at IS NULL AND h.deleted_at IS NULL AND h.kind <> 'grouping' LIMIT 1`,
      )
      .pluck();
    const inside = db
      .prepare(
        `SELECT COUNT(*) FROM placements JOIN nodes c ON c.id = child_id WHERE parent_id = ?
           AND placements.deleted_at IS NULL AND c.deleted_at IS NULL AND c.kind <> 'ink'`,
      )
      .pluck();
    const inWords = shownInWords(db);
    const others = going
      .map(({ id, title }) => ({ title, in: place.get(id) ?? nodeOf(db, inWords.get(id) ?? null)?.title }))
      .filter((one) => one.in !== undefined);
    const holds = going.reduce((sum, { id }) => sum + inside.get(id), 0);
    return { elsewhere: others.length, first: others[0], holds };
  };
  return studioDb.db.transaction(read).deferred();
}

const anyNotes = (db) => db.prepare('SELECT 1 FROM nodes WHERE kind = ? AND deleted_at IS NOT NULL').get(ROW_NOTE);
const tables = (db) => db.prepare('SELECT dataset_id FROM datasets WHERE next_row_id IS NOT NULL').pluck().all();

/** The notes of all rows that are not gone for good. In the Bin such a note is a part of its row or its table. */
export function heldByRows(db) {
  if (!anyNotes(db)) return new Set();
  const read = (id) => {
    const data = isGoing(db, id) ? null : readable(db, id);
    if (!data) return [];
    const sql = `SELECT note_id FROM ${data.table} WHERE note_id IS NOT NULL AND (hidden_by IS NULL OR hidden_by > ?)`;
    return db.prepare(sql).pluck().all(goneUpTo(db, id));
  };
  return new Set(tables(db).flatMap(read));
}

/**
 * The notes that go for good with their rows, when the Bin is emptied of what was in it at `asAt`, each with its deletion.
 * Those of a large table that goes as a whole go now, before its rows are cleared.
 */
export function notesGoing(db, asAt, going) {
  if (!anyNotes(db)) return [];
  const whole = new Set(going.map(({ node }) => node.id));
  const isLive = db.prepare('SELECT deleted_at IS NULL FROM nodes WHERE id = ?').pluck();
  return tables(db).flatMap((id) => {
    const isWhole = whole.has(id);
    const data = readable(db, id);
    if (!data || (!isWhole && (isLive.get(id) !== 1 || changedSince(db, id, asAt)))) return [];
    const where = isWhole ? '' : 'AND hidden_by > ? AND hidden_by <= ?';
    const read = db.prepare(`SELECT note_id FROM ${data.table} WHERE note_id IS NOT NULL ${where}`).pluck();
    return read
      .all(...(isWhole ? [] : [goneUpTo(db, id), asAt]))
      .map((note) => ({ node: nodeOf(db, note), last: lastRevision(db, 'nodes', note) }))
      .filter(({ node, last }) => node?.deleted_at && wentWithRow(last, node.id));
  });
}

/** The row that a note is of, for the note to show. Null when that row is not there any more, or has another note now. */
export function rowOfNote(studioDb, note) {
  const read = () => {
    const { db } = studioDb;
    if (nodeOf(db, note)?.kind !== ROW_NOTE) return null;
    for (const id of tables(db)) {
      const table = nodeOf(db, id);
      const data = table?.deleted_at === null && !isGoing(db, id) ? readable(db, id) : null;
      const row = data && db.prepare(`SELECT * FROM ${data.table} WHERE note_id = ? AND hidden_by IS NULL`).get(note);
      if (!row) continue;
      const { columns } = dataTable(db, id);
      const names = new RowNames(db);
      const values = columns.filter(isShown).map((column) => [column.col, names.read(column, row[column.col])]);
      const links = linksIn(names, values.map(([, value]) => value)); // prettier-ignore
      return { table: id, title: table.title, row: row.row_id, columns: shownColumns(columns), values: Object.fromEntries(values), ...links }; // prettier-ignore
    }
    return null;
  };
  return { of: studioDb.db.transaction(read).deferred() };
}
