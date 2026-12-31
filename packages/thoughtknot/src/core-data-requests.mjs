// Everything that changes a data table goes through here (#3542). A call holds named requests. All of it is saved or none,
// it is one step of Undo, and each table that it changed gets one entry in the history. A call that is sent twice counts
// once, because its entry is named after who sent it and the id they gave it.
import { isGoing } from './core-data-empty.mjs';
import crypto from 'node:crypto';
import { addColumn, changeColumn, putBackColumn, removeColumn } from './core-data-column-requests.mjs';
import { RowNames, linksIn } from './core-data-links.mjs';
import { isByUser, itemsBack } from './core-data-log.mjs';
import { linkNote, renameNoteLinks } from './core-data-note-links.mjs';
import { noteForRow } from './core-data-notes.mjs';
import { takePaste, usedPaste } from './core-data-paste.mjs';
import { addRows, changeRows, columnsNamed, putBackRows, removeRows } from './core-data-rows.mjs';
import { LIMITS, createStore, dataTable, isShown } from './core-data-store.mjs';
import { TableWork, isDataEntry } from './core-data-work.mjs';
import { joinedTo } from './core-repo-groups.mjs';
import { wasUndone } from './core-repo-steps.mjs';
import { canonicalJson } from './core-repo-helpers.mjs';
import { placeItem } from './core-repo-move.mjs';
import { Refusal, isPlainObject } from './schema.mjs';

const MAX_REQUESTS = 50;
const MAX_TITLE = 300;
const ID = /^[\w.:-]{8,100}$/;
const SHORT_NAME = /^[a-z][a-z0-9_]{0,30}$/i;
const ON_A_TABLE = {
  add_column: addColumn,
  remove_column: removeColumn,
  put_back_column: putBackColumn,
  change_column: changeColumn,
  add_rows: addRows,
  remove_rows: removeRows,
  put_back_rows: putBackRows,
  change_rows: changeRows,
  note_for_row: noteForRow,
  link_note: linkNote,
  rename_note_links: renameNoteLinks,
};
const TAKES_ROWS = new Set(['add_rows', 'change_rows']);
const readId = (id) => {
  if (typeof id === 'string') return id;
  throw new Refusal('schema', 'in must be the id of a note.');
};
const shortly = (value) => (typeof value === 'string' ? value.slice(0, 100) : typeof value);
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

/** One call at work. It knows the tables that are open, and the short names that the call has given. */
class Run {
  constructor(repo, db, ctx) {
    Object.assign(this, {
      repo,
      db,
      ctx,
      open: new Map(),
      tables: new Map(),
      columns: new Map(),
      rowsNamed: new Set(),
      cells: 0,
      bytes: 0,
    });
  }

  work(ref) {
    const id = typeof ref === 'string' && ref.startsWith('$') ? this.tables.get(ref.slice(1)) : ref;
    if (typeof id !== 'string') throw new Refusal('not_found', `Table not found: ${shortly(ref)}`);
    if (!this.open.has(id)) this._open(id);
    return this.open.get(id);
  }

  _open(id, how) {
    const work = new TableWork(this.db, this.ctx, id, how);
    work.rowsNamed = this.rowsNamed;
    this.open.set(id, work);
    return work;
  }

  _name(names, name, value) {
    if (name === undefined) return;
    if (typeof name !== 'string' || !SHORT_NAME.test(name)) throw new Refusal('schema', 'as must be a short name.');
    if (names.has(name)) throw new Refusal('schema', `The short name ${name} is used twice.`);
    names.set(name, value);
  }

  nameColumn(work, as, column) {
    this._name(this.columns, as, { work, column });
  }

  /** A column that shows, by its id with the version of its kind, or by the short name it got in this call. */
  columnOf(work, ref) {
    if (typeof ref === 'string' && ref.startsWith('$')) {
      const named = this.columns.get(ref.slice(1));
      if (named?.work === work && isShown(named.column)) return named.column;
      throw new Refusal('not_found', `Column not found: ${ref}`);
    }
    const id = isPlainObject(ref) ? ref.id : ref;
    const column = typeof id === 'string' ? work.column(id) : null;
    if (!column) throw new Refusal('not_found', `Column not found: ${shortly(id)}`);
    if (!isShown(column)) {
      const what = work.isUser ? `The column "${column.header}" was removed.` : `Column not found: ${column.col}`;
      throw new Refusal('not_found', what);
    }
    if (isPlainObject(ref) && ref.kind_rev !== column.kind_rev) {
      throw new Refusal('conflict', `The kind of column "${column.header}" has changed. Read the table again.`);
    }
    return column;
  }

  columnsOf(work, refs) {
    // Values are read by the kind of their column, so a request that brings values has to say which kind it knew.
    for (const ref of Array.isArray(refs) ? refs : []) {
      if (isPlainObject(ref) || (typeof ref === 'string' && ref.startsWith('$'))) continue;
      throw new Refusal('schema', 'Name each column by its id and kind_rev.');
    }
    return columnsNamed(work, refs, (ref) => this.columnOf(work, ref));
  }

  createTable({ as, title: name, in: parentId = null, topic, columns = [] }, i) {
    const title = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim() : '';
    if (!title || title.length > MAX_TITLE) {
      throw new Refusal('schema', `A table needs a name of 1 to ${MAX_TITLE} characters.`);
    }
    if (!Array.isArray(columns) || !columns.every(isPlainObject))
      throw new Refusal('schema', 'columns must be a list.');
    this._needRoomForTable();
    const code = this.ctx.entry.slice(5, 29);
    const id = `data-${code}-${i}`;
    const gone = this.db.prepare(
      "SELECT 1 FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND op = 'purge'",
    );
    if (gone.get(id)) throw new Refusal('not_found', 'That table was removed for good.');
    const joined = joinedTo(this.repo, this.db);
    const ctx = { ...this.ctx, txId: this.ctx.entry };
    const parent = parentId === null ? null : joined.getNode(readId(parentId));
    if (parentId !== null && !parent) throw new Refusal('not_found', `Node not found: ${parentId}`);
    const properties = ctx.actorKind === 'ai' ? { source: 'ai' } : {};
    const area = parent?.topic ?? topic ?? 'workspace-main';
    joined.createNode({ id, role: 'element', kind: 'dataset', title, topic: area, properties_json: properties }, ctx);
    const table = `ds_${code}_${i}`;
    this.db
      .prepare(
        `INSERT INTO datasets (dataset_id, table_name, columns_json, created_at, next_row_id, next_col)
         VALUES (?, ?, '[]', ?, 1, 1)`,
      )
      .run(id, table, ctx.now);
    if (parent) placeItem(joined, { parent_id: parent.id, child_id: id }, ctx);
    this._name(this.tables, as, id);
    const work = this._open(id, { isNew: true });
    const made = columns.map((column) => addColumn(this, work, column).column);
    createStore(this.db, table, work.columns);
    work.isNew = false;
    work.names.live.set(id, work.columns);
    return { table: id, columns: made };
  }

  _needRoomForTable() {
    const all = this.db.prepare('SELECT COUNT(*) FROM datasets').pluck().get();
    if (all < LIMITS.tables) return;
    if (!isByUser(this.ctx.actorKind, this.ctx.actorId)) throw new Refusal('precondition', 'Limit reached.');
    const inBin = this.db
      .prepare('SELECT COUNT(*) FROM datasets JOIN nodes ON id = dataset_id WHERE deleted_at IS NOT NULL')
      .pluck()
      .get();
    const more = inBin > 0 ? ` ${inBin} of them are in the Bin, and emptying it makes room.` : '';
    throw new Refusal('precondition', `A vault can have ${LIMITS.tables} data tables, and has them.${more}`);
  }

  /** The history is only looked up for the rows that the call names. */
  nameRows(rows) {
    const had = this.rowsNamed.size;
    for (const one of Array.isArray(rows) ? rows : []) this.rowsNamed.add(one?.row);
    // What was read back of the history so far says nothing about the new ones.
    if (this.rowsNamed.size > had) for (const work of this.open.values()) work.writers = null;
  }

  /** Each cell that changes is kept twice in the history, so a call can change less than it can add. */
  changing(cells, bytes) {
    this.cells += cells;
    this.bytes += bytes;
    if (this.cells <= LIMITS.call_cells && this.bytes <= LIMITS.call_changes) return;
    const most = `${LIMITS.call_cells.toLocaleString('en')} cells, and 25 MB of values before and after`;
    throw new Refusal('precondition', `One step can change ${most}. Change fewer columns or rows at once.`);
  }

  do(request, i) {
    if (request.op === 'create_table') {
      const answer = this.createTable(request, i);
      return [this.work(answer.table), answer];
    }
    if (!Object.hasOwn(ON_A_TABLE, String(request.op))) {
      throw new Refusal('schema', `op must be create_table or one of ${Object.keys(ON_A_TABLE).join(', ')}.`);
    }
    const work = this.work(request.table);
    const fromPaste = TAKES_ROWS.has(request.op) && request.paste !== undefined;
    const rows = fromPaste ? takePaste(this.db, this.ctx, request.paste) : request.rows;
    if (request.op === 'change_rows') this.nameRows(rows);
    const answer = ON_A_TABLE[request.op](this, work, { ...request, rows }, i);
    if (fromPaste) usedPaste(this.db, this.ctx, request.paste.id, work.id);
    return [work, { table: work.id, ...answer }];
  }
}

function asJson(requests) {
  try {
    return canonicalJson(requests);
  } catch (err) {
    throw err instanceof RangeError ? new Refusal('schema', 'The requests are too deeply nested.') : err;
  }
}

function readCall(call) {
  const { request_id: id, requests } = isPlainObject(call) ? call : {};
  if (typeof id !== 'string' || !ID.test(id)) {
    throw new Refusal('schema', 'request_id must be 8 to 100 letters, digits or - _ . :');
  }
  if (!Array.isArray(requests) || requests.length === 0 || requests.length > MAX_REQUESTS) {
    throw new Refusal('schema', `requests must be a list of 1 to ${MAX_REQUESTS}.`);
  }
  if (!requests.every(isPlainObject)) throw new Refusal('schema', 'Each request must be an object with an op.');
  if (!requests.every(({ op }) => typeof op === 'string')) throw new Refusal('schema', 'op must be text.');
  const isValues = ({ op, rows }) => TAKES_ROWS.has(op) && Array.isArray(rows);
  const rows = requests.filter(isValues).reduce((sum, one) => sum + one.rows.length, 0);
  const content = asJson(requests);
  if (rows > LIMITS.call_rows || Buffer.byteLength(content) > LIMITS.call_bytes) {
    throw new Refusal(
      'precondition',
      `One call can hold ${LIMITS.call_rows} rows and 2 MB. Send a larger paste in parts.`,
    );
  }
  return { id, requests, content };
}

/** An answer without values, as it is kept for when the same call comes again. */
const withoutValues = ({ clashes, ...answer }) =>
  clashes ? { ...answer, clashes: clashes.map(({ now: _now, by: _by, ...one }) => one) } : answer;

/** A long answer is kept in pieces, and they are read the last first. */
function joined(piece, rest) {
  if (!rest) return piece;
  const out = { ...piece };
  for (const [key, value] of Object.entries(rest))
    out[key] = Array.isArray(piece[key]) ? [...piece[key], ...value] : value;
  return out;
}

/** What the links among the values of an answer say. */
const withLinks = (names, answer) =>
  answer.clashes ? { ...answer, ...linksIn(names, answer.clashes.map(({ now }) => now)) } : answer; // prettier-ignore

/** The answer that is kept has no values, so what a cell with a clash says now is read again for the user. */
const withNow =
  (db, { actorKind, actorId }) =>
  (answer) => {
    const isCell = ({ row, now }) => row !== undefined && now === undefined;
    if (!isByUser(actorKind, actorId)) return answer;
    // A table in the Bin, or one that is being removed for good, says nothing.
    const isHere = () =>
      db.prepare('SELECT deleted_at IS NULL FROM nodes WHERE id = ?').pluck().get(answer.table) === 1 &&
      !isGoing(db, answer.table);
    const data = answer.clashes?.some(isCell) && isHere() ? dataTable(db, answer.table) : null;
    if (!data) return answer;
    const names = new RowNames(db);
    const nowOf = ({ row, column: col }) => {
      const column = data.columns.find((c) => c.col === col);
      if (!isShown(column)) return null;
      const read = db.prepare(`SELECT ${column.col} FROM ${data.table} WHERE row_id = ? AND hidden_by IS NULL`);
      return names.read(column, read.pluck().get(row) ?? null);
    };
    return withLinks(names, { ...answer, clashes: answer.clashes.map((one) => (isCell(one) ? { ...one, now: nowOf(one) } : one)) }); // prettier-ignore
  };

function answeredBefore(db, ctx, entry, content) {
  const rows = db.prepare('SELECT * FROM revisions WHERE tx_id = ? ORDER BY rev_id').all(entry).filter(isDataEntry);
  if (rows.length === 0) return null;
  const answers = [];
  let changed = false;
  for (const row of rows) {
    changed ||= !JSON.parse(row.diff_json).still;
    if (JSON.parse(row.diff_json).request?.content !== content) {
      throw new Refusal('conflict', 'This request_id was used for something else.');
    }
    for (const item of itemsBack(db, row.record_id, row.rev_id)) {
      if (item.t === 'answer') answers[item.at] = joined(item.answer, answers[item.at]);
    }
  }
  return { entry, repeated: true, undone: wasUndone(db, entry), changed, answers: answers.map(withNow(db, ctx)) };
}

/** Another program was saving. Sending the same again is safe. */
export function orBusy(fn) {
  try {
    return fn();
  } catch (err) {
    throw /^SQLITE_(?:BUSY|LOCKED)/.test(String(err?.code)) ? new Refusal('unavailable', 'Busy, try again.') : err;
  }
}

/**
 * Carries out the requests of one call. `ctx` says who is asking. The routes decide who may ask at all, and until there is
 * a tool for assistants that is only the user.
 */
export function changeData(repo, call, ctx) {
  const { id, requests, content: text } = readCall(call);
  // Made with a key of the vault, so that it can't be used to guess a value that has been removed since.
  const content = crypto
    .createHmac('sha256', repo.studioDb.subkeys.blobIdKey)
    .update(`data-call:${text}`)
    .digest('hex');
  const entry = `data/${sha(canonicalJson([ctx.actorKind, ctx.actorId, id])).slice(0, 40)}`;
  return orBusy(
    () =>
      repo.studioDb.writeImmediate((db) => {
        const before = answeredBefore(db, ctx, entry, content);
        if (before) return before;
        const run = new Run(repo, db, { ...ctx, entry });
        requests.filter((one) => one.op === 'change_rows').forEach((one) => run.nameRows(one.rows));
        const answers = requests.map((request, at) => {
          const [work, answer] = run.do(request, at);
          work.writer.answer(at, withoutValues(answer));
          return withLinks(work.names, answer);
        });
        for (const work of run.open.values()) work.finish({ request: { content, tables: run.open.size } });
        const changed = [...run.open.values()].some((work) => work.changed);
        return { entry, repeated: false, changed, answers };
      }).result,
  );
}
