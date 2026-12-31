// Undo and redo for data tables (#3542). It changes only what that request changed. A value that was changed since is
// found cell by cell and shown to the user, and so is what others filled in on rows and columns that would go.
import { entriesAfter, getSetting, isSame, itemsBack, lastWriters, stateAfter } from './core-data-log.mjs';
import { dataTable, isInRanges, isShown, joinRanges } from './core-data-store.mjs';
import { TableWork, isDataEntry } from './core-data-work.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { CannotUndo } from './core-repo-undo-ink.mjs';

/** The screen shows this many values side by side. The others are counted. */
const SHOWN = 20;

const some = (n, one, many = `${one}s`) => (n > 0 ? [`${n.toLocaleString('en')} ${n === 1 ? one : many}`] : []);
const isMe = (ctx, entry) => entry.actor_kind === ctx.actorKind && entry.actor_id === ctx.actorId;

/** An assistant can't take back what someone else has built on. */
function refuseOthers(db, ctx, id, revId) {
  if (ctx.actorKind === 'human' || entriesAfter(db, id, revId).every((entry) => isMe(ctx, entry))) return;
  throw new CannotUndo('Someone else has changed it since.');
}

const askSince = (out, node, words) =>
  out.clashes.push({
    ...{ path: 'added_since', was: 'Not there yet', now: words.join(', ') },
    ...{ table: 'nodes', id: node.id, node: node.id, title: node.title },
  });

/** Before a table that was added goes to the bin: what was put in it since. */
export function askAboutTable(db, ctx, node, revisions, out) {
  const data = dataTable(db, node.id);
  if (!data) return;
  const own = revisions.findLast((r) => isDataEntry(r) && r.record_id === node.id);
  const revId = own?.rev_id ?? revisions.at(-1).rev_id;
  const state = stateAfter(db, data, revId);
  if (state.entries.length === 0) return;
  refuseOthers(db, ctx, node.id, revId);
  const showing = db
    .prepare(`SELECT COUNT(*) FROM ${data.table} WHERE hidden_by IS NULL AND row_id BETWEEN ? AND ?`)
    .pluck();
  const rows = joinRanges(state.added).reduce((sum, range) => sum + showing.get(...range), 0);
  const cells = changedSince(db, data, state, () => true);
  const columns = data.columns.filter((c) => isShown(c) && !state.columns.has(c.col)).length;
  const words = [...some(rows, 'row'), ...some(columns, 'column'), ...some(cells, 'cell')];
  if (words.length > 0) askSince(out, node, words);
}

/** How many cells that show say something else than they did then. `goes` picks the cells, by row and column. */
function changedSince(db, { table, columns }, state, goes) {
  let count = 0;
  const added = joinRanges(state.added);
  for (const { col } of columns.filter(isShown)) {
    const then = state.cells.get(col);
    if (!then) continue;
    const read = db.prepare(`SELECT ${col} AS value, hidden_by FROM ${table} WHERE row_id = ?`);
    for (const [row, was] of then) {
      if (!goes(row, col) || isInRanges(added, row)) continue;
      const now = read.get(row);
      if (now && now.hidden_by === null && now.value !== was) count += 1;
    }
  }
  return count;
}

/** Asks before rows and columns go that hold something from later. */
function askAboutLater(db, ctx, work, revision, items, out) {
  const rows = joinRanges(
    items.flatMap((item) => {
      if (item.t === 'add') return item.rows;
      return item.t === 'marks' ? item.rows.filter(([, , , after]) => after === null).map(([a, b]) => [a, b]) : [];
    }),
  );
  const isMade = (item) => item.made || item.set.some(([path, , after]) => path === 'hidden_by' && after === null);
  const cols = new Set(items.filter((item) => item.t === 'col' && isMade(item)).map((item) => item.col));
  if (rows.length === 0 && cols.size === 0) return;
  const state = stateAfter(db, work, revision.rev_id);
  if (state.entries.length === 0) return;
  let cells = changedSince(db, work, state, (row, col) => cols.has(col) || isInRanges(rows, row));
  let settings = 0;
  for (const column of work.columns.filter((c) => cols.has(c.col) && isShown(c))) {
    const filled = db.prepare(
      `SELECT COUNT(${column.col}) FROM ${work.table} WHERE hidden_by IS NULL AND row_id BETWEEN ? AND ?`,
    );
    for (const range of joinRanges(state.added)) cells += filled.pluck().get(...range);
    const { kind_rev: _a, place: _b, ...now } = column;
    const { kind_rev: _c, place: _d, ...then } = state.columns.get(column.col) ?? {};
    if (!isSame(now, then)) settings += 1;
  }
  if (cells + settings === 0) return;
  refuseOthers(db, ctx, work.id, revision.rev_id);
  askSince(out, work, [...some(cells, 'cell'), ...some(settings, 'changed column')]);
}

class TakingBack {
  constructor(work, out) {
    Object.assign(this, { work, out, differs: [], left: 0 });
  }

  item(item) {
    const { work } = this;
    if (item.t === 'add') this.left += this.leftOf(item.rows, work.mark(item.rows, null, work.revId, 'rows_removed'));
    if (item.t === 'marks') this.marks(item.rows);
    if (item.t === 'cells') for (let i = item.rows.length - 1; i >= 0; i -= 1) this.cell(item, i);
    if (item.t === 'col') this.column(item);
  }

  leftOf(ranges, done) {
    return ranges.reduce((sum, [from, to]) => sum + to - from + 1, 0) - done;
  }

  /** A row goes back to what had hidden it before, unless another change has hidden or shown it since. */
  marks(rows) {
    const groups = new Map();
    for (const [from, to, before, after] of rows) {
      const key = `${before}/${after}`;
      if (!groups.has(key)) groups.set(key, { before, after, ranges: [] });
      groups.get(key).ranges.push([from, to]);
    }
    for (const { before, after, ranges } of groups.values()) {
      const done = this.work.mark(ranges, after, before, before === null ? 'rows_back' : 'rows_removed');
      this.left += this.leftOf(ranges, done);
    }
  }

  cell({ col, rows, before, after }, i) {
    const { work } = this;
    const row = work.row(rows[i]);
    const column = work.column(col);
    if (!row || row.hidden_by !== null || !column || !isShown(column)) {
      this.left += 1;
      return;
    }
    const now = row[column.col];
    if (now === before[i]) return;
    if (now !== after[i]) {
      this.differs.push({ key: `${rows[i]}/${col}`, path: `${column.header}, row ${rows[i]}`, was: before[i], now });
    }
    work.setCell(column.col, rows[i], now, before[i]);
  }

  column({ col, made, set }) {
    const { work } = this;
    const column = work.column(col);
    if (!column) return;
    for (const [path, before, after] of [...set].reverse()) {
      const now = structuredClone(getSetting(column, path));
      if (path === 'hidden_by') {
        if (!isSame(now, after)) this.left += 1;
        else {
          const name = before === null ? [['name', work.freeName(column.header, column)]] : [];
          work.setColumn(column, [...name, [path, before]], before === null ? 'columns_back' : 'columns_removed');
        }
      } else if (!isShown(column)) this.left += 1;
      else if (!isSame(now, before)) {
        const text = (value) => (value && typeof value === 'object' ? value.name : value);
        if (!isSame(now, after)) {
          const what = `${column.header}, ${path.split('/')[0]}`;
          this.differs.push({ key: `${col}/${path}`, path: what, was: text(before), now: text(now) });
        }
        work.setColumn(column, [[path, path === 'name' ? work.freeName(before, column) : before]]);
      }
    }
    if (made && isShown(column)) work.setColumn(column, [['hidden_by', work.revId]], 'columns_removed');
  }

  /** Tells the user which values differ. An assistant can only take back its own. */
  report(ctx, writers) {
    const { differs, out, work } = this;
    out.left = (out.left ?? 0) + this.left;
    if (differs.length === 0) return;
    if (ctx.actorKind !== 'human' && differs.some(({ key }) => !isMeBy(ctx, writers.get(key)))) {
      throw new CannotUndo('Someone else has changed it since.');
    }
    const of = { table: 'datasets', node: work.id, title: work.title };
    out.clashes.push(...differs.slice(0, SHOWN).map((one) => ({ ...of, id: one.key, ...one })));
    if (differs.length <= SHOWN) return;
    const rest = differs.slice(SHOWN);
    // What the user agreed to is checked again later, so the values that are only counted are in this too.
    out.clashes.push({ ...of, id: sha256Canonical(rest), path: 'more', was: '', now: `and ${rest.length} more` });
  }
}

const isMeBy = (ctx, writer) => writer?.kind === ctx.actorKind && writer?.id === ctx.actorId;

/** Takes back what one entry changed in one table. */
export function takeBackData(db, ctx, revision, out) {
  const { record_id: id, rev_id: revId } = revision;
  const node = db.prepare('SELECT title, deleted_at FROM nodes WHERE id = ?').get(id);
  if (!node || !dataTable(db, id)) throw new CannotUndo('It was removed for good.');
  if (node.deleted_at !== null) throw new CannotUndo(`"${node.title || 'Untitled'}" is no longer there.`);
  const work = new TableWork(db, ctx, id);
  const heads = [];
  for (const item of itemsBack(db, id, revId)) if (['add', 'marks', 'col'].includes(item.t)) heads.push(item);
  askAboutLater(db, ctx, work, revision, heads, out);
  const taking = new TakingBack(work, out);
  for (const item of itemsBack(db, id, revId)) taking.item(item);
  const isAssistant = ctx.actorKind !== 'human';
  const writers = isAssistant ? lastWriters(db, id, taking.differs.map(({ key }) => key)) : new Map(); // prettier-ignore
  taking.report(ctx, writers);
  if (!work.finish() && taking.left > 0) out.why = 'What it changed is in the Bin, or was changed again since.';
}

const DID = [
  ['rows_added', 'Added', 'row', 'to'],
  ['rows_removed', 'Removed', 'row', 'from'],
  ['rows_back', 'Put back', 'row', 'in'],
  ['columns_added', 'Added', 'column', 'to'],
  ['columns_removed', 'Removed', 'column', 'from'],
  ['columns_back', 'Put back', 'column', 'in'],
  ['cells', 'Changed', 'cell', 'in'],
  ['settings', 'Changed', 'column', 'of'],
];

/** What an entry did, such as `Added 4,120 rows to`. The name of the table comes after it. */
export function dataWords(diff) {
  const counts = diff.counts ?? {};
  const did = DID.filter(([what]) => counts[what] > 0);
  // Values that came with new rows or a new column are part of adding them.
  if (did.length !== 1) return 'Changed';
  const [[what, verb, one, on]] = did;
  return `${verb} ${some(counts[what], one)} ${on}`;
}

/** Whether an entry changed something that can be taken back. */
export const didSomething = (diff) => diff.v === 1 && DID.some(([what]) => diff.counts?.[what] > 0);
