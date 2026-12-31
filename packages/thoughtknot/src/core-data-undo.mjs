// Undo and redo for data tables (#3542). It changes only what that request changed. A value that was changed since is
// found cell by cell and shown to the user, and so is what others filled in on rows and columns that would go.
import { choiceBack, liveChoices, wasChoiceTouched } from './core-data-choices.mjs';
import { needNames, settleLinks } from './core-data-links.mjs';
import { Writers, getSetting, isSame } from './core-data-log.mjs';
import { LIMITS, dataTable, isInRanges, isShown, joinRanges } from './core-data-store.mjs';
import { askAboutLater, isBy, some } from './core-data-undo-asks.mjs';
import { PARTS, cellsOf, readEntry, rowsOf, settingWords } from './core-data-undo-entry.mjs';
import { takeBackNotes } from './core-data-notes.mjs';
import { without } from './core-data-rows.mjs';
import { isRef } from '../web/row-links.js';
import { TableWork, isDataEntry, nameKey } from './core-data-work.mjs';
import { sha256Canonical } from './core-repo-helpers.mjs';
import { CannotUndo } from './core-repo-undo-ink.mjs';

/** The screen shows this many values side by side. The others are counted. */
const SHOWN = 20;

/** Whether a call showed a column that was in the Bin, and removed it again. */
function wasBoth({ made, set }, column) {
  const [before, after] = set.get('hidden_by') ?? [null, null];
  return !made && before !== null && after !== null && column?.hidden_by === after;
}

/** Whether a cell still says what it said. A link where there were words is something that the user picked. */
const isUntouched = (names, column, now, then) =>
  now === then || (!isRef(now) && !isRef(then) && names.isSame(column, now, then));

class TakingBack {
  constructor(work, entry, out, revId) {
    Object.assign(this, { work, entry, out, revId, differs: [], left: entry.gone, links: [] });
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
    // The names are worked out once. A table that links to itself would be read again for each row.
    work.names.hold(true);
    for (const rows of batches) for (const [row, cells] of rows) this.row(row, cells);
    work.names.hold(false);
    this.marks(marks.filter(([, [before]]) => before !== null));
    this.hideAdded();
    for (const col of entry.goneColumns) this.hideColumn(work.column(col), entry.columns.get(col));
    this.settle();
    this.unround();
  }

  /** What was filled in since, while a column was a link or was none, is made to fit the kind that it has again. */
  settle() {
    const { work, entry } = this;
    for (const col of entry.columns.keys()) {
      const column = work.column(col);
      if (!this.isConverted(col) || !column || !isShown(column)) continue;
      // Such a cell can have changed in this step already, so undoing this one has to look at each cell as a whole.
      if (settleLinks(work, column).size > 0) work.twice = true;
    }
  }

  /** A link that came back stays away where the row would now get its name from itself. */
  unround() {
    const { work, entry, links } = this;
    const round = links.filter(({ row, col, before }) => work.names.isRound(before, { table: work.id, row, col }));
    for (const { row, col, before, now } of round) {
      if (work.cellsOf(row, [col])?.[col] !== before || !work.names.isRound(before, { table: work.id, row, col })) continue; // prettier-ignore
      work.setCells(row, [[col, before, now]]);
      work.twice = true;
      this.left += 1;
    }
    for (const [col, { set }] of entry.columns) if (set.get('names')?.[0]) needNames(work, work.column(col));
  }

  /** The columns that became another kind of value after the entry. Only their values have to be made to fit. */
  get convertedSince() {
    const { db, id, revId } = this.work;
    this.since ??= new Set(
      db
        .prepare(
          `SELECT DISTINCT json_extract(c.value, '$.col') FROM data_changes, json_each(changes_json) c
           WHERE dataset_id = ? AND rev_id > ? AND rev_id < ? AND kind = 'change'
             AND (instr(changes_json, '"kind"') OR instr(changes_json, '"table"'))
             AND json_extract(c.value, '$.t') = 'col' AND EXISTS (SELECT 1 FROM json_each(c.value, '$.set') s
               WHERE json_extract(s.value, '$[0]') IN ('kind', 'table'))`,
        )
        .pluck()
        .all(id, this.revId, revId),
    );
    return this.since;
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
      const done =
        before === null ? this.work.mark(joined, after, null, 'rows_back') : this.hide(joined, after, before);
      this.left += this.leftOf(joined, done);
    }
  }

  /** Hides rows, and keeps which, because others can point to them. */
  hide(ranges, was, mark) {
    const { work, out } = this;
    const done = work.mark(ranges, was, mark, 'rows_removed');
    if (done > 0) out.hidden?.push({ id: work.id, title: work.title, rows: ranges, mark, revId: this.revId });
    return done;
  }

  hideAdded() {
    const { work, entry } = this;
    // Those that it removed again itself are gone already.
    const isGone = (row) => (entry.marks.get(row)?.[1] ?? null) !== null;
    const own = [...entry.marks.keys()].filter((row) => isInRanges(entry.added, row) && isGone(row));
    const goes = without(entry.added, own.sort((a, b) => a - b)); // prettier-ignore
    this.left += this.leftOf(goes, this.hide(goes, null, work.revId));
  }

  isConverted(col) {
    const set = this.entry.columns.get(col)?.set;
    return Boolean(set?.has('kind') || set?.has('table'));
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
    const isHidden = row && row.hidden_by !== null && !wasShown;
    // A row that is in the Bin changed with its column, and goes back with it.
    const sets = isHidden ? there.filter(([col]) => this.isConverted(col)) : there;
    if (!row || sets.length === 0) {
      this.left += cells.length;
      return;
    }
    this.left += cells.length - sets.length;
    const set = [];
    for (const [col, was, after] of sets) {
      const now = row[col];
      const column = work.column(col);
      // The column can have become a link since, or it was one then.
      const at = { table: work.id, row: number, col };
      const fit = (value) => (this.convertedSince.has(col) ? work.names.fitted(column, value, at) : value);
      const before = fit(was);
      if (now === before) continue;
      // A link to a row that was removed for good says less than what is there.
      if (now !== null && isRef(before) && work.names.about(before).state === 'gone') {
        this.left += 1;
        continue;
      }
      if (![after, fit(after)].some((then) => isUntouched(work.names, column, now, then))) {
        // Its row or column goes, with what was put in it since. The user was asked about that already.
        if (entry.goneColumns.has(col) || isInRanges(entry.goneRows, number)) continue;
        const words = { was: work.names.words(column, before), now: work.names.words(column, now) };
        this.differs.push({ key: `${number}/${col}`, row: number, path: `${column.header}, row ${number}`, ...words });
      }
      set.push([col, now, before]);
      if (isRef(before)) this.links.push({ row: number, col, before, now });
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
      const words = {
        was: settingWords(work.names, path, before, false),
        now: settingWords(work.names, path, now, true),
      };
      this.differs.push({ key: `${column.col}/${path}`, path: part, ...words });
    }
    if (path === 'names' && value) {
      // Another column was picked since, and that one stays.
      const named = work.columns.find((c) => c.settings.names);
      if (named && !entry.columns.get(named.col)?.set.get('names')?.[1]) {
        this.left += 1;
        return;
      }
      for (const c of work.columns) if (c !== column && c.settings.names) work.setColumn(c, [['names', null]], null);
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
  const taking = new TakingBack(work, entry, out, revId);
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
