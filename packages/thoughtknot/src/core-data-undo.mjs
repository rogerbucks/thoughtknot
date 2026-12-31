// Undo and redo for data tables (#3542). It changes only what that request changed. A value that was changed since is
// found cell by cell and shown to the user, and so is what others filled in on rows and columns that would go.
import { Writers, entriesBack, getSetting, isSame, itemsBack, lastEntry, stateAfter } from './core-data-log.mjs';
import { LIMITS, dataTable, isInRanges, isShown, joinRanges } from './core-data-store.mjs';
import { without } from './core-data-rows.mjs';
import { TableWork, isDataEntry } from './core-data-work.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { CannotUndo } from './core-repo-undo-ink.mjs';

/** The screen shows this many values side by side. The others are counted. */
const SHOWN = 20;

const some = (n, one, many = `${one}s`) => (n > 0 ? [`${n.toLocaleString('en')} ${n === 1 ? one : many}`] : []);
const isBy = (ctx, kind, id) => kind === ctx.actorKind && id === ctx.actorId;

/** An assistant can't take back what someone else has built on. */
function refuseOthers(db, ctx, id, range) {
  if (ctx.actorKind === 'human') return;
  for (const { actor_kind: kind, actor_id: by } of entriesBack(db, id, range)) {
    if (!isBy(ctx, kind, by)) throw new CannotUndo('Someone else has changed it since.');
  }
}

/** The user agrees to what is there now, so `last`, the last change of the table, is part of what they agree to. */
const askSince = (out, node, last, words) =>
  out.clashes.push({
    ...{ path: 'added_since', was: 'Not there yet', now: words.join(', ') },
    ...{ table: 'nodes', id: `${node.id}@${last}`, node: node.id, title: node.title },
  });

/** Before a table that was added goes to the bin: what was put in it since. */
export function askAboutTable(db, ctx, node, revisions, out) {
  const data = dataTable(db, node.id);
  if (!data) return;
  const own = revisions.findLast((r) => isDataEntry(r) && r.record_id === node.id);
  const revId = own?.rev_id ?? revisions.at(-1).rev_id;
  const state = stateAfter(db, data, revId);
  if (state.later === 0) return;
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
  words.push(...some(settings, 'changed column'));
  if (words.length > 0) askSince(out, node, lastEntry(db, node.id), words);
}

/** Whether a setting of a column is different now, other than where the column is. */
function isChanged(column, state) {
  const { kind_rev: _a, place: _b, ...now } = column;
  const { kind_rev: _c, place: _d, ...then } = state.columns.get(column.col) ?? {};
  return !isSame(now, then);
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

/** One value for each thing that an entry changed more than once: what it was before the first, and after the last. */
function foldIn(map, key, before, after) {
  const known = map.get(key);
  if (known) known[0] = before;
  else map.set(key, [before, after]);
}

/** What one entry changed other than cells. */
function readEntry(db, id, revId) {
  const marks = new Map();
  const columns = new Map();
  const added = [];
  for (const item of itemsBack(db, id, revId)) {
    if (item.t === 'add') added.push(...item.rows);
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
  const isGone = ({ made, set }) => (set.get('hidden_by') ?? (made ? [0, null] : [0, 0]))[1] === null;
  const goes = [...marks].filter(([, [before, after]]) => after === null && before !== null);
  return {
    marks,
    columns,
    added: joinRanges(added),
    // What goes when this is taken back: the rows and columns that it added or put back.
    goneRows: joinRanges([...added, ...goes.map(([row]) => [row, row])]),
    goneColumns: new Set([...columns].filter(([, one]) => isGone(one)).map(([col]) => col)),
  };
}

/** Asks before rows and columns go that hold something from later. */
function askAboutLater(db, ctx, work, revId, { goneRows, goneColumns }, out) {
  if (goneRows.length === 0 && goneColumns.size === 0) return;
  const state = stateAfter(db, work, revId, work.revId);
  if (state.later === 0) return;
  let cells = changedSince(db, work, state, (row, col) => goneColumns.has(col) || isInRanges(goneRows, row));
  let settings = 0;
  for (const column of work.columns.filter((c) => goneColumns.has(c.col) && isShown(c))) {
    const filled = db.prepare(
      `SELECT COUNT(${column.col}) FROM ${work.table} WHERE hidden_by IS NULL AND row_id BETWEEN ? AND ?`,
    );
    for (const range of joinRanges(state.added)) cells += filled.pluck().get(...range);
    if (isChanged(column, state)) settings += 1;
  }
  if (cells + settings === 0) return;
  refuseOthers(db, ctx, work.id, { after: revId, before: work.revId });
  askSince(out, work, work.last, [...some(cells, 'cell'), ...some(settings, 'changed column')]);
}

const PARTS = { name: 'name', kind: 'kind', currency: 'currency', place: 'position', choice: 'choice' };

/** A setting in words. The number that puts a column in its place says nothing to the user. */
function settingWords(path, value, isNow) {
  if (path === 'place') return isNow ? 'Moved since' : 'Where it was';
  if (path.startsWith('choice/')) return value ? value.name : 'No choice';
  return value ?? 'None';
}

class TakingBack {
  constructor(work, entry, out) {
    Object.assign(this, { work, entry, out, differs: [], left: 0 });
  }

  /** What comes back is shown first, and what goes is hidden last, so that each value is set where it can be seen. */
  run(cells) {
    const { work, entry } = this;
    for (const [col, change] of entry.columns) this.column(work.column(col), change);
    const marks = [...entry.marks].filter(([row]) => !isInRanges(entry.added, row));
    this.marks(marks.filter(([, [before]]) => before === null));
    for (const { col, rows, before, after } of cells) {
      for (let i = rows.length - 1; i >= 0; i -= 1) this.cell(col, rows[i], before[i], after[i]);
    }
    this.marks(marks.filter(([, [before]]) => before !== null));
    this.hideAdded();
    for (const col of entry.goneColumns) this.hideColumn(work.column(col), entry.columns.get(col));
  }

  leftOf(ranges, done) {
    return ranges.reduce((sum, [from, to]) => sum + to - from + 1, 0) - done;
  }

  /** A row goes back to what had hidden it before, unless another change has hidden or shown it since. */
  marks(rows) {
    const groups = new Map();
    for (const [row, [before, after]] of rows) {
      if (before === after) continue;
      const key = `${before}/${after}`;
      if (!groups.has(key)) groups.set(key, { before, after, ranges: [] });
      groups.get(key).ranges.push([row, row]);
    }
    for (const { before, after, ranges } of groups.values()) {
      const joined = joinRanges(ranges);
      const done = this.work.mark(joined, after, before, before === null ? 'rows_back' : 'rows_removed');
      this.left += this.leftOf(joined, done);
    }
  }

  hideAdded() {
    const { work, entry } = this;
    // Those that it removed again itself are gone already.
    const isGone = (row) => (entry.marks.get(row)?.[1] ?? null) !== null;
    const own = [...entry.marks.keys()].filter((row) => isInRanges(entry.added, row) && isGone(row));
    const goes = without(entry.added, own.sort((a, b) => a - b)); // prettier-ignore
    this.left += this.leftOf(goes, work.mark(goes, null, work.revId, 'rows_removed'));
  }

  cell(col, number, before, after) {
    const { work, entry } = this;
    const column = work.column(col);
    if (before === after || entry.columns.get(col)?.made || isInRanges(entry.added, number)) return;
    const row = work.row(number);
    if (!row || row.hidden_by !== null || !column || !isShown(column)) {
      this.left += 1;
      return;
    }
    const now = row[col];
    if (now === before) return;
    if (now !== after) {
      // Its row or column goes, with what was put in it since. The user was asked about that already.
      if (entry.goneColumns.has(col) || isInRanges(entry.goneRows, number)) return;
      this.differs.push({
        key: `${number}/${col}`,
        row: number,
        path: `${column.header}, row ${number}`,
        was: before,
        now,
      });
    }
    work.setCells(number, [[col, now, before]]);
  }

  column(column, { made, set }) {
    if (!column || made) return;
    const { work } = this;
    const [before, after] = set.get('hidden_by') ?? [column.hidden_by, column.hidden_by];
    const comesBack = before === null && after !== null;
    if (comesBack) {
      const isFull = work.columns.filter(isShown).length >= LIMITS.shown_columns;
      if (column.hidden_by !== after || isFull) {
        this.left += 1;
        return;
      }
      work.setColumn(column, [['name', work.freeName(column.header, column)], ['hidden_by', null]], 'columns_back'); // prettier-ignore
    } else if (!isShown(column)) {
      this.left += set.size > 0 ? 1 : 0;
      return;
    }
    const changes = [...set].filter(([path, [a, b]]) => path !== 'hidden_by' && !isSame(a, b));
    for (const [path, value] of this.fitting(column, changes)) this.setting(column, path, value, set.get(path)[1]);
  }

  /** Money always has a currency, so a change that would leave it without one is left out. */
  fitting(column, changes) {
    const to = new Map(changes.map(([path, [before]]) => [path, before]));
    const becomes = (path) => (to.has(path) ? to.get(path) : getSetting(column, path));
    for (const path of ['currency', 'kind']) {
      if (becomes('kind') === 'money' && becomes('currency') === null && to.delete(path)) this.left += 1;
    }
    return to;
  }

  setting(column, path, before, after) {
    const { work, entry } = this;
    const now = structuredClone(getSetting(column, path));
    if (isSame(now, before)) return;
    const goes = entry.goneColumns.has(column.col);
    if (!isSame(now, after)) {
      if (goes) return;
      const part = `${column.header}, ${PARTS[path.split('/')[0]]}`;
      const words = { was: settingWords(path, before, false), now: settingWords(path, now, true) };
      this.differs.push({ key: `${column.col}/${path}`, path: part, ...words });
    }
    let value = before;
    if (path === 'name' && !goes) value = work.freeName(before, column);
    if (path.startsWith('choice/') && before)
      value = { ...before, name: freeChoice(column, path.slice(7), before.name) };
    work.setColumn(column, [[path, value]]);
  }

  hideColumn(column, { made, set }) {
    if (!column) return;
    const mark = made ? this.work.revId : set.get('hidden_by')[0];
    if (isShown(column)) this.work.setColumn(column, [['hidden_by', mark]], 'columns_removed');
    else this.left += 1;
  }

  /** Tells the user which values differ. An assistant can only take back its own. */
  report(ctx) {
    const { differs, out, work } = this;
    out.left = (out.left ?? 0) + this.left;
    if (differs.length === 0) return;
    if (ctx.actorKind !== 'human') {
      const rows = new Set(differs.map((one) => one.row));
      const writers = new Writers(work.db, work.id, { before: work.revId, rows });
      const isOwn = ({ key, row = null }) => {
        const by = writers.of(key, row);
        return by !== null && isBy(ctx, by.kind, by.id);
      };
      if (!differs.every(isOwn)) throw new CannotUndo('Someone else has changed it since.');
    }
    const of = { table: 'datasets', node: work.id, title: work.title };
    out.clashes.push(...differs.slice(0, SHOWN).map((one) => ({ ...of, id: `${one.key}@${work.last}`, ...one })));
    if (differs.length <= SHOWN) return;
    const rest = differs.slice(SHOWN);
    // What the user agreed to is checked again later, so the values that are only counted are in this too.
    out.clashes.push({ ...of, id: sha256Canonical(rest), path: 'more', was: '', now: `and ${rest.length} more` });
  }
}

function freeChoice(column, id, name) {
  const taken = new Set(column.choices.filter((c) => c.id !== id).map((c) => c.name.toLowerCase()));
  let free = name;
  for (let n = 2; taken.has(free.toLowerCase()); n += 1) free = `${name} ${n}`;
  return free;
}

/** The cells that an entry changed. Only a call that changed one twice needs them all at once. */
function* cellsOf(db, id, revId, twice) {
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

/** Takes back what one entry changed in one table. */
export function takeBackData(db, ctx, revision, out) {
  const { record_id: id, rev_id: revId } = revision;
  const node = db.prepare('SELECT title, deleted_at FROM nodes WHERE id = ?').get(id);
  if (!node || node.deleted_at !== null || !dataTable(db, id)) {
    // The entry can be about other tables too, and they can still go back.
    out.left = (out.left ?? 0) + 1;
    out.why = node ? `"${node.title || 'Untitled'}" is in the Bin.` : 'It was removed for good.';
    return;
  }
  const last = lastEntry(db, id);
  const work = new TableWork(db, ctx, id);
  work.last = last;
  const entry = readEntry(db, id, revId);
  askAboutLater(db, ctx, work, revId, entry, out);
  const taking = new TakingBack(work, entry, out);
  const { twice = false } = JSON.parse(revision.diff_json);
  taking.run(cellsOf(db, id, revId, twice));
  taking.report(ctx);
  if (!work.finish() && taking.left > 0) out.why = 'What it changed is in the Bin, or was changed again since.';
}

/** Tables that were removed for good are gone from the log too, so an entry says how many it was about. */
export function leftGone(revisions, out) {
  const data = revisions.filter(isDataEntry);
  const all = data.length > 0 ? (JSON.parse(data[0].diff_json).request?.tables ?? 0) : 0;
  out.left = (out.left ?? 0) + Math.max(0, all - data.length);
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

/** What an entry did to these tables, such as `Added 4,120 rows to`. The name of the table comes after it. */
export function dataWords(rows) {
  const all = rows.map((row) => JSON.parse(row.diff_json).counts ?? {});
  const total = (what) => all.reduce((sum, counts) => sum + (counts[what] ?? 0), 0);
  const did = DID.filter(([what]) => total(what) > 0);
  const where = rows.length > 1 ? ` ${some(rows.length, 'table')}` : '';
  // Values that came with new rows or a new column are part of adding them.
  if (did.length !== 1) return `Changed${where}`;
  const [[what, verb, one, on]] = did;
  return `${verb} ${some(total(what), one)} ${on}${where}`;
}

/** Whether an entry changed something that can be taken back. */
export const didSomething = (diff) => diff.v === 1 && DID.some(([what]) => diff.counts?.[what] > 0);
