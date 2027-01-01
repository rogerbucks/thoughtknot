// What Undo asks before it takes something along that came later in a data table (#3542): rows and columns that others
// filled in, and what was put in a table that would go to the Bin.
import crypto from 'node:crypto';
import { entriesBack, isSame, stateAfter } from './core-data-log.mjs';
import { usersOf } from './core-data-links-read.mjs';
import { noteLinksSince } from './core-data-note-links.mjs';
import { notesSince } from './core-data-notes.mjs';
import { dataTable, isInRanges, isShown, joinRanges } from './core-data-store.mjs';
import { isDataEntry } from './core-data-work.mjs';
import { readRef, refsIn } from '../web/row-links.js';
import { CannotUndo } from './core-repo-undo-ink.mjs';

export const some = (n, one, many = `${one}s`) => (n > 0 ? [`${n.toLocaleString('en')} ${n === 1 ? one : many}`] : []);
/** One note is named, because the user has to know which words they would lose. */
const noteWords = (db, notes) =>
  notes.length === 1
    ? [`the note "${db.prepare('SELECT title FROM nodes WHERE id = ?').pluck().get(notes[0][0]) || 'Untitled'}"`]
    : some(notes.length, 'note');
const ALL = [[1, Number.MAX_SAFE_INTEGER]];
export const isBy = (ctx, kind, id) => kind === ctx.actorKind && id === ctx.actorId;

/** An assistant can't take back what someone else has built on. */
function refuseOthers(db, ctx, id, range) {
  if (ctx.actorKind === 'human') return;
  for (const { actor_kind: kind, actor_id: by } of entriesBack(db, id, range)) {
    if (!isBy(ctx, kind, by)) throw new CannotUndo('Someone else has changed it since.');
  }
}

/** The user agrees to what is there now, so `stamp`, which is different when that is, is part of what they agree to. */
const askSince = (out, node, stamp, words) =>
  out.clashes.push({
    ...{ path: 'added_since', was: 'Not there yet', now: words.join(', ') },
    ...{ table: 'nodes', id: `${node.id}@${stamp}`, node: node.id, title: node.title },
  });

/** The last entry that changed something. One that only says that a value was not used is no reason to ask again. */
function lastChange(db, id, after) {
  const changed = ({ counts = {} }) => Object.keys(counts).some((what) => !['clashes', 'left_out'].includes(what));
  for (const entry of entriesBack(db, id, { after })) {
    const diff = db.prepare('SELECT diff_json FROM revisions WHERE rev_id = ?').pluck().get(entry.rev_id);
    if (changed(JSON.parse(diff))) return entry.rev_id;
  }
  return after;
}

/** Before a table that was added goes to the bin: what was put in it since. */
export function askAboutTable(db, ctx, node, revisions, out) {
  const data = dataTable(db, node.id);
  if (!data) return;
  const own = revisions.findLast((r) => isDataEntry(r) && r.record_id === node.id);
  const revId = own?.rev_id ?? revisions.at(-1).rev_id;
  const state = stateAfter(db, data, revId);
  const notes = notesSince(db, data.table, { ranges: ALL, revId: revisions.at(-1).rev_id });
  if (state.later + notes.length === 0) return;
  refuseOthers(db, ctx, node.id, { after: revId });
  const showing = db
    .prepare(`SELECT COUNT(*) FROM ${data.table} WHERE hidden_by IS NULL AND row_id BETWEEN ? AND ?`)
    .pluck();
  const rows = joinRanges(state.added).reduce((sum, range) => sum + showing.get(...range), 0);
  const cells = changedSince(db, data, state, () => true);
  const shown = data.columns.filter(isShown);
  const columns = shown.filter((c) => !state.columns.has(c.col)).length;
  const settings = shown.filter((c) => state.columns.has(c.col) && isChanged(c, state)).length;
  const words = [...some(rows, 'row'), ...some(columns, 'column'), ...some(cells, 'cell')];
  words.push(...noteWords(db, notes), ...some(settings, 'changed column'));
  if (words.length > 0) askSince(out, node, [lastChange(db, node.id, revId), ...notes.flat()].join('/'), words);
}

/** Whether a setting of a column is different now, other than where the column is. */
function isChanged(column, state) {
  const { kind_rev: _a, place: _b, ...now } = column;
  const { kind_rev: _c, place: _d, ...then } = state.columns.get(column.col) ?? {};
  return !isSame(now, then);
}

/**
 * How many cells that show say something else than they did then. `goes` picks the cells, by row and column, and `see`
 * gets each one. A row is read once, because reading one with long values takes time.
 */
function changedSince(db, { table, columns }, state, goes, see = () => {}) {
  const cols = columns.filter((c) => isShown(c) && state.cells.has(c.col)).map((c) => c.col);
  if (cols.length === 0) return 0;
  const added = joinRanges(state.added);
  const rows = new Set(cols.flatMap((col) => [...state.cells.get(col).keys()]));
  const read = db.prepare(`SELECT hidden_by, ${cols.join(', ')} FROM ${table} WHERE row_id = ?`);
  let count = 0;
  for (const row of rows) {
    if (isInRanges(added, row)) continue;
    const now = read.get(row);
    if (!now || now.hidden_by !== null) continue;
    for (const col of cols) {
      const then = state.cells.get(col);
      if (!then.has(row) || then.get(row) === now[col] || !goes(row, col)) continue;
      see(`${row}/${col}`, now[col]);
      count += 1;
    }
  }
  return count;
}

/** Once all of a step is taken back: which cells came to point, after it, to rows and tables that went with it. */
export function askAboutLinks(db, out) {
  const states = new Map();
  const stateOf = (id, revId) => {
    const key = `${id}/${revId}`;
    if (!states.has(key)) states.set(key, stateAfter(db, dataTable(db, id), revId));
    return states.get(key);
  };
  for (const { id, title, rows, mark, revId } of out.hidden) {
    const data = dataTable(db, id);
    if (!data) continue;
    const hides = db.prepare(`SELECT hidden_by FROM ${data.table} WHERE row_id = ?`).pluck();
    const seen = crypto.createHash('sha256');
    let count = 0;
    usersOf(db, { table: id, rows }, true, (cell) => {
      const { row: to } = readRef(cell.ref);
      if (rows !== null && hides.get(to) !== mark) return false;
      const { added, cells } = stateOf(cell.id, revId);
      const then = cells.get(cell.col);
      const isSince = then?.has(cell.row) ? !refsIn(then.get(cell.row)).includes(cell.ref) : added.some(([a, b]) => cell.row >= a && cell.row <= b); // prettier-ignore
      if (!isSince) return false;
      seen.update(`${cell.id}/${cell.row}/${cell.col}/${cell.value};`);
      count += 1;
      return true;
    });
    const fromNotes = noteLinksSince(db, id, revId).filter(({ row, went }) =>
      rows === null ? went : !went && isInRanges(joinRanges(rows), row) && hides.get(row) === mark,
    );
    for (const link of fromNotes) seen.update(`${link.id};`);
    const words = [
      ...some(count, 'cell that points to it', 'cells that point to it'),
      ...some(fromNotes.length, 'link from a note', 'links from notes'),
    ];
    if (words.length > 0) askSince(out, { id, title }, `links/${seen.digest('hex')}`, words);
  }
}

/** Asks before rows and columns go that hold something from later. */
export function askAboutLater(db, ctx, work, revId, { goneRows, goneColumns, notes: had }, out) {
  const goes = [...had].filter(([row, [, after]]) => after !== null && work.row(row)?.note_id === after);
  if (goneRows.length === 0 && goneColumns.size === 0 && goes.length === 0) return;
  const state = stateAfter(db, work, revId, work.revId);
  const notes = notesSince(db, work.table, { ranges: goneRows, ids: goes.map(([, [, id]]) => id), revId });
  if (state.later + notes.length === 0) return;
  const seen = crypto.createHash('sha256');
  const see = (...what) => seen.update(JSON.stringify(what));
  let cells = changedSince(db, work, state, (row, col) => goneColumns.has(col) || isInRanges(goneRows, row), see);
  let settings = 0;
  for (const column of work.columns.filter((c) => goneColumns.has(c.col) && isShown(c))) {
    const filled = db
      .prepare(
        `SELECT row_id, ${column.col} FROM ${work.table}
         WHERE hidden_by IS NULL AND ${column.col} IS NOT NULL AND row_id BETWEEN ? AND ?`,
      )
      .raw();
    for (const range of joinRanges(state.added)) {
      for (const [row, value] of filled.iterate(...range)) {
        see(`${row}/${column.col}`, value);
        cells += 1;
      }
    }
    if (isChanged(column, state)) {
      see(column);
      settings += 1;
    }
  }
  see('notes', notes);
  if (cells + settings + notes.length === 0) return;
  refuseOthers(db, ctx, work.id, { after: revId, before: work.revId });
  const words = [...some(cells, 'cell'), ...some(settings, 'changed column'), ...noteWords(db, notes)];
  askSince(out, work, seen.digest('hex'), words);
}
