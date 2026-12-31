// Undo and redo for data tables (#3542). It changes only what that request changed. A value that was changed since is
// found cell by cell and shown to the user, and so is what others filled in on rows and columns that would go.
import { asWords, choiceBack, liveChoices, wasChoiceTouched } from './core-data-choices.mjs';
import { Writers, getSetting, isSame, itemsBack } from './core-data-log.mjs';
import { LIMITS, dataTable, isInRanges, isShown, joinRanges } from './core-data-store.mjs';
import { askAboutLater, isBy, some } from './core-data-undo-asks.mjs';
import { takeBackNotes } from './core-data-notes.mjs';
import { without } from './core-data-rows.mjs';
import { TableWork, isDataEntry, nameKey } from './core-data-work.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { CannotUndo } from './core-repo-undo-ink.mjs';

/** The screen shows this many values side by side. The others are counted. */
const SHOWN = 20;
const CELLS_AT_ONCE = 100_000;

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

const PARTS = { name: 'name', kind: 'kind', currency: 'currency', place: 'position', choice: 'choice' };

/** A setting in words. The number that puts a column in its place says nothing to the user. */
function settingWords(path, value, isNow) {
  if (path === 'place') return isNow ? 'Moved since' : 'Where it was';
  if (path.startsWith('choice/')) return value ? value.name : 'No choice';
  return value ?? 'None';
}

/** Whether a call showed a column that was in the Bin, and removed it again. */
function wasBoth({ made, set }, column) {
  const [before, after] = set.get('hidden_by') ?? [null, null];
  return !made && before !== null && after !== null && column?.hidden_by === after;
}

class TakingBack {
  constructor(work, entry, out) {
    Object.assign(this, { work, entry, out, differs: [], left: entry.gone });
  }

  /** What comes back is shown first, and what goes is hidden last, so that each value is set where it can be seen. */
  run(batches) {
    const { work, entry } = this;
    // Columns that were in the Bin before the call and after it, and were changed in between.
    this.wereShown = new Set(
      [...entry.columns].filter(([col, one]) => wasBoth(one, work.column(col))).map(([col]) => col),
    );
    this.left += takeBackNotes(work, entry);
    this.names = this.namesAfter();
    for (const [col, change] of entry.columns) this.column(work.column(col), change);
    const marks = [...entry.marks].filter(([row]) => !isInRanges(entry.added, row));
    this.marks(marks.filter(([, [before]]) => before === null));
    for (const rows of batches) for (const [row, cells] of rows) this.row(row, cells);
    this.marks(marks.filter(([, [before]]) => before !== null));
    this.hideAdded();
    for (const col of entry.goneColumns) this.hideColumn(work.column(col), entry.columns.get(col));
  }

  /**
   * The names of the columns that this changes and that will show. They are worked out against what will be there
   * after it, because two columns can have changed names. A column that would be one too many is not in the list.
   */
  namesAfter() {
    const { work, entry } = this;
    const stays = (c) => isShown(c) && !entry.goneColumns.has(c.col);
    const nameOf = (c) => {
      const name = entry.columns.get(c.col)?.set.get('name');
      return name && name[0] !== name[1] ? name : undefined;
    };
    let room = LIMITS.shown_columns - work.columns.filter(stays).length;
    const comes = work.columns.filter((c) => this.comesBack(c) && (room -= 1) >= 0);
    const renamed = [...work.columns.filter((c) => stays(c) && nameOf(c)), ...comes];
    const taken = new Set(work.columns.filter((c) => stays(c) && !nameOf(c)).map((c) => nameKey(c.header)));
    return new Map(renamed.map((c) => [c.col, freeOf(nameOf(c)?.[0] ?? c.header, taken)]));
  }

  comesBack(column) {
    const [before, after] = this.entry.columns.get(column.col)?.set.get('hidden_by') ?? [];
    return before === null && Boolean(after) && column.hidden_by === after;
  }

  canSet(column) {
    return Boolean(column) && (isShown(column) || this.wereShown.has(column.col));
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

  /** Puts the cells of one row back, each as `[col, before, after]`. The row is read and written once. */
  row(number, changed) {
    const { work, entry } = this;
    if (isInRanges(entry.added, number)) return;
    const cells = changed.filter(([col, before, after]) => before !== after && !entry.columns.get(col)?.made);
    const there = cells.filter(([col]) => this.canSet(work.column(col)));
    const cols = there.map(([col]) => col);
    const row = cols.length > 0 ? work.cellsOf(number, cols) : null;
    // It was in the Bin before the call and after it, and was changed in between.
    const [was = null, mark = null] = entry.marks.get(number) ?? [];
    const wasShown = was !== null && mark !== null && row?.hidden_by === mark;
    if (!row || (row.hidden_by !== null && !wasShown)) {
      this.left += cells.length;
      return;
    }
    this.left += cells.length - there.length;
    const set = [];
    for (const [col, before, after] of there) {
      const now = row[col];
      if (now === before) continue;
      if (now !== after) {
        // Its row or column goes, with what was put in it since. The user was asked about that already.
        if (entry.goneColumns.has(col) || isInRanges(entry.goneRows, number)) continue;
        const column = work.column(col);
        const words = { was: asWords(column, before), now: asWords(column, now) };
        this.differs.push({ key: `${number}/${col}`, row: number, path: `${column.header}, row ${number}`, ...words });
      }
      set.push([col, now, before]);
    }
    work.setCells(number, set);
  }

  column(column, { made, set }) {
    if (!column || made) return;
    const { work, entry } = this;
    const [before, after] = set.get('hidden_by') ?? [null, null];
    const name = this.names.get(column.col);
    if (before === null && after !== null) {
      if (name === undefined) {
        this.left += 1;
        return;
      }
      if (!set.has('name')) work.setColumn(column, [['name', name]]);
      work.setColumn(column, [['hidden_by', null]], 'columns_back');
    } else if (before !== null && after !== null && before !== after) {
      if (column.hidden_by !== after) this.left += 1;
      // It was put back and removed again, so it goes back to what had removed it first.
      else work.setColumn(column, [['hidden_by', before]]);
    }
    if (!this.canSet(column)) {
      if (!entry.goneColumns.has(column.col) && before === after) this.left += 1;
      return;
    }
    const changes = [...set].filter(([path, [a, b]]) => path !== 'hidden_by' && !isSame(a, b));
    const choices = changes.filter(([path]) => path.startsWith('choice/'));
    this.choices(column, choices);
    for (const [path, value] of this.fitting(column, changes)) this.setting(column, path, value, set.get(path)[1]);
  }

  /** The names of choices that come back, worked out against those that this leaves alone. */
  choices(column, changes) {
    // One that only got another place keeps the name it has now, unless it was removed since and comes back with this.
    const isBack = (path, before) => before && !getSetting(column, path);
    const renamed = changes.filter(([path, [before, after]]) => before?.name !== after?.name || isBack(path, before));
    const own = new Set(renamed.map(([path]) => path.slice(7)));
    const taken = new Set(liveChoices(column).filter((c) => !own.has(c.id)).map((c) => nameKey(c.name))); // prettier-ignore
    for (const [, was] of renamed) if (was[0]) was[0] = { ...was[0], name: freeOf(was[0].name, taken) };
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
    const goes = entry.goneColumns.has(column.col);
    const isChoice = path.startsWith('choice/') && Boolean(before && after && now);
    const value = isChoice
      ? choiceBack(before, after, now)
      : path === 'name' && !goes
        ? (this.names.get(column.col) ?? before)
        : before;
    if (isSame(now, value)) return;
    if (isChoice ? wasChoiceTouched(before, after, now) : !isSame(now, after)) {
      if (goes) return;
      const part = `${column.header}, ${PARTS[path.split('/')[0]]}`;
      const words = { was: settingWords(path, before, false), now: settingWords(path, now, true) };
      this.differs.push({ key: `${column.col}/${path}`, path: part, ...words });
    }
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
    out.clashes.push(...differs.slice(0, SHOWN).map((one) => ({ ...of, id: one.key, ...one })));
    if (differs.length <= SHOWN) return;
    const rest = differs.slice(SHOWN);
    // What the user agreed to is checked again later, so the values that are only counted are in this too.
    out.clashes.push({ ...of, id: sha256Canonical(rest), path: 'more', was: '', now: `and ${rest.length} more` });
  }
}

/** The name, or the name with a number when it is taken. From then on it is taken itself. */
function freeOf(name, taken) {
  let free = name;
  for (let n = 2; taken.has(nameKey(free)); n += 1) free = `${name} ${n}`;
  taken.add(nameKey(free));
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

/** The same cells by row, some at a time, as maps of a row number to its cells. */
function* rowsOf(items) {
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
  const work = new TableWork(db, ctx, id);
  const entry = readEntry(db, id, revId);
  askAboutLater(db, ctx, work, revId, entry, out);
  const taking = new TakingBack(work, entry, out);
  const { twice = false } = JSON.parse(revision.diff_json);
  taking.run(rowsOf(cellsOf(db, id, revId, twice)));
  taking.report(ctx);
  if (!work.finish() && taking.left > 0)
    out.why = 'What it changed is in the Bin, was removed for good, or was changed again since.';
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
  ['notes', 'Made a note for', 'row', 'in'],
  ['notes_off', 'Took the note off', 'row', 'in'],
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
