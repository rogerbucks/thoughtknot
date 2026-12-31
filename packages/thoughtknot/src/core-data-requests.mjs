// Everything that changes a data table goes through here (#3542). A call holds named requests. All of it is saved or none,
// it is one step of Undo, and each table that it changed gets one entry in the history. A call that is sent twice counts
// once, because its entry is named after who sent it and the id they gave it.
import crypto from 'node:crypto';
import { addColumn, changeColumn, putBackColumn, removeColumn } from './core-data-column-requests.mjs';
import { itemsBack, lastEntry, shownColumns } from './core-data-log.mjs';
import { dropPaste, takePaste } from './core-data-paste.mjs';
import { addRows, changeRows, columnsNamed, putBackRows, removeRows } from './core-data-rows.mjs';
import { LIMITS, createStore, dataTable, isShown } from './core-data-store.mjs';
import { TableWork, isDataEntry } from './core-data-work.mjs';
import { joinedTo } from './core-repo-groups.mjs';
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
};
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

/** One call at work. It knows the tables that are open, and the short names that the call has given. */
class Run {
  constructor(repo, db, ctx) {
    Object.assign(this, { repo, db, ctx, open: new Map(), tables: new Map(), columns: new Map() });
  }

  work(ref) {
    const id = typeof ref === 'string' && ref.startsWith('$') ? this.tables.get(ref.slice(1)) : ref;
    if (typeof id !== 'string') throw new Refusal('not_found', `Table not found: ${String(ref)}`);
    if (!this.open.has(id)) this.open.set(id, new TableWork(this.db, this.ctx, id));
    return this.open.get(id);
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
    if (!column || !isShown(column)) throw new Refusal('not_found', `Column not found: ${String(id)}`);
    if (isPlainObject(ref) && ref.kind_rev !== column.kind_rev) {
      throw new Refusal('conflict', `The kind of column ${id} has changed. Read the table again.`);
    }
    return column;
  }

  columnsOf(work, refs) {
    // Values are read by the kind of their column, so a request that brings values has to say which kind it knew.
    for (const ref of Array.isArray(refs) ? refs : []) {
      if (isPlainObject(ref) || String(ref).startsWith('$')) continue;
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
    if (this.db.prepare('SELECT COUNT(*) AS n FROM datasets').get().n >= LIMITS.tables) {
      throw new Refusal('precondition', 'Limit reached.');
    }
    const code = this.ctx.entry.slice(5, 29);
    const id = `data-${code}-${i}`;
    const gone = this.db.prepare(
      "SELECT 1 FROM revisions WHERE table_name = 'nodes' AND record_id = ? AND op = 'purge'",
    );
    if (gone.get(id)) throw new Refusal('not_found', 'That table was removed for good.');
    const joined = joinedTo(this.repo, this.db);
    const ctx = { ...this.ctx, txId: this.ctx.entry };
    const parent = parentId === null ? null : joined.getNode(String(parentId));
    if (parentId !== null && !parent) throw new Refusal('not_found', `Node not found: ${parentId}`);
    const properties = ctx.actorKind === 'ai' ? { source: 'ai' } : {};
    const area = parent?.topic ?? topic ?? 'workspace-main';
    joined.createNode({ id, role: 'element', kind: 'dataset', title, topic: area, properties_json: properties }, ctx);
    const table = `ds_${code}_${i}`;
    createStore(this.db, table, []);
    this.db
      .prepare(
        `INSERT INTO datasets (dataset_id, table_name, columns_json, created_at, next_row_id, next_col)
         VALUES (?, ?, '[]', ?, 1, 1)`,
      )
      .run(id, table, ctx.now);
    if (parent) placeItem(joined, { parent_id: parent.id, child_id: id }, ctx);
    this._name(this.tables, as, id);
    const work = this.work(id);
    return { table: id, columns: columns.map((column) => addColumn(this, work, column).column) };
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
    const fromPaste = request.op === 'add_rows' && request.paste !== undefined;
    const rows = fromPaste ? takePaste(this.db, this.ctx, work.id, request.paste) : request.rows;
    const answer = ON_A_TABLE[request.op](this, work, { ...request, rows });
    if (fromPaste) dropPaste(this.db, this.ctx, work.id, request.paste.id);
    return [work, { table: work.id, ...answer }];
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
  const isValues = ({ op, rows }) => ['add_rows', 'change_rows'].includes(op) && Array.isArray(rows);
  const rows = requests.filter(isValues).reduce((sum, one) => sum + one.rows.length, 0);
  const content = canonicalJson(requests);
  if (rows > LIMITS.call_rows || Buffer.byteLength(content) > LIMITS.call_bytes) {
    throw new Refusal(
      'precondition',
      `One call can hold ${LIMITS.call_rows} rows and 2 MB. Send a larger paste in parts.`,
    );
  }
  return { id, requests, content: sha(content) };
}

/** An answer without values, as it is kept for when the same call comes again. */
const withoutValues = ({ clashes, ...answer }) =>
  clashes ? { ...answer, clashes: clashes.map(({ now: _now, ...one }) => one) } : answer;

function answeredBefore(db, entry, content) {
  const rows = db.prepare('SELECT * FROM revisions WHERE tx_id = ? ORDER BY rev_id').all(entry).filter(isDataEntry);
  if (rows.length === 0) return null;
  const answers = [];
  for (const row of rows) {
    if (JSON.parse(row.diff_json).request?.content !== content) {
      throw new Refusal('conflict', 'This request_id was used for something else.');
    }
    for (const item of itemsBack(db, row.record_id, row.rev_id))
      if (item.t === 'answer') answers[item.at] = item.answer;
  }
  return { entry, repeated: true, answers: answers.map((one) => one ?? null) };
}

const isBusy = (err) => /^SQLITE_(?:BUSY|LOCKED)/.test(String(err?.code));

/**
 * Carries out the requests of one call. `ctx` says who is asking. The routes decide who may ask at all, and until there is
 * a tool for assistants that is only the user.
 */
export function changeData(repo, call, ctx) {
  const { id, requests, content } = readCall(call);
  const entry = `data/${sha(canonicalJson([ctx.actorKind, ctx.actorId, id])).slice(0, 40)}`;
  try {
    return repo.studioDb.writeImmediate((db) => {
      const before = answeredBefore(db, entry, content);
      if (before) return before;
      const run = new Run(repo, db, { ...ctx, entry });
      const answers = requests.map((request, at) => {
        const [work, answer] = run.do(request, at);
        work.writer.add({ t: 'answer', at, answer: withoutValues(answer) });
        return answer;
      });
      for (const work of run.open.values()) work.finish({ request: { content } });
      return { entry, repeated: false, answers };
    }).result;
  } catch (err) {
    throw isBusy(err) ? new Refusal('unavailable', 'Busy, try again.') : err;
  }
}

/** A page of the rows that show, from the row after `after`, with the columns that show. */
export function readData(studioDb, id, { after = 0, limit = 100 } = {}) {
  const { db } = studioDb;
  const data = dataTable(db, id);
  const node = data && db.prepare('SELECT title, deleted_at FROM nodes WHERE id = ?').get(id);
  if (node?.deleted_at !== null) throw new Refusal('not_found', `Table not found: ${id}`);
  const columns = shownColumns(data.columns);
  const page = Math.min(Math.max(1, Math.trunc(Number(limit)) || 100), 1000);
  const rows = db
    .prepare(
      `SELECT ${['row_id AS row', ...columns.map((c) => c.id)].join(', ')} FROM ${data.table}
       WHERE hidden_by IS NULL AND row_id > ? ORDER BY row_id LIMIT ?`,
    )
    .all(Math.max(0, Math.trunc(Number(after)) || 0), page);
  return { table: id, title: node.title, as_at: lastEntry(db, id), columns, rows };
}
